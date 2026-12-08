import { afterEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  checkPlanStep,
  checkPlanSteps,
  getStepEvidenceFilePath,
  loadBoulderState,
  parseMomusVerdictFromText,
  parsePlanMarkdown,
  setMomusVerdict,
  writeBoulderPlan,
} from "../src/boulder.ts";
import { readNotepadCategory } from "../src/notepads.ts";

const tempDirs: string[] = [];

function makeTempProject(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oh-my-omp-boulder-test-"));
  tempDirs.push(dir);
  return dir;
}

const SAMPLE_PLAN = `# Sample Plan

## Context
Build sample feature cleanly.

## Guardrails
Never edit SPEC.md.

## Steps
- [ ] Implement core module src/core.ts [category: quick]
- [ ] Add tests tests/core.test.ts [category: quick]

## Verification
- Run bun test
`;

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("boulder verdict parser, idempotency, and step evidence", () => {
  it("parses explicit VERDICT headers and ignores casual prose words", () => {
    expect(parseMomusVerdictFromText("The approach looks approved to me overall.")).toBeUndefined();

    const approved = parseMomusVerdictFromText(
      "Checked all paths.\nVERDICT: APPROVED\nAll requirements verified.",
    );
    expect(approved?.verdict).toBe("APPROVED");
    expect(approved?.notes).toContain("[Auto-captured from Momus]");
    expect(approved?.notes).toContain("VERDICT: APPROVED");

    const boldNeedsRev = parseMomusVerdictFromText(
      "Review summary:\n**VERDICT: NEEDS_REVISION**\n1. Missing test step.",
    );
    expect(boldNeedsRev?.verdict).toBe("NEEDS_REVISION");
    expect(boldNeedsRev?.notes).toContain("1. Missing test step.");

    expect(parseMomusVerdictFromText("Everything checks out.\nVERDICT: OKAY")?.verdict).toBe("APPROVED");
    expect(parseMomusVerdictFromText("Missing verification.\nVERDICT: REJECT")?.verdict).toBe(
      "NEEDS_REVISION",
    );

    const multiple = parseMomusVerdictFromText(
      "First pass: VERDICT: NEEDS_REVISION\nAfter re-checking files: VERDICT: APPROVED\nReady.",
    );
    expect(multiple?.verdict).toBe("APPROVED");

    const wrapped = parseMomusVerdictFromText(
      "<output>\nRepo state confirmed: all paths match SPEC.md.\nVERDICT: APPROVED\n</output>",
    );
    expect(wrapped?.verdict).toBe("APPROVED");
    expect(wrapped?.notes).toContain("Repo state confirmed");
    expect(wrapped?.notes).not.toContain("<output>");
    expect(wrapped?.notes).not.toContain("</output>");
  });

  it("keeps setMomusVerdict idempotent across auto-capture and explicit refinement without duplicating notepad", () => {
    const cwd = makeTempProject();
    writeBoulderPlan(cwd, "sample-plan", SAMPLE_PLAN);

    const auto1 = setMomusVerdict(cwd, "APPROVED", "[Auto-captured from Momus] Looks solid.", {
      autoCaptured: true,
    });
    expect(auto1.momusVerdict).toBe("APPROVED");

    // Duplicate auto-capture does nothing
    const auto2 = setMomusVerdict(cwd, "APPROVED", "[Auto-captured from Momus] Another copy.", {
      autoCaptured: true,
    });
    expect(auto2.momusNotes).toBe("[Auto-captured from Momus] Looks solid.");

    // Explicit refinement updates notes without adding a duplicate notepad entry
    const explicit = setMomusVerdict(cwd, "APPROVED", "Custom clean summary notes.");
    expect(explicit.momusNotes).toBe("Custom clean summary notes.");
    expect(loadBoulderState(cwd)?.momusNotes).toBe("Custom clean summary notes.");

    const decisionsLog = readNotepadCategory(cwd, "sample-plan", "decisions");
    const verdictMentions = decisionsLog.match(/Momus audit verdict:/g) ?? [];
    expect(verdictMentions).toHaveLength(1);
  });

  it("persists step evidence to .sisyphus/evidence/<slug>/step-<n>.txt on checkPlanStep", () => {
    const cwd = makeTempProject();
    writeBoulderPlan(cwd, "sample-plan", SAMPLE_PLAN);

    const res = checkPlanStep(cwd, 1, "bun test passed (5 pass, 0 fail)", "atlas");
    const expectedPath = getStepEvidenceFilePath(cwd, "sample-plan", 1);
    expect(res.evidencePath).toBe(expectedPath);
    expect(fs.existsSync(expectedPath)).toBe(true);

    const rawEvidence = fs.readFileSync(expectedPath, "utf8");
    expect(rawEvidence).toContain("Plan: sample-plan");
    expect(rawEvidence).toContain("Step: 1");
    expect(rawEvidence).toContain("Role: atlas");
    expect(rawEvidence).toContain("bun test passed (5 pass, 0 fail)");
  });

  it("checks off multiple steps atomically in one wave call and saves consolidated learnings", () => {
    const cwd = makeTempProject();
    writeBoulderPlan(cwd, "sample-plan", SAMPLE_PLAN);

    const res = checkPlanSteps(cwd, [1, 2], "Wave verified: bun test 10 pass", "atlas");
    expect(res.parsed.completedSteps).toBe(2);
    expect(res.parsed.totalSteps).toBe(2);
    expect(res.state.status).toBe("completed");
    expect(res.checkedSteps).toHaveLength(2);
    expect(fs.existsSync(getStepEvidenceFilePath(cwd, "sample-plan", 1))).toBe(true);
    expect(fs.existsSync(getStepEvidenceFilePath(cwd, "sample-plan", 2))).toBe(true);

    const learnings = readNotepadCategory(cwd, "sample-plan", "learnings");
    const entryHeaders = learnings.match(/^### \[/gm) ?? [];
    expect(entryHeaders).toHaveLength(1);
    expect(learnings).toContain("#1");
    expect(learnings).toContain("#2");
    expect(learnings).toContain("Wave verified: bun test 10 pass");
  });

  it("fails atomically without modifying disk when checkPlanSteps receives any invalid step index", () => {
    const cwd = makeTempProject();
    const { planPath } = writeBoulderPlan(cwd, "sample-plan", SAMPLE_PLAN);

    expect(() =>
      checkPlanSteps(cwd, [1, 99], "Should not partially write step 1", "atlas"),
    ).toThrow(/Geçersiz adım numarası: 99/);

    const parsedAfterError = parsePlanMarkdown(fs.readFileSync(planPath, "utf8"));
    expect(parsedAfterError.completedSteps).toBe(0);
    expect(fs.existsSync(getStepEvidenceFilePath(cwd, "sample-plan", 1))).toBe(false);
  });
});

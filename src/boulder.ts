import * as fs from "node:fs";
import * as path from "node:path";
import { appendNotepad, normalizeSlug } from "./notepads.ts";
import type {
  BoulderState,
  MomusVerdict,
  ParsedPlan,
  PlanTaskItem,
  PlanValidationResult,
} from "./omp-types.ts";

export function getSisyphusDir(cwd: string): string {
  return path.join(cwd, ".sisyphus");
}

export function getPlansDir(cwd: string): string {
  return path.join(getSisyphusDir(cwd), "plans");
}

export function getPlanFilePath(cwd: string, slug: string): string {
  return path.join(getPlansDir(cwd), `${normalizeSlug(slug)}.md`);
}

export function getBoulderFilePath(cwd: string): string {
  return path.join(getSisyphusDir(cwd), "boulder.json");
}

export function getEvidenceDir(cwd: string, slug: string): string {
  return path.join(getSisyphusDir(cwd), "evidence", normalizeSlug(slug));
}

export function getStepEvidenceFilePath(cwd: string, slug: string, stepIndex: number): string {
  return path.join(getEvidenceDir(cwd, slug), `step-${stepIndex}.txt`);
}

export function writeStepEvidence(
  cwd: string,
  slug: string,
  stepIndex: number,
  stepText: string,
  evidenceNote: string,
  authorRole: string,
): string {
  const dir = getEvidenceDir(cwd, slug);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const filePath = getStepEvidenceFilePath(cwd, slug, stepIndex);
  const content = [
    `Timestamp: ${new Date().toISOString()}`,
    `Plan: ${normalizeSlug(slug)}`,
    `Step: ${stepIndex}`,
    `Role: ${authorRole}`,
    `Task: ${stepText.trim()}`,
    `Observed Evidence:`,
    evidenceNote.trim(),
    "",
  ].join("\n");
  fs.writeFileSync(filePath, content, "utf8");
  return filePath;
}

export function loadBoulderState(cwd: string): BoulderState | undefined {
  const filePath = getBoulderFilePath(cwd);
  if (!fs.existsSync(filePath)) return undefined;
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<BoulderState>;
    if (!parsed || typeof parsed.activePlanSlug !== "string" || !parsed.activePlanSlug) {
      return undefined;
    }
    return {
      activePlanSlug: parsed.activePlanSlug,
      planPath:
        typeof parsed.planPath === "string" && parsed.planPath
          ? parsed.planPath
          : path.join(".sisyphus", "plans", `${parsed.activePlanSlug}.md`),
      status: parsed.status ?? "draft",
      momusVerdict: parsed.momusVerdict ?? "PENDING",
      momusNotes: parsed.momusNotes,
      startedAt: parsed.startedAt ?? new Date().toISOString(),
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
    };
  } catch {
    return undefined;
  }
}

export function saveBoulderState(cwd: string, state: BoulderState): string {
  const dir = getSisyphusDir(cwd);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const filePath = getBoulderFilePath(cwd);
  const next: BoulderState = {
    ...state,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(filePath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  return filePath;
}

export function resolvePlanAbsolutePath(cwd: string, state: BoulderState): string {
  if (path.isAbsolute(state.planPath)) return state.planPath;
  const fromRelative = path.join(cwd, state.planPath);
  if (fs.existsSync(fromRelative)) return fromRelative;
  return getPlanFilePath(cwd, state.activePlanSlug);
}

export function parsePlanMarkdown(content: string): ParsedPlan {
  const lines = content.split(/\r?\n/);
  let title = "Untitled Plan";
  const sections: Record<string, string> = {};
  let currentSection = "";
  const sectionLines: Record<string, string[]> = {};
  const tasks: PlanTaskItem[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const h1 = /^#\s+(.+)$/.exec(line);
    if (h1 && title === "Untitled Plan") {
      title = h1[1].trim();
      continue;
    }

    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2) {
      currentSection = h2[1].trim().toLowerCase();
      if (!sectionLines[currentSection]) {
        sectionLines[currentSection] = [];
      }
      continue;
    }

    if (currentSection) {
      sectionLines[currentSection]?.push(line);
    }

    const checkbox = /^\s*[-*]\s+\[([ xX])\]\s+(.+)$/.exec(line);
    if (checkbox) {
      const checked = checkbox[1].toLowerCase() === "x";
      const text = checkbox[2].trim();
      const catMatch = /\[category:\s*([a-z0-9_-]+)\]/i.exec(text);
      const agentMatch = /\[agent:\s*([a-z0-9_-]+)\]/i.exec(text);
      tasks.push({
        index: tasks.length + 1,
        line: i + 1,
        checked,
        text,
        category: catMatch?.[1]?.toLowerCase(),
        agent: agentMatch?.[1]?.toLowerCase(),
      });
    }
  }

  for (const [key, arr] of Object.entries(sectionLines)) {
    sections[key] = arr.join("\n").trim();
  }

  const goalSummary =
    sections["context"] ||
    sections["context & goal"] ||
    sections["goal"] ||
    sections["objective"] ||
    "";
  const guardrailsSummary =
    sections["guardrails"] ||
    sections["constraints"] ||
    sections["invariants"] ||
    "";
  const verificationSummary =
    sections["verification"] ||
    sections["acceptance criteria"] ||
    sections["testing"] ||
    "";

  const completedSteps = tasks.filter((t) => t.checked).length;

  return {
    title,
    goalSummary,
    guardrailsSummary,
    verificationSummary,
    sections,
    tasks,
    completedSteps,
    totalSteps: tasks.length,
  };
}

export function validatePlanMarkdown(content: string): PlanValidationResult {
  const parsed = parsePlanMarkdown(content);
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!parsed.title || parsed.title === "Untitled Plan") {
    errors.push("Plan eksik `# <Başlık>` içeriyor.");
  }
  if (!parsed.goalSummary) {
    errors.push("`## Context` (veya `## Goal`) bölümü zorunludur ve boş olamaz.");
  }
  if (!parsed.guardrailsSummary) {
    errors.push("`## Guardrails` (kapsam dışı kurallar / sınırlar) bölümü zorunludur.");
  }
  if (!parsed.verificationSummary) {
    errors.push("`## Verification` (çalıştırılacak test/doğrulama komutları) bölümü zorunludur.");
  }
  if (parsed.totalSteps === 0) {
    errors.push("En az 1 adet `- [ ] <somut adım>` görev satırı içermelidir.");
  }

  for (const task of parsed.tasks) {
    if (/\b(TODO|TBD|FIXME|\?\?\?)\b/i.test(task.text)) {
      errors.push(`Adım ${task.index} belirsiz placeholder içeriyor (TODO/TBD): "${task.text}"`);
    }
    if (task.text.length < 15) {
      warnings.push(`Adım ${task.index} çok kısa; dosya yolu veya doğrulama kriteri ekleyin.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    totalSteps: parsed.totalSteps,
    completedSteps: parsed.completedSteps,
  };
}

export function writeBoulderPlan(
  cwd: string,
  rawSlug: string,
  markdownContent: string,
): { slug: string; planPath: string; validation: PlanValidationResult; state: BoulderState } {
  const slug = normalizeSlug(rawSlug);
  const validation = validatePlanMarkdown(markdownContent);
  if (!validation.valid) {
    throw new Error(`Plan format validation failed:\n- ${validation.errors.join("\n- ")}`);
  }

  const plansDir = getPlansDir(cwd);
  if (!fs.existsSync(plansDir)) {
    fs.mkdirSync(plansDir, { recursive: true });
  }
  const absPlanPath = getPlanFilePath(cwd, slug);
  const normalized = markdownContent.endsWith("\n") ? markdownContent : `${markdownContent}\n`;
  fs.writeFileSync(absPlanPath, normalized, "utf8");

  const relPath = path.join(".sisyphus", "plans", `${slug}.md`).replace(/\\/g, "/");
  const existing = loadBoulderState(cwd);
  const state: BoulderState = {
    activePlanSlug: slug,
    planPath: relPath,
    status: "ready",
    momusVerdict: "PENDING",
    momusNotes: undefined,
    startedAt: existing?.activePlanSlug === slug ? existing.startedAt : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  saveBoulderState(cwd, state);

  return { slug, planPath: absPlanPath, validation, state };
}

export function parseMomusVerdictFromText(
  text: string,
): { verdict: "APPROVED" | "NEEDS_REVISION"; notes: string } | undefined {
  if (!text || typeof text !== "string") return undefined;
  const cleaned = text.replace(/<\/?(?:output|task-result)\b[^>]*>/gi, "").trim();
  if (!cleaned) return undefined;

  const regex = /\bVERDICT\s*:\s*\*{0,2}(APPROVED|NEEDS[_\s-]REVISION|OKAY|REJECT(?:ED)?)\*{0,2}/gi;
  let lastMatch: RegExpExecArray | null = null;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(cleaned)) !== null) {
    lastMatch = match;
  }
  if (!lastMatch) return undefined;

  const rawToken = lastMatch[1].toUpperCase();
  const verdict: "APPROVED" | "NEEDS_REVISION" =
    rawToken === "APPROVED" || rawToken === "OKAY" ? "APPROVED" : "NEEDS_REVISION";

  const tailFromMatch = cleaned.slice(lastMatch.index).trim();
  const afterHeader = tailFromMatch.slice(lastMatch[0].length).trim();
  const excerpt = afterHeader.length > 0 ? tailFromMatch.slice(0, 700) : cleaned.slice(-500);

  return {
    verdict,
    notes: `[Auto-captured from Momus] ${excerpt}`.trim(),
  };
}

export function setMomusVerdict(
  cwd: string,
  verdict: MomusVerdict,
  notes: string,
  options?: { autoCaptured?: boolean },
): BoulderState {
  const state = loadBoulderState(cwd);
  if (!state) {
    throw new Error("Aktif bir boulder planı bulunamadı. Önce `omo_boulder(action='init')` çalıştırın.");
  }

  if (state.momusVerdict === verdict) {
    if (options?.autoCaptured) {
      return state;
    }
    if (state.momusNotes?.startsWith("[Auto-captured from Momus]")) {
      const updated: BoulderState = {
        ...state,
        momusNotes: notes.trim() || state.momusNotes,
        updatedAt: new Date().toISOString(),
      };
      saveBoulderState(cwd, updated);
      return updated;
    }
  }

  const next: BoulderState = {
    ...state,
    momusVerdict: verdict,
    momusNotes: notes.trim() || undefined,
    status: verdict === "APPROVED" && state.status === "draft" ? "ready" : state.status,
    updatedAt: new Date().toISOString(),
  };
  saveBoulderState(cwd, next);
  appendNotepad(
    cwd,
    state.activePlanSlug,
    verdict === "APPROVED" ? "decisions" : "issues",
    `Momus audit verdict: **${verdict}**\n${notes.trim()}`,
    "momus",
  );
  return next;
}

export interface CheckedStepItem {
  index: number;
  text: string;
  evidencePath: string;
}

/** Atomically check off one or more verified plan steps, write evidence files, and record a single notepad entry. */
export function checkPlanSteps(
  cwd: string,
  stepIndices: readonly number[],
  evidenceNote: string,
  authorRole = "atlas",
): { parsed: ParsedPlan; state: BoulderState; checkedSteps: CheckedStepItem[] } {
  if (!evidenceNote || evidenceNote.trim().length < 5) {
    throw new Error(
      "Adımı tamamlamadan önce doğrulama kanıtı (çalıştırılan komut, test veya dosya doğrulaması) belirtmelisiniz.",
    );
  }

  const uniqueSteps = Array.from(new Set(stepIndices)).sort((a, b) => a - b);
  if (uniqueSteps.length === 0) {
    throw new Error("En az 1 geçerli adım numarası ('step' veya 'steps') belirtmelisiniz.");
  }

  const state = loadBoulderState(cwd);
  if (!state) {
    throw new Error("Aktif boulder planı bulunamadı.");
  }
  const absPath = resolvePlanAbsolutePath(cwd, state);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Plan dosyası bulunamadı: ${absPath}`);
  }

  const raw = fs.readFileSync(absPath, "utf8");
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);
  const parsedBefore = parsePlanMarkdown(raw);

  // Validate every requested step index before writing anything to disk
  const targets = uniqueSteps.map((idx) => {
    const found = Number.isInteger(idx)
      ? parsedBefore.tasks.find((t) => t.index === idx)
      : undefined;
    if (!found) {
      throw new Error(
        `Geçersiz adım numarası: ${idx} (toplam ${parsedBefore.totalSteps} adım var).`,
      );
    }
    return found;
  });

  for (const target of targets) {
    const lineIdx = target.line - 1;
    const line = lines[lineIdx] ?? "";
    lines[lineIdx] = line.replace(/^(\s*[-*]\s+\[)[ xX](\])/, "$1x$2");
  }

  const nextRaw = lines.join(eol);
  fs.writeFileSync(absPath, nextRaw, "utf8");

  const checkedSteps: CheckedStepItem[] = targets.map((target) => ({
    index: target.index,
    text: target.text,
    evidencePath: writeStepEvidence(
      cwd,
      state.activePlanSlug,
      target.index,
      target.text,
      evidenceNote,
      authorRole,
    ),
  }));

  const trimmedEvidence = evidenceNote.trim();
  const notepadBody =
    checkedSteps.length === 1
      ? `Step ${checkedSteps[0]!.index} completed: ${checkedSteps[0]!.text}\nEvidence: ${trimmedEvidence}`
      : `Steps ${checkedSteps.map((s) => `#${s.index}`).join(", ")} completed:\n${checkedSteps.map((s) => `- #${s.index}: ${s.text}`).join("\n")}\nEvidence: ${trimmedEvidence}`;

  appendNotepad(cwd, state.activePlanSlug, "learnings", notepadBody, authorRole);

  const parsedAfter = parsePlanMarkdown(nextRaw);
  const remaining = parsedAfter.totalSteps - parsedAfter.completedSteps;
  const nextState: BoulderState = {
    ...state,
    status: remaining === 0 ? "completed" : "in_progress",
    updatedAt: new Date().toISOString(),
  };
  saveBoulderState(cwd, nextState);

  return {
    parsed: parsedAfter,
    state: nextState,
    checkedSteps,
  };
}

export function checkPlanStep(
  cwd: string,
  stepIndex: number,
  evidenceNote: string,
  authorRole = "atlas",
): { parsed: ParsedPlan; state: BoulderState; stepText: string; evidencePath: string } {
  const res = checkPlanSteps(cwd, [stepIndex], evidenceNote, authorRole);
  const first = res.checkedSteps[0]!;
  return {
    parsed: res.parsed,
    state: res.state,
    stepText: first.text,
    evidencePath: first.evidencePath,
  };
}

export interface PlanListEntry {
  slug: string;
  title: string;
  filePath: string;
  completedSteps: number;
  totalSteps: number;
  isActive: boolean;
}

export function listPlans(cwd: string): PlanListEntry[] {
  const dir = getPlansDir(cwd);
  if (!fs.existsSync(dir)) return [];
  const active = loadBoulderState(cwd);
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: PlanListEntry[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    const slug = entry.name.slice(0, -3);
    const filePath = path.join(dir, entry.name);
    try {
      const content = fs.readFileSync(filePath, "utf8");
      const parsed = parsePlanMarkdown(content);
      results.push({
        slug,
        title: parsed.title,
        filePath,
        completedSteps: parsed.completedSteps,
        totalSteps: parsed.totalSteps,
        isActive: active?.activePlanSlug === slug,
      });
    } catch {
      // Ignore unreadable plan files
    }
  }
  return results.sort((a, b) => a.slug.localeCompare(b.slug));
}

export function readActiveBoulderSnapshot(cwd: string): {
  state?: BoulderState;
  parsed?: ParsedPlan;
  nextPending?: PlanTaskItem;
} {
  const state = loadBoulderState(cwd);
  if (!state) return {};
  const absPath = resolvePlanAbsolutePath(cwd, state);
  if (!fs.existsSync(absPath)) return { state };
  const raw = fs.readFileSync(absPath, "utf8");
  const parsed = parsePlanMarkdown(raw);
  const nextPending = parsed.tasks.find((t) => !t.checked);
  return { state, parsed, nextPending };
}

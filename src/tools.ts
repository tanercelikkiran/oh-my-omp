import * as fs from "node:fs";
import * as path from "node:path";
import {
  checkPlanSteps,
  getPlanFilePath,
  listPlans,
  loadBoulderState,
  readActiveBoulderSnapshot,
  saveBoulderState,
  setMomusVerdict,
  validatePlanMarkdown,
  writeBoulderPlan,
} from "./boulder.ts";
import {
  describeCurrentMapping,
  listAvailableChatModels,
  OMO_TARGETS,
} from "./config-bridge.ts";
import { appendNotepad, normalizeSlug, readNotepadsSummary } from "./notepads.ts";
import type {
  ExtensionAPI,
  MomusVerdict,
  NotepadCategory,
  OmoRuntimeState,
} from "./omp-types.ts";
import { refreshStatusBar } from "./ui-commands.ts";

interface BoulderToolParams {
  action: "status" | "init" | "activate" | "check" | "momus_verdict" | "complete" | "pause";
  slug?: string;
  content?: string;
  overwrite?: boolean;
  step?: number;
  steps?: number[];
  evidence?: string;
  verdict?: "APPROVED" | "NEEDS_REVISION";
  notes?: string;
}

interface NotepadToolParams {
  action: "read" | "append";
  category?: "learnings" | "decisions" | "issues" | "problems";
  entry?: string;
  slug?: string;
}

export function registerOmoTools(pi: ExtensionAPI, state: OmoRuntimeState): void {
  const z = pi.zod;

  pi.registerTool({
    name: "omo_boulder",
    label: "OmO Boulder Plan",
    description:
      "Manage .sisyphus/plans/ and .sisyphus/boulder.json: inspect status, initialize/validate a new plan, record Momus audit verdict, check off one or multiple verified steps (step or steps[]), or pause/complete.",
    loadMode: "essential",
    strict: false,
    approval: "write",
    parameters: z.object({
      action: z
        .enum(["status", "init", "activate", "check", "momus_verdict", "complete", "pause"])
        .describe("Boulder action to perform"),
      slug: z
        .string()
        .optional()
        .describe("Plan slug (used for 'init' and 'activate', e.g. 'auth-refactor')"),
      content: z
        .string()
        .optional()
        .describe("Full markdown plan content (required for 'init')"),
      overwrite: z
        .boolean()
        .optional()
        .describe("Set true only when intentionally replacing an existing uncompleted active boulder plan with a different slug"),
      step: z
        .number()
        .optional()
        .describe("1-based step index to mark complete (for single-step 'check')"),
      steps: z
        .array(z.number())
        .optional()
        .describe("Multiple 1-based step indices to mark complete in a single wave call (e.g. [1, 2, 3])"),
      evidence: z
        .string()
        .optional()
        .describe("Observed command/file verification evidence (required for 'check')"),
      verdict: z
        .enum(["APPROVED", "NEEDS_REVISION"])
        .optional()
        .describe("Momus audit verdict (required for 'momus_verdict')"),
      notes: z
        .string()
        .optional()
        .describe("Audit feedback or pause reason"),
    }),
    async execute(_toolCallId, rawParams, _signal, _onUpdate, ctx) {
      const params = rawParams as BoulderToolParams;
      try {
        if (params.action === "status") {
          const snap = readActiveBoulderSnapshot(ctx.cwd);
          const allPlans = listPlans(ctx.cwd);
          if (!snap.state) {
            return {
              content: [
                {
                  type: "text",
                  text: `No active boulder plan. Available plans in .sisyphus/plans/: ${
                    allPlans.length > 0 ? allPlans.map((p) => p.slug).join(", ") : "none"
                  }.`,
                },
              ],
            };
          }
          const lines = [
            `Active Boulder: ${snap.state.activePlanSlug}`,
            `File: ${snap.state.planPath}`,
            `Status: ${snap.state.status} | Momus Verdict: ${snap.state.momusVerdict}`,
          ];
          if (snap.parsed) {
            lines.push(`Progress: ${snap.parsed.completedSteps}/${snap.parsed.totalSteps}`);
            if (snap.nextPending) {
              lines.push(`Next pending (#${snap.nextPending.index}): ${snap.nextPending.text}`);
            }
          }
          if (allPlans.length > 1) {
            lines.push(`All plans: ${allPlans.map((p) => `${p.slug}(${p.completedSteps}/${p.totalSteps})`).join(", ")}`);
          }
          return { content: [{ type: "text", text: lines.join("\n") }] };
        }

        if (params.action === "init") {
          if (!params.slug || !params.content) {
            return {
              content: [
                {
                  type: "text",
                  text: "Error: 'init' action requires both 'slug' and 'content' markdown. [Retry Hint: omo_boulder({ action: 'init', slug: 'my-plan', content: '# Title\\n\\n## Context\\n...\\n\\n## Guardrails\\n...\\n\\n## Steps\\n- [ ] ...\\n\\n## Verification\\n...' })]",
                },
              ],
            };
          }
          const targetSlug = normalizeSlug(params.slug);
          const existing = loadBoulderState(ctx.cwd);
          if (
            existing &&
            existing.activePlanSlug !== targetSlug &&
            existing.status !== "completed" &&
            !params.overwrite
          ) {
            return {
              content: [
                {
                  type: "text",
                  text: `Error: Active boulder plan '${existing.activePlanSlug}' (status=${existing.status}, Momus=${existing.momusVerdict}) is not completed yet. Prometheus mode is strictly read-only for direct file creation/edits — do NOT overwrite '${existing.activePlanSlug}' with a throwaway plan for ad-hoc code requests (tell the user you are in read-only Prometheus mode and suggest /sisyphus, /ulw, or /start-work). If the user explicitly asked to replace '${existing.activePlanSlug}' with a new plan '${targetSlug}', pass overwrite: true.`,
                },
              ],
            };
          }
          const res = writeBoulderPlan(ctx.cwd, params.slug, params.content);
          refreshStatusBar(ctx, state);
          const warnText =
            res.validation.warnings.length > 0
              ? `\nWarnings:\n- ${res.validation.warnings.join("\n- ")}`
              : "";
          return {
            content: [
              {
                type: "text",
                text: `Boulder plan '${res.slug}' saved to ${res.planPath} (${res.validation.totalSteps} steps). Momus Verdict is PENDING — run task({ context: 'Audit .sisyphus/plans/${res.slug}.md', tasks: [{ agent: 'momus', task: 'Audit plan against codebase and SPEC', solutionSpace: 'bounded' }] }) next.${warnText}`,
              },
            ],
          };
        }

        if (params.action === "activate") {
          if (!params.slug || !params.slug.trim()) {
            const allPlans = listPlans(ctx.cwd);
            return {
              content: [
                {
                  type: "text",
                  text: `Error: 'activate' requires 'slug'. Available plans: ${
                    allPlans.length > 0 ? allPlans.map((p) => p.slug).join(", ") : "none"
                  }.`,
                },
              ],
            };
          }
          const targetSlug = normalizeSlug(params.slug);
          const planFile = getPlanFilePath(ctx.cwd, targetSlug);
          if (!fs.existsSync(planFile)) {
            const allPlans = listPlans(ctx.cwd);
            return {
              content: [
                {
                  type: "text",
                  text: `Error: Plan '${targetSlug}' not found at ${planFile}. Available plans: ${
                    allPlans.length > 0 ? allPlans.map((p) => p.slug).join(", ") : "none"
                  }.`,
                },
              ],
            };
          }
          const rawContent = fs.readFileSync(planFile, "utf8");
          const parsed = validatePlanMarkdown(rawContent);
          const existing = loadBoulderState(ctx.cwd);
          const existingNotepad = readNotepadsSummary(ctx.cwd, targetSlug, 4000);
          const notepadVerdictMatch = /Momus audit verdict:\s*\*\*(APPROVED|NEEDS_REVISION)\*\*/i.exec(
            existingNotepad,
          );
          const inferredVerdict: MomusVerdict =
            existing && existing.activePlanSlug === targetSlug
              ? existing.momusVerdict
              : notepadVerdictMatch
                ? (notepadVerdictMatch[1].toUpperCase() as MomusVerdict)
                : "PENDING";
          const nextStatus =
            parsed.totalSteps > 0 && parsed.completedSteps >= parsed.totalSteps
              ? "completed"
              : existing?.activePlanSlug === targetSlug && existing.status === "in_progress"
                ? "in_progress"
                : "ready";
          const savedState = {
            activePlanSlug: targetSlug,
            planPath: path.join(".sisyphus", "plans", `${targetSlug}.md`).replace(/\\/g, "/"),
            status: nextStatus as "ready" | "in_progress" | "completed",
            momusVerdict: inferredVerdict,
            momusNotes: existing?.activePlanSlug === targetSlug ? existing.momusNotes : undefined,
            startedAt:
              existing?.activePlanSlug === targetSlug
                ? existing.startedAt
                : new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          saveBoulderState(ctx.cwd, savedState);
          state.lastCompletedSteps = parsed.completedSteps;
          refreshStatusBar(ctx, state);
          return {
            content: [
              {
                type: "text",
                text: `Activated boulder plan '${targetSlug}' (${parsed.completedSteps}/${parsed.totalSteps} steps, status=${savedState.status}, Momus=${savedState.momusVerdict}).`,
              },
            ],
          };
        }

        if (params.action === "momus_verdict") {
          if (!params.verdict) {
            return {
              content: [
                {
                  type: "text",
                  text: "Error: 'momus_verdict' requires verdict ('APPROVED' or 'NEEDS_REVISION'). [Retry Hint: omo_boulder({ action: 'momus_verdict', verdict: 'APPROVED', notes: 'Concise Momus findings' })]",
                },
              ],
            };
          }
          const next = setMomusVerdict(
            ctx.cwd,
            params.verdict as MomusVerdict,
            params.notes ?? "",
          );
          refreshStatusBar(ctx, state);
          return {
            content: [
              {
                type: "text",
                text: `Momus verdict recorded for '${next.activePlanSlug}': ${next.momusVerdict}.`,
              },
            ],
          };
        }

        if (params.action === "check") {
          const collectedSteps: number[] = [];
          if (Array.isArray(params.steps)) {
            for (const n of params.steps) {
              if (typeof n === "number" && Number.isFinite(n)) {
                collectedSteps.push(n);
              }
            }
          }
          if (typeof params.step === "number" && Number.isFinite(params.step)) {
            collectedSteps.push(params.step);
          }

          if (collectedSteps.length === 0 || !params.evidence) {
            return {
              content: [
                {
                  type: "text",
                  text: "Error: 'check' requires 'step' (number) or 'steps' (number[]) plus verification 'evidence'. [Retry Hint: omo_boulder({ action: 'check', steps: [1, 2], evidence: 'bun test passed (16 pass, 0 fail)' })]",
                },
              ],
            };
          }
          const res = checkPlanSteps(ctx.cwd, collectedSteps, params.evidence, state.activeRole);
          state.lastCompletedSteps = res.parsed.completedSteps;
          state.stalledTurns = 0;
          refreshStatusBar(ctx, state);
          const remaining = res.parsed.totalSteps - res.parsed.completedSteps;
          const summary =
            res.checkedSteps.length === 1
              ? `Step ${res.checkedSteps[0]!.index} checked off (${res.parsed.completedSteps}/${res.parsed.totalSteps} done, ${remaining} remaining): ${res.checkedSteps[0]!.text}\nEvidence saved: ${res.checkedSteps[0]!.evidencePath}`
              : `Steps ${res.checkedSteps.map((s) => `#${s.index}`).join(", ")} checked off (${res.parsed.completedSteps}/${res.parsed.totalSteps} done, ${remaining} remaining).\nEvidence saved: ${res.checkedSteps.map((s) => s.evidencePath).join(", ")}`;
          return {
            content: [
              {
                type: "text",
                text: summary,
              },
            ],
          };
        }

        const existing = loadBoulderState(ctx.cwd);
        if (!existing) {
          return {
            content: [{ type: "text", text: "No active boulder plan to update." }],
          };
        }
        const targetStatus = params.action === "complete" ? "completed" : "paused";
        const updated = {
          ...existing,
          status: targetStatus as "completed" | "paused",
        };
        saveBoulderState(ctx.cwd, updated);
        if (targetStatus === "completed" || targetStatus === "paused") {
          state.ultraworkActive = false;
        }
        refreshStatusBar(ctx, state);
        return {
          content: [
            {
              type: "text",
              text: `Boulder '${updated.activePlanSlug}' marked as ${targetStatus}.${params.notes ? ` Note: ${params.notes}` : ""}`,
            },
          ],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { content: [{ type: "text", text: `omo_boulder error: ${msg}` }] };
      }
    },
  });

  pi.registerTool({
    name: "omo_notepad",
    label: "OmO Notepad",
    description:
      "Read or append task-scoped wisdom to .sisyphus/notepads/<slug>/{learnings,decisions,issues,problems}.md (append-only).",
    loadMode: "essential",
    strict: false,
    approval: "write",
    parameters: z.object({
      action: z.enum(["read", "append"]).describe("Read or append notepad entries"),
      category: z
        .enum(["learnings", "decisions", "issues", "problems"])
        .optional()
        .describe("Notepad category (required for 'append')"),
      entry: z
        .string()
        .optional()
        .describe("Markdown content to append (required for 'append')"),
      slug: z
        .string()
        .optional()
        .describe("Optional plan slug; defaults to active boulder plan"),
    }),
    async execute(_toolCallId, rawParams, _signal, _onUpdate, ctx) {
      const params = rawParams as NotepadToolParams;
      try {
        const active = loadBoulderState(ctx.cwd);
        const slug = params.slug?.trim() || active?.activePlanSlug;
        if (!slug) {
          return {
            content: [
              {
                type: "text",
                text: "No active boulder plan and no 'slug' provided.",
              },
            ],
          };
        }

        if (params.action === "read") {
          const digest = readNotepadsSummary(ctx.cwd, slug, 4000);
          return {
            content: [
              {
                type: "text",
                text: digest || `No notepad entries recorded yet for '${slug}'.`,
              },
            ],
          };
        }

        if (!params.category || !params.entry) {
          return {
            content: [
              {
                type: "text",
                text: "Error: 'append' requires both 'category' and 'entry'. [Retry Hint: omo_notepad({ action: 'append', category: 'learnings', entry: 'Observed finding or test result' })]",
              },
            ],
          };
        }

        const writtenPath = appendNotepad(
          ctx.cwd,
          slug,
          params.category as NotepadCategory,
          params.entry,
          state.activeRole,
        );
        return {
          content: [
            {
              type: "text",
              text: `Appended ${params.category} entry to ${writtenPath}.`,
            },
          ],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { content: [{ type: "text", text: `omo_notepad error: ${msg}` }] };
      }
    },
  });

  pi.registerTool({
    name: "omo_status",
    label: "OmO Harness Status",
    description:
      "Inspect current OmO role, ultrawork mode, resolved role/subagent/category model mappings from omp ModelRegistry, and active boulder plan status.",
    loadMode: "essential",
    strict: false,
    approval: "read",
    parameters: z.object({}),
    async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
      const snap = readActiveBoulderSnapshot(ctx.cwd);
      const models = listAvailableChatModels(ctx.modelRegistry);
      const mappings = OMO_TARGETS.map(
        (t) => `- ${t.targetId} (${t.kind}): ${describeCurrentMapping(t, ctx.cwd, ctx.modelRegistry)}`,
      ).join("\n");

      const text = [
        `Active Primary Role: ${state.activeRole}`,
        `Ultrawork Mode: ${state.ultraworkActive ? "ACTIVE" : "inactive"}`,
        `Auto-discovered chat models in omp ModelRegistry: ${models.length}`,
        snap.state
          ? `Active Boulder: ${snap.state.activePlanSlug} [${snap.state.status}, Momus: ${snap.state.momusVerdict}] (${snap.parsed?.completedSteps ?? 0}/${snap.parsed?.totalSteps ?? 0})`
          : "Active Boulder: none",
        "",
        "Role & Category Model Routing:",
        mappings,
      ].join("\n");

      return { content: [{ type: "text", text }] };
    },
  });
}

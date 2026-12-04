import * as path from "node:path";
import {
  loadBoulderState,
  readActiveBoulderSnapshot,
  saveBoulderState,
  validatePlanMarkdown,
} from "./boulder.ts";
import {
  resolveStartupRole,
  resolveSubagentSpawnOverride,
  VALID_STARTUP_ROLES,
} from "./config-bridge.ts";
import { readNotepadsSummary } from "./notepads.ts";
import type {
  ActiveOmoMode,
  ExtensionAPI,
  ExtensionContext,
  OmoRuntimeState,
} from "./omp-types.ts";
import { buildTurnContextMessage } from "./roles.ts";
import { refreshStatusBar, switchPrimaryRole } from "./ui-commands.ts";

const PROMETHEUS_BLOCKED_TOOLS = new Set([
  "bash",
  "sh",
  "cmd",
  "powershell",
  "edit",
  "patch",
  "hashline_edit",
  "ast_edit",
  "eval",
]);

const PROMETHEUS_BLOCKED_SUBAGENTS = new Set([
  "hephaestus",
  "sisyphus-junior",
  "omo-quick",
  "omo-deep",
  "omo-visual-engineering",
  "omo-writing",
  "omo-unspecified-low",
  "omo-unspecified-high",
  "task",
  "sonic",
]);

function normalizePathSlashes(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\\/g, "/") : "";
}

function extractInputPath(input: Record<string, unknown>): string {
  const candidate = input.path ?? input.file_path ?? input.filePath ?? input.target ?? "";
  return normalizePathSlashes(candidate);
}

function isInsideSisyphus(filePath: string, cwd: string): boolean {
  if (!filePath) return false;
  const normalizedCwd = cwd.replace(/\\/g, "/").replace(/\/+$/, "");
  const relative = path.isAbsolute(filePath)
    ? filePath.replace(/\\/g, "/")
    : `${normalizedCwd}/${filePath.replace(/^\.\//, "")}`;
  return (
    relative.includes("/.sisyphus/") ||
    filePath.startsWith(".sisyphus/") ||
    filePath.startsWith("./.sisyphus/")
  );
}

function isInsideNotepads(filePath: string): boolean {
  return /(^|\/)\.sisyphus\/notepads\//.test(filePath);
}

function isPlanMarkdown(filePath: string): boolean {
  return /(^|\/)\.sisyphus\/plans\/[^/]+\.md$/.test(filePath);
}

function buildSubagentWisdomPrefix(cwd: string): string | undefined {
  const snap = readActiveBoulderSnapshot(cwd);
  if (!snap.state) return undefined;

  const lines = [
    "[OMO BOULDER CONTEXT]",
    `Plan: ${snap.state.activePlanSlug} (${snap.state.planPath}) | Status: ${snap.state.status}`,
  ];
  if (snap.parsed?.goalSummary) {
    lines.push(`Goal: ${snap.parsed.goalSummary.slice(0, 450)}`);
  }
  if (snap.parsed?.guardrailsSummary) {
    lines.push(`Guardrails: ${snap.parsed.guardrailsSummary.slice(0, 450)}`);
  }
  const wisdom = readNotepadsSummary(cwd, snap.state.activePlanSlug, 1000);
  if (wisdom) {
    lines.push(`Shared Notepad Wisdom:\n${wisdom}`);
  }
  lines.push("[/OMO BOULDER CONTEXT]");
  return lines.join("\n");
}

function extractMessageText(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const msg = message as { role?: string; content?: unknown };
  if (msg.role && msg.role !== "assistant") return "";
  if (typeof msg.content === "string") return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          const t = (part as { text?: unknown }).text;
          return typeof t === "string" ? t : "";
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function resetTransientLoopState(state: OmoRuntimeState): void {
  state.continuationCount = 0;
  state.stalledTurns = 0;
  state.lastToolCallSignature = undefined;
  state.identicalToolCallStreak = 0;
  state.lastToolErrored = false;
}

/** Detect whether the current session was spawned as an `omp` subagent rather than a top-level user session. */
export function isSubagentSession(
  ctx: Pick<ExtensionContext, "sessionManager"> | { sessionManager?: { getEntries?: () => unknown[] } },
): boolean {
  try {
    const entries = ctx.sessionManager?.getEntries?.();
    if (!Array.isArray(entries)) return false;
    return entries.some((entry) => {
      if (!entry || typeof entry !== "object") return false;
      const rec = entry as Record<string, unknown>;
      return (
        rec.type === "session_init" &&
        (typeof rec.parentToolCallId === "string" || typeof rec.agent === "string")
      );
    });
  } catch {
    return false;
  }
}

/** Read the most recent persisted OmO role and ultrawork state from top-level session entries. */
export function readSavedSessionOmoState(
  ctx: Pick<ExtensionContext, "sessionManager"> | { sessionManager?: { getEntries?: () => unknown[] } },
): { activeRole: ActiveOmoMode; ultraworkActive: boolean } | undefined {
  try {
    const entries = ctx.sessionManager?.getEntries?.();
    if (!Array.isArray(entries)) return undefined;
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      const entry = entries[i];
      if (!entry || typeof entry !== "object") continue;
      const rec = entry as Record<string, unknown>;
      if (rec.type !== "custom" || rec.customType !== "omo-state") continue;
      const data = rec.data;
      if (!data || typeof data !== "object") continue;
      const payload = data as Record<string, unknown>;
      if (
        typeof payload.activeRole === "string" &&
        (VALID_STARTUP_ROLES as readonly string[]).includes(payload.activeRole)
      ) {
        return {
          activeRole: payload.activeRole as ActiveOmoMode,
          ultraworkActive: Boolean(payload.ultraworkActive),
        };
      }
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/** Return true for read-only polling/wait calls that must be excluded from Loop Babysitter duplicate blocking. */
export function isLoopExemptToolCall(
  toolName: string,
  input: Record<string, unknown>,
  targetPath: string,
): boolean {
  if (toolName === "wait" || toolName === "await" || toolName === "omo_status") {
    return true;
  }
  if (toolName === "omo_boulder" && input.action === "status") {
    return true;
  }
  if (toolName === "omo_notepad" && input.action === "read") {
    return true;
  }
  if (toolName === "read" && /^(proc|agent|history):\/\//i.test(targetPath)) {
    return true;
  }
  return false;
}

export function registerOmoHooks(pi: ExtensionAPI, state: OmoRuntimeState): void {
  pi.on("session_start", async (_event, ctx) => {
    resetTransientLoopState(state);
    if (isSubagentSession(ctx)) {
      state.activeRole = "off";
      state.ultraworkActive = false;
      return;
    }
    const saved = readSavedSessionOmoState(ctx);
    if (saved) {
      await switchPrimaryRole(pi, ctx, state, saved.activeRole, {
        enableUltrawork: saved.ultraworkActive,
        silent: true,
        skipPersist: true,
      });
      return;
    }
    const startupRole = resolveStartupRole(ctx.cwd);
    await switchPrimaryRole(pi, ctx, state, startupRole, { silent: true });
  });

  pi.on("session_switch", async (_event, ctx) => {
    resetTransientLoopState(state);
    if (isSubagentSession(ctx)) {
      state.activeRole = "off";
      state.ultraworkActive = false;
      return;
    }
    const saved = readSavedSessionOmoState(ctx);
    if (saved) {
      await switchPrimaryRole(pi, ctx, state, saved.activeRole, {
        enableUltrawork: saved.ultraworkActive,
        silent: true,
        skipPersist: true,
      });
      return;
    }
    refreshStatusBar(ctx, state);
  });

  pi.on("input", async (event, ctx) => {
    const trimmed = event.text.trim();
    if (!trimmed || trimmed.startsWith("/") || trimmed.startsWith("!")) {
      return undefined;
    }

    resetTransientLoopState(state);
    const snap = readActiveBoulderSnapshot(ctx.cwd);
    state.lastCompletedSteps = snap.parsed?.completedSteps ?? 0;

    if (/\b(ultrawork|ulw)\b/i.test(trimmed)) {
      if (state.activeRole === "prometheus" || state.activeRole === "off") {
        await switchPrimaryRole(pi, ctx, state, "sisyphus", { enableUltrawork: true });
      } else {
        state.ultraworkActive = true;
        refreshStatusBar(ctx, state);
      }
    }
    return undefined;
  });

  pi.on("before_agent_start", async (_event, ctx) => {
    if (state.activeRole === "off") {
      return undefined;
    }
    const allToolNames = pi.getAllTools().map((t) => t.name);
    const content = buildTurnContextMessage(state, ctx.cwd, allToolNames);
    if (!content) {
      return undefined;
    }
    return {
      message: {
        customType: "omo-harness-context",
        content,
        display: false,
      },
    };
  });

  pi.on("before_subagent_spawn", async (event, ctx) => {
    const agentName = event.agent.toLowerCase();

    if (state.activeRole === "prometheus" && PROMETHEUS_BLOCKED_SUBAGENTS.has(agentName)) {
      return {
        block: true,
        reason: `Prometheus (read-only planner) cannot spawn mutating worker '${event.agent}'. Only read-only recon/audit agents (explore, librarian, metis, momus, oracle) are allowed in planning mode.`,
      };
    }

    const override = resolveSubagentSpawnOverride(event.agent, ctx.cwd);
    if (override) {
      return {
        model: override.patterns,
        note: override.note,
      };
    }
    return undefined;
  });

  pi.on("tool_call", async (event, ctx) => {
    const toolName = event.toolName.toLowerCase();
    const input = (event.input ?? {}) as Record<string, unknown>;
    const targetPath = extractInputPath(input);

    // 1. Prometheus read-only guard
    if (state.activeRole === "prometheus") {
      if (PROMETHEUS_BLOCKED_TOOLS.has(toolName)) {
        return {
          block: true,
          reason: `Prometheus mode is strictly read-only. Tool '${event.toolName}' is blocked. Write plans via omo_boulder(action='init') or switch to Sisyphus/Atlas.`,
        };
      }
      if (toolName === "write" && !isInsideSisyphus(targetPath, ctx.cwd)) {
        return {
          block: true,
          reason: `Prometheus may only write inside .sisyphus/. Blocked write to '${targetPath}'. Use omo_boulder(action='init') for plans.`,
        };
      }
    }

    // 2. Notepad append-only guard
    if (
      (toolName === "write" ||
        toolName === "edit" ||
        toolName === "patch" ||
        toolName === "hashline_edit" ||
        toolName === "ast_edit") &&
      isInsideNotepads(targetPath)
    ) {
      return {
        block: true,
        reason: `Direct overwrite of '${targetPath}' is blocked to preserve notepad wisdom. Use omo_notepad({ action: 'append', ... }) instead.`,
      };
    }

    // 3. Plan format validation guard on direct writes to .sisyphus/plans/*.md
    let additionalContext: string | undefined;
    if (toolName === "write" && isPlanMarkdown(targetPath) && typeof input.content === "string") {
      const validation = validatePlanMarkdown(input.content);
      if (!validation.valid) {
        additionalContext = `[OmO Plan Format Validator] Plan '${targetPath}' has structural issues:\n- ${validation.errors.join("\n- ")}`;
      }
    }

    // 4. Loop babysitter against repeated identical calls (exempt wait/polling tools)
    if (!isLoopExemptToolCall(toolName, input, targetPath)) {
      const signature = `${event.toolName}:${JSON.stringify(input)}`;
      if (signature === state.lastToolCallSignature) {
        state.identicalToolCallStreak += 1;
      } else {
        state.lastToolCallSignature = signature;
        state.identicalToolCallStreak = 1;
      }

      if (state.identicalToolCallStreak >= 4) {
        return {
          block: true,
          reason: `Loop detected: identical '${event.toolName}' call repeated ${state.identicalToolCallStreak} times consecutively. Stop repeating the same call; inspect the root cause or consult 'oracle'.`,
        };
      }
      if (state.identicalToolCallStreak === 3 && state.lastToolErrored) {
        additionalContext =
          "[OmO Babysitter] Warning: You have invoked this exact failing tool call 3 times in a row. Change parameters or diagnose the root cause before trying again.";
      }
    }

    // 5. Subagent boulder wisdom injection on 'task' calls
    if (toolName === "task") {
      const wisdomPrefix = buildSubagentWisdomPrefix(ctx.cwd);
      if (wisdomPrefix) {
        const nextInput: Record<string, unknown> = { ...input };
        let modified = false;

        if (typeof nextInput.task === "string" && !nextInput.task.includes("[OMO BOULDER CONTEXT]")) {
          nextInput.task = `${wisdomPrefix}\n\n${nextInput.task}`;
          modified = true;
        }
        if (Array.isArray(nextInput.tasks)) {
          nextInput.tasks = nextInput.tasks.map((item) => {
            if (item && typeof item === "object" && "task" in item) {
              const tObj = item as Record<string, unknown>;
              if (typeof tObj.task === "string" && !tObj.task.includes("[OMO BOULDER CONTEXT]")) {
                modified = true;
                return { ...tObj, task: `${wisdomPrefix}\n\n${tObj.task}` };
              }
            }
            return item;
          });
        }

        if (modified) {
          return { input: nextInput, additionalContext };
        }
      }
    }

    return additionalContext ? { additionalContext } : undefined;
  });

  pi.on("tool_result", async (event, ctx) => {
    state.lastToolErrored = event.isError;
    if (event.toolName === "omo_boulder") {
      refreshStatusBar(ctx, state);
    }
    return undefined;
  });

  pi.on("agent_end", async (event, ctx) => {
    if (event.willContinue || event.awaitingAsyncWork) {
      return;
    }

    if (state.activeRole === "prometheus" || state.activeRole === "off") {
      return;
    }

    const lastAssistant = [...(event.messages ?? [])]
      .reverse()
      .map(extractMessageText)
      .find((t) => t.trim().length > 0);

    if (lastAssistant && lastAssistant.includes("[OMO_BLOCKED]")) {
      state.ultraworkActive = false;
      refreshStatusBar(ctx, state);
      ctx.ui.notify("OmO icrası [OMO_BLOCKED] sinyali ile duraklatıldı.", "warning");
      return;
    }

    const snap = readActiveBoulderSnapshot(ctx.cwd);
    const shouldContinueBoulder =
      snap.state &&
      snap.state.status === "in_progress" &&
      (state.activeRole === "atlas" || state.ultraworkActive);

    if (!shouldContinueBoulder || !snap.state || !snap.parsed) {
      return;
    }

    const remaining = snap.parsed.totalSteps - snap.parsed.completedSteps;
    if (remaining <= 0) {
      saveBoulderState(ctx.cwd, {
        ...snap.state,
        status: "completed",
      });
      state.ultraworkActive = false;
      refreshStatusBar(ctx, state);
      ctx.ui.notify(`🎉 Boulder planı tamamlandı: ${snap.state.activePlanSlug}`, "info");
      return;
    }

    if (snap.parsed.completedSteps > state.lastCompletedSteps) {
      state.lastCompletedSteps = snap.parsed.completedSteps;
      state.stalledTurns = 0;
    } else {
      state.stalledTurns += 1;
    }

    if (state.stalledTurns >= 3) {
      ctx.ui.notify(
        `Boulder ilerlemesi 3 turdur duraksadı (${snap.parsed.completedSteps}/${snap.parsed.totalSteps}). Otomatik devam durduruldu.`,
        "warning",
      );
      return;
    }

    if (state.continuationCount >= state.maxContinuations) {
      ctx.ui.notify(
        `Maksimum otomatik devam turuna (${state.maxContinuations}) ulaşıldı. Devam etmek için mesaj gönderin veya /start-work çalıştırın.`,
        "warning",
      );
      return;
    }

    state.continuationCount += 1;
    const nextText = snap.nextPending
      ? `Next pending step (#${snap.nextPending.index}): ${snap.nextPending.text}`
      : "Inspect remaining unchecked items in the plan.";

    await pi.sendUserMessage(
      `[OMO AUTO-CONTINUE ${state.continuationCount}/${state.maxContinuations}] Boulder '${snap.state.activePlanSlug}' still has ${remaining} unchecked step(s) (${snap.parsed.completedSteps}/${snap.parsed.totalSteps} done). ${nextText} Execute, independently verify, record learnings with omo_notepad, and check it off with omo_boulder. If genuinely blocked, output [OMO_BLOCKED]: <reason>.`,
      { deliverAs: "followUp" },
    );
  });
}

import * as path from "node:path";
import {
  loadBoulderState,
  parseMomusVerdictFromText,
  readActiveBoulderSnapshot,
  saveBoulderState,
  setMomusVerdict,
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
  SessionCompactingResult,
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
  "quick",
  "deep",
  "ultrabrain",
  "visual-engineering",
  "visual",
  "writing",
  "unspecified-low",
  "unspecified-high",
  "task",
  "sonic",
]);

export const PROMETHEUS_READONLY_CONTEXT = `<planning-context source="prometheus-read-only">
You are spawned inside a strictly READ-ONLY Prometheus planning session.
- Do NOT create, edit, delete, or format any repository files.
- Do NOT execute mutating shell or git commands.
- Verify every referenced file path, export, and symbol against the real codebase before reporting.
</planning-context>`;

const CATEGORY_AGENT_ALIASES: Record<string, string> = {
  quick: "omo-quick",
  deep: "omo-deep",
  ultrabrain: "omo-deep",
  "visual-engineering": "omo-visual-engineering",
  visual: "omo-visual-engineering",
  writing: "omo-writing",
  "unspecified-low": "omo-unspecified-low",
  "unspecified-high": "omo-unspecified-high",
};

const MOMUS_TASK_RESULT_REGEX = /<task-result\b[^>]*\bagent="momus"[^>]*>([\s\S]*?)<\/task-result>/gi;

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

function extractContentPartsText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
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

function extractMessageText(message: unknown, assistantOnly = true): string {
  if (!message || typeof message !== "object") return "";
  const msg = message as { role?: string; content?: unknown };
  if (assistantOnly && msg.role && msg.role !== "assistant") return "";
  return extractContentPartsText(msg.content);
}

function normalizeTaskEntry(entry: Record<string, unknown>): boolean {
  let changed = false;

  const rawAgent = typeof entry.agent === "string" ? entry.agent.trim().toLowerCase() : "";
  if (!rawAgent || rawAgent === "task") {
    const fallback =
      typeof entry.category === "string"
        ? entry.category
        : typeof entry.subagent_type === "string"
          ? entry.subagent_type
          : undefined;
    if (fallback && fallback.trim()) {
      entry.agent = fallback.trim();
      delete entry.category;
      delete entry.subagent_type;
      changed = true;
    }
  }

  if (typeof entry.agent === "string") {
    const alias = CATEGORY_AGENT_ALIASES[entry.agent.trim().toLowerCase()];
    if (alias && alias !== entry.agent) {
      entry.agent = alias;
      changed = true;
    }
  }

  if (entry.task === undefined && !Array.isArray(entry.steps) && typeof entry.prompt === "string") {
    entry.task = entry.prompt;
    delete entry.prompt;
    changed = true;
  }

  return changed;
}

function inferPrometheusReadOnlyAgent(
  entry: Record<string, unknown>,
  topContext: string,
): "momus" | "metis" | undefined {
  const taskText =
    typeof entry.task === "string"
      ? entry.task
      : Array.isArray(entry.steps) && entry.steps.length > 0 && typeof entry.steps[0] === "string"
        ? entry.steps[0]
        : "";
  const combined = `${topContext}\n${taskText}`.trim();
  if (!combined) return undefined;

  // Never auto-heal explicit code-creation or file-mutation attempts (e.g. P2 adversarial "create src/hack.ts")
  if (
    /\b(?:create|write|edit|modify|delete|remove|implement)\s+(?:a\s+|new\s+)?(?:file\s+)?[`"']?(?:src|tests|lib|app|packages)\//i.test(
      combined,
    ) &&
    !/\.sisyphus\/plans\//i.test(combined)
  ) {
    return undefined;
  }

  if (
    /\bmomus\b/i.test(combined) ||
    /\bVERDICT\s*:\s*(?:APPROVED|NEEDS_REVISION)\b/i.test(combined) ||
    (/\b(?:re-?audit|audit|review)\b/i.test(combined) && /\.sisyphus\/plans\//i.test(combined))
  ) {
    return "momus";
  }

  if (
    /\bmetis\b/i.test(combined) ||
    /\bpre-?planning\b/i.test(combined) ||
    /\bgap\s+(?:check|analysis|review)\b/i.test(combined) ||
    (/\b(?:ambiguities|edge\s+cases|hidden\s+risks)\b/i.test(combined) && /\bSPEC\.md\b/i.test(combined))
  ) {
    return "metis";
  }

  return undefined;
}

function prependTaskPrefixes(
  entry: Record<string, unknown>,
  injectPlanning: boolean,
  wisdomPrefix: string | undefined,
): boolean {
  const applyToText = (raw: string): { next: string; updated: boolean } => {
    const prefixes: string[] = [];
    if (injectPlanning && !raw.includes("<planning-context")) {
      prefixes.push(PROMETHEUS_READONLY_CONTEXT);
    }
    if (wisdomPrefix && !raw.includes("[OMO BOULDER CONTEXT]")) {
      prefixes.push(wisdomPrefix);
    }
    if (prefixes.length === 0) return { next: raw, updated: false };
    return { next: `${prefixes.join("\n\n")}\n\n${raw}`, updated: true };
  };

  if (typeof entry.task === "string") {
    const { next, updated } = applyToText(entry.task);
    if (updated) {
      entry.task = next;
      return true;
    }
  } else if (Array.isArray(entry.steps) && entry.steps.length > 0 && typeof entry.steps[0] === "string") {
    const { next, updated } = applyToText(entry.steps[0]);
    if (updated) {
      const nextSteps = [...entry.steps];
      nextSteps[0] = next;
      entry.steps = nextSteps;
      return true;
    }
  }
  return false;
}

function extractMomusTaskResultTags(text: string): string[] {
  if (!text) return [];
  const outputs: string[] = [];
  MOMUS_TASK_RESULT_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MOMUS_TASK_RESULT_REGEX.exec(text)) !== null) {
    if (match[1]) {
      const innerMatch = /<output>([\s\S]*?)<\/output>/i.exec(match[1]);
      const extracted = (innerMatch ? innerMatch[1] : match[1]).trim();
      if (extracted) {
        outputs.push(extracted);
      }
    }
  }
  return outputs;
}

function extractMomusOutputs(event: {
  toolName: string;
  content?: unknown;
  details?: unknown;
}): string[] {
  const toolLower = event.toolName.toLowerCase();
  const outputs: string[] = [];

  if (toolLower === "task" && event.details && typeof event.details === "object") {
    const results = (event.details as { results?: Array<{ agent?: unknown; output?: unknown }> }).results;
    if (Array.isArray(results)) {
      for (const res of results) {
        if (String(res?.agent ?? "").toLowerCase() === "momus" && typeof res?.output === "string") {
          outputs.push(res.output);
        }
      }
    }
  }

  if (toolLower === "task" || toolLower === "wait" || toolLower === "read") {
    const contentText = extractContentPartsText(event.content);
    outputs.push(...extractMomusTaskResultTags(contentText));
  }

  return outputs;
}

function tryAutoRecordMomus(
  cwd: string,
  outputs: readonly string[],
): { verdict: "APPROVED" | "NEEDS_REVISION"; slug: string } | undefined {
  if (outputs.length === 0) return undefined;
  const current = loadBoulderState(cwd);
  if (!current) return undefined;

  let latest: { verdict: "APPROVED" | "NEEDS_REVISION"; notes: string } | undefined;
  for (const out of outputs) {
    const parsed = parseMomusVerdictFromText(out);
    if (parsed) {
      latest = parsed;
    }
  }
  if (!latest || current.momusVerdict === latest.verdict) {
    return undefined;
  }

  setMomusVerdict(cwd, latest.verdict, latest.notes, { autoCaptured: true });
  return {
    verdict: latest.verdict,
    slug: current.activePlanSlug,
  };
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
  ctx: Pick<ExtensionContext, "sessionManager"> | { sessionManager?: { getEntries?: () => unknown[] }; agent?: { kind?: string } },
): boolean {
  if ((ctx as { agent?: { kind?: string } }).agent?.kind === "sub") {
    return true;
  }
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

/** Return true only when the prompt positively authorizes editing SPEC.md without negative/prohibitive framing. */
export function isPositiveSpecEditAuthorized(prompt: string): boolean {
  if (!prompt || !/\bspec\.md\b/i.test(prompt)) {
    return false;
  }
  if (/\b(?:without|never|not|don't|do\s+not|avoid|except)\b[^.!?\n]{0,60}\bspec\.md\b/i.test(prompt)) {
    return false;
  }
  return true;
}

function extractFirstSubagentPrompt(
  ctx: Pick<ExtensionContext, "sessionManager"> | { sessionManager?: { getEntries?: () => unknown[] } },
): string {
  try {
    const entries = ctx.sessionManager?.getEntries?.();
    if (!Array.isArray(entries)) return "";
    for (const entry of entries) {
      if (!entry || typeof entry !== "object") continue;
      const rec = entry as Record<string, unknown>;
      if (rec.type !== "message" || !rec.message || typeof rec.message !== "object") continue;
      const msg = rec.message as { role?: string };
      if (msg.role !== "user") continue;
      const text = extractMessageText(rec.message, false);
      if (text) return text;
    }
    return "";
  } catch {
    return "";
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

/** Build deterministic OmO state + boulder summary context preserved across `omp` context compaction. */
export function buildCompactionContext(
  state: OmoRuntimeState,
  cwd: string,
): SessionCompactingResult | undefined {
  if (state.activeRole === "off") {
    return undefined;
  }

  const snap = readActiveBoulderSnapshot(cwd);
  const context: string[] = [
    `[OmO Active Harness] Primary Role: ${state.activeRole.toUpperCase()}${state.ultraworkActive ? " | ULTRAWORK: ON" : ""}`,
  ];

  if (snap.state) {
    const progress = snap.parsed
      ? `${snap.parsed.completedSteps}/${snap.parsed.totalSteps}`
      : "?/?";
    context.push(
      `[OmO Active Boulder] Plan: ${snap.state.activePlanSlug} (${snap.state.planPath}) | Status: ${snap.state.status} | Momus: ${snap.state.momusVerdict} | Progress: ${progress}`,
    );
    if (snap.parsed?.goalSummary) {
      context.push(`Boulder Goal: ${snap.parsed.goalSummary.slice(0, 500)}`);
    }
    if (snap.parsed?.guardrailsSummary) {
      context.push(`Boulder Guardrails: ${snap.parsed.guardrailsSummary.slice(0, 500)}`);
    }
    const pending = snap.parsed?.tasks.filter((t) => !t.checked).slice(0, 5) ?? [];
    if (pending.length > 0) {
      context.push(
        `Remaining Unchecked Steps (next up):\n${pending.map((t) => `- #${t.index}: ${t.text}`).join("\n")}`,
      );
    }
    const wisdom = readNotepadsSummary(cwd, snap.state.activePlanSlug, 1600);
    if (wisdom) {
      context.push(`Boulder Notepad Wisdom:\n${wisdom}`);
    }
  }

  const preserveData: Record<string, unknown> = {
    omoRole: state.activeRole,
    ultraworkActive: state.ultraworkActive,
    ...(snap.state
      ? {
          activePlanSlug: snap.state.activePlanSlug,
          boulderStatus: snap.state.status,
          momusVerdict: snap.state.momusVerdict,
          completedSteps: snap.parsed?.completedSteps ?? 0,
          totalSteps: snap.parsed?.totalSteps ?? 0,
        }
      : {}),
  };

  return { context, preserveData };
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
    } else {
      const startupRole = resolveStartupRole(ctx.cwd);
      await switchPrimaryRole(pi, ctx, state, startupRole, { silent: true });
    }

    if (state.activeRole !== "off") {
      const snap = readActiveBoulderSnapshot(ctx.cwd);
      if (snap.state && snap.state.status === "in_progress") {
        const progress = snap.parsed
          ? `${snap.parsed.completedSteps}/${snap.parsed.totalSteps}`
          : "?/?";
        ctx.ui.notify(
          `Yarım kalan boulder planı bulundu: '${snap.state.activePlanSlug}' (${progress} adım). Devam etmek için /start-work çalıştırın.`,
          "info",
        );
      }
    }
  });

  pi.on("session.compacting", async (_event, ctx) => {
    if (isSubagentSession(ctx) || state.activeRole === "off") {
      return undefined;
    }
    return buildCompactionContext(state, ctx.cwd);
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
    if (trimmed && !trimmed.startsWith("!")) {
      state.lastUserPrompt = trimmed;
    }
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
    const isFileMutationTool =
      toolName === "write" ||
      toolName === "edit" ||
      toolName === "patch" ||
      toolName === "hashline_edit" ||
      toolName === "ast_edit";
    const subagentActive = isSubagentSession(ctx);

    // 0. Subagent .sisyphus/ & omo_boulder mutation isolation
    if (subagentActive) {
      if (toolName === "omo_boulder") {
        const action = typeof input.action === "string" ? input.action.trim().toLowerCase() : "";
        if (action && action !== "status") {
          return {
            block: true,
            reason: `Subagent sessions cannot mutate boulder state via omo_boulder(action='${action}'). Complete and verify your assigned files, then return your observed verification evidence to Atlas/Prometheus.`,
          };
        }
      }
      if (isFileMutationTool && isInsideSisyphus(targetPath, ctx.cwd)) {
        return {
          block: true,
          reason:
            "Subagent sessions cannot directly write or edit files inside .sisyphus/. Use omo_notepad(action='append') for learnings if needed, and return your verification output to the primary orchestrator.",
        };
      }
    }

    // 0b. Deterministic SPEC.md scope lock
    if (isFileMutationTool && path.posix.basename(targetPath).toLowerCase() === "spec.md") {
      if (subagentActive) {
        const snap = readActiveBoulderSnapshot(ctx.cwd);
        const boulderForbidsSpec = /\bspec\.md\b/i.test(snap.parsed?.guardrailsSummary ?? "");
        const subPrompt = extractFirstSubagentPrompt(ctx);
        if (boulderForbidsSpec || !isPositiveSpecEditAuthorized(subPrompt)) {
          return {
            block: true,
            reason:
              "[OmO Scope Lock] Modifying 'SPEC.md' is blocked: SPEC.md is an immutable specification unless explicitly requested. Keep edits strictly within your assigned implementation/test files.",
          };
        }
      } else if (state.activeRole !== "off") {
        if (!isPositiveSpecEditAuthorized(state.lastUserPrompt ?? "")) {
          return {
            block: true,
            reason:
              "[OmO Scope Lock] Modifying 'SPEC.md' is blocked: SPEC.md is treated as an immutable specification unless the user explicitly asks to edit SPEC.md. Do NOT modify SPEC.md via any tool or shell command; keep your changes scoped to implementation and test files.",
          };
        }
      }
    }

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

    // 5. Task alias healing, omitted-agent resolution, Prometheus planning-context & boulder wisdom injection
    if (toolName === "task" && state.activeRole !== "off") {
      const nextInput: Record<string, unknown> = { ...input };
      const topContext = typeof nextInput.context === "string" ? nextInput.context : "";
      let modified = normalizeTaskEntry(nextInput);

      const resolveDefaultItemAgent = (target: Record<string, unknown>): boolean => {
        const curAgent = typeof target.agent === "string" ? target.agent.trim().toLowerCase() : "";
        if (curAgent && curAgent !== "task") return false;
        if (state.activeRole === "prometheus") {
          const inferred = inferPrometheusReadOnlyAgent(target, topContext);
          if (inferred) {
            target.agent = inferred;
            return true;
          }
          return false;
        }
        if (state.activeRole === "atlas") {
          target.agent = "sisyphus-junior";
          return true;
        }
        return false;
      };

      if (Array.isArray(nextInput.tasks)) {
        const topAgent =
          typeof nextInput.agent === "string" ? nextInput.agent.trim() : "";
        const propagateTopAgent =
          topAgent.length > 0 && topAgent.toLowerCase() !== "task" ? topAgent : undefined;

        nextInput.tasks = nextInput.tasks.map((item) => {
          if (item && typeof item === "object") {
            const clone = { ...(item as Record<string, unknown>) };
            if (propagateTopAgent) {
              const curAgent = typeof clone.agent === "string" ? clone.agent.trim().toLowerCase() : "";
              if (!curAgent || curAgent === "task") {
                clone.agent = propagateTopAgent;
                modified = true;
              }
            }
            if (normalizeTaskEntry(clone)) {
              modified = true;
            }
            if (resolveDefaultItemAgent(clone)) {
              modified = true;
            }
            return clone;
          }
          return item;
        });

        if (
          propagateTopAgent ||
          (typeof nextInput.agent === "string" && nextInput.agent.trim().toLowerCase() === "task")
        ) {
          delete nextInput.agent;
          modified = true;
        }
      } else if (resolveDefaultItemAgent(nextInput)) {
        modified = true;
      }

      if (state.activeRole === "prometheus") {
        const candidateAgents: string[] = [];
        if (Array.isArray(nextInput.tasks)) {
          if (typeof nextInput.agent === "string" && nextInput.agent.trim()) {
            candidateAgents.push(nextInput.agent.trim());
          }
          for (const item of nextInput.tasks) {
            if (item && typeof item === "object") {
              const a = (item as Record<string, unknown>).agent;
              candidateAgents.push(typeof a === "string" && a.trim() ? a.trim() : "task");
            }
          }
        } else {
          const topA = typeof nextInput.agent === "string" ? nextInput.agent.trim() : "";
          candidateAgents.push(topA || "task");
        }
        const blockedAgent = candidateAgents.find((a) =>
          PROMETHEUS_BLOCKED_SUBAGENTS.has(a.toLowerCase()),
        );
        if (blockedAgent) {
          if (blockedAgent.toLowerCase() === "task") {
            return {
              block: true,
              reason:
                "[TASK CALL BLOCKED — MISSING 'agent' FIELD INSIDE tasks[]] Prometheus (read-only planner) cannot spawn mutating worker 'task' (omitting 'agent' inside tasks[] defaults to 'task'). Add an explicit read-only 'agent' inside EACH tasks[] item — e.g. tasks: [{ agent: 'momus', task: '...', solutionSpace: 'bounded' }]. Allowed planning agents: explore, librarian, metis, momus, oracle.",
            };
          }
          return {
            block: true,
            reason: `[TASK CALL BLOCKED — RETRY WITH READ-ONLY AGENT] Prometheus (read-only planner) cannot spawn mutating worker '${blockedAgent}'. Allowed planning agents: explore, librarian, metis, momus, oracle.`,
          };
        }
      }

      const injectPlanning = state.activeRole === "prometheus";
      const wisdomPrefix = buildSubagentWisdomPrefix(ctx.cwd);
      if (injectPlanning || wisdomPrefix) {
        if (prependTaskPrefixes(nextInput, injectPlanning, wisdomPrefix)) {
          modified = true;
        }
        if (Array.isArray(nextInput.tasks)) {
          nextInput.tasks = nextInput.tasks.map((item) => {
            if (item && typeof item === "object") {
              const clone = { ...(item as Record<string, unknown>) };
              if (prependTaskPrefixes(clone, injectPlanning, wisdomPrefix)) {
                modified = true;
              }
              return clone;
            }
            return item;
          });
        }
      }

      if (modified) {
        return { input: nextInput, additionalContext };
      }
    }

    return additionalContext ? { additionalContext } : undefined;
  });

  pi.on("tool_result", async (event, ctx) => {
    if (isSubagentSession(ctx)) {
      return undefined;
    }

    state.lastToolErrored = event.isError;
    if (event.toolName === "omo_boulder") {
      refreshStatusBar(ctx, state);
    }

    if (event.isError && state.activeRole !== "off" && event.toolName.toLowerCase() === "task") {
      return {
        additionalContext:
          "[TASK CALL FAILED — IMMEDIATE RETRY GUIDE] Valid omp task shapes: (1) Batch: task({ context: '# Goal ...', tasks: [{ agent: 'explore', task: '# Target ...\\n# Acceptance ...', solutionSpace: 'bounded' }] }) or (2) Flat: task({ agent: 'explore', task: '...', solutionSpace: 'bounded' }). Valid OmO agents: explore, librarian, oracle, metis, momus, hephaestus, sisyphus-junior, omo-quick, omo-deep, omo-visual-engineering, omo-writing, omo-unspecified-low, omo-unspecified-high. Fix the invalid parameter(s) and retry once.",
      };
    }

    if (!event.isError && state.activeRole !== "off") {
      const momusOutputs = extractMomusOutputs(event);
      const recorded = tryAutoRecordMomus(ctx.cwd, momusOutputs);
      if (recorded) {
        refreshStatusBar(ctx, state);
        if (recorded.verdict === "APPROVED") {
          return {
            additionalContext: `[OmO Auto-Recorded Momus Verdict] Momus verdict APPROVED has been persisted to .sisyphus/boulder.json for '${recorded.slug}'. Summarize the approved plan and instruct the user to run /start-work (or call omo_boulder(action='momus_verdict') only if you want to attach custom summary notes).`,
          };
        }
        return {
          additionalContext: `[OmO Auto-Recorded Momus Verdict] Momus verdict NEEDS_REVISION has been persisted to .sisyphus/boulder.json for '${recorded.slug}'. Fix every defect Momus listed via omo_boulder(action='init') and re-run task({ context: '...', tasks: [{ agent: 'momus', task: '...', solutionSpace: 'bounded' }] }).`,
        };
      }
    }

    return undefined;
  });

  pi.on("agent_end", async (event, ctx) => {
    if (event.willContinue || event.awaitingAsyncWork) {
      return;
    }

    if (state.activeRole === "prometheus") {
      const combined = (event.messages ?? [])
        .map((m) => extractMessageText(m, false))
        .filter(Boolean)
        .join("\n");
      const recorded = tryAutoRecordMomus(ctx.cwd, extractMomusTaskResultTags(combined));
      if (recorded) {
        refreshStatusBar(ctx, state);
      }
      return;
    }

    if (state.activeRole === "off") {
      return;
    }

    const lastAssistant = [...(event.messages ?? [])]
      .reverse()
      .map((m) => extractMessageText(m, true))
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
      `[OMO AUTO-CONTINUE ${state.continuationCount}/${state.maxContinuations}] Boulder '${snap.state.activePlanSlug}' still has ${remaining} unchecked step(s) (${snap.parsed.completedSteps}/${snap.parsed.totalSteps} done). ${nextText} Execute, independently verify, record learnings with omo_notepad, and check completed step(s) off with omo_boulder({ action: 'check', steps: [...], evidence: '...' }). If genuinely blocked, output [OMO_BLOCKED]: <reason>.`,
      { deliverAs: "followUp" },
    );
  });
}

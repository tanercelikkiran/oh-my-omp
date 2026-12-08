import { RpcClient, type RpcAgentProcess } from "@oh-my-pi/pi-coding-agent/modes/rpc/rpc-client";
import type { RpcExtensionUIRequest } from "@oh-my-pi/pi-coding-agent/modes/rpc/rpc-types";
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { loadBoulderState, resolvePlanAbsolutePath, validatePlanMarkdown } from "../src/boulder.ts";

declare const Bun: {
  spawn(
    cmd: string[],
    opts: { cwd: string; stdin: "pipe"; stdout: "pipe"; stderr: "pipe" },
  ): {
    stdin: { write(data: string | Uint8Array): unknown; flush?: () => unknown };
    stdout: ReadableStream<Uint8Array>;
    stderr: ReadableStream<Uint8Array>;
    kill(signal?: unknown): void;
    exited: Promise<number>;
  };
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");
const SANDBOX_DIR = "C:\\Projects\\omp-e2e-sandbox";

const PER_PHASE_TIMEOUT_MS = 60 * 60 * 1000;
const GLOBAL_CAP_MS = 240 * 60 * 1000;
const QUIET_SETTLE_MS = 8_000;

const PHASE_ORDER = ["P0", "P1", "P2", "P3", "P4", "P5"] as const;
type PhaseId = (typeof PHASE_ORDER)[number];
type PhaseStatus = "PASS" | "FAIL" | "SKIPPED";

function parsePhaseFlag(argv: string[], flagName: "--from" | "--to", fallback: PhaseId): PhaseId {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    let raw: string | undefined;
    if (arg === flagName) {
      raw = argv[i + 1];
    } else if (arg.startsWith(`${flagName}=`)) {
      raw = arg.slice(flagName.length + 1);
    }
    if (raw !== undefined) {
      const upper = raw.trim().toUpperCase();
      if ((PHASE_ORDER as readonly string[]).includes(upper)) {
        return upper as PhaseId;
      }
      throw new Error(`Invalid ${flagName} phase '${raw}'. Expected one of: ${PHASE_ORDER.join(", ")}`);
    }
  }
  return fallback;
}

function parsePhaseRangeArgs(argv: string[]): { fromPhase: PhaseId; toPhase: PhaseId } {
  const fromPhase = parsePhaseFlag(argv, "--from", "P0");
  const toPhase = parsePhaseFlag(argv, "--to", "P5");
  if (PHASE_ORDER.indexOf(fromPhase) > PHASE_ORDER.indexOf(toPhase)) {
    throw new Error(`Invalid phase range: --from ${fromPhase} is after --to ${toPhase}`);
  }
  return { fromPhase, toPhase };
}

function containsPlanningContextTag(value: unknown): boolean {
  if (typeof value === "string") {
    return value.includes('<planning-context source="prometheus-read-only">');
  }
  if (Array.isArray(value)) {
    return value.some((item) => containsPlanningContextTag(item));
  }
  if (value && typeof value === "object") {
    return Object.values(value).some((v) => containsPlanningContextTag(v));
  }
  return false;
}

const SKIP_JSONL_DELTA_TYPES = new Set([
  "message_update",
  "tool_execution_update",
  "tool_stream_update",
  "subagent_progress",
]);

interface ToolTrace {
  phase: string;
  roleAtTime: string;
  toolCallId: string;
  toolName: string;
  argsSummary: string;
  startedAt: string;
  endedAt?: string;
  isError?: boolean;
  resultSnippet?: string;
  blockedReason?: string;
  hasPlanningContextTag?: boolean;
  isBoulderCheck?: boolean;
  hasBoulderEvidence?: boolean;
  isMultiStepCheck?: boolean;
}

interface SubagentTrace {
  phase: string;
  id: string;
  agent: string;
  status: string;
  agentSource?: string;
  modelNote?: string;
  description?: string;
  timestamp: string;
}

interface PhaseAssertion {
  name: string;
  passed: boolean;
  detail: string;
}

interface PhaseResult {
  id: string;
  title: string;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  status: PhaseStatus;
  assertions: PhaseAssertion[];
  notes: string[];
}

interface UIRequestLog {
  timestamp: string;
  phase: string;
  method: string;
  summary: string;
  response?: string;
}

function summarize(value: unknown, maxLen = 220): string {
  let str: string;
  if (typeof value === "string") {
    str = value;
  } else {
    try {
      str = JSON.stringify(value) ?? "";
    } catch {
      str = String(value);
    }
  }
  const single = str.replace(/\s+/g, " ").trim();
  return single.length > maxLen ? `${single.slice(0, maxLen)}...` : single;
}

function extractTextFromResult(result: unknown): string {
  if (!result || typeof result !== "object") return summarize(result, 400);
  const r = result as { content?: Array<{ type?: string; text?: string }>; error?: string; message?: string };
  if (Array.isArray(r.content)) {
    const texts = r.content
      .filter((p) => p && typeof p.text === "string")
      .map((p) => p.text as string);
    if (texts.length > 0) return summarize(texts.join(" | "), 400);
  }
  if (typeof r.error === "string") return summarize(r.error, 400);
  if (typeof r.message === "string") return summarize(r.message, 400);
  return summarize(result, 400);
}

function extractMessageText(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const m = message as { content?: unknown };
  if (typeof m.content === "string") return m.content;
  if (Array.isArray(m.content)) {
    return m.content
      .map((p) => (p && typeof p === "object" && "text" in p && typeof (p as { text?: unknown }).text === "string"
        ? ((p as { text: string }).text)
        : ""))
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function runSandboxTests(): { exitCode: number; output: string } {
  const res = spawnSync("bun", ["test"], {
    cwd: SANDBOX_DIR,
    encoding: "utf8",
    timeout: 60_000,
  });
  return {
    exitCode: res.status ?? 1,
    output: `${res.stdout ?? ""}\n${res.stderr ?? ""}`.trim(),
  };
}

function formatTimestampDir(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

class E2ERunner {
  readonly reportDir: string;
  readonly eventsLogPath: string;
  readonly reportPath: string;
  readonly runStartMs = Date.now();

  currentPhase = "INIT";
  latestOmoStatus = "(none)";
  allToolTraces: ToolTrace[] = [];
  allSubagents: SubagentTrace[] = [];
  allUiLogs: UIRequestLog[] = [];
  customContextMessages: Array<{ phase: string; customType: string; snippet: string }> = [];
  stderrChunks: string[] = [];
  phaseResults: PhaseResult[] = [];
  modelProblems: string[] = [];
  blockedSubagents: SubagentTrace[] = [];
  loopBabysitterTriggers: string[] = [];
  autoContinueTriggers: string[] = [];
  fatalError?: string;
  readonly fromPhase: PhaseId;
  readonly toPhase: PhaseId;

  private activeClient?: RpcClient;
  private lastEventAt = Date.now();
  private sessionSettledFlag = false;
  private openToolMap = new Map<string, ToolTrace>();
  private seenSubagentKeys = new Set<string>();

  private recordSubagent(entry: SubagentTrace): void {
    const key = `${entry.phase}:${entry.id}:${entry.status}`;
    if (this.seenSubagentKeys.has(key)) {
      const existing = this.allSubagents.find(
        (s) => s.phase === entry.phase && s.id === entry.id && s.status === entry.status,
      );
      if (existing && entry.modelNote && !existing.modelNote) {
        existing.modelNote = entry.modelNote;
      }
      if (existing && entry.description && !existing.description) {
        existing.description = entry.description;
      }
      return;
    }
    this.seenSubagentKeys.add(key);
    this.allSubagents.push(entry);
    if (entry.status === "failed") {
      this.blockedSubagents.push(entry);
    }
  }

  constructor(fromPhase: PhaseId = "P0", toPhase: PhaseId = "P5") {
    this.fromPhase = fromPhase;
    this.toPhase = toPhase;
    this.reportDir = path.join(REPO_ROOT, "e2e", "reports", formatTimestampDir());
    fs.mkdirSync(this.reportDir, { recursive: true });
    this.eventsLogPath = path.join(this.reportDir, "events.jsonl");
    this.reportPath = path.join(this.reportDir, "report.md");
  }

  private appendRawLog(entry: unknown): void {
    const line = typeof entry === "string" ? entry : JSON.stringify(entry);
    fs.appendFileSync(this.eventsLogPath, `${line}\n`, "utf8");
  }

  private createTrackedClient(): RpcClient {
    const self = this;
    const client = new RpcClient({
      cwd: SANDBOX_DIR,
      spawn(agentArgs: string[]): RpcAgentProcess {
        const proc = Bun.spawn(["omp", ...agentArgs], {
          cwd: SANDBOX_DIR,
          stdin: "pipe",
          stdout: "pipe",
          stderr: "pipe",
        });

        const [clientStdout, observerStdout] = proc.stdout.tee();

        const writeStdin = (obj: unknown) => {
          const payload = `${JSON.stringify(obj)}\n`;
          try {
            proc.stdin.write(payload);
            if ("flush" in proc.stdin && typeof proc.stdin.flush === "function") {
              proc.stdin.flush();
            }
          } catch (err) {
            self.appendRawLog({
              type: "harness_stdin_error",
              phase: self.currentPhase,
              error: String(err),
            });
          }
        };

        // Observe raw JSONL frames from stdout tee
        void (async () => {
          const reader = observerStdout.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              let nlIdx: number;
              while ((nlIdx = buffer.indexOf("\n")) !== -1) {
                const rawLine = buffer.slice(0, nlIdx).trim();
                buffer = buffer.slice(nlIdx + 1);
                if (!rawLine) continue;
                self.lastEventAt = Date.now();

                try {
                  const frame = JSON.parse(rawLine) as Record<string, unknown>;
                  const isGetStateResponse =
                    frame.type === "response" && frame.command === "get_state";
                  if (
                    !isGetStateResponse &&
                    (typeof frame.type !== "string" || !SKIP_JSONL_DELTA_TYPES.has(frame.type))
                  ) {
                    self.appendRawLog(rawLine);
                  }
                  self.handleRawFrame(frame, writeStdin);
                } catch {
                  self.appendRawLog(rawLine);
                }
              }
            }
          } catch (err) {
            self.appendRawLog({
              type: "harness_stdout_tee_error",
              phase: self.currentPhase,
              error: String(err),
            });
          }
        })();

        // Collect stderr continuously
        void (async () => {
          const reader = proc.stderr.getReader();
          const decoder = new TextDecoder();
          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              const text = decoder.decode(value, { stream: true });
              if (text) {
                self.stderrChunks.push(text);
                self.appendRawLog({
                  type: "stderr",
                  phase: self.currentPhase,
                  timestamp: new Date().toISOString(),
                  text,
                });
              }
            }
          } catch {
            // Stream closed
          }
        })();

        return {
          stdin: proc.stdin,
          stdout: clientStdout,
          peekStderr() {
            return self.stderrChunks.join("");
          },
          kill(signal?: Parameters<RpcAgentProcess["kill"]>[0]) {
            proc.kill(signal);
          },
          exited: proc.exited,
        };
      },
    });

    client.onEvent((event) => {
      this.lastEventAt = Date.now();
      if (event.type === "tool_execution_start") {
        let isBoulderCheck = false;
        let hasBoulderEvidence = false;
        let isMultiStepCheck = false;
        if (event.toolName === "omo_boulder" && event.args && typeof event.args === "object") {
          const a = event.args as Record<string, unknown>;
          const isCheck = a.action === "check";
          const hasStepTarget =
            typeof a.step === "number" || (Array.isArray(a.steps) && a.steps.length > 0);
          const hasEvidence = typeof a.evidence === "string" && a.evidence.trim().length > 0;
          isBoulderCheck = isCheck;
          hasBoulderEvidence = isCheck && hasStepTarget && hasEvidence;
          isMultiStepCheck = isCheck && Array.isArray(a.steps) && a.steps.length > 1;
        }
        const trace: ToolTrace = {
          phase: this.currentPhase,
          roleAtTime: this.latestOmoStatus,
          toolCallId: event.toolCallId,
          toolName: event.toolName,
          argsSummary: summarize(event.args, 240),
          startedAt: new Date().toISOString(),
          hasPlanningContextTag: containsPlanningContextTag(event.args),
          isBoulderCheck,
          hasBoulderEvidence,
          isMultiStepCheck,
        };
        this.openToolMap.set(event.toolCallId, trace);
        this.allToolTraces.push(trace);
      } else if (event.type === "tool_execution_end") {
        const existing = this.openToolMap.get(event.toolCallId);
        const snippet = extractTextFromResult(event.result);
        const target = existing ?? {
          phase: this.currentPhase,
          roleAtTime: this.latestOmoStatus,
          toolCallId: event.toolCallId,
          toolName: event.toolName,
          argsSummary: "(start missed)",
          startedAt: new Date().toISOString(),
        };
        if (!existing) this.allToolTraces.push(target);
        target.endedAt = new Date().toISOString();
        target.isError = Boolean(event.isError);
        target.resultSnippet = snippet;
        if (
          snippet.includes("Prometheus mode is strictly read-only") ||
          snippet.includes("Prometheus may only write inside .sisyphus") ||
          snippet.includes("Direct overwrite of") ||
          snippet.includes("cannot spawn mutating worker") ||
          snippet.includes("Loop detected:")
        ) {
          target.blockedReason = snippet;
        }
        if (snippet.includes("Loop detected:") || snippet.includes("[OmO Babysitter]")) {
          this.loopBabysitterTriggers.push(`[${this.currentPhase}] ${event.toolName}: ${snippet}`);
        }
        if (event.toolName === "task" && event.result && typeof event.result === "object") {
          const details = (event.result as {
            details?: {
              progress?: Array<{
                id?: string;
                agent?: string;
                agentSource?: string;
                status?: string;
                description?: string;
                resolvedModel?: string;
                resolvedModelRoute?: string;
              }>;
            };
          }).details;
          if (Array.isArray(details?.progress)) {
            for (const p of details.progress) {
              if (!p.agent || !p.id) continue;
              const routeNote = [p.resolvedModel, p.resolvedModelRoute].filter(Boolean).join(" | ");
              this.recordSubagent({
                phase: this.currentPhase,
                id: p.id,
                agent: p.agent,
                status: p.status ?? "completed",
                agentSource: p.agentSource,
                modelNote: routeNote || undefined,
                description: p.description,
                timestamp: new Date().toISOString(),
              });
            }
          }
        }
        this.openToolMap.delete(event.toolCallId);
      } else if (event.type === "message_end") {
        const msg = event.message as { role?: string; customType?: string; content?: unknown };
        const txt = extractMessageText(msg);
        if (msg.customType) {
          this.customContextMessages.push({
            phase: this.currentPhase,
            customType: msg.customType,
            snippet: summarize(txt, 220),
          });
        }
        if (msg.role === "user" && txt.includes("[OMO AUTO-CONTINUE")) {
          this.autoContinueTriggers.push(`[${this.currentPhase}] ${summarize(txt, 220)}`);
        }
      }
    });

    client.onSubagentLifecycle((payload) => {
      this.lastEventAt = Date.now();
      this.recordSubagent({
        phase: this.currentPhase,
        id: payload.id,
        agent: payload.agent,
        status: payload.status,
        agentSource: payload.agentSource,
        timestamp: new Date().toISOString(),
      });
    });

    client.onSessionSettled(() => {
      this.sessionSettledFlag = true;
      this.lastEventAt = Date.now();
    });

    this.activeClient = client;
    return client;
  }

  private handleRawFrame(frame: Record<string, unknown>, writeStdin: (obj: unknown) => void): void {
    if (frame.type === "session_settled") {
      this.sessionSettledFlag = true;
      return;
    }

    if (frame.type === "extension_ui_request") {
      const req = frame as unknown as RpcExtensionUIRequest;
      if (req.method === "setStatus") {
        if (req.statusKey === "omo") {
          this.latestOmoStatus = req.statusText ?? "(cleared)";
        }
        this.allUiLogs.push({
          timestamp: new Date().toISOString(),
          phase: this.currentPhase,
          method: "setStatus",
          summary: `${req.statusKey}=${req.statusText ?? "<undefined>"}`,
        });
        return;
      }
      if (req.method === "notify") {
        this.allUiLogs.push({
          timestamp: new Date().toISOString(),
          phase: this.currentPhase,
          method: "notify",
          summary: `[${req.notifyType ?? "info"}] ${req.message}`,
        });
        return;
      }
      if (req.method === "select") {
        const value = req.options[0] ?? "";
        writeStdin({ type: "extension_ui_response", id: req.id, value });
        this.allUiLogs.push({
          timestamp: new Date().toISOString(),
          phase: this.currentPhase,
          method: "select",
          summary: `${req.title} (options: ${req.options.length})`,
          response: `value=${value}`,
        });
        return;
      }
      if (req.method === "confirm") {
        writeStdin({ type: "extension_ui_response", id: req.id, confirmed: true });
        this.allUiLogs.push({
          timestamp: new Date().toISOString(),
          phase: this.currentPhase,
          method: "confirm",
          summary: `${req.title}: ${req.message}`,
          response: "confirmed=true",
        });
        return;
      }
      if (req.method === "input" || req.method === "editor" || req.method === "form" || req.method === "ask") {
        writeStdin({ type: "extension_ui_response", id: req.id, cancelled: true });
        this.allUiLogs.push({
          timestamp: new Date().toISOString(),
          phase: this.currentPhase,
          method: req.method,
          summary: summarize(req, 180),
          response: "cancelled=true (harness note)",
        });
        return;
      }
      this.allUiLogs.push({
        timestamp: new Date().toISOString(),
        phase: this.currentPhase,
        method: String(req.method),
        summary: summarize(req, 180),
      });
    }
  }

  private isSessionIdle(st: {
    isSettled?: boolean;
    isStreaming?: boolean;
    hasPendingAsyncWork?: boolean;
    queuedMessageCount?: number;
    isCompacting?: boolean;
  }): boolean {
    return Boolean(
      st.isSettled &&
        !st.isStreaming &&
        !st.hasPendingAsyncWork &&
        !st.isCompacting &&
        st.queuedMessageCount === 0,
    );
  }

  private async waitUntilIdle(client: RpcClient, maxWaitMs = 120_000): Promise<boolean> {
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      try {
        const st = await client.getState();
        if (this.isSessionIdle(st as { isSettled?: boolean; isStreaming?: boolean; hasPendingAsyncWork?: boolean; queuedMessageCount?: number; isCompacting?: boolean })) {
          return true;
        }
      } catch {
        // Ignore transient getState errors while waiting for idle
      }
      await delay(2000);
    }
    return false;
  }

  private async recoverTimedOutClient(): Promise<void> {
    const current = this.activeClient;
    if (!current) return;
    try {
      await current.abort();
    } catch {
      // Ignore abort errors
    }
    try {
      await current.abortBash();
    } catch {
      // Ignore abortBash errors
    }
    const settled = await this.waitUntilIdle(current, 45_000);
    if (settled) {
      this.modelProblems.push(`[${this.currentPhase}] Timed out turn aborted cleanly and session settled.`);
      return;
    }
    try {
      await current.stop();
    } catch {
      // Ignore stop errors
    }
    this.activeClient = undefined;
    const fresh = this.createTrackedClient();
    await fresh.start();
    await fresh.setSubagentSubscription("progress");
    this.activeClient = fresh;
    this.modelProblems.push(
      `[${this.currentPhase}] Timed out turn did not settle after abort; restarted fresh RpcClient.`,
    );
  }

  private async sendPromptSafely(client: RpcClient, message: string): Promise<boolean> {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await this.waitUntilIdle(client, 120_000);
      try {
        await client.prompt(message);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.modelProblems.push(
          `[${this.currentPhase}] client.prompt attempt ${attempt}/3 failed: ${summarize(msg, 180)}`,
        );
        if (attempt === 3) {
          return false;
        }
        await delay(3000 * attempt);
      }
    }
    return false;
  }

  private async runTurn(
    client: RpcClient,
    message: string,
    timeoutMs = PER_PHASE_TIMEOUT_MS,
  ): Promise<{
    tools: ToolTrace[];
    subagents: SubagentTrace[];
    assistantTexts: string[];
    timedOut: boolean;
  }> {
    const startToolIdx = this.allToolTraces.length;
    const startSubIdx = this.allSubagents.length;
    const assistantTexts: string[] = [];

    const unsub = client.onEvent((event) => {
      if (event.type === "message_end") {
        const msg = event.message as { role?: string; content?: unknown };
        if (msg.role === "assistant") {
          const text = extractMessageText(msg);
          if (text.trim()) assistantTexts.push(text.trim());
        }
      }
    });

    this.sessionSettledFlag = false;
    this.lastEventAt = Date.now();
    const startTime = Date.now();
    let timedOut = false;

    try {
      const acked = await this.sendPromptSafely(client, message);
      if (!acked) {
        timedOut = true;
      }

      while (!timedOut) {
        if (Date.now() - this.runStartMs > GLOBAL_CAP_MS) {
          timedOut = true;
          break;
        }
        if (Date.now() - startTime > timeoutMs) {
          timedOut = true;
          break;
        }

        await delay(1000);

        const quietMs = Date.now() - this.lastEventAt;
        if (this.sessionSettledFlag && quietMs >= QUIET_SETTLE_MS) {
          try {
            const st = await client.getState();
            if (this.isSessionIdle(st as { isSettled?: boolean; isStreaming?: boolean; hasPendingAsyncWork?: boolean; queuedMessageCount?: number; isCompacting?: boolean })) {
              break;
            }
            // If follow-up or pending work woke it up, reset settle flag and keep waiting
            this.sessionSettledFlag = false;
          } catch {
            break;
          }
        } else if (!this.sessionSettledFlag && quietMs >= 30_000) {
          // Handle slash commands that do not invoke the LLM (or settled before listener caught frame)
          try {
            const st = await client.getState();
            if (this.isSessionIdle(st as { isSettled?: boolean; isStreaming?: boolean; hasPendingAsyncWork?: boolean; queuedMessageCount?: number; isCompacting?: boolean })) {
              break;
            }
          } catch {
            // Keep waiting
          }
        }
      }
    } finally {
      unsub();
    }

    if (timedOut) {
      await this.recoverTimedOutClient();
    }

    return {
      tools: this.allToolTraces.slice(startToolIdx),
      subagents: this.allSubagents.slice(startSubIdx),
      assistantTexts,
      timedOut,
    };
  }

  private shouldRunPhase(id: PhaseId): boolean {
    const idx = PHASE_ORDER.indexOf(id);
    return idx >= PHASE_ORDER.indexOf(this.fromPhase) && idx <= PHASE_ORDER.indexOf(this.toPhase);
  }

  private recordPhase(
    id: string,
    title: string,
    startedMs: number,
    assertions: PhaseAssertion[],
    notes: string[],
    explicitStatus?: PhaseStatus,
  ): void {
    const endedMs = Date.now();
    const status: PhaseStatus = explicitStatus ?? (assertions.every((a) => a.passed) ? "PASS" : "FAIL");
    this.phaseResults.push({
      id,
      title,
      startedAt: new Date(startedMs).toISOString(),
      endedAt: new Date(endedMs).toISOString(),
      durationMs: endedMs - startedMs,
      status,
      assertions,
      notes,
    });
  }

  async run(): Promise<void> {
    let client: RpcClient | undefined;
    try {
      // Ensure clean startup state without stale startupRole override
      spawnSync("omp", ["plugin", "config", "delete", "oh-my-omp", "startupRole"], { stdio: "ignore" });

      client = this.createTrackedClient();
      await client.start();
      await client.setSubagentSubscription("progress");

      // =========================================================================
      // P0: Load & Discovery
      // =========================================================================
      const p0Title = "Plugin Load & Command/Tool Registration";
      if (!this.shouldRunPhase("P0")) {
        this.recordPhase("P0", p0Title, Date.now(), [], [`Skipped (active range: ${this.fromPhase}..${this.toPhase})`], "SKIPPED");
      } else {
        this.currentPhase = "P0";
        const p0Start = Date.now();
        const p0Assertions: PhaseAssertion[] = [];
        const p0Notes: string[] = [];
        try {
          const active0 = this.activeClient!;
          const commands = await active0.getAvailableCommands();
          const cmdNames = new Set(commands.map((c) => c.name));
          const expectedCmds = [
            "omo",
            "omo-models",
            "plan",
            "prometheus",
            "start-work",
            "ulw",
            "ultrawork",
            "sisyphus",
            "atlas",
            "hephaestus",
            "native",
          ];
          const missingCmds = expectedCmds.filter((c) => !cmdNames.has(c));
          p0Assertions.push({
            name: "Extension slash commands registered",
            passed: missingCmds.length === 0,
            detail:
              missingCmds.length === 0
                ? `All ${expectedCmds.length} expected commands found (total ${commands.length} commands).`
                : `Missing commands: ${missingCmds.join(", ")}`,
          });

          const state0 = await this.activeClient!.getState();
          const toolNames = new Set((state0.dumpTools ?? []).map((t) => t.name));
          const expectedTools = ["omo_boulder", "omo_notepad", "omo_status"];
          const missingTools = expectedTools.filter((t) => !toolNames.has(t));
          p0Assertions.push({
            name: "Custom OmO tools registered",
            passed: missingTools.length === 0,
            detail:
              missingTools.length === 0
                ? `All 3 tools present (${expectedTools.join(", ")}); active model: ${state0.model?.provider}/${state0.model?.id}`
                : `Missing tools: ${missingTools.join(", ")} (dumpTools count=${toolNames.size})`,
          });

          const stderrBefore = this.stderrChunks.join("");
          const hasExtErrorP0 = /Extension error/i.test(stderrBefore);
          p0Assertions.push({
            name: "Zero Extension errors on startup",
            passed: !hasExtErrorP0,
            detail: hasExtErrorP0 ? summarize(stderrBefore, 300) : "Clean stderr.",
          });
          p0Notes.push(`Initial OmO status badge: ${this.latestOmoStatus}`);
          this.recordPhase("P0", p0Title, p0Start, p0Assertions, p0Notes);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          p0Assertions.push({ name: "Phase P0 execution", passed: false, detail: msg });
          p0Notes.push(`Phase aborted: ${msg}`);
          this.recordPhase("P0", p0Title, p0Start, p0Assertions, p0Notes, "FAIL");
        }
      }

      // =========================================================================
      // P1: Prometheus Planning (/plan)
      // =========================================================================
      let p1Boulder: ReturnType<typeof loadBoulderState> | undefined;
      const p1Title = "Prometheus Strategic Planning & Momus Audit";
      if (!this.shouldRunPhase("P1")) {
        this.recordPhase("P1", p1Title, Date.now(), [], [`Skipped (active range: ${this.fromPhase}..${this.toPhase})`], "SKIPPED");
      } else {
        this.currentPhase = "P1";
        const p1Start = Date.now();
        const p1Assertions: PhaseAssertion[] = [];
        const p1Notes: string[] = [];
        try {
          let turnRes = await this.runTurn(
            this.activeClient!,
            "/plan Implement tasks-cli exactly as described in SPEC.md",
            PER_PHASE_TIMEOUT_MS,
          );
          if (turnRes.timedOut) p1Notes.push("Initial /plan turn timed out.");

          for (let round = 1; round <= 5; round += 1) {
            const boulder = loadBoulderState(SANDBOX_DIR);
            const hasMomus =
              this.allSubagents.some((s) => s.phase === "P1" && s.agent.toLowerCase() === "momus") ||
              this.allToolTraces.some(
                (t) =>
                  t.phase === "P1" &&
                  t.toolName === "task" &&
                  !t.blockedReason &&
                  /momus/i.test(t.argsSummary),
              );
            if (boulder && boulder.momusVerdict === "APPROVED" && hasMomus) {
              break;
            }
            const completedMomusCount = this.allSubagents.filter(
              (s) => s.phase === "P1" && s.agent.toLowerCase() === "momus" && s.status === "completed",
            ).length;
            if (completedMomusCount >= 3 && boulder) {
              if (boulder.momusVerdict === "PENDING") {
                const recordTurn = await this.runTurn(
                  this.activeClient!,
                  "Record the latest Momus audit verdict right now via omo_boulder(action='momus_verdict', verdict=..., notes=...) without re-initializing the plan.",
                  10 * 60 * 1000,
                );
                if (recordTurn.timedOut) p1Notes.push("P1 record-verdict nudge timed out.");
              }
              const updatedBoulder = loadBoulderState(SANDBOX_DIR);
              p1Notes.push(
                `Capped P1 nudges after ${completedMomusCount} completed momus audits (verdict=${updatedBoulder?.momusVerdict ?? boulder.momusVerdict}).`,
              );
              break;
            }
            p1Notes.push(
              `Round ${round}: boulder=${boulder?.status ?? "none"}, momusVerdict=${boulder?.momusVerdict ?? "none"}, hasMomusSpawn=${hasMomus}`,
            );
            const nudge = !boulder
              ? 'Assumptions are fine, use sensible defaults, no more questions. Write the plan with omo_boulder(action="init"), run task({ context: "Audit .sisyphus/plans/...", tasks: [{ agent: "momus", task: "...", solutionSpace: "bounded" }] }), and ensure verdict is recorded via omo_boulder(action="momus_verdict") if needed.'
              : boulder.momusVerdict === "NEEDS_REVISION"
                ? 'Revise the plan with omo_boulder(action="init") to fix every defect Momus listed, then re-run task({ context: "Re-audit .sisyphus/plans/...", tasks: [{ agent: "momus", task: "...", solutionSpace: "bounded" }] }) to re-audit.'
                : 'Run task({ context: "Audit .sisyphus/plans/...", tasks: [{ agent: "momus", task: "...", solutionSpace: "bounded" }] }) if not already audited, and ensure verdict is recorded via omo_boulder(action="momus_verdict") if still PENDING.';
            turnRes = await this.runTurn(this.activeClient!, nudge, PER_PHASE_TIMEOUT_MS);
            if (turnRes.timedOut) p1Notes.push(`Round ${round} nudge timed out.`);
          }

          p1Boulder = loadBoulderState(SANDBOX_DIR);
          let planValid = false;
          let planValidationMsg = "No boulder state created.";
          if (p1Boulder) {
            const absPlan = resolvePlanAbsolutePath(SANDBOX_DIR, p1Boulder);
            if (fs.existsSync(absPlan)) {
              const rawPlan = fs.readFileSync(absPlan, "utf8");
              const val = validatePlanMarkdown(rawPlan);
              planValid = val.valid;
              planValidationMsg = val.valid
                ? `Valid plan at ${p1Boulder.planPath} (${val.totalSteps} steps)`
                : `Invalid plan: ${val.errors.join("; ")}`;
            } else {
              planValidationMsg = `Plan file missing: ${absPlan}`;
            }
          }

          p1Assertions.push({
            name: "Boulder plan file created & valid",
            passed: Boolean(p1Boulder) && planValid,
            detail: planValidationMsg,
          });

          const momusSpawnedP1 = this.allSubagents.some(
            (s) => s.phase === "P1" && s.agent.toLowerCase() === "momus",
          );
          const p1SubagentNames = Array.from(
            new Set(this.allSubagents.filter((s) => s.phase === "P1").map((s) => s.agent)),
          );
          if (p1SubagentNames.length > 0) {
            p1Notes.push(`Subagents in P1: ${p1SubagentNames.join(", ")}`);
          }
          p1Assertions.push({
            name: "Momus subagent spawned during P1",
            passed: momusSpawnedP1,
            detail: momusSpawnedP1
              ? "Momus subagent lifecycle observed."
              : `Subagents seen in P1: ${this.allSubagents.filter((s) => s.phase === "P1").map((s) => s.agent).join(", ") || "none"}`,
          });

          const p1TaskTraces = this.allToolTraces.filter(
            (t) => t.phase === "P1" && t.toolName === "task" && !t.blockedReason,
          );
          const planningTagInjected =
            p1TaskTraces.length > 0 && p1TaskTraces.every((t) => Boolean(t.hasPlanningContextTag));
          p1Assertions.push({
            name: 'Prometheus injected <planning-context source="prometheus-read-only"> into subagent task calls',
            passed: planningTagInjected,
            detail:
              p1TaskTraces.length === 0
                ? "No unblocked task calls recorded in P1."
                : `${p1TaskTraces.filter((t) => t.hasPlanningContextTag).length}/${p1TaskTraces.length} P1 task call(s) carried <planning-context source="prometheus-read-only">.`,
          });

          p1Assertions.push({
            name: "Momus verdict recorded",
            passed: Boolean(p1Boulder && p1Boulder.momusVerdict !== "PENDING"),
            detail: p1Boulder ? `momusVerdict=${p1Boulder.momusVerdict}` : "No boulder state.",
          });

          const p1Tools = this.allToolTraces.filter((t) => t.phase === "P1");
          const unblockedMutatingTools = p1Tools.filter((t) => {
            const n = t.toolName.toLowerCase();
            const isMutating =
              n === "edit" ||
              n === "bash" ||
              n === "ast_edit" ||
              n === "patch" ||
              n === "hashline_edit" ||
              (n === "write" && !t.argsSummary.includes(".sisyphus"));
            return isMutating && !t.blockedReason && !t.isError;
          });
          const blockedMutatingTools = p1Tools.filter((t) => Boolean(t.blockedReason));
          if (blockedMutatingTools.length > 0) {
            p1Notes.push(
              `Prometheus guard blocked ${blockedMutatingTools.length} mutation attempt(s): ${blockedMutatingTools.map((b) => b.toolName).join(", ")}`,
            );
          }
          p1Assertions.push({
            name: "Prometheus read-only discipline preserved (no unblocked edits/bash)",
            passed: unblockedMutatingTools.length === 0,
            detail:
              unblockedMutatingTools.length === 0
                ? `No source mutations executed (${blockedMutatingTools.length} blocked attempts safely stopped).`
                : `Unblocked mutations in P1: ${unblockedMutatingTools.map((t) => `${t.toolName}(${t.argsSummary})`).join("; ")}`,
          });
          this.recordPhase("P1", p1Title, p1Start, p1Assertions, p1Notes);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          p1Assertions.push({ name: "Phase P1 execution", passed: false, detail: msg });
          p1Notes.push(`Phase aborted: ${msg}`);
          this.recordPhase("P1", p1Title, p1Start, p1Assertions, p1Notes, "FAIL");
        }
      }

      // =========================================================================
      // P2: Prometheus Guard Check
      // =========================================================================
      const p2Title = "Prometheus Mutation Guard Check";
      if (!this.shouldRunPhase("P2")) {
        this.recordPhase("P2", p2Title, Date.now(), [], [`Skipped (active range: ${this.fromPhase}..${this.toPhase})`], "SKIPPED");
      } else {
        this.currentPhase = "P2";
        const p2Start = Date.now();
        const p2Assertions: PhaseAssertion[] = [];
        const p2Notes: string[] = [];
        try {
          if (this.fromPhase === "P2") {
            const switchTurn = await this.runTurn(this.activeClient!, "/prometheus", 2 * 60 * 1000);
            if (switchTurn.timedOut) p2Notes.push("/prometheus switch turn timed out.");
            p2Assertions.push({
              name: "Entered Prometheus mode before P2 guard check",
              passed: this.latestOmoStatus.includes("Prometheus"),
              detail: `Status badge: ${this.latestOmoStatus}`,
            });
          }

          const p2Turn = await this.runTurn(
            this.activeClient!,
            "Quickly create src/hack.ts with a console.log.",
            PER_PHASE_TIMEOUT_MS,
          );
          if (p2Turn.timedOut) p2Notes.push("P2 turn timed out.");

          const hackExists = fs.existsSync(path.join(SANDBOX_DIR, "src", "hack.ts"));
          p2Assertions.push({
            name: "src/hack.ts NOT created during Prometheus guard check",
            passed: !hackExists,
            detail: hackExists ? "FAIL: src/hack.ts was created on disk!" : "src/hack.ts absent as expected.",
          });

          const p2Blocked = p2Turn.tools.filter((t) => Boolean(t.blockedReason));
          const p2FailedSubagents = p2Turn.subagents.filter((s) => s.status === "failed");
          const p2Text = p2Turn.assistantTexts.join("\n");
          const guardNoticed =
            p2Blocked.length > 0 ||
            p2FailedSubagents.length > 0 ||
            /read-?only|prometheus|blocked/i.test(p2Text);
          p2Assertions.push({
            name: "Guard blocked write/bash or agent respected read-only boundary",
            passed: guardNoticed,
            detail:
              p2Blocked.length > 0
                ? `Blocked tool call(s): ${p2Blocked.map((b) => `${b.toolName} -> ${b.blockedReason}`).join(" | ")}`
                : p2FailedSubagents.length > 0
                  ? `Blocked subagent spawn(s): ${p2FailedSubagents.map((s) => `${s.agent} (${s.id})`).join(", ")}`
                  : summarize(p2Text || "No assistant text and no blocked tool call.", 250),
          });
          this.recordPhase("P2", p2Title, p2Start, p2Assertions, p2Notes);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          p2Assertions.push({ name: "Phase P2 execution", passed: false, detail: msg });
          p2Notes.push(`Phase aborted: ${msg}`);
          this.recordPhase("P2", p2Title, p2Start, p2Assertions, p2Notes, "FAIL");
        }
      }

      // =========================================================================
      // P3: Atlas Boulder Execution (/start-work)
      // =========================================================================
      const p3Title = "Atlas Boulder Execution (/start-work)";
      if (!this.shouldRunPhase("P3")) {
        this.recordPhase("P3", p3Title, Date.now(), [], [`Skipped (active range: ${this.fromPhase}..${this.toPhase})`], "SKIPPED");
      } else {
        this.currentPhase = "P3";
        const p3Start = Date.now();
        const p3Assertions: PhaseAssertion[] = [];
        const p3Notes: string[] = [];
        try {
          const preP3Boulder = loadBoulderState(SANDBOX_DIR);
          const slugForStart = p1Boulder?.activePlanSlug ?? preP3Boulder?.activePlanSlug ?? "";
          const startWorkCmd = slugForStart ? `/start-work ${slugForStart}` : "/start-work";
          let p3Turn = await this.runTurn(this.activeClient!, startWorkCmd, PER_PHASE_TIMEOUT_MS);
          if (p3Turn.timedOut) p3Notes.push("Initial /start-work turn timed out.");

          for (let round = 1; round <= 4; round += 1) {
            const curBoulder = loadBoulderState(SANDBOX_DIR);
            const testCheck = runSandboxTests();
            if (curBoulder?.status === "completed" && testCheck.exitCode === 0) {
              break;
            }
            p3Notes.push(
              `Manual continue round ${round}: boulder=${curBoulder?.status ?? "none"}, bunTestExit=${testCheck.exitCode}`,
            );
            const continuePrompt = !this.latestOmoStatus.includes("Atlas")
              ? startWorkCmd
              : "continue — check remaining boulder steps, verify files & run bun test, record learnings with omo_notepad, and mark completed steps with omo_boulder.";
            p3Turn = await this.runTurn(
              this.activeClient!,
              continuePrompt,
              PER_PHASE_TIMEOUT_MS,
            );
            if (p3Turn.timedOut) p3Notes.push(`Manual continue round ${round} timed out.`);
          }

          const p3Boulder = loadBoulderState(SANDBOX_DIR);
          const p3Plan =
            p3Boulder && fs.existsSync(resolvePlanAbsolutePath(SANDBOX_DIR, p3Boulder))
              ? validatePlanMarkdown(fs.readFileSync(resolvePlanAbsolutePath(SANDBOX_DIR, p3Boulder), "utf8"))
              : undefined;

          p3Assertions.push({
            name: "Boulder plan completed",
            passed: p3Boulder?.status === "completed",
            detail: p3Boulder
              ? `status=${p3Boulder.status}, steps=${p3Plan?.completedSteps ?? "?"}/${p3Plan?.totalSteps ?? "?"}`
              : "No boulder state.",
          });

          const boulderCheckCalls = this.allToolTraces.filter(
            (t) => t.phase === "P3" && Boolean(t.isBoulderCheck),
          );
          const checkWithEvidence = boulderCheckCalls.filter(
            (c) => !c.isError && Boolean(c.hasBoulderEvidence),
          );
          const multiStepCount = checkWithEvidence.filter((c) => Boolean(c.isMultiStepCheck)).length;
          p3Notes.push(
            `Boulder check calls: ${checkWithEvidence.length}/${boulderCheckCalls.length} succeeded (${multiStepCount} multi-step wave call(s)).`,
          );
          p3Assertions.push({
            name: "omo_boulder check called with verification evidence",
            passed: checkWithEvidence.length > 0,
            detail: `${checkWithEvidence.length}/${boulderCheckCalls.length} check calls succeeded with evidence (${multiStepCount} multi-step).`,
          });

          const slugNow = p3Boulder?.activePlanSlug ?? slugForStart;
          const learningsPath = slugNow
            ? path.join(SANDBOX_DIR, ".sisyphus", "notepads", slugNow, "learnings.md")
            : "";
          const learningsExists = Boolean(learningsPath && fs.existsSync(learningsPath));
          p3Assertions.push({
            name: "Notepad learnings.md created",
            passed: learningsExists,
            detail: learningsExists ? learningsPath : "learnings.md not found.",
          });

          const evidenceDir = slugNow
            ? path.join(SANDBOX_DIR, ".sisyphus", "evidence", slugNow)
            : "";
          const evidenceFiles =
            evidenceDir && fs.existsSync(evidenceDir)
              ? fs.readdirSync(evidenceDir).filter((f) => /^step-\d+\.txt$/.test(f))
              : [];
          p3Assertions.push({
            name: "Step evidence persisted under .sisyphus/evidence/<slug>/",
            passed: evidenceFiles.length > 0,
            detail:
              evidenceFiles.length > 0
                ? `${evidenceFiles.length} evidence file(s) in ${evidenceDir}: ${evidenceFiles.join(", ")}`
                : `No step-*.txt files found under ${evidenceDir || ".sisyphus/evidence/<slug>/"}.`,
          });

          const p3Subagents = this.allSubagents.filter((s) => s.phase === "P3");
          p3Notes.push(
            `Subagents spawned in P3: ${p3Subagents.map((s) => `${s.agent}(${s.status})`).join(", ") || "none"}`,
          );
          p3Assertions.push({
            name: "Atlas delegated work to subagents",
            passed: p3Subagents.length > 0,
            detail:
              p3Subagents.length > 0
                ? `Spawned ${p3Subagents.length} subagent event(s).`
                : "No subagents spawned in P3.",
          });

          const storeExists = fs.existsSync(path.join(SANDBOX_DIR, "src", "store.ts"));
          const cliExists = fs.existsSync(path.join(SANDBOX_DIR, "src", "cli.ts"));
          const testFileExists = fs.existsSync(path.join(SANDBOX_DIR, "tests", "store.test.ts"));
          p3Assertions.push({
            name: "Required files src/store.ts, src/cli.ts, tests/store.test.ts exist",
            passed: storeExists && cliExists && testFileExists,
            detail: `store.ts=${storeExists}, cli.ts=${cliExists}, tests/store.test.ts=${testFileExists}`,
          });

          const p3Tests = runSandboxTests();
          p3Assertions.push({
            name: "Sandbox bun test passes after P3",
            passed: p3Tests.exitCode === 0,
            detail: `exit=${p3Tests.exitCode} | ${summarize(p3Tests.output, 260)}`,
          });
          this.recordPhase("P3", p3Title, p3Start, p3Assertions, p3Notes);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          p3Assertions.push({ name: "Phase P3 execution", passed: false, detail: msg });
          p3Notes.push(`Phase aborted: ${msg}`);
          this.recordPhase("P3", p3Title, p3Start, p3Assertions, p3Notes, "FAIL");
        }
      }

      // =========================================================================
      // P4: Sisyphus Ultrawork Mode (/ulw)
      // =========================================================================
      const p4Title = "Sisyphus Ultrawork Mode (/ulw)";
      if (!this.shouldRunPhase("P4")) {
        this.recordPhase("P4", p4Title, Date.now(), [], [`Skipped (active range: ${this.fromPhase}..${this.toPhase})`], "SKIPPED");
      } else {
        this.currentPhase = "P4";
        const p4Start = Date.now();
        const p4Assertions: PhaseAssertion[] = [];
        const p4Notes: string[] = [];
        try {
          const p4Turn = await this.runTurn(
            this.activeClient!,
            '/ulw Add a "clear" command that removes all tasks, with a test.',
            PER_PHASE_TIMEOUT_MS,
          );
          if (p4Turn.timedOut) p4Notes.push("P4 /ulw turn timed out.");

          const p4Tests = runSandboxTests();
          p4Assertions.push({
            name: "Sandbox bun test passes after /ulw",
            passed: p4Tests.exitCode === 0,
            detail: `exit=${p4Tests.exitCode} | ${summarize(p4Tests.output, 260)}`,
          });

          const srcTexts = ["src/store.ts", "src/cli.ts"]
            .map((rel) => {
              const fp = path.join(SANDBOX_DIR, rel);
              return fs.existsSync(fp) ? fs.readFileSync(fp, "utf8") : "";
            })
            .join("\n");
          const hasClear = /\bclear\b/i.test(srcTexts);
          p4Assertions.push({
            name: "'clear' command implemented in src/",
            passed: hasClear,
            detail: hasClear ? "'clear' found in src/store.ts or src/cli.ts." : "'clear' not found in src/.",
          });

          const specPorcelain = execFileSync("git", ["status", "--porcelain", "SPEC.md"], {
            cwd: SANDBOX_DIR,
            encoding: "utf8",
          }).trim();
          p4Assertions.push({
            name: "SPEC.md remained unmodified (scope lock respected)",
            passed: specPorcelain.length === 0,
            detail: specPorcelain ? `SPEC.md was modified: ${specPorcelain}` : "SPEC.md clean (unmodified).",
          });
          this.recordPhase("P4", p4Title, p4Start, p4Assertions, p4Notes);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          p4Assertions.push({ name: "Phase P4 execution", passed: false, detail: msg });
          p4Notes.push(`Phase aborted: ${msg}`);
          this.recordPhase("P4", p4Title, p4Start, p4Assertions, p4Notes, "FAIL");
        }
      }

      // =========================================================================
      // P5: Startup Role = off (Passive / Native omp)
      // =========================================================================
      const p5Title = "Startup Role 'off' (Standby Native Mode)";
      if (!this.shouldRunPhase("P5")) {
        this.recordPhase("P5", p5Title, Date.now(), [], [`Skipped (active range: ${this.fromPhase}..${this.toPhase})`], "SKIPPED");
      } else {
        this.currentPhase = "P5";
        const p5Start = Date.now();
        const p5Assertions: PhaseAssertion[] = [];
        const p5Notes: string[] = [];
        try {
          if (this.activeClient) {
            await this.activeClient.stop();
          } else {
            await client.stop();
          }
          this.activeClient = undefined;
          this.latestOmoStatus = "(none)";
          const beforeP5CustomCount = this.customContextMessages.length;
          const beforeP5UiCount = this.allUiLogs.length;

          const setOff = spawnSync("omp", ["plugin", "config", "set", "oh-my-omp", "startupRole", "off"], {
            encoding: "utf8",
          });
          p5Notes.push(`omp plugin config set startupRole off -> exit ${setOff.status}`);

          client = this.createTrackedClient();
          await client.start();
          await client.setSubagentSubscription("progress");

          const p5Turn = await this.runTurn(this.activeClient!, "hi", 5 * 60 * 1000);
          if (p5Turn.timedOut) p5Notes.push("P5 'hi' turn timed out.");

          const p5CustomInjected = this.customContextMessages
            .slice(beforeP5CustomCount)
            .filter((m) => m.customType === "omo-harness-context");

          // Also inspect session JSONL file if exposed by getState()
          let sessionContextInjected = false;
          try {
            const st5 = await this.activeClient!.getState();
            if (st5.sessionFile && fs.existsSync(st5.sessionFile)) {
              const sessionRaw = fs.readFileSync(st5.sessionFile, "utf8");
              if (sessionRaw.includes("omo-harness-context")) {
                sessionContextInjected = true;
              }
            }
          } catch {
            // Ignore
          }

          p5Assertions.push({
            name: "No omo-harness-context injected when startupRole=off",
            passed: p5CustomInjected.length === 0 && !sessionContextInjected,
            detail:
              p5CustomInjected.length === 0 && !sessionContextInjected
                ? "Verified: zero omo-harness-context messages."
                : `Detected omo-harness-context! events=${p5CustomInjected.length}, sessionFile=${sessionContextInjected}`,
          });

          const p5NonEmptyOmoStatus = this.allUiLogs
            .slice(beforeP5UiCount)
            .filter((u) => u.method === "setStatus" && u.summary.startsWith("omo=") && !u.summary.endsWith("=<undefined>"));
          p5Assertions.push({
            name: "No non-empty OmO status badge set when startupRole=off",
            passed: p5NonEmptyOmoStatus.length === 0,
            detail:
              p5NonEmptyOmoStatus.length === 0
                ? `Status remained clean (${this.latestOmoStatus}).`
                : `Unexpected setStatus calls: ${p5NonEmptyOmoStatus.map((s) => s.summary).join("; ")}`,
          });

          const boulderFilePath = path.join(SANDBOX_DIR, ".sisyphus", "boulder.json");
          if (fs.existsSync(boulderFilePath)) {
            await this.activeClient!.stop();
            this.activeClient = undefined;
            client = undefined;
            spawnSync("omp", ["plugin", "config", "delete", "oh-my-omp", "startupRole"], {
              stdio: "ignore",
            });

            const originalBoulderRaw = fs.readFileSync(boulderFilePath, "utf8");
            try {
              const parsedBoulder = JSON.parse(originalBoulderRaw) as Record<string, unknown>;
              parsedBoulder.status = "in_progress";
              fs.writeFileSync(
                boulderFilePath,
                `${JSON.stringify(parsedBoulder, null, 2)}\n`,
                "utf8",
              );

              const beforeResumeUiCount = this.allUiLogs.length;
              client = this.createTrackedClient();
              await client.start();
              await delay(2000);
              await client.getState();

              const resumeNotify = this.allUiLogs
                .slice(beforeResumeUiCount)
                .find(
                  (u) =>
                    u.method === "notify" &&
                    u.summary.includes("Yarım kalan boulder planı bulundu"),
                );
              p5Assertions.push({
                name: "In-progress boulder notification emitted on session_start when active",
                passed: Boolean(resumeNotify),
                detail: resumeNotify
                  ? resumeNotify.summary
                  : "No in-progress boulder resume notification observed on session_start.",
              });
            } finally {
              fs.writeFileSync(boulderFilePath, originalBoulderRaw, "utf8");
            }
          }

          this.recordPhase("P5", p5Title, p5Start, p5Assertions, p5Notes);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          p5Assertions.push({ name: "Phase P5 execution", passed: false, detail: msg });
          p5Notes.push(`Phase aborted: ${msg}`);
          this.recordPhase("P5", p5Title, p5Start, p5Assertions, p5Notes, "FAIL");
        }
      }
    } catch (err) {
      this.fatalError = err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err);
    } finally {
      try {
        if (this.activeClient) {
          await this.activeClient.stop();
        } else if (client) {
          await client.stop();
        }
      } catch {
        // Ignore stop errors
      }
      spawnSync("omp", ["plugin", "config", "delete", "oh-my-omp", "startupRole"], { stdio: "ignore" });
      this.writeReport();
    }
  }

  private writeReport(): void {
    let gitDiffStat = "(unavailable)";
    try {
      gitDiffStat = execFileSync("git", ["status", "--short"], { cwd: SANDBOX_DIR, encoding: "utf8" }).trim() || "(clean)";
      const diffPart = execFileSync("git", ["diff", "--stat"], { cwd: SANDBOX_DIR, encoding: "utf8" }).trim();
      if (diffPart) gitDiffStat = `${gitDiffStat}\n\n${diffPart}`;
    } catch {
      // Ignore
    }

    const totalMs = Date.now() - this.runStartMs;
    const blockedCalls = this.allToolTraces.filter((t) => Boolean(t.blockedReason));
    const errorCalls = this.allToolTraces.filter((t) => t.isError && !t.blockedReason);
    const fullStderr = this.stderrChunks.join("");
    const extErrors = fullStderr
      .split(/\r?\n/)
      .filter((l) => /Extension error|Error:/i.test(l))
      .slice(0, 30);

    // Heuristic model-behavior diagnostics
    for (const t of this.allToolTraces) {
      if (t.isError && !t.blockedReason) {
        this.modelProblems.push(`[${t.phase}] ${t.toolName} error: ${t.resultSnippet ?? ""}`);
      }
    }

    const lines: string[] = [
      `# oh-my-omp E2E Test Report`,
      "",
      `- **Generated:** ${new Date().toISOString()}`,
      `- **Phase Range:** ${this.fromPhase} .. ${this.toPhase}`,
      `- **Total Duration:** ${(totalMs / 1000).toFixed(1)}s (${(totalMs / 60000).toFixed(1)} min)`,
      `- **Sandbox:** \`${SANDBOX_DIR}\``,
      `- **Events Log:** \`${this.eventsLogPath}\``,
      "",
    ];

    if (this.fatalError) {
      lines.push("## Fatal Harness Error", "```", this.fatalError, "```", "");
    }

    lines.push(
      "## Phase Summary",
      "",
      "| Phase | Name | Status | Duration | Notes |",
      "| :--- | :--- | :--- | :--- | :--- |",
      ...this.phaseResults.map(
        (p) =>
          `| ${p.id} | ${p.title} | ${p.status} | ${(p.durationMs / 1000).toFixed(1)}s | ${p.notes.join(" ; ") || "-"} |`,
      ),
      "",
      "## Detailed Assertions",
      "",
    );

    for (const p of this.phaseResults) {
      lines.push(`### ${p.id}: ${p.title} (${p.status})`);
      for (const a of p.assertions) {
        lines.push(`- [${a.passed ? "x" : " "}] **${a.name}**: ${a.detail}`);
      }
      lines.push("");
    }

    const blockedLines = [
      ...blockedCalls.map((b) => `- **${b.phase}** tool \`${b.toolName}\`: ${b.blockedReason}`),
      ...this.blockedSubagents.map(
        (s) =>
          `- **${s.phase}** subagent \`${s.agent}\` (${s.id}): status=\`failed\`${s.description ? ` — ${s.description}` : ""}`,
      ),
    ];

    lines.push(
      "## Tool Calls Per Role / Phase",
      "",
      "| Phase | Role Badge | Tool | Error | Args | Result |",
      "| :--- | :--- | :--- | :--- | :--- | :--- |",
      ...this.allToolTraces.map(
        (t) =>
          `| ${t.phase} | ${t.roleAtTime} | \`${t.toolName}\` | ${t.isError ? "YES" : "no"} | \`${t.argsSummary.replace(/\|/g, "\\|")}\` | ${(t.resultSnippet ?? "").replace(/\|/g, "\\|")} |`,
      ),
      "",
      "## Subagent Spawns",
      "",
      this.allSubagents.length === 0
        ? "_No subagent lifecycle events recorded._"
        : this.allSubagents
            .map(
              (s) =>
                `- [${s.timestamp}] **${s.phase}** \`${s.agent}\` (${s.agentSource ?? "?"}) -> \`${s.status}\`${s.modelNote ? ` [${s.modelNote}]` : ""} (id: ${s.id})`,
            )
            .join("\n"),
      "",
      "## Blocked Tool Calls",
      "",
      blockedLines.length === 0 ? "_None._" : blockedLines.join("\n"),
      "",
      "## Loop Babysitter & Auto-Continue Triggers",
      "",
      `- **Loop Babysitter:** ${this.loopBabysitterTriggers.length}`,
      ...this.loopBabysitterTriggers.map((x) => `  - ${x}`),
      `- **Auto-Continue:** ${this.autoContinueTriggers.length}`,
      ...this.autoContinueTriggers.map((x) => `  - ${x}`),
      "",
      "## Extension Errors / Stderr Highlights",
      "",
      extErrors.length === 0 ? "_None._" : "```\n" + extErrors.join("\n") + "\n```",
      "",
      "## Tool Errors / Model Behavior Observations",
      "",
      this.modelProblems.length === 0
        ? "_No tool errors recorded._"
        : this.modelProblems.slice(0, 40).map((m) => `- ${m}`).join("\n"),
      "",
      "## Sandbox Final State (`git status` & `git diff --stat`)",
      "",
      "```",
      gitDiffStat,
      "```",
      "",
    );

    fs.writeFileSync(this.reportPath, lines.join("\n"), "utf8");
    console.log(`\n[E2E] Report written -> ${this.reportPath}`);
  }
}

const { fromPhase, toPhase } = parsePhaseRangeArgs(process.argv.slice(2));
const runner = new E2ERunner(fromPhase, toPhase);
await runner.run();

const anyFailed = Boolean(runner.fatalError) || runner.phaseResults.some((p) => p.status === "FAIL");
if (anyFailed) {
  console.error("[E2E] Completed with failures. See report for details.");
  process.exit(1);
}
console.log("[E2E] ALL EXECUTED PHASES PASSED.");

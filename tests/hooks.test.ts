import { afterEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { registerOmoHooks } from "../src/hooks.ts";
import type { ExtensionAPI, ExtensionContext, OmoRuntimeState } from "../src/omp-types.ts";
import { PROMETHEUS_ALLOWED_TOOL_NAMES } from "../src/ui-commands.ts";

const tempRoots: string[] = [];

function makeTempWorkspace(): { cwd: string; agentDir: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "oh-my-omp-hooks-test-"));
  tempRoots.push(root);
  const agentDir = path.join(root, "agent");
  const cwd = path.join(root, "project");
  fs.mkdirSync(agentDir, { recursive: true });
  fs.mkdirSync(cwd, { recursive: true });
  process.env.PI_CODING_AGENT_DIR = agentDir;
  return { cwd, agentDir };
}

function makeState(overrides?: Partial<OmoRuntimeState>): OmoRuntimeState {
  return {
    activeRole: "sisyphus",
    ultraworkActive: false,
    preferredConfigScope: "global",
    continuationCount: 0,
    maxContinuations: 8,
    stalledTurns: 0,
    lastCompletedSteps: 0,
    identicalToolCallStreak: 0,
    lastToolErrored: false,
    ...overrides,
  };
}

function createHarness(entries: unknown[] = [], stateOverrides?: Partial<OmoRuntimeState>) {
  const { cwd } = makeTempWorkspace();
  const state = makeState(stateOverrides);
  const handlers = new Map<string, Array<(event: unknown, ctx: ExtensionContext) => Promise<unknown>>>();
  const appendedEntries: Array<{ customType: string; data: unknown }> = [];
  const setModelCalls: unknown[] = [];
  const setThinkingCalls: unknown[] = [];
  const statusUpdates: Array<{ key: string; value: string | undefined }> = [];

  const pi = {
    on(eventName: string, handler: (event: unknown, ctx: ExtensionContext) => Promise<unknown>) {
      const list = handlers.get(eventName) ?? [];
      list.push(handler);
      handlers.set(eventName, list);
    },
    getAllTools() {
      return [
        { name: "read" },
        { name: "bash" },
        { name: "edit" },
        { name: "write" },
        { name: "wait" },
        { name: "todo" },
        { name: "task" },
        { name: "omo_boulder" },
      ];
    },
    getActiveTools() {
      return ["read", "bash", "edit", "write", "wait", "todo", "task", "omo_boulder"];
    },
    async setActiveTools() {},
    async setModel(model: unknown) {
      setModelCalls.push(model);
      return true;
    },
    setThinkingLevel(level: unknown) {
      setThinkingCalls.push(level);
    },
    getThinkingLevel() {
      return undefined;
    },
    appendEntry(customType: string, data?: unknown) {
      appendedEntries.push({ customType, data });
    },
    async sendUserMessage() {},
  } as unknown as ExtensionAPI;

  const ctx = {
    cwd,
    modelRegistry: {
      getAvailable: () => [],
      getAll: () => [],
    },
    sessionManager: {
      getEntries: () => entries,
    },
    ui: {
      setStatus(key: string, value: string | undefined) {
        statusUpdates.push({ key, value });
      },
      notify() {},
    },
  } as unknown as ExtensionContext;

  registerOmoHooks(pi, state);

  async function emit(eventName: string, event: unknown): Promise<unknown> {
    const list = handlers.get(eventName) ?? [];
    let last: unknown;
    for (const fn of list) {
      last = await fn(event, ctx);
    }
    return last;
  }

  return { state, emit, appendedEntries, setModelCalls, setThinkingCalls, statusUpdates };
}

afterEach(() => {
  delete process.env.PI_CODING_AGENT_DIR;
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("hooks subagent isolation, state restore, and loop babysitter", () => {
  it("never blocks repeated identical wait({}) or proc:// read polling calls", async () => {
    const { emit } = createHarness([], { activeRole: "atlas" });

    for (let i = 0; i < 6; i += 1) {
      const waitRes = (await emit("tool_call", { toolName: "wait", input: {} })) as
        | { block?: boolean }
        | undefined;
      expect(waitRes?.block).not.toBe(true);
    }

    for (let i = 0; i < 6; i += 1) {
      const procRes = (await emit("tool_call", {
        toolName: "read",
        input: { path: "proc://CoastalRat" },
      })) as { block?: boolean } | undefined;
      expect(procRes?.block).not.toBe(true);
    }
  });

  it("warns on 3rd failing identical bash call and blocks on 4th consecutive identical call", async () => {
    const { emit } = createHarness([], { activeRole: "sisyphus" });
    const call = { toolName: "bash", input: { command: "bun test" } };

    const r1 = (await emit("tool_call", call)) as { block?: boolean; additionalContext?: string } | undefined;
    expect(r1?.block).not.toBe(true);
    await emit("tool_result", { toolName: "bash", isError: true });

    const r2 = (await emit("tool_call", call)) as { block?: boolean; additionalContext?: string } | undefined;
    expect(r2?.block).not.toBe(true);
    await emit("tool_result", { toolName: "bash", isError: true });

    const r3 = (await emit("tool_call", call)) as { block?: boolean; additionalContext?: string } | undefined;
    expect(r3?.block).not.toBe(true);
    expect(r3?.additionalContext).toContain("[OmO Babysitter] Warning");
    await emit("tool_result", { toolName: "bash", isError: true });

    const r4 = (await emit("tool_call", call)) as { block?: boolean; reason?: string } | undefined;
    expect(r4?.block).toBe(true);
    expect(r4?.reason).toContain("Loop detected");
  });

  it("keeps spawned subagent sessions in 'off' mode without switching models or injecting harness context", async () => {
    const { state, emit, setModelCalls, setThinkingCalls, appendedEntries } = createHarness([
      { type: "session", id: "sub_1" },
      { type: "session_init", agent: "momus", parentToolCallId: "tc_momus_1" },
    ]);

    await emit("session_start", {});
    expect(state.activeRole).toBe("off");
    expect(state.ultraworkActive).toBe(false);
    expect(setModelCalls).toHaveLength(0);
    expect(setThinkingCalls).toHaveLength(0);
    expect(appendedEntries).toHaveLength(0);

    const beforeStart = await emit("before_agent_start", {});
    expect(beforeStart).toBeUndefined();
  });

  it("restores saved top-level omo-state entry on session_start without duplicating omo-state entries", async () => {
    const { state, emit, appendedEntries } = createHarness([
      { type: "session", id: "main_1" },
      { type: "custom", customType: "omo-state", data: { activeRole: "atlas", ultraworkActive: true } },
    ]);

    await emit("session_start", {});
    expect(state.activeRole).toBe("atlas");
    expect(state.ultraworkActive).toBe(true);
    expect(appendedEntries).toHaveLength(0);
  });

  it("includes wait and todo in PROMETHEUS_ALLOWED_TOOL_NAMES while excluding mutating tools", () => {
    expect(PROMETHEUS_ALLOWED_TOOL_NAMES.has("wait")).toBe(true);
    expect(PROMETHEUS_ALLOWED_TOOL_NAMES.has("todo")).toBe(true);
    expect(PROMETHEUS_ALLOWED_TOOL_NAMES.has("bash")).toBe(false);
    expect(PROMETHEUS_ALLOWED_TOOL_NAMES.has("edit")).toBe(false);
    expect(PROMETHEUS_ALLOWED_TOOL_NAMES.has("write")).toBe(false);
  });
});

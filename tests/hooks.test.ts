import { afterEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { loadBoulderState, writeBoulderPlan } from "../src/boulder.ts";
import { PROMETHEUS_READONLY_CONTEXT, registerOmoHooks } from "../src/hooks.ts";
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

  return { cwd, state, emit, appendedEntries, setModelCalls, setThinkingCalls, statusUpdates };
}

const HOOK_SAMPLE_PLAN = `# Hook Test Plan

## Context
Verify Momus verdict persistence and context prefixing.

## Guardrails
Do not touch SPEC.md.

## Steps
- [ ] Implement src/demo.ts [category: quick]

## Verification
- Run bun test
`;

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

  it("injects <planning-context source=\"prometheus-read-only\"> cleanly and idempotently on Prometheus task calls", async () => {
    const { cwd, emit } = createHarness([], { activeRole: "prometheus" });
    writeBoulderPlan(cwd, "hook-test", HOOK_SAMPLE_PLAN);

    const flatRes = (await emit("tool_call", {
      toolName: "task",
      input: { agent: "momus", task: "Audit .sisyphus/plans/hook-test.md" },
    })) as { input?: { task: string } } | undefined;

    expect(flatRes?.input?.task).toContain(PROMETHEUS_READONLY_CONTEXT);
    expect(flatRes?.input?.task).toContain("[OMO BOULDER CONTEXT]");

    // Idempotent if called again with already-injected prompt
    const secondRes = (await emit("tool_call", {
      toolName: "task",
      input: { agent: "momus", task: flatRes!.input!.task },
    })) as { input?: { task: string } } | undefined;
    expect(secondRes?.input).toBeUndefined();

    // Batch tasks[] support
    const batchRes = (await emit("tool_call", {
      toolName: "task",
      input: {
        context: "Plan context",
        tasks: [{ agent: "metis", task: "Inspect SPEC.md" }],
      },
    })) as { input?: { tasks: Array<{ task: string }> } } | undefined;
    expect(batchRes?.input?.tasks[0]?.task).toContain('<planning-context source="prometheus-read-only">');
    expect(batchRes?.input?.tasks[0]?.task).toContain("[OMO BOULDER CONTEXT]");
  });

  it("normalizes category shorthands for Atlas/Sisyphus and blocks mutating category shorthands for Prometheus", async () => {
    const atlas = createHarness([], { activeRole: "atlas" });
    const healed = (await atlas.emit("tool_call", {
      toolName: "task",
      input: { category: "quick", prompt: "Fix src/cli.ts formatting" },
    })) as { input?: Record<string, unknown> } | undefined;

    expect(healed?.input?.agent).toBe("omo-quick");
    expect(healed?.input?.task).toBe("Fix src/cli.ts formatting");
    expect(healed?.input?.category).toBeUndefined();
    expect(healed?.input?.prompt).toBeUndefined();

    const prometheus = createHarness([], { activeRole: "prometheus" });
    const blocked = (await prometheus.emit("tool_call", {
      toolName: "task",
      input: { agent: "quick", task: "Edit src/cli.ts" },
    })) as { block?: boolean; reason?: string } | undefined;

    expect(blocked?.block).toBe(true);
    expect(blocked?.reason).toContain("RETRY WITH READ-ONLY AGENT");
  });

  it("auto-records Momus verdicts from task and wait tool_results", async () => {
    const h1 = createHarness([], { activeRole: "prometheus" });
    writeBoulderPlan(h1.cwd, "hook-auto-task", HOOK_SAMPLE_PLAN);

    const taskResult = (await h1.emit("tool_result", {
      toolName: "task",
      isError: false,
      details: {
        results: [{ agent: "momus", output: "Everything verified.\nVERDICT: APPROVED" }],
      },
      content: [],
    })) as { additionalContext?: string } | undefined;

    expect(loadBoulderState(h1.cwd)?.momusVerdict).toBe("APPROVED");
    expect(taskResult?.additionalContext).toContain("[OmO Auto-Recorded Momus Verdict]");

    const h2 = createHarness([], { activeRole: "prometheus" });
    writeBoulderPlan(h2.cwd, "hook-auto-wait", HOOK_SAMPLE_PLAN);

    const waitResult = (await h2.emit("tool_result", {
      toolName: "wait",
      isError: false,
      content: [
        {
          type: "text",
          text: '<task-result id="Job1" agent="momus" status="completed">\n<output>\nVERDICT: NEEDS_REVISION\n1. Fix verification command.\n</output>\n</task-result>',
        },
      ],
    })) as { additionalContext?: string } | undefined;

    expect(loadBoulderState(h2.cwd)?.momusVerdict).toBe("NEEDS_REVISION");
    expect(waitResult?.additionalContext).toContain("NEEDS_REVISION");
  });

  it("returns structured retry guide when a task call fails with isError=true", async () => {
    const { emit } = createHarness([], { activeRole: "atlas" });
    const res = (await emit("tool_result", {
      toolName: "task",
      isError: true,
      content: [{ type: "text", text: "Invalid task parameters" }],
    })) as { additionalContext?: string } | undefined;

    expect(res?.additionalContext).toContain("[TASK CALL FAILED — IMMEDIATE RETRY GUIDE]");
  });

  it("propagates valid top-level agent into tasks[] items missing agent or set to 'task'", async () => {
    const { cwd, emit } = createHarness([], { activeRole: "prometheus" });
    writeBoulderPlan(cwd, "prop-test", HOOK_SAMPLE_PLAN);

    const res = (await emit("tool_call", {
      toolName: "task",
      input: {
        agent: "momus",
        context: "Audit",
        tasks: [{ agent: "task", task: "Review plan" }],
      },
    })) as
      | { block?: boolean; input?: Record<string, unknown> }
      | undefined;

    expect(res?.block).not.toBe(true);
    expect(res?.input?.agent).toBeUndefined();
    const tasks = res?.input?.tasks as Array<{ agent: string; task: string }>;
    expect(tasks[0]?.agent).toBe("momus");
    expect(tasks[0]?.task).toContain('<planning-context source="prometheus-read-only">');
  });
});

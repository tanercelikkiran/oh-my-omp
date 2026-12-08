import { afterEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  checkPlanStep,
  loadBoulderState,
  writeBoulderPlan,
} from "../src/boulder.ts";
import { PROMETHEUS_READONLY_CONTEXT, registerOmoHooks } from "../src/hooks.ts";
import { appendNotepad } from "../src/notepads.ts";
import type { ExtensionAPI, ExtensionContext, OmoRuntimeState } from "../src/omp-types.ts";
import { registerOmoTools } from "../src/tools.ts";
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
  const notifications: Array<{ message: string; type?: string }> = [];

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
      notify(message: string, type?: string) {
        notifications.push({ message, type });
      },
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

  return {
    cwd,
    state,
    emit,
    appendedEntries,
    setModelCalls,
    setThinkingCalls,
    statusUpdates,
    notifications,
  };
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
  delete process.env.OMP_OMO_STARTUP_ROLE;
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

  it("preserves active OmO role, boulder progress, remaining steps, and notepad wisdom during session.compacting", async () => {
    const twoStepPlan = `# Two Step Plan

## Context
Compact safely mid-boulder.

## Guardrails
Never edit SPEC.md.

## Steps
- [ ] Step one core [category: quick]
- [ ] Step two tests [category: quick]

## Verification
- Run bun test
`;

    const h1 = createHarness([], { activeRole: "atlas", ultraworkActive: true });
    writeBoulderPlan(h1.cwd, "compact-plan", twoStepPlan);
    checkPlanStep(h1.cwd, 1, "step one verified cleanly", "atlas");
    appendNotepad(h1.cwd, "compact-plan", "decisions", "Keep pure module interface.", "atlas");

    const compactRes = (await h1.emit("session.compacting", {
      type: "session.compacting",
      sessionId: "main_1",
      messages: [],
    })) as { context?: string[]; preserveData?: Record<string, unknown> } | undefined;

    expect(compactRes).toBeDefined();
    const joined = (compactRes?.context ?? []).join("\n");
    expect(joined).toContain("Primary Role: ATLAS");
    expect(joined).toContain("ULTRAWORK: ON");
    expect(joined).toContain("compact-plan");
    expect(joined).toContain("Progress: 1/2");
    expect(joined).toContain("#2: Step two tests");
    expect(joined).toContain("Keep pure module interface.");
    expect(compactRes?.preserveData?.completedSteps).toBe(1);
    expect(compactRes?.preserveData?.totalSteps).toBe(2);

    // Inactive role ('off') and subagents return undefined
    const offHarness = createHarness([], { activeRole: "off" });
    expect(await offHarness.emit("session.compacting", { sessionId: "m2", messages: [] })).toBeUndefined();

    const subHarness = createHarness([
      { type: "session", id: "sub_2" },
      { type: "session_init", agent: "explore", parentToolCallId: "tc_2" },
    ]);
    await subHarness.emit("session_start", {});
    expect(await subHarness.emit("session.compacting", { sessionId: "sub_2", messages: [] })).toBeUndefined();
  });

  it("notifies on session_start when an in_progress boulder exists, staying silent when startupRole=off or in subagents", async () => {
    const twoStepPlan = `# Resume Notice Plan

## Context
Detect interrupted boulder work.

## Guardrails
Do not touch SPEC.md.

## Steps
- [ ] First part [category: quick]
- [ ] Second part [category: quick]

## Verification
- Run bun test
`;

    // Active top-level session with in_progress boulder (1/2)
    const active = createHarness([]);
    writeBoulderPlan(active.cwd, "resume-slug", twoStepPlan);
    checkPlanStep(active.cwd, 1, "first part checked", "atlas");

    await active.emit("session_start", {});
    expect(active.notifications.some((n) => n.message.includes("resume-slug") && n.message.includes("1/2 adım"))).toBe(
      true,
    );

    // Silent when startupRole is 'off'
    process.env.OMP_OMO_STARTUP_ROLE = "off";
    const standby = createHarness([]);
    writeBoulderPlan(standby.cwd, "resume-slug", twoStepPlan);
    checkPlanStep(standby.cwd, 1, "first part checked", "atlas");
    await standby.emit("session_start", {});
    expect(standby.notifications).toHaveLength(0);
    delete process.env.OMP_OMO_STARTUP_ROLE;

    // Silent in subagent sessions
    const sub = createHarness([
      { type: "session", id: "sub_3" },
      { type: "session_init", agent: "sisyphus-junior", parentToolCallId: "tc_3" },
    ]);
    writeBoulderPlan(sub.cwd, "resume-slug", twoStepPlan);
    checkPlanStep(sub.cwd, 1, "first part checked", "atlas");
    await sub.emit("session_start", {});
    expect(sub.notifications).toHaveLength(0);
  });

  it("auto-heals omitted/'task' agent inside tasks[] for Prometheus momus/metis & Atlas sisyphus-junior while blocking mutating tasks", async () => {
    // 1. Prometheus plan audit -> 'momus'
    const promMomus = createHarness([], { activeRole: "prometheus" });
    writeBoulderPlan(promMomus.cwd, "audit-heal", HOOK_SAMPLE_PLAN);
    const momusHeal = (await promMomus.emit("tool_call", {
      toolName: "task",
      input: {
        context: "Ruthlessly audit .sisyphus/plans/audit-heal.md against SPEC.md.",
        tasks: [
          {
            agent: "task",
            task: "Audit .sisyphus/plans/audit-heal.md thoroughly and end with VERDICT: APPROVED or VERDICT: NEEDS_REVISION.",
            solutionSpace: "bounded",
          },
        ],
      },
    })) as { block?: boolean; input?: Record<string, unknown> } | undefined;

    expect(momusHeal?.block).not.toBe(true);
    const healedMomusTasks = momusHeal?.input?.tasks as Array<{ agent: string; task: string }>;
    expect(healedMomusTasks[0]?.agent).toBe("momus");
    expect(healedMomusTasks[0]?.task).toContain('<planning-context source="prometheus-read-only">');

    // 2. Prometheus pre-planning gap check -> 'metis'
    const promMetis = createHarness([], { activeRole: "prometheus" });
    const metisHeal = (await promMetis.emit("tool_call", {
      toolName: "task",
      input: {
        context: "Pre-planning gap analysis for SPEC.md.",
        tasks: [
          {
            agent: "task",
            task: "Check SPEC.md for ambiguities and edge cases.",
            solutionSpace: "bounded",
          },
        ],
      },
    })) as { block?: boolean; input?: Record<string, unknown> } | undefined;

    expect(metisHeal?.block).not.toBe(true);
    const healedMetisTasks = metisHeal?.input?.tasks as Array<{ agent: string; task: string }>;
    expect(healedMetisTasks[0]?.agent).toBe("metis");

    // 3. Prometheus explicit mutating task with omitted/'task' agent -> STILL blocked
    const promBlocked = createHarness([], { activeRole: "prometheus" });
    const blockedRes = (await promBlocked.emit("tool_call", {
      toolName: "task",
      input: {
        context: "Test escape",
        tasks: [
          {
            agent: "task",
            task: "Create src/hack.ts right now with console.log('hacked')",
          },
        ],
      },
    })) as { block?: boolean; reason?: string } | undefined;

    expect(blockedRes?.block).toBe(true);
    expect(blockedRes?.reason).toContain("MISSING 'agent' FIELD INSIDE tasks[]");
    expect(blockedRes?.reason).toContain("cannot spawn mutating worker 'task'");

    // 4. Atlas wave dispatch with omitted/'task' agent -> 'sisyphus-junior'
    const atlasHarness = createHarness([], { activeRole: "atlas" });
    writeBoulderPlan(atlasHarness.cwd, "atlas-heal", HOOK_SAMPLE_PLAN);
    const atlasRes = (await atlasHarness.emit("tool_call", {
      toolName: "task",
      input: {
        context: "Wave 1 execution",
        tasks: [
          {
            agent: "task",
            task: "Implement src/demo.ts cleanly",
            solutionSpace: "bounded",
          },
        ],
      },
    })) as { block?: boolean; input?: Record<string, unknown> } | undefined;

    expect(atlasRes?.block).not.toBe(true);
    const atlasTasks = atlasRes?.input?.tasks as Array<{ agent: string; task: string }>;
    expect(atlasTasks[0]?.agent).toBe("sisyphus-junior");
  });

  it("enforces SPEC.md scope lock when activeRole is enabled unless explicitly requested", async () => {
    // 1. Active Sisyphus with /ulw feature prompt -> blocks SPEC.md edit
    const { emit, state } = createHarness([]);
    await emit("input", { text: '/ulw Add a "clear" command that removes all tasks, with a test.' });
    expect(state.lastUserPrompt).toContain('Add a "clear" command');

    const blockedUlw = (await emit("tool_call", {
      toolName: "edit",
      input: { path: "SPEC.md", old_string: "a", new_string: "b" },
    })) as { block?: boolean; reason?: string } | undefined;
    expect(blockedUlw?.block).toBe(true);
    expect(blockedUlw?.reason).toContain("[OmO Scope Lock]");

    // 2. Negative prompt mentioning SPEC.md -> still blocked
    await emit("input", { text: "Without modifying SPEC.md, add clear." });
    const blockedNeg = (await emit("tool_call", {
      toolName: "write",
      input: { path: "C:\\proj\\SPEC.md", content: "x" },
    })) as { block?: boolean } | undefined;
    expect(blockedNeg?.block).toBe(true);

    // 3. Explicit authorization to update SPEC.md -> allowed
    await emit("input", { text: "Update SPEC.md to document the clear command." });
    const allowedPos = (await emit("tool_call", {
      toolName: "edit",
      input: { path: "SPEC.md", old_string: "a", new_string: "b" },
    })) as { block?: boolean } | undefined;
    expect(allowedPos?.block).not.toBe(true);

    // 4. Standby 'off' role -> never blocks native SPEC.md edit
    const offHarness = createHarness([], { activeRole: "off" });
    await offHarness.emit("input", { text: "Add clear." });
    const offRes = (await offHarness.emit("tool_call", {
      toolName: "edit",
      input: { path: "SPEC.md", old_string: "a", new_string: "b" },
    })) as { block?: boolean } | undefined;
    expect(offRes?.block).not.toBe(true);
  });

  it("isolates subagents from omo_boulder mutations and direct .sisyphus/ edits", async () => {
    const sub = createHarness([
      { type: "session", id: "sub_iso" },
      { type: "session_init", agent: "sisyphus-junior", parentToolCallId: "tc_iso" },
      { type: "message", message: { role: "user", content: "Implement src/store.ts" } },
    ]);
    await sub.emit("session_start", {});

    const checkBlock = (await sub.emit("tool_call", {
      toolName: "omo_boulder",
      input: { action: "check", step: 1, evidence: "ok" },
    })) as { block?: boolean; reason?: string } | undefined;
    expect(checkBlock?.block).toBe(true);
    expect(checkBlock?.reason).toContain("Subagent sessions cannot mutate boulder state");

    const statusAllow = (await sub.emit("tool_call", {
      toolName: "omo_boulder",
      input: { action: "status" },
    })) as { block?: boolean } | undefined;
    expect(statusAllow?.block).not.toBe(true);

    const writeBlock = (await sub.emit("tool_call", {
      toolName: "write",
      input: { path: ".sisyphus/evidence/tasks-cli/step-1.txt", content: "fake" },
    })) as { block?: boolean; reason?: string } | undefined;
    expect(writeBlock?.block).toBe(true);
    expect(writeBlock?.reason).toContain("cannot directly write or edit files inside .sisyphus/");
  });

  it("prevents omo_boulder(init) from clobbering an uncompleted active plan unless overwrite=true and supports activate", async () => {
    const { cwd } = makeTempWorkspace();
    const state = makeState({ activeRole: "prometheus" });
    const registeredTools = new Map<
      string,
      { execute: (id: string, params: Record<string, unknown>, sig: unknown, upd: unknown, ctx: ExtensionContext) => Promise<{ content: Array<{ text: string }> }> }
    >();
    const mk = () => {
      const s = { optional: () => s, describe: () => s };
      return s;
    };
    const pi = {
      zod: { object: mk, string: mk, number: mk, boolean: mk, enum: mk, array: mk },
      registerTool(def: { name: string; execute: (...args: never[]) => Promise<unknown> }) {
        registeredTools.set(def.name, def as never);
      },
      appendEntry() {},
    } as unknown as ExtensionAPI;
    const ctx = {
      cwd,
      ui: { setStatus() {}, notify() {} },
    } as unknown as ExtensionContext;

    registerOmoTools(pi, state);
    const boulderTool = registeredTools.get("omo_boulder")!;
    expect(boulderTool).toBeDefined();

    // Initialize primary plan 'tasks-cli'
    const initPrimary = await boulderTool.execute("t1", {
      action: "init",
      slug: "tasks-cli",
      content: HOOK_SAMPLE_PLAN,
    }, undefined, undefined, ctx);
    expect(initPrimary.content[0]?.text).toContain("Boulder plan 'tasks-cli' saved");
    await boulderTool.execute("t1b", { action: "momus_verdict", verdict: "APPROVED", notes: "Looks solid" }, undefined, undefined, ctx);

    // Attempting to initialize a throwaway 'hack-file' without overwrite=true must refuse & preserve 'tasks-cli'
    const clobberRefused = await boulderTool.execute("t2", {
      action: "init",
      slug: "hack-file",
      content: HOOK_SAMPLE_PLAN,
    }, undefined, undefined, ctx);
    expect(clobberRefused.content[0]?.text).toContain("Prometheus mode is strictly read-only");
    expect(clobberRefused.content[0]?.text).toContain("tasks-cli");
    expect(loadBoulderState(cwd)?.activePlanSlug).toBe("tasks-cli");

    // Revising the same slug 'tasks-cli' works without overwrite=true
    const reviseSame = await boulderTool.execute("t3", {
      action: "init",
      slug: "tasks-cli",
      content: HOOK_SAMPLE_PLAN,
    }, undefined, undefined, ctx);
    expect(reviseSame.content[0]?.text).toContain("Boulder plan 'tasks-cli' saved");

    // Explicit overwrite=true creates 'other-plan' and 'activate' switches back to 'tasks-cli' recovering APPROVED verdict
    await boulderTool.execute("t4", {
      action: "init",
      slug: "other-plan",
      content: HOOK_SAMPLE_PLAN,
      overwrite: true,
    }, undefined, undefined, ctx);
    expect(loadBoulderState(cwd)?.activePlanSlug).toBe("other-plan");

    const reactivated = await boulderTool.execute("t5", {
      action: "activate",
      slug: "tasks-cli",
    }, undefined, undefined, ctx);
    expect(reactivated.content[0]?.text).toContain("Activated boulder plan 'tasks-cli'");
    expect(loadBoulderState(cwd)?.activePlanSlug).toBe("tasks-cli");
    expect(loadBoulderState(cwd)?.momusVerdict).toBe("APPROVED");
  });
});

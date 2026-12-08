import { resolveStartupRole } from "./config-bridge.ts";
import { registerOmoHooks } from "./hooks.ts";
import type { ExtensionAPI, OmoRuntimeState } from "./omp-types.ts";
import { registerOmoTools } from "./tools.ts";
import { registerOmoCommands } from "./ui-commands.ts";

function createInitialState(): OmoRuntimeState {
  return {
    activeRole: resolveStartupRole(process.cwd()),
    ultraworkActive: false,
    preferredConfigScope: "global",
    continuationCount: 0,
    maxContinuations: 8,
    stalledTurns: 0,
    lastCompletedSteps: 0,
    identicalToolCallStreak: 0,
    lastToolErrored: false,
    lastUserPrompt: "",
  };
}

export default function ompOmo(pi: ExtensionAPI): void {
  const state = createInitialState();
  registerOmoTools(pi, state);
  registerOmoHooks(pi, state);
  registerOmoCommands(pi, state);
}

import type {
  AgentEndEvent,
  BeforeAgentStartEvent,
  BeforeAgentStartEventResult,
  BeforeSubagentSpawnEvent,
  BeforeSubagentSpawnEventResult,
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  ExtensionUISelectItem,
  ExtensionUISelectOption,
  InputEvent,
  InputEventResult,
  SessionCompactingEvent,
  SessionCompactingResult,
  ToolCallEvent,
  ToolCallEventResult,
  ToolDefinition,
  ToolResultEvent,
  ToolResultEventResult,
} from "@oh-my-pi/pi-coding-agent";

export type {
  AgentEndEvent,
  BeforeAgentStartEvent,
  BeforeAgentStartEventResult,
  BeforeSubagentSpawnEvent,
  BeforeSubagentSpawnEventResult,
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  ExtensionUISelectItem,
  ExtensionUISelectOption,
  InputEvent,
  InputEventResult,
  SessionCompactingEvent,
  SessionCompactingResult,
  ToolCallEvent,
  ToolCallEventResult,
  ToolDefinition,
  ToolResultEvent,
  ToolResultEventResult,
};

export type ThinkingLevel = Parameters<ExtensionAPI["setThinkingLevel"]>[0];

export type OmpModelRegistry = ExtensionContext["modelRegistry"];
export type OmpModel = ReturnType<OmpModelRegistry["getAvailable"]>[number];

export type PrimaryRole = "sisyphus" | "prometheus" | "atlas" | "hephaestus";

export type ActiveOmoMode = "off" | PrimaryRole;

export type SubagentRole =
  | "metis"
  | "momus"
  | "oracle"
  | "librarian"
  | "explore"
  | "hephaestus"
  | "sisyphus-junior";

export type CategoryId =
  | "quick"
  | "deep"
  | "visual-engineering"
  | "writing"
  | "unspecified-low"
  | "unspecified-high";

export type ConfigScope = "global" | "project";

export interface RoleModelMapping {
  targetId: string;
  label: string;
  kind: "primary" | "subagent" | "category";
  configKind: "modelRole" | "agentOverride";
  configKey: string;
  agentName?: string;
  defaultFallbackChain: string[];
  description: string;
}

export interface ResolvedModelResult {
  selector: string;
  source: "configured" | "fallback" | "session";
  model?: OmpModel;
  thinkingLevel?: ThinkingLevel;
  warning?: string;
}

export type BoulderStatus = "draft" | "ready" | "in_progress" | "completed" | "paused";
export type MomusVerdict = "PENDING" | "APPROVED" | "NEEDS_REVISION";

export interface BoulderState {
  activePlanSlug: string;
  planPath: string;
  status: BoulderStatus;
  momusVerdict: MomusVerdict;
  momusNotes?: string;
  startedAt: string;
  updatedAt: string;
}

export interface PlanTaskItem {
  index: number; // 1-based
  line: number; // 1-based
  checked: boolean;
  text: string;
  category?: string;
  agent?: string;
}

export interface ParsedPlan {
  title: string;
  goalSummary: string;
  guardrailsSummary: string;
  verificationSummary: string;
  sections: Record<string, string>;
  tasks: PlanTaskItem[];
  completedSteps: number;
  totalSteps: number;
}

export interface PlanValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  totalSteps: number;
  completedSteps: number;
}

export type NotepadCategory = "learnings" | "decisions" | "issues" | "problems";

export interface OmoRuntimeState {
  activeRole: ActiveOmoMode;
  ultraworkActive: boolean;
  preferredConfigScope: ConfigScope;
  savedFullTools?: string[];
  continuationCount: number;
  maxContinuations: number;
  stalledTurns: number;
  lastCompletedSteps: number;
  lastToolCallSignature?: string;
  identicalToolCallStreak: number;
  lastToolErrored: boolean;
  lastUserPrompt?: string;
}

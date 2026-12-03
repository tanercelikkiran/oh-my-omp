import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type {
  ActiveOmoMode,
  ConfigScope,
  OmpModel,
  OmpModelRegistry,
  PrimaryRole,
  ResolvedModelResult,
  RoleModelMapping,
  ThinkingLevel,
} from "./omp-types.ts";

export interface OmoTargetSpec extends RoleModelMapping {
  primaryRole?: PrimaryRole;
}

export const OMO_TARGETS: readonly OmoTargetSpec[] = [
  // Primary in-session roles
  {
    targetId: "sisyphus",
    primaryRole: "sisyphus",
    label: "Sisyphus (Ana Orkestratör)",
    kind: "primary",
    configKind: "modelRole",
    configKey: "omo_sisyphus",
    defaultFallbackChain: ["@omo_sisyphus", "@default"],
    description: "Günlük geliştirme, niyet analizi, alt ajan koordinasyonu ve /ulw icrası",
  },
  {
    targetId: "prometheus",
    primaryRole: "prometheus",
    label: "Prometheus (Stratejik Planlayıcı)",
    kind: "primary",
    configKind: "modelRole",
    configKey: "omo_prometheus",
    defaultFallbackChain: ["@omo_prometheus", "@plan", "@slow", "@default"],
    description: "Salt-okunur keşif, mimari mülakat ve .sisyphus/plans/ plan yazımı",
  },
  {
    targetId: "atlas",
    primaryRole: "atlas",
    label: "Atlas (Boulder Plan İcracısı)",
    kind: "primary",
    configKind: "modelRole",
    configKey: "omo_atlas",
    defaultFallbackChain: ["@omo_atlas", "@task", "@default"],
    description: "/start-work sonrası dalga/adım icrası, doğrulama ve notepad yönetimi",
  },
  {
    targetId: "hephaestus",
    primaryRole: "hephaestus",
    label: "Hephaestus (Otonom Derin Usta)",
    kind: "primary",
    configKind: "modelRole",
    configKey: "omo_hephaestus",
    agentName: "hephaestus",
    defaultFallbackChain: ["@omo_hephaestus", "@slow", "@task", "@default"],
    description: "Karmaşık çekirdek implementasyon, kök neden çözümü ve uçtan uca inşa",
  },

  // Specialist subagents
  {
    targetId: "metis",
    label: "Metis (Ön-Planlama Analisti)",
    kind: "subagent",
    configKind: "agentOverride",
    configKey: "metis",
    agentName: "metis",
    defaultFallbackChain: ["@plan", "@slow", "@default"],
    description: "Plan öncesi belirsizlik, etki alanı ve gizli gereksinim analizi",
  },
  {
    targetId: "momus",
    label: "Momus (Plan Denetçisi / Eleştirmen)",
    kind: "subagent",
    configKind: "agentOverride",
    configKey: "momus",
    agentName: "momus",
    defaultFallbackChain: ["@plan", "@slow", "@default"],
    description: "Planları acımasızca denetler: APPROVED veya NEEDS_REVISION verir",
  },
  {
    targetId: "oracle",
    label: "Oracle (Mimari & Kök-Neden Danışmanı)",
    kind: "subagent",
    configKind: "agentOverride",
    configKey: "oracle",
    agentName: "oracle",
    defaultFallbackChain: ["@omo_deep", "@slow", "@plan", "@default"],
    description: "Zor debug, yarış durumları, mimari kararlar ve trade-off danışmanı",
  },
  {
    targetId: "librarian",
    label: "Librarian (Doküman & API Araştırmacısı)",
    kind: "subagent",
    configKind: "agentOverride",
    configKey: "librarian",
    agentName: "librarian",
    defaultFallbackChain: ["@omo_writing", "@task", "@default"],
    description: "Harici kütüphaneler, API sözleşmeleri ve güncel doküman taraması",
  },
  {
    targetId: "explore",
    label: "Explore (Hızlı Kod Tabanı Keşifçisi)",
    kind: "subagent",
    configKind: "agentOverride",
    configKey: "explore",
    agentName: "explore",
    defaultFallbackChain: ["@omo_quick", "@smol", "@tiny", "@default"],
    description: "Düşük maliyetli, hızlı dosya/sembol/desen keşfi",
  },
  {
    targetId: "sisyphus-junior",
    label: "Sisyphus-Junior (Sınırlı Uygulama İşçisi)",
    kind: "subagent",
    configKind: "agentOverride",
    configKey: "sisyphus-junior",
    agentName: "sisyphus-junior",
    defaultFallbackChain: ["@task", "@default"],
    description: "Alt ajan çağırmadan tekil, net tanımlı kod adımlarını uygular",
  },

  // Task categories
  {
    targetId: "quick",
    label: "Kategori: quick (Hızlı / Küçük İşler)",
    kind: "category",
    configKind: "modelRole",
    configKey: "omo_quick",
    agentName: "omo-quick",
    defaultFallbackChain: ["@omo_quick", "@smol", "@tiny", "@default"],
    description: "Basit düzenlemeler, hızlı kontroller ve düşük gecikmeli görevler",
  },
  {
    targetId: "deep",
    label: "Kategori: deep / ultrabrain (Derin Muhakeme)",
    kind: "category",
    configKind: "modelRole",
    configKey: "omo_deep",
    agentName: "omo-deep",
    defaultFallbackChain: ["@omo_deep", "@slow", "@plan", "@default"],
    description: "Zor algoritmalar, yüksek riskli refaktör ve karmaşık mantık",
  },
  {
    targetId: "visual-engineering",
    label: "Kategori: visual-engineering (UI / Frontend)",
    kind: "category",
    configKind: "modelRole",
    configKey: "omo_visual",
    agentName: "omo-visual-engineering",
    defaultFallbackChain: ["@omo_visual", "@designer", "@vision", "@default"],
    description: "Arayüz tasarımı, CSS/layout, bileşenler ve görsel cilalama",
  },
  {
    targetId: "writing",
    label: "Kategori: writing (Dokümantasyon & Teknik Yazım)",
    kind: "category",
    configKind: "modelRole",
    configKey: "omo_writing",
    agentName: "omo-writing",
    defaultFallbackChain: ["@omo_writing", "@task", "@default"],
    description: "README, teknik tasarım dokümanları, mimari notlar",
  },
  {
    targetId: "unspecified-low",
    label: "Kategori: unspecified-low (Genel Düşük Efor)",
    kind: "category",
    configKind: "agentOverride",
    configKey: "omo-unspecified-low",
    agentName: "omo-unspecified-low",
    defaultFallbackChain: ["@omo_quick", "@smol", "@default"],
    description: "Kategori dışı, düşük karmaşıklıktaki genel görevler",
  },
  {
    targetId: "unspecified-high",
    label: "Kategori: unspecified-high (Genel Yüksek Efor)",
    kind: "category",
    configKind: "agentOverride",
    configKey: "omo-unspecified-high",
    agentName: "omo-unspecified-high",
    defaultFallbackChain: ["@omo_deep", "@task", "@slow", "@default"],
    description: "Kategori dışı, yüksek dikkat gerektiren genel görevler",
  },
] as const;

export const VALID_THINKING_LEVEL_STRINGS = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
] as const;

export const VALID_THINKING_LEVELS: readonly ThinkingLevel[] =
  VALID_THINKING_LEVEL_STRINGS as unknown as readonly ThinkingLevel[];

export const VALID_STARTUP_ROLES: readonly ActiveOmoMode[] = [
  "off",
  "sisyphus",
  "prometheus",
  "hephaestus",
  "atlas",
];

export function getOmpAgentDir(): string {
  const fromEnv =
    process.env.PI_CODING_AGENT_DIR?.trim() || process.env.OMP_CODING_AGENT_DIR?.trim();
  if (fromEnv) return fromEnv;
  return path.join(os.homedir(), ".omp", "agent");
}

export function getOmpPluginsDir(): string {
  return path.resolve(getOmpAgentDir(), "..", "plugins");
}

export function getConfigPath(scope: ConfigScope, cwd: string): string {
  if (scope === "project") {
    return path.join(cwd, ".omp", "config.yml");
  }
  return path.join(getOmpAgentDir(), "config.yml");
}

function normalizeStartupRole(raw: unknown): ActiveOmoMode | undefined {
  if (typeof raw !== "string") return undefined;
  const candidate = raw.trim().toLowerCase() as ActiveOmoMode;
  return VALID_STARTUP_ROLES.includes(candidate) ? candidate : undefined;
}

function readStartupRoleFromPluginJson(filePath: string): ActiveOmoMode | undefined {
  if (!fs.existsSync(filePath)) return undefined;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as {
      settings?: Record<string, Record<string, unknown>>;
    };
    return normalizeStartupRole(parsed?.settings?.["oh-my-omp"]?.startupRole);
  } catch {
    return undefined;
  }
}

function readTopLevelYamlScalar(filePath: string, key: string): string | undefined {
  if (!fs.existsSync(filePath)) return undefined;
  try {
    const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
    const regex = new RegExp(`^["']?${escapeRegExp(key)}["']?\\s*:(.*)$`);
    for (const line of lines) {
      if (!line || line.startsWith(" ") || line.startsWith("#")) continue;
      const m = regex.exec(line.trim());
      if (m) {
        return unquoteYamlScalar(stripInlineComment(m[1] ?? ""));
      }
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function resolveStartupRole(cwd: string): ActiveOmoMode {
  const fromEnv = normalizeStartupRole(process.env.OMP_OMO_STARTUP_ROLE);
  if (fromEnv) return fromEnv;

  const projectOverride = readStartupRoleFromPluginJson(
    path.join(cwd, ".omp", "plugin-overrides.json"),
  );
  if (projectOverride) return projectOverride;

  const projectYaml = normalizeStartupRole(
    readTopLevelYamlScalar(getConfigPath("project", cwd), "omoStartupRole"),
  );
  if (projectYaml) return projectYaml;

  const lockOverride = readStartupRoleFromPluginJson(
    path.join(getOmpPluginsDir(), "omp-plugins.lock.json"),
  );
  if (lockOverride) return lockOverride;

  const globalYaml = normalizeStartupRole(
    readTopLevelYamlScalar(getConfigPath("global", cwd), "omoStartupRole"),
  );
  if (globalYaml) return globalYaml;

  return "sisyphus";
}

function upsertTopLevelYamlScalar(filePath: string, key: string, value: string): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const rawExisting = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  const eol = rawExisting.includes("\r\n") ? "\r\n" : "\n";
  const lines = rawExisting ? rawExisting.split(/\r?\n/) : [];
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }

  const keyRegex = new RegExp(`^["']?${escapeRegExp(key)}["']?\\s*:`);
  let updated = false;
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? "";
    if (!raw.startsWith(" ") && keyRegex.test(raw.trim())) {
      lines[i] = `${key}: ${formatYamlScalar(value)}`;
      updated = true;
      break;
    }
  }
  if (!updated) {
    lines.push(`${key}: ${formatYamlScalar(value)}`);
  }
  fs.writeFileSync(filePath, `${lines.join(eol)}${eol}`, "utf8");
}

export function writeStartupRole(
  mode: ActiveOmoMode,
  scope: ConfigScope,
  cwd: string,
): string {
  if (scope === "project") {
    const overridePath = path.join(cwd, ".omp", "plugin-overrides.json");
    const dir = path.dirname(overridePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    let json: Record<string, unknown> = {};
    if (fs.existsSync(overridePath)) {
      try {
        json = JSON.parse(fs.readFileSync(overridePath, "utf8")) as Record<string, unknown>;
      } catch {
        json = {};
      }
    }
    const settings = (json.settings as Record<string, Record<string, unknown>> | undefined) ?? {};
    const omoSettings = settings["oh-my-omp"] ?? {};
    omoSettings.startupRole = mode;
    settings["oh-my-omp"] = omoSettings;
    json.settings = settings;
    fs.writeFileSync(overridePath, `${JSON.stringify(json, null, 2)}\n`, "utf8");
    return overridePath;
  }

  const lockPath = path.join(getOmpPluginsDir(), "omp-plugins.lock.json");
  if (fs.existsSync(lockPath)) {
    try {
      const json = JSON.parse(fs.readFileSync(lockPath, "utf8")) as Record<string, unknown>;
      const settings = (json.settings as Record<string, Record<string, unknown>> | undefined) ?? {};
      const omoSettings = settings["oh-my-omp"] ?? {};
      omoSettings.startupRole = mode;
      settings["oh-my-omp"] = omoSettings;
      json.settings = settings;
      fs.writeFileSync(lockPath, `${JSON.stringify(json, null, 2)}\n`, "utf8");
      return lockPath;
    } catch {
      // Fall through to config.yml if lock file could not be parsed
    }
  }

  const globalCfg = getConfigPath("global", cwd);
  upsertTopLevelYamlScalar(globalCfg, "omoStartupRole", mode);
  return globalCfg;
}

export interface ParsedOmpModelConfig {
  modelRoles: Record<string, string>;
  agentModelOverrides: Record<string, string>;
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function stripInlineComment(raw: string): string {
  let quote: string | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote && raw[i - 1] !== "\\") {
        quote = null;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "#" && (i === 0 || /\s/.test(raw[i - 1] ?? ""))) {
      return raw.slice(0, i).trim();
    }
  }
  return raw.trim();
}

function formatYamlScalar(value: string): string {
  if (/^[A-Za-z0-9_./:-]+$/.test(value)) {
    return value;
  }
  return JSON.stringify(value);
}

function getIndent(line: string): number {
  let count = 0;
  for (const ch of line) {
    if (ch === " ") count += 1;
    else break;
  }
  return count;
}

function parseSingleConfigFile(filePath: string): ParsedOmpModelConfig {
  const result: ParsedOmpModelConfig = {
    modelRoles: {},
    agentModelOverrides: {},
  };
  if (!fs.existsSync(filePath)) return result;

  let content: string;
  try {
    content = fs.readFileSync(filePath, "utf8");
  } catch {
    return result;
  }

  const lines = content.split(/\r?\n/);
  let inModelRoles = false;
  let modelRolesIndent = 0;

  let inTask = false;
  let taskIndent = 0;
  let inAgentOverrides = false;
  let agentOverridesIndent = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const indent = getIndent(rawLine);

    if (indent === 0) {
      inModelRoles = false;
      inTask = false;
      inAgentOverrides = false;

      if (/^modelRoles\s*:/.test(trimmed)) {
        const afterColon = stripInlineComment(trimmed.slice(trimmed.indexOf(":") + 1));
        if (!afterColon || afterColon === "{}") {
          inModelRoles = true;
          modelRolesIndent = 0;
        }
        continue;
      }
      if (/^task\s*:/.test(trimmed)) {
        const afterColon = stripInlineComment(trimmed.slice(trimmed.indexOf(":") + 1));
        if (!afterColon) {
          inTask = true;
          taskIndent = 0;
        }
        continue;
      }
      continue;
    }

    if (inModelRoles && indent > modelRolesIndent) {
      const colonIdx = trimmed.indexOf(":");
      if (colonIdx > 0 && !trimmed.startsWith("- ")) {
        const key = unquoteYamlScalar(trimmed.slice(0, colonIdx));
        const val = unquoteYamlScalar(stripInlineComment(trimmed.slice(colonIdx + 1)));
        if (key && val) {
          result.modelRoles[key] = val;
        }
      }
      continue;
    }

    if (inTask && indent > taskIndent) {
      if (inAgentOverrides && indent <= agentOverridesIndent) {
        inAgentOverrides = false;
      }
      if (!inAgentOverrides && /^agentModelOverrides\s*:/.test(trimmed)) {
        const afterColon = stripInlineComment(trimmed.slice(trimmed.indexOf(":") + 1));
        if (!afterColon || afterColon === "{}") {
          inAgentOverrides = true;
          agentOverridesIndent = indent;
        }
        continue;
      }
      if (inAgentOverrides && indent > agentOverridesIndent) {
        const colonIdx = trimmed.indexOf(":");
        if (colonIdx > 0 && !trimmed.startsWith("- ")) {
          const key = unquoteYamlScalar(trimmed.slice(0, colonIdx));
          const val = unquoteYamlScalar(stripInlineComment(trimmed.slice(colonIdx + 1)));
          if (key && val) {
            result.agentModelOverrides[key] = val;
          }
        }
      }
    }
  }

  return result;
}

export function readOmpModelConfig(cwd: string): ParsedOmpModelConfig {
  const globalCfg = parseSingleConfigFile(getConfigPath("global", cwd));
  const projectCfg = parseSingleConfigFile(getConfigPath("project", cwd));
  return {
    modelRoles: {
      ...globalCfg.modelRoles,
      ...projectCfg.modelRoles,
    },
    agentModelOverrides: {
      ...globalCfg.agentModelOverrides,
      ...projectCfg.agentModelOverrides,
    },
  };
}

function findSectionSpan(
  lines: string[],
  headerRegex: RegExp,
  parentStart: number,
  parentEnd: number,
  expectedIndent: number,
): { headerIdx: number; endIdx: number; childIndent: number } | undefined {
  let headerIdx = -1;
  for (let i = parentStart; i < parentEnd; i += 1) {
    const raw = lines[i] ?? "";
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const indent = getIndent(raw);
    if (indent === expectedIndent && headerRegex.test(trimmed)) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) return undefined;

  let endIdx = headerIdx + 1;
  let childIndent: number | undefined;
  while (endIdx < parentEnd) {
    const raw = lines[endIdx] ?? "";
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      endIdx += 1;
      continue;
    }
    const indent = getIndent(raw);
    if (indent <= expectedIndent) break;
    if (childIndent === undefined) {
      childIndent = indent;
    }
    endIdx += 1;
  }

  return { headerIdx, endIdx, childIndent: childIndent ?? expectedIndent + 2 };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function upsertKeyInSection(
  lines: string[],
  span: { headerIdx: number; endIdx: number; childIndent: number },
  key: string,
  value: string | undefined,
): string[] {
  const next = [...lines];
  const headerLine = next[span.headerIdx] ?? "";
  // Normalize empty inline map like `modelRoles: {}` to `modelRoles:`
  const colonIdx = headerLine.indexOf(":");
  if (colonIdx !== -1 && headerLine.slice(colonIdx + 1).trim() === "{}") {
    next[span.headerIdx] = headerLine.slice(0, colonIdx + 1);
  }

  const keyRegex = new RegExp(`^["']?${escapeRegExp(key)}["']?\\s*:`);
  let existingIdx = -1;
  for (let i = span.headerIdx + 1; i < span.endIdx; i += 1) {
    const raw = next[i] ?? "";
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (getIndent(raw) === span.childIndent && keyRegex.test(trimmed)) {
      existingIdx = i;
      break;
    }
  }

  if (value === undefined) {
    if (existingIdx !== -1) {
      next.splice(existingIdx, 1);
    }
    return next;
  }

  const formattedLine = `${" ".repeat(span.childIndent)}${formatYamlScalar(key)}: ${formatYamlScalar(value)}`;
  if (existingIdx !== -1) {
    next[existingIdx] = formattedLine;
  } else {
    // Insert right after the last non-blank line inside the span
    let insertAt = span.headerIdx + 1;
    for (let i = span.endIdx - 1; i > span.headerIdx; i -= 1) {
      const trimmed = (next[i] ?? "").trim();
      if (trimmed && !trimmed.startsWith("#")) {
        insertAt = i + 1;
        break;
      }
    }
    next.splice(insertAt, 0, formattedLine);
  }
  return next;
}

export function writeRoleAssignment(
  target: OmoTargetSpec,
  selector: string | undefined,
  scope: ConfigScope,
  cwd: string,
): string {
  const filePath = getConfigPath(scope, cwd);
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const rawExisting = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  const eol = rawExisting.includes("\r\n") ? "\r\n" : "\n";
  let lines = rawExisting ? rawExisting.split(/\r?\n/) : [];
  // Strip single trailing empty line for cleaner editing; restore at end
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }

  if (target.configKind === "modelRole") {
    const span = findSectionSpan(lines, /^modelRoles\s*:/, 0, lines.length, 0);
    if (span) {
      lines = upsertKeyInSection(lines, span, target.configKey, selector);
    } else if (selector !== undefined) {
      if (lines.length > 0) lines.push("");
      lines.push("modelRoles:");
      lines.push(`  ${formatYamlScalar(target.configKey)}: ${formatYamlScalar(selector)}`);
    }

    // If this target also has a bundled agent (e.g. hephaestus or omo-quick), keep agentModelOverrides synced
    // using the concrete selector directly so omp rewriting modelRoles cannot leave dangling @omo_* refs.
    if (target.agentName) {
      lines = updateAgentOverrideLines(lines, target.agentName, selector);
    }
  } else {
    lines = updateAgentOverrideLines(lines, target.configKey, selector);
  }

  const finalContent = lines.length > 0 ? `${lines.join(eol)}${eol}` : "";
  fs.writeFileSync(filePath, finalContent, "utf8");
  return filePath;
}

function updateAgentOverrideLines(
  inputLines: string[],
  agentKey: string,
  selector: string | undefined,
): string[] {
  let lines = [...inputLines];
  const taskSpan = findSectionSpan(lines, /^task\s*:/, 0, lines.length, 0);
  if (!taskSpan) {
    if (selector === undefined) return lines;
    if (lines.length > 0) lines.push("");
    lines.push("task:");
    lines.push("  agentModelOverrides:");
    lines.push(`    ${formatYamlScalar(agentKey)}: ${formatYamlScalar(selector)}`);
    return lines;
  }

  const overridesSpan = findSectionSpan(
    lines,
    /^agentModelOverrides\s*:/,
    taskSpan.headerIdx + 1,
    taskSpan.endIdx,
    taskSpan.childIndent,
  );
  if (overridesSpan) {
    return upsertKeyInSection(lines, overridesSpan, agentKey, selector);
  }

  if (selector === undefined) return lines;

  const indent = " ".repeat(taskSpan.childIndent);
  const subIndent = " ".repeat(taskSpan.childIndent + 2);
  let insertAt = taskSpan.headerIdx + 1;
  for (let i = taskSpan.endIdx - 1; i > taskSpan.headerIdx; i -= 1) {
    const trimmed = (lines[i] ?? "").trim();
    if (trimmed && !trimmed.startsWith("#")) {
      insertAt = i + 1;
      break;
    }
  }
  lines.splice(
    insertAt,
    0,
    `${indent}agentModelOverrides:`,
    `${subIndent}${formatYamlScalar(agentKey)}: ${formatYamlScalar(selector)}`,
  );
  return lines;
}

export function listAvailableChatModels(registry: OmpModelRegistry): OmpModel[] {
  const available = registry.getAvailable("chat");
  if (available && available.length > 0) return available;
  return registry.getAll("chat") ?? [];
}

export function parseSelectorWithThinking(selector: string): {
  modelPattern: string;
  thinkingLevel?: ThinkingLevel;
} {
  const trimmed = selector.trim();
  const lastColon = trimmed.lastIndexOf(":");
  if (lastColon > 0) {
    const candidate = trimmed.slice(lastColon + 1).toLowerCase();
    if ((VALID_THINKING_LEVEL_STRINGS as readonly string[]).includes(candidate)) {
      return {
        modelPattern: trimmed.slice(0, lastColon),
        thinkingLevel: candidate as unknown as ThinkingLevel,
      };
    }
  }
  return { modelPattern: trimmed };
}

function findModelByPattern(
  pattern: string,
  registry: OmpModelRegistry,
  catalog: OmpModel[],
): OmpModel | undefined {
  const slashIdx = pattern.indexOf("/");
  if (slashIdx > 0) {
    const provider = pattern.slice(0, slashIdx);
    const modelId = pattern.slice(slashIdx + 1);
    const exact = registry.find(provider, modelId);
    if (exact) return exact;

    const lowerProvider = provider.toLowerCase();
    const lowerId = modelId.toLowerCase();
    return catalog.find(
      (m) =>
        m.provider.toLowerCase() === lowerProvider &&
        (m.id.toLowerCase() === lowerId || m.name.toLowerCase() === lowerId),
    );
  }

  const lower = pattern.toLowerCase();
  return catalog.find(
    (m) => m.id.toLowerCase() === lower || m.name.toLowerCase() === lower,
  );
}

function resolveSelectorRecursive(
  selector: string,
  config: ParsedOmpModelConfig,
  registry: OmpModelRegistry,
  catalog: OmpModel[],
  visited = new Set<string>(),
): { model?: OmpModel; thinkingLevel?: ThinkingLevel; terminalSelector: string } {
  const trimmed = selector.trim();
  if (trimmed.startsWith("@")) {
    const roleName = trimmed.slice(1);
    if (visited.has(roleName)) {
      return { terminalSelector: trimmed };
    }
    visited.add(roleName);
    const mapped = config.modelRoles[roleName];
    if (mapped) {
      return resolveSelectorRecursive(mapped, config, registry, catalog, visited);
    }
    return { terminalSelector: trimmed };
  }

  const { modelPattern, thinkingLevel } = parseSelectorWithThinking(trimmed);
  const model = findModelByPattern(modelPattern, registry, catalog);
  return { model, thinkingLevel, terminalSelector: trimmed };
}

export function getTargetSpec(targetId: string): OmoTargetSpec | undefined {
  return OMO_TARGETS.find(
    (t) => t.targetId === targetId || t.agentName === targetId || t.configKey === targetId,
  );
}

export function getRawConfiguredSelector(
  target: OmoTargetSpec,
  config: ParsedOmpModelConfig,
): string | undefined {
  if (target.configKind === "modelRole") {
    return config.modelRoles[target.configKey];
  }
  return config.agentModelOverrides[target.configKey];
}

export function resolvePrimaryRoleModel(
  role: PrimaryRole,
  cwd: string,
  registry: OmpModelRegistry,
): ResolvedModelResult {
  const target = getTargetSpec(role);
  const config = readOmpModelConfig(cwd);
  const catalog = listAvailableChatModels(registry);

  if (!target) {
    return { selector: "@default", source: "fallback" };
  }

  const explicit = getRawConfiguredSelector(target, config);
  if (explicit) {
    const resolved = resolveSelectorRecursive(explicit, config, registry, catalog);
    if (resolved.model) {
      return {
        selector: explicit,
        source: "configured",
        model: resolved.model,
        thinkingLevel: resolved.thinkingLevel,
      };
    }
    return {
      selector: explicit,
      source: "configured",
      warning: `'${explicit}' modeli şu an keşfedilen modeller arasında bulunamadı.`,
    };
  }

  for (const candidate of target.defaultFallbackChain) {
    const resolved = resolveSelectorRecursive(candidate, config, registry, catalog);
    if (resolved.model) {
      return {
        selector: candidate,
        source: "fallback",
        model: resolved.model,
        thinkingLevel: resolved.thinkingLevel,
      };
    }
  }

  return {
    selector: target.defaultFallbackChain[target.defaultFallbackChain.length - 1] ?? "@default",
    source: "session",
  };
}

export function resolveSubagentSpawnOverride(
  agentName: string,
  cwd: string,
): { patterns: string[]; note: string } | undefined {
  const target = getTargetSpec(agentName);
  if (!target) return undefined;

  const config = readOmpModelConfig(cwd);
  const explicitOverride = config.agentModelOverrides[agentName];
  const isResolvableSelector = (entry: string): boolean => {
    if (!entry.startsWith("@")) return true;
    const roleKey = entry.slice(1);
    return Boolean(config.modelRoles[roleKey]);
  };

  const activeFallbacks = target.defaultFallbackChain.filter(isResolvableSelector);

  if (explicitOverride && isResolvableSelector(explicitOverride)) {
    return {
      patterns: [explicitOverride, ...activeFallbacks],
      note: `oh-my-omp override (${agentName} -> ${explicitOverride})`,
    };
  }

  if (target.configKind === "modelRole") {
    const roleVal = config.modelRoles[target.configKey];
    if (roleVal) {
      return {
        patterns: [`@${target.configKey}`, ...activeFallbacks],
        note: `oh-my-omp role (${agentName} -> @${target.configKey} [${roleVal}])`,
      };
    }
  }

  if (activeFallbacks.length > 0) {
    return {
      patterns: activeFallbacks,
      note: `oh-my-omp fallback chain (${agentName} -> ${activeFallbacks.join(" -> ")})`,
    };
  }

  return undefined;
}

export function describeCurrentMapping(
  target: OmoTargetSpec,
  cwd: string,
  registry: OmpModelRegistry,
): string {
  const config = readOmpModelConfig(cwd);
  const catalog = listAvailableChatModels(registry);
  const raw = getRawConfiguredSelector(target, config);

  if (raw) {
    const resolved = resolveSelectorRecursive(raw, config, registry, catalog);
    if (resolved.model) {
      const thinkBadge = resolved.thinkingLevel ? ` [${resolved.thinkingLevel}]` : "";
      return `Özel: ${raw} -> ${resolved.model.provider}/${resolved.model.id}${thinkBadge}`;
    }
    return `Özel: ${raw} (kayıtlı ama aktif listede değil)`;
  }

  for (const fallback of target.defaultFallbackChain) {
    const resolved = resolveSelectorRecursive(fallback, config, registry, catalog);
    if (resolved.model) {
      const thinkBadge = resolved.thinkingLevel ? ` [${resolved.thinkingLevel}]` : "";
      return `Otomatik (${fallback}) -> ${resolved.model.provider}/${resolved.model.id}${thinkBadge}`;
    }
  }

  return `Otomatik (${target.defaultFallbackChain.join(" -> ")}) -> oturum varsayılanı`;
}

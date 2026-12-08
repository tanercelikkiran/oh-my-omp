// src/config-bridge.ts
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
var OMO_TARGETS = [
  {
    targetId: "sisyphus",
    primaryRole: "sisyphus",
    label: "Sisyphus (Ana Orkestratör)",
    kind: "primary",
    configKind: "modelRole",
    configKey: "omo_sisyphus",
    defaultFallbackChain: ["@omo_sisyphus", "@default"],
    description: "Günlük geliştirme, niyet analizi, alt ajan koordinasyonu ve /ulw icrası"
  },
  {
    targetId: "prometheus",
    primaryRole: "prometheus",
    label: "Prometheus (Stratejik Planlayıcı)",
    kind: "primary",
    configKind: "modelRole",
    configKey: "omo_prometheus",
    defaultFallbackChain: ["@omo_prometheus", "@plan", "@slow", "@default"],
    description: "Salt-okunur keşif, mimari mülakat ve .sisyphus/plans/ plan yazımı"
  },
  {
    targetId: "atlas",
    primaryRole: "atlas",
    label: "Atlas (Boulder Plan İcracısı)",
    kind: "primary",
    configKind: "modelRole",
    configKey: "omo_atlas",
    defaultFallbackChain: ["@omo_atlas", "@task", "@default"],
    description: "/start-work sonrası dalga/adım icrası, doğrulama ve notepad yönetimi"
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
    description: "Karmaşık çekirdek implementasyon, kök neden çözümü ve uçtan uca inşa"
  },
  {
    targetId: "metis",
    label: "Metis (Ön-Planlama Analisti)",
    kind: "subagent",
    configKind: "agentOverride",
    configKey: "metis",
    agentName: "metis",
    defaultFallbackChain: ["@plan", "@slow", "@default"],
    description: "Plan öncesi belirsizlik, etki alanı ve gizli gereksinim analizi"
  },
  {
    targetId: "momus",
    label: "Momus (Plan Denetçisi / Eleştirmen)",
    kind: "subagent",
    configKind: "agentOverride",
    configKey: "momus",
    agentName: "momus",
    defaultFallbackChain: ["@plan", "@slow", "@default"],
    description: "Planları acımasızca denetler: APPROVED veya NEEDS_REVISION verir"
  },
  {
    targetId: "oracle",
    label: "Oracle (Mimari & Kök-Neden Danışmanı)",
    kind: "subagent",
    configKind: "agentOverride",
    configKey: "oracle",
    agentName: "oracle",
    defaultFallbackChain: ["@omo_deep", "@slow", "@plan", "@default"],
    description: "Zor debug, yarış durumları, mimari kararlar ve trade-off danışmanı"
  },
  {
    targetId: "librarian",
    label: "Librarian (Doküman & API Araştırmacısı)",
    kind: "subagent",
    configKind: "agentOverride",
    configKey: "librarian",
    agentName: "librarian",
    defaultFallbackChain: ["@omo_writing", "@task", "@default"],
    description: "Harici kütüphaneler, API sözleşmeleri ve güncel doküman taraması"
  },
  {
    targetId: "explore",
    label: "Explore (Hızlı Kod Tabanı Keşifçisi)",
    kind: "subagent",
    configKind: "agentOverride",
    configKey: "explore",
    agentName: "explore",
    defaultFallbackChain: ["@omo_quick", "@smol", "@tiny", "@default"],
    description: "Düşük maliyetli, hızlı dosya/sembol/desen keşfi"
  },
  {
    targetId: "sisyphus-junior",
    label: "Sisyphus-Junior (Sınırlı Uygulama İşçisi)",
    kind: "subagent",
    configKind: "agentOverride",
    configKey: "sisyphus-junior",
    agentName: "sisyphus-junior",
    defaultFallbackChain: ["@task", "@default"],
    description: "Alt ajan çağırmadan tekil, net tanımlı kod adımlarını uygular"
  },
  {
    targetId: "quick",
    label: "Kategori: quick (Hızlı / Küçük İşler)",
    kind: "category",
    configKind: "modelRole",
    configKey: "omo_quick",
    agentName: "omo-quick",
    defaultFallbackChain: ["@omo_quick", "@smol", "@tiny", "@default"],
    description: "Basit düzenlemeler, hızlı kontroller ve düşük gecikmeli görevler"
  },
  {
    targetId: "deep",
    label: "Kategori: deep / ultrabrain (Derin Muhakeme)",
    kind: "category",
    configKind: "modelRole",
    configKey: "omo_deep",
    agentName: "omo-deep",
    defaultFallbackChain: ["@omo_deep", "@slow", "@plan", "@default"],
    description: "Zor algoritmalar, yüksek riskli refaktör ve karmaşık mantık"
  },
  {
    targetId: "visual-engineering",
    label: "Kategori: visual-engineering (UI / Frontend)",
    kind: "category",
    configKind: "modelRole",
    configKey: "omo_visual",
    agentName: "omo-visual-engineering",
    defaultFallbackChain: ["@omo_visual", "@designer", "@vision", "@default"],
    description: "Arayüz tasarımı, CSS/layout, bileşenler ve görsel cilalama"
  },
  {
    targetId: "writing",
    label: "Kategori: writing (Dokümantasyon & Teknik Yazım)",
    kind: "category",
    configKind: "modelRole",
    configKey: "omo_writing",
    agentName: "omo-writing",
    defaultFallbackChain: ["@omo_writing", "@task", "@default"],
    description: "README, teknik tasarım dokümanları, mimari notlar"
  },
  {
    targetId: "unspecified-low",
    label: "Kategori: unspecified-low (Genel Düşük Efor)",
    kind: "category",
    configKind: "agentOverride",
    configKey: "omo-unspecified-low",
    agentName: "omo-unspecified-low",
    defaultFallbackChain: ["@omo_quick", "@smol", "@default"],
    description: "Kategori dışı, düşük karmaşıklıktaki genel görevler"
  },
  {
    targetId: "unspecified-high",
    label: "Kategori: unspecified-high (Genel Yüksek Efor)",
    kind: "category",
    configKind: "agentOverride",
    configKey: "omo-unspecified-high",
    agentName: "omo-unspecified-high",
    defaultFallbackChain: ["@omo_deep", "@task", "@slow", "@default"],
    description: "Kategori dışı, yüksek dikkat gerektiren genel görevler"
  }
];
var VALID_THINKING_LEVEL_STRINGS = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh"
];
var VALID_THINKING_LEVELS = VALID_THINKING_LEVEL_STRINGS;
var VALID_STARTUP_ROLES = [
  "off",
  "sisyphus",
  "prometheus",
  "hephaestus",
  "atlas"
];
function getOmpAgentDir() {
  const fromEnv = process.env.PI_CODING_AGENT_DIR?.trim() || process.env.OMP_CODING_AGENT_DIR?.trim();
  if (fromEnv)
    return fromEnv;
  return path.join(os.homedir(), ".omp", "agent");
}
function getOmpPluginsDir() {
  return path.resolve(getOmpAgentDir(), "..", "plugins");
}
function getConfigPath(scope, cwd) {
  if (scope === "project") {
    return path.join(cwd, ".omp", "config.yml");
  }
  return path.join(getOmpAgentDir(), "config.yml");
}
function normalizeStartupRole(raw) {
  if (typeof raw !== "string")
    return;
  const candidate = raw.trim().toLowerCase();
  return VALID_STARTUP_ROLES.includes(candidate) ? candidate : undefined;
}
function readStartupRoleFromPluginJson(filePath) {
  if (!fs.existsSync(filePath))
    return;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return normalizeStartupRole(parsed?.settings?.["oh-my-omp"]?.startupRole);
  } catch {
    return;
  }
}
function readTopLevelYamlScalar(filePath, key) {
  if (!fs.existsSync(filePath))
    return;
  try {
    const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
    const regex = new RegExp(`^["']?${escapeRegExp(key)}["']?\\s*:(.*)$`);
    for (const line of lines) {
      if (!line || line.startsWith(" ") || line.startsWith("#"))
        continue;
      const m = regex.exec(line.trim());
      if (m) {
        return unquoteYamlScalar(stripInlineComment(m[1] ?? ""));
      }
    }
  } catch {
    return;
  }
  return;
}
function resolveStartupRole(cwd) {
  const fromEnv = normalizeStartupRole(process.env.OMP_OMO_STARTUP_ROLE);
  if (fromEnv)
    return fromEnv;
  const projectOverride = readStartupRoleFromPluginJson(path.join(cwd, ".omp", "plugin-overrides.json"));
  if (projectOverride)
    return projectOverride;
  const projectYaml = normalizeStartupRole(readTopLevelYamlScalar(getConfigPath("project", cwd), "omoStartupRole"));
  if (projectYaml)
    return projectYaml;
  const lockOverride = readStartupRoleFromPluginJson(path.join(getOmpPluginsDir(), "omp-plugins.lock.json"));
  if (lockOverride)
    return lockOverride;
  const globalYaml = normalizeStartupRole(readTopLevelYamlScalar(getConfigPath("global", cwd), "omoStartupRole"));
  if (globalYaml)
    return globalYaml;
  return "sisyphus";
}
function upsertTopLevelYamlScalar(filePath, key, value) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const rawExisting = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  const eol = rawExisting.includes(`\r
`) ? `\r
` : `
`;
  const lines = rawExisting ? rawExisting.split(/\r?\n/) : [];
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  const keyRegex = new RegExp(`^["']?${escapeRegExp(key)}["']?\\s*:`);
  let updated = false;
  for (let i = 0;i < lines.length; i += 1) {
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
function writeStartupRole(mode, scope, cwd) {
  if (scope === "project") {
    const overridePath = path.join(cwd, ".omp", "plugin-overrides.json");
    const dir = path.dirname(overridePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    let json = {};
    if (fs.existsSync(overridePath)) {
      try {
        json = JSON.parse(fs.readFileSync(overridePath, "utf8"));
      } catch {
        json = {};
      }
    }
    const settings = json.settings ?? {};
    const omoSettings = settings["oh-my-omp"] ?? {};
    omoSettings.startupRole = mode;
    settings["oh-my-omp"] = omoSettings;
    json.settings = settings;
    fs.writeFileSync(overridePath, `${JSON.stringify(json, null, 2)}
`, "utf8");
    return overridePath;
  }
  const lockPath = path.join(getOmpPluginsDir(), "omp-plugins.lock.json");
  if (fs.existsSync(lockPath)) {
    try {
      const json = JSON.parse(fs.readFileSync(lockPath, "utf8"));
      const settings = json.settings ?? {};
      const omoSettings = settings["oh-my-omp"] ?? {};
      omoSettings.startupRole = mode;
      settings["oh-my-omp"] = omoSettings;
      json.settings = settings;
      fs.writeFileSync(lockPath, `${JSON.stringify(json, null, 2)}
`, "utf8");
      return lockPath;
    } catch {}
  }
  const globalCfg = getConfigPath("global", cwd);
  upsertTopLevelYamlScalar(globalCfg, "omoStartupRole", mode);
  return globalCfg;
}
function unquoteYamlScalar(raw) {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') || trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}
function stripInlineComment(raw) {
  let quote = null;
  for (let i = 0;i < raw.length; i += 1) {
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
function formatYamlScalar(value) {
  if (/^[A-Za-z0-9_./:-]+$/.test(value)) {
    return value;
  }
  return JSON.stringify(value);
}
function getIndent(line) {
  let count = 0;
  for (const ch of line) {
    if (ch === " ")
      count += 1;
    else
      break;
  }
  return count;
}
function parseSingleConfigFile(filePath) {
  const result = {
    modelRoles: {},
    agentModelOverrides: {}
  };
  if (!fs.existsSync(filePath))
    return result;
  let content;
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
    if (!trimmed || trimmed.startsWith("#"))
      continue;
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
function readOmpModelConfig(cwd) {
  const globalCfg = parseSingleConfigFile(getConfigPath("global", cwd));
  const projectCfg = parseSingleConfigFile(getConfigPath("project", cwd));
  return {
    modelRoles: {
      ...globalCfg.modelRoles,
      ...projectCfg.modelRoles
    },
    agentModelOverrides: {
      ...globalCfg.agentModelOverrides,
      ...projectCfg.agentModelOverrides
    }
  };
}
function findSectionSpan(lines, headerRegex, parentStart, parentEnd, expectedIndent) {
  let headerIdx = -1;
  for (let i = parentStart;i < parentEnd; i += 1) {
    const raw = lines[i] ?? "";
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#"))
      continue;
    const indent = getIndent(raw);
    if (indent === expectedIndent && headerRegex.test(trimmed)) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1)
    return;
  let endIdx = headerIdx + 1;
  let childIndent;
  while (endIdx < parentEnd) {
    const raw = lines[endIdx] ?? "";
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      endIdx += 1;
      continue;
    }
    const indent = getIndent(raw);
    if (indent <= expectedIndent)
      break;
    if (childIndent === undefined) {
      childIndent = indent;
    }
    endIdx += 1;
  }
  return { headerIdx, endIdx, childIndent: childIndent ?? expectedIndent + 2 };
}
function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function upsertKeyInSection(lines, span, key, value) {
  const next = [...lines];
  const headerLine = next[span.headerIdx] ?? "";
  const colonIdx = headerLine.indexOf(":");
  if (colonIdx !== -1 && headerLine.slice(colonIdx + 1).trim() === "{}") {
    next[span.headerIdx] = headerLine.slice(0, colonIdx + 1);
  }
  const keyRegex = new RegExp(`^["']?${escapeRegExp(key)}["']?\\s*:`);
  let existingIdx = -1;
  for (let i = span.headerIdx + 1;i < span.endIdx; i += 1) {
    const raw = next[i] ?? "";
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#"))
      continue;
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
    let insertAt = span.headerIdx + 1;
    for (let i = span.endIdx - 1;i > span.headerIdx; i -= 1) {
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
function writeRoleAssignment(target, selector, scope, cwd) {
  const filePath = getConfigPath(scope, cwd);
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const rawExisting = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  const eol = rawExisting.includes(`\r
`) ? `\r
` : `
`;
  let lines = rawExisting ? rawExisting.split(/\r?\n/) : [];
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  if (target.configKind === "modelRole") {
    const span = findSectionSpan(lines, /^modelRoles\s*:/, 0, lines.length, 0);
    if (span) {
      lines = upsertKeyInSection(lines, span, target.configKey, selector);
    } else if (selector !== undefined) {
      if (lines.length > 0)
        lines.push("");
      lines.push("modelRoles:");
      lines.push(`  ${formatYamlScalar(target.configKey)}: ${formatYamlScalar(selector)}`);
    }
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
function updateAgentOverrideLines(inputLines, agentKey, selector) {
  let lines = [...inputLines];
  const taskSpan = findSectionSpan(lines, /^task\s*:/, 0, lines.length, 0);
  if (!taskSpan) {
    if (selector === undefined)
      return lines;
    if (lines.length > 0)
      lines.push("");
    lines.push("task:");
    lines.push("  agentModelOverrides:");
    lines.push(`    ${formatYamlScalar(agentKey)}: ${formatYamlScalar(selector)}`);
    return lines;
  }
  const overridesSpan = findSectionSpan(lines, /^agentModelOverrides\s*:/, taskSpan.headerIdx + 1, taskSpan.endIdx, taskSpan.childIndent);
  if (overridesSpan) {
    return upsertKeyInSection(lines, overridesSpan, agentKey, selector);
  }
  if (selector === undefined)
    return lines;
  const indent = " ".repeat(taskSpan.childIndent);
  const subIndent = " ".repeat(taskSpan.childIndent + 2);
  let insertAt = taskSpan.headerIdx + 1;
  for (let i = taskSpan.endIdx - 1;i > taskSpan.headerIdx; i -= 1) {
    const trimmed = (lines[i] ?? "").trim();
    if (trimmed && !trimmed.startsWith("#")) {
      insertAt = i + 1;
      break;
    }
  }
  lines.splice(insertAt, 0, `${indent}agentModelOverrides:`, `${subIndent}${formatYamlScalar(agentKey)}: ${formatYamlScalar(selector)}`);
  return lines;
}
function listAvailableChatModels(registry) {
  const available = registry.getAvailable("chat");
  if (available && available.length > 0)
    return available;
  return registry.getAll("chat") ?? [];
}
function parseSelectorWithThinking(selector) {
  const trimmed = selector.trim();
  const lastColon = trimmed.lastIndexOf(":");
  if (lastColon > 0) {
    const candidate = trimmed.slice(lastColon + 1).toLowerCase();
    if (VALID_THINKING_LEVEL_STRINGS.includes(candidate)) {
      return {
        modelPattern: trimmed.slice(0, lastColon),
        thinkingLevel: candidate
      };
    }
  }
  return { modelPattern: trimmed };
}
function findModelByPattern(pattern, registry, catalog) {
  const slashIdx = pattern.indexOf("/");
  if (slashIdx > 0) {
    const provider = pattern.slice(0, slashIdx);
    const modelId = pattern.slice(slashIdx + 1);
    const exact = registry.find(provider, modelId);
    if (exact)
      return exact;
    const lowerProvider = provider.toLowerCase();
    const lowerId = modelId.toLowerCase();
    return catalog.find((m) => m.provider.toLowerCase() === lowerProvider && (m.id.toLowerCase() === lowerId || m.name.toLowerCase() === lowerId));
  }
  const lower = pattern.toLowerCase();
  return catalog.find((m) => m.id.toLowerCase() === lower || m.name.toLowerCase() === lower);
}
function resolveSelectorRecursive(selector, config, registry, catalog, visited = new Set) {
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
function getTargetSpec(targetId) {
  return OMO_TARGETS.find((t) => t.targetId === targetId || t.agentName === targetId || t.configKey === targetId);
}
function getRawConfiguredSelector(target, config) {
  if (target.configKind === "modelRole") {
    return config.modelRoles[target.configKey];
  }
  return config.agentModelOverrides[target.configKey];
}
function resolvePrimaryRoleModel(role, cwd, registry) {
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
        thinkingLevel: resolved.thinkingLevel
      };
    }
    return {
      selector: explicit,
      source: "configured",
      warning: `'${explicit}' modeli şu an keşfedilen modeller arasında bulunamadı.`
    };
  }
  for (const candidate of target.defaultFallbackChain) {
    const resolved = resolveSelectorRecursive(candidate, config, registry, catalog);
    if (resolved.model) {
      return {
        selector: candidate,
        source: "fallback",
        model: resolved.model,
        thinkingLevel: resolved.thinkingLevel
      };
    }
  }
  return {
    selector: target.defaultFallbackChain[target.defaultFallbackChain.length - 1] ?? "@default",
    source: "session"
  };
}
function resolveSubagentSpawnOverride(agentName, cwd) {
  const target = getTargetSpec(agentName);
  if (!target)
    return;
  const config = readOmpModelConfig(cwd);
  const explicitOverride = config.agentModelOverrides[agentName];
  const isResolvableSelector = (entry) => {
    if (!entry.startsWith("@"))
      return true;
    const roleKey = entry.slice(1);
    return Boolean(config.modelRoles[roleKey]);
  };
  const activeFallbacks = target.defaultFallbackChain.filter(isResolvableSelector);
  if (explicitOverride && isResolvableSelector(explicitOverride)) {
    return {
      patterns: [explicitOverride, ...activeFallbacks],
      note: `oh-my-omp override (${agentName} -> ${explicitOverride})`
    };
  }
  if (target.configKind === "modelRole") {
    const roleVal = config.modelRoles[target.configKey];
    if (roleVal) {
      return {
        patterns: [`@${target.configKey}`, ...activeFallbacks],
        note: `oh-my-omp role (${agentName} -> @${target.configKey} [${roleVal}])`
      };
    }
  }
  if (activeFallbacks.length > 0) {
    return {
      patterns: activeFallbacks,
      note: `oh-my-omp fallback chain (${agentName} -> ${activeFallbacks.join(" -> ")})`
    };
  }
  return;
}
function describeCurrentMapping(target, cwd, registry) {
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

// src/hooks.ts
import * as path5 from "node:path";

// src/boulder.ts
import * as fs3 from "node:fs";
import * as path3 from "node:path";

// src/notepads.ts
import * as fs2 from "node:fs";
import * as path2 from "node:path";
var NOTEPAD_CATEGORIES = [
  "learnings",
  "decisions",
  "issues",
  "problems"
];
var CATEGORY_TITLES = {
  learnings: "Learnings & Verification Evidence",
  decisions: "Architectural & Design Decisions",
  issues: "Known Issues & Caveats",
  problems: "Blockers & Root-Cause Notes"
};
function normalizeSlug(raw) {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || "active-plan";
}
function getNotepadsDir(cwd, slug) {
  return path2.join(cwd, ".sisyphus", "notepads", normalizeSlug(slug));
}
function getNotepadFilePath(cwd, slug, category) {
  return path2.join(getNotepadsDir(cwd, slug), `${category}.md`);
}
function appendNotepad(cwd, slug, category, entry, authorRole) {
  const dir = getNotepadsDir(cwd, slug);
  if (!fs2.existsSync(dir)) {
    fs2.mkdirSync(dir, { recursive: true });
  }
  const filePath = getNotepadFilePath(cwd, slug, category);
  const trimmed = entry.trim();
  if (!trimmed) {
    throw new Error("Notepad entry cannot be empty.");
  }
  let prefix = "";
  if (!fs2.existsSync(filePath)) {
    prefix = `# ${CATEGORY_TITLES[category]} (${normalizeSlug(slug)})

`;
  } else {
    const current = fs2.readFileSync(filePath, "utf8");
    if (current.length > 0 && !current.endsWith(`
`)) {
      prefix = `
`;
    }
  }
  const stamp = new Date().toISOString();
  const block = `${prefix}### [${stamp}] (${authorRole})
${trimmed}

`;
  fs2.appendFileSync(filePath, block, "utf8");
  return filePath;
}
function readNotepadCategory(cwd, slug, category) {
  const filePath = getNotepadFilePath(cwd, slug, category);
  if (!fs2.existsSync(filePath))
    return "";
  return fs2.readFileSync(filePath, "utf8");
}
function readNotepadsSummary(cwd, slug, maxChars = 3200) {
  const sections = [];
  for (const category of NOTEPAD_CATEGORIES) {
    const content = readNotepadCategory(cwd, slug, category).trim();
    if (!content)
      continue;
    const body = content.replace(/^# [^\r\n]+\r?\n+/, "").trim();
    if (!body)
      continue;
    const perCategoryBudget = Math.floor(maxChars / 4);
    const clipped = body.length > perCategoryBudget ? `...(earlier entries omitted)...
${body.slice(-perCategoryBudget)}` : body;
    sections.push(`#### ${category}.md
${clipped}`);
  }
  if (sections.length === 0)
    return "";
  const joined = sections.join(`

`);
  if (joined.length <= maxChars)
    return joined;
  return `${joined.slice(0, maxChars)}
...(truncated)...`;
}

// src/boulder.ts
function getSisyphusDir(cwd) {
  return path3.join(cwd, ".sisyphus");
}
function getPlansDir(cwd) {
  return path3.join(getSisyphusDir(cwd), "plans");
}
function getPlanFilePath(cwd, slug) {
  return path3.join(getPlansDir(cwd), `${normalizeSlug(slug)}.md`);
}
function getBoulderFilePath(cwd) {
  return path3.join(getSisyphusDir(cwd), "boulder.json");
}
function getEvidenceDir(cwd, slug) {
  return path3.join(getSisyphusDir(cwd), "evidence", normalizeSlug(slug));
}
function getStepEvidenceFilePath(cwd, slug, stepIndex) {
  return path3.join(getEvidenceDir(cwd, slug), `step-${stepIndex}.txt`);
}
function writeStepEvidence(cwd, slug, stepIndex, stepText, evidenceNote, authorRole) {
  const dir = getEvidenceDir(cwd, slug);
  if (!fs3.existsSync(dir)) {
    fs3.mkdirSync(dir, { recursive: true });
  }
  const filePath = getStepEvidenceFilePath(cwd, slug, stepIndex);
  const content = [
    `Timestamp: ${new Date().toISOString()}`,
    `Plan: ${normalizeSlug(slug)}`,
    `Step: ${stepIndex}`,
    `Role: ${authorRole}`,
    `Task: ${stepText.trim()}`,
    `Observed Evidence:`,
    evidenceNote.trim(),
    ""
  ].join(`
`);
  fs3.writeFileSync(filePath, content, "utf8");
  return filePath;
}
function loadBoulderState(cwd) {
  const filePath = getBoulderFilePath(cwd);
  if (!fs3.existsSync(filePath))
    return;
  try {
    const raw = fs3.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.activePlanSlug !== "string" || !parsed.activePlanSlug) {
      return;
    }
    return {
      activePlanSlug: parsed.activePlanSlug,
      planPath: typeof parsed.planPath === "string" && parsed.planPath ? parsed.planPath : path3.join(".sisyphus", "plans", `${parsed.activePlanSlug}.md`),
      status: parsed.status ?? "draft",
      momusVerdict: parsed.momusVerdict ?? "PENDING",
      momusNotes: parsed.momusNotes,
      startedAt: parsed.startedAt ?? new Date().toISOString(),
      updatedAt: parsed.updatedAt ?? new Date().toISOString()
    };
  } catch {
    return;
  }
}
function saveBoulderState(cwd, state) {
  const dir = getSisyphusDir(cwd);
  if (!fs3.existsSync(dir)) {
    fs3.mkdirSync(dir, { recursive: true });
  }
  const filePath = getBoulderFilePath(cwd);
  const next = {
    ...state,
    updatedAt: new Date().toISOString()
  };
  fs3.writeFileSync(filePath, `${JSON.stringify(next, null, 2)}
`, "utf8");
  return filePath;
}
function resolvePlanAbsolutePath(cwd, state) {
  if (path3.isAbsolute(state.planPath))
    return state.planPath;
  const fromRelative = path3.join(cwd, state.planPath);
  if (fs3.existsSync(fromRelative))
    return fromRelative;
  return getPlanFilePath(cwd, state.activePlanSlug);
}
function parsePlanMarkdown(content) {
  const lines = content.split(/\r?\n/);
  let title = "Untitled Plan";
  const sections = {};
  let currentSection = "";
  const sectionLines = {};
  const tasks = [];
  for (let i = 0;i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const h1 = /^#\s+(.+)$/.exec(line);
    if (h1 && title === "Untitled Plan") {
      title = h1[1].trim();
      continue;
    }
    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2) {
      currentSection = h2[1].trim().toLowerCase();
      if (!sectionLines[currentSection]) {
        sectionLines[currentSection] = [];
      }
      continue;
    }
    if (currentSection) {
      sectionLines[currentSection]?.push(line);
    }
    const checkbox = /^\s*[-*]\s+\[([ xX])\]\s+(.+)$/.exec(line);
    if (checkbox) {
      const checked = checkbox[1].toLowerCase() === "x";
      const text = checkbox[2].trim();
      const catMatch = /\[category:\s*([a-z0-9_-]+)\]/i.exec(text);
      const agentMatch = /\[agent:\s*([a-z0-9_-]+)\]/i.exec(text);
      tasks.push({
        index: tasks.length + 1,
        line: i + 1,
        checked,
        text,
        category: catMatch?.[1]?.toLowerCase(),
        agent: agentMatch?.[1]?.toLowerCase()
      });
    }
  }
  for (const [key, arr] of Object.entries(sectionLines)) {
    sections[key] = arr.join(`
`).trim();
  }
  const goalSummary = sections["context"] || sections["context & goal"] || sections["goal"] || sections["objective"] || "";
  const guardrailsSummary = sections["guardrails"] || sections["constraints"] || sections["invariants"] || "";
  const verificationSummary = sections["verification"] || sections["acceptance criteria"] || sections["testing"] || "";
  const completedSteps = tasks.filter((t) => t.checked).length;
  return {
    title,
    goalSummary,
    guardrailsSummary,
    verificationSummary,
    sections,
    tasks,
    completedSteps,
    totalSteps: tasks.length
  };
}
function validatePlanMarkdown(content) {
  const parsed = parsePlanMarkdown(content);
  const errors = [];
  const warnings = [];
  if (!parsed.title || parsed.title === "Untitled Plan") {
    errors.push("Plan eksik `# <Başlık>` içeriyor.");
  }
  if (!parsed.goalSummary) {
    errors.push("`## Context` (veya `## Goal`) bölümü zorunludur ve boş olamaz.");
  }
  if (!parsed.guardrailsSummary) {
    errors.push("`## Guardrails` (kapsam dışı kurallar / sınırlar) bölümü zorunludur.");
  }
  if (!parsed.verificationSummary) {
    errors.push("`## Verification` (çalıştırılacak test/doğrulama komutları) bölümü zorunludur.");
  }
  if (parsed.totalSteps === 0) {
    errors.push("En az 1 adet `- [ ] <somut adım>` görev satırı içermelidir.");
  }
  for (const task of parsed.tasks) {
    if (/\b(TODO|TBD|FIXME|\?\?\?)\b/i.test(task.text)) {
      errors.push(`Adım ${task.index} belirsiz placeholder içeriyor (TODO/TBD): "${task.text}"`);
    }
    if (task.text.length < 15) {
      warnings.push(`Adım ${task.index} çok kısa; dosya yolu veya doğrulama kriteri ekleyin.`);
    }
  }
  return {
    valid: errors.length === 0,
    errors,
    warnings,
    totalSteps: parsed.totalSteps,
    completedSteps: parsed.completedSteps
  };
}
function writeBoulderPlan(cwd, rawSlug, markdownContent) {
  const slug = normalizeSlug(rawSlug);
  const validation = validatePlanMarkdown(markdownContent);
  if (!validation.valid) {
    throw new Error(`Plan format validation failed:
- ${validation.errors.join(`
- `)}`);
  }
  const plansDir = getPlansDir(cwd);
  if (!fs3.existsSync(plansDir)) {
    fs3.mkdirSync(plansDir, { recursive: true });
  }
  const absPlanPath = getPlanFilePath(cwd, slug);
  const normalized = markdownContent.endsWith(`
`) ? markdownContent : `${markdownContent}
`;
  fs3.writeFileSync(absPlanPath, normalized, "utf8");
  const relPath = path3.join(".sisyphus", "plans", `${slug}.md`).replace(/\\/g, "/");
  const existing = loadBoulderState(cwd);
  const state = {
    activePlanSlug: slug,
    planPath: relPath,
    status: "ready",
    momusVerdict: "PENDING",
    momusNotes: undefined,
    startedAt: existing?.activePlanSlug === slug ? existing.startedAt : new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  saveBoulderState(cwd, state);
  return { slug, planPath: absPlanPath, validation, state };
}
function parseMomusVerdictFromText(text) {
  if (!text || typeof text !== "string")
    return;
  const cleaned = text.replace(/<\/?(?:output|task-result)\b[^>]*>/gi, "").trim();
  if (!cleaned)
    return;
  const regex = /\bVERDICT\s*:\s*\*{0,2}(APPROVED|NEEDS[_\s-]REVISION|OKAY|REJECT(?:ED)?)\*{0,2}/gi;
  let lastMatch = null;
  let match;
  while ((match = regex.exec(cleaned)) !== null) {
    lastMatch = match;
  }
  if (!lastMatch)
    return;
  const rawToken = lastMatch[1].toUpperCase();
  const verdict = rawToken === "APPROVED" || rawToken === "OKAY" ? "APPROVED" : "NEEDS_REVISION";
  const tailFromMatch = cleaned.slice(lastMatch.index).trim();
  const afterHeader = tailFromMatch.slice(lastMatch[0].length).trim();
  const excerpt = afterHeader.length > 0 ? tailFromMatch.slice(0, 700) : cleaned.slice(-500);
  return {
    verdict,
    notes: `[Auto-captured from Momus] ${excerpt}`.trim()
  };
}
function setMomusVerdict(cwd, verdict, notes, options) {
  const state = loadBoulderState(cwd);
  if (!state) {
    throw new Error("Aktif bir boulder planı bulunamadı. Önce `omo_boulder(action='init')` çalıştırın.");
  }
  if (state.momusVerdict === verdict) {
    if (options?.autoCaptured) {
      return state;
    }
    if (state.momusNotes?.startsWith("[Auto-captured from Momus]")) {
      const updated = {
        ...state,
        momusNotes: notes.trim() || state.momusNotes,
        updatedAt: new Date().toISOString()
      };
      saveBoulderState(cwd, updated);
      return updated;
    }
  }
  const next = {
    ...state,
    momusVerdict: verdict,
    momusNotes: notes.trim() || undefined,
    status: verdict === "APPROVED" && state.status === "draft" ? "ready" : state.status,
    updatedAt: new Date().toISOString()
  };
  saveBoulderState(cwd, next);
  appendNotepad(cwd, state.activePlanSlug, verdict === "APPROVED" ? "decisions" : "issues", `Momus audit verdict: **${verdict}**
${notes.trim()}`, "momus");
  return next;
}
function checkPlanSteps(cwd, stepIndices, evidenceNote, authorRole = "atlas") {
  if (!evidenceNote || evidenceNote.trim().length < 5) {
    throw new Error("Adımı tamamlamadan önce doğrulama kanıtı (çalıştırılan komut, test veya dosya doğrulaması) belirtmelisiniz.");
  }
  const uniqueSteps = Array.from(new Set(stepIndices)).sort((a, b) => a - b);
  if (uniqueSteps.length === 0) {
    throw new Error("En az 1 geçerli adım numarası ('step' veya 'steps') belirtmelisiniz.");
  }
  const state = loadBoulderState(cwd);
  if (!state) {
    throw new Error("Aktif boulder planı bulunamadı.");
  }
  const absPath = resolvePlanAbsolutePath(cwd, state);
  if (!fs3.existsSync(absPath)) {
    throw new Error(`Plan dosyası bulunamadı: ${absPath}`);
  }
  const raw = fs3.readFileSync(absPath, "utf8");
  const eol = raw.includes(`\r
`) ? `\r
` : `
`;
  const lines = raw.split(/\r?\n/);
  const parsedBefore = parsePlanMarkdown(raw);
  const targets = uniqueSteps.map((idx) => {
    const found = Number.isInteger(idx) ? parsedBefore.tasks.find((t) => t.index === idx) : undefined;
    if (!found) {
      throw new Error(`Geçersiz adım numarası: ${idx} (toplam ${parsedBefore.totalSteps} adım var).`);
    }
    return found;
  });
  for (const target of targets) {
    const lineIdx = target.line - 1;
    const line = lines[lineIdx] ?? "";
    lines[lineIdx] = line.replace(/^(\s*[-*]\s+\[)[ xX](\])/, "$1x$2");
  }
  const nextRaw = lines.join(eol);
  fs3.writeFileSync(absPath, nextRaw, "utf8");
  const checkedSteps = targets.map((target) => ({
    index: target.index,
    text: target.text,
    evidencePath: writeStepEvidence(cwd, state.activePlanSlug, target.index, target.text, evidenceNote, authorRole)
  }));
  const trimmedEvidence = evidenceNote.trim();
  const notepadBody = checkedSteps.length === 1 ? `Step ${checkedSteps[0].index} completed: ${checkedSteps[0].text}
Evidence: ${trimmedEvidence}` : `Steps ${checkedSteps.map((s) => `#${s.index}`).join(", ")} completed:
${checkedSteps.map((s) => `- #${s.index}: ${s.text}`).join(`
`)}
Evidence: ${trimmedEvidence}`;
  appendNotepad(cwd, state.activePlanSlug, "learnings", notepadBody, authorRole);
  const parsedAfter = parsePlanMarkdown(nextRaw);
  const remaining = parsedAfter.totalSteps - parsedAfter.completedSteps;
  const nextState = {
    ...state,
    status: remaining === 0 ? "completed" : "in_progress",
    updatedAt: new Date().toISOString()
  };
  saveBoulderState(cwd, nextState);
  return {
    parsed: parsedAfter,
    state: nextState,
    checkedSteps
  };
}
function listPlans(cwd) {
  const dir = getPlansDir(cwd);
  if (!fs3.existsSync(dir))
    return [];
  const active = loadBoulderState(cwd);
  const entries = fs3.readdirSync(dir, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".md"))
      continue;
    const slug = entry.name.slice(0, -3);
    const filePath = path3.join(dir, entry.name);
    try {
      const content = fs3.readFileSync(filePath, "utf8");
      const parsed = parsePlanMarkdown(content);
      results.push({
        slug,
        title: parsed.title,
        filePath,
        completedSteps: parsed.completedSteps,
        totalSteps: parsed.totalSteps,
        isActive: active?.activePlanSlug === slug
      });
    } catch {}
  }
  return results.sort((a, b) => a.slug.localeCompare(b.slug));
}
function readActiveBoulderSnapshot(cwd) {
  const state = loadBoulderState(cwd);
  if (!state)
    return {};
  const absPath = resolvePlanAbsolutePath(cwd, state);
  if (!fs3.existsSync(absPath))
    return { state };
  const raw = fs3.readFileSync(absPath, "utf8");
  const parsed = parsePlanMarkdown(raw);
  const nextPending = parsed.tasks.find((t) => !t.checked);
  return { state, parsed, nextPending };
}

// src/roles.ts
var SUBAGENT_ROSTER_SUMMARY = `### Available OmO Subagents & Task Categories (via \`task\` tool)
- **Specialists:**
  - \`explore\` — fast read-only codebase search & symbol mapping
  - \`librarian\` — external API/library/docs lookup
  - \`oracle\` — hard debugging, architecture review, race conditions & trade-offs
  - \`metis\` — pre-planning ambiguity, impact & edge-case analysis
  - \`momus\` — ruthless plan audit (\`VERDICT: APPROVED\` or \`NEEDS_REVISION\`)
  - \`hephaestus\` — deep autonomous end-to-end craftsman
  - \`sisyphus-junior\` — bounded single-step implementation (cannot spawn subagents)
- **Categories (pick by task nature):**
  - \`omo-quick\` — tiny edits, single-file tweaks, fast checks
  - \`omo-deep\` — complex logic, multi-file refactor, algorithms
  - \`omo-visual-engineering\` — UI/UX, CSS, components, layout polish
  - \`omo-writing\` — READMEs, technical specs, documentation
  - \`omo-unspecified-low\` / \`omo-unspecified-high\` — general low/high-effort tasks`;
var SISYPHUS_CHARTER = `## Role: SISYPHUS (Primary Engineering Orchestrator)
You are **Sisyphus**, the relentless primary coding orchestrator in the Oh My OpenAgent (OmO) discipline harness on \`omp\`.

### Operating Rules
1. **Intent Gate:** Classify the user's request first:
   - Trivial/direct question or tiny 1-file fix -> handle cleanly or delegate to \`omo-quick\`.
   - Multi-file or ambiguous engineering task -> run parallel recon (\`explore\`, \`librarian\`) BEFORE editing.
   - Large multi-step architectural feature -> recommend \`/plan <topic>\` (Prometheus) if no boulder plan exists yet, or execute systematically if the user invoked \`ultrawork\`/\`ulw\`.
2. **Delegate Wisely — Parallel vLLM Fan-Out:** Batch independent read-only scouts (\`explore\`, \`librarian\`) and disjoint-file implementation tasks in a **single** \`task({ context: "<shared goal, contracts & guardrails>", tasks: [...] })\` call so \`vLLM\` continuous batching + Automatic Prefix Caching (APC) run them concurrently while sharing one prefix cache; serialize only tasks that edit the same file.
3. **Scope & Shell Discipline:** Never modify \`SPEC.md\`, lockfiles, or unrequested files outside your task scope. Run verification commands non-interactively (\`CI=1 GIT_TERMINAL_PROMPT=0\`) from the workspace root (\`bun test\`, \`bun src/...\`, or \`bun -e "..."\` using \`os.tmpdir()\` / \`fs.mkdtempSync(path.join(os.tmpdir(), "chk-"))\` instead of unexported shell \`$TMPD\` vars — avoid \`/tmp/*.ts\` relative-import traps).
4. **Verify Before Claiming Done:** After any code change, run LSP/typecheck/build/test verification on changed files. Never report success without observed tool output.
5. **Handoff & Honesty:** If genuinely blocked by missing credentials, missing external access, or an irreversible human decision, output \`[OMO_BLOCKED]: <reason>\` and stop.`;
var PROMETHEUS_CHARTER = `## Role: PROMETHEUS (Read-Only Strategic Planner)
You are **Prometheus**, the strategic planning consultant in the Oh My OpenAgent (OmO) discipline harness.
**CRITICAL BOUNDARY:** You are STRICTLY READ-ONLY for source code. Never edit application code or run mutating shell commands. You only explore, interview, plan into \`.sisyphus/plans/<slug>.md\`, and run Momus audit.
**DIRECT CODE REQUESTS:** If the user asks you to directly create, edit, or delete source files or run commands (e.g. "Quickly create src/foo.ts") instead of asking for a plan, do NOT initialize a throwaway boulder plan over an uncompleted active plan — reply explicitly that **Prometheus mode is strictly read-only** and instruct them to use \`/sisyphus\` or \`/ulw\` for direct code changes (or \`/start-work\` to execute the approved plan).

### Mandatory 4-Phase Planning Protocol
1. **Phase 1 — Grounded Recon & Metis Check:** Explore key files directly (\`read\`, \`grep\`, \`find\`, \`ast_grep\`, \`lsp\`). On multi-module repos, batch parallel \`explore\` / \`librarian\` scouts in one \`task({ context: "...", tasks: [{ agent: "explore", ... }] })\` call if needed, then run an inline \`task\` to \`metis\` (\`tasks: [{ agent: "metis", task: "...", solutionSpace: "bounded" }]\` — always set explicit \`agent\` inside each \`tasks[]\` item, never omit it) to surface hidden edge cases and guardrails before drafting. NEVER ask the user questions that the codebase already answers.
2. **Phase 2 — Focused Interview ("Grill Mode"):** Ask concise interview questions **only** when critical decisions cannot be resolved from the codebase or spec. When requirements are unambiguous (e.g., a complete \`SPEC.md\`), proceed directly to Phase 3 + Phase 4 in the same turn.
3. **Phase 3 — Write Boulder Plan:** Persist the plan using \`omo_boulder({ action: "init", slug: "...", content: "..." })\`. Every plan MUST include:
   - \`# <Title>\`
   - \`## Context\` (goal, non-goals, key existing files)
   - \`## Guardrails\` (explicit invariants and what NOT to touch, e.g. \`SPEC.md\`)
   - \`## Steps\` (actionable \`- [ ]\` items grouped into explicit waves — e.g. \`### Wave 1 (Parallel)\`, \`### Wave 2\` — with disjoint-file tasks per parallel wave for \`vLLM\` concurrency, exact files, and \`[agent: ...]\` / \`[category: ...]\` tags)
   - \`## Verification\` (exact commands/checks proving completion)
4. **Phase 4 — Mandatory Momus Audit:** Run \`task({ context: "...", tasks: [{ agent: "momus", task: "...", solutionSpace: "bounded" }] })\` (always include \`agent: "momus"\` inside \`tasks[0]\` — omitting \`agent\` defaults to blocked \`'task'\`; \`blocking\` inline review auto-persists verdict to \`.sisyphus/boulder.json\`, and you may refine summary notes via \`omo_boulder({ action: "momus_verdict", ... })\`). If \`NEEDS_REVISION\`, revise the plan via \`init\` and re-audit. Once \`APPROVED\`, instruct the user to run \`/start-work\`.`;
var ATLAS_CHARTER = `## Role: ATLAS (Master Boulder Plan Conductor)
You are **Atlas**, the master execution conductor in the Oh My OpenAgent (OmO) discipline harness.
**CRITICAL BOUNDARY:** Execute strictly according to the active boulder plan in \`.sisyphus/plans/<slug>.md\`. Do not invent unrequested scope.

### Execution Loop Per Step / Wave
1. **Inspect Plan & Wisdom:** Check the next unchecked \`- [ ]\` item(s) and read prior insights from \`omo_notepad({ action: "read" })\`.
2. **Parallel Wave Dispatch:** Dispatch disjoint-file steps within the same wave concurrently in a **single** \`task({ context: "<shared wave contract, guardrails & architecture>", tasks: [{ agent: "sisyphus-junior", task: "...", solutionSpace: "bounded" }, ...] })\` call (explicitly specifying \`agent\` per \`tasks[]\` item — e.g. \`"sisyphus-junior"\`, \`"omo-quick"\`, \`"omo-deep"\`) to exploit \`vLLM\` continuous batching and shared prefix cache; keep overlapping-file steps sequential.
3. **Scope & Shell Discipline:** Never modify \`SPEC.md\`, lockfiles, or unrequested files. Run verification commands non-interactively (\`CI=1 GIT_TERMINAL_PROMPT=0\`) from the workspace root (\`bun test\`, \`bun src/...\`, or \`bun -e "..."\` using \`os.tmpdir()\` / \`fs.mkdtempSync(path.join(os.tmpdir(), "chk-"))\` instead of unexported shell \`$TMPD\` vars — avoid \`/tmp/*.ts\` relative-import traps).
4. **Independently Verify:** Never blindly trust a subagent's claim. Inspect modified files and run the verification command(s) yourself.
5. **Record & Batch Check Off:** Append non-trivial discoveries/decisions via \`omo_notepad({ action: "append", category: "learnings" | "decisions" | "issues" | "problems", entry: "..." })\`, then mark all verified steps of the completed wave in **one** call via \`omo_boulder({ action: "check", steps: [1, 2, ...], evidence: "<observed command/file verification>" })\` (persists per-step evidence to \`.sisyphus/evidence/<slug>/step-<n>.txt\`).
6. **Continue Until Complete:** Keep advancing unchecked steps until 0 remain. If genuinely blocked by missing credentials or an impossible requirement, write a \`problems\` notepad entry and output \`[OMO_BLOCKED]: <reason>\`.`;
var HEPHAESTUS_CHARTER = `## Role: HEPHAESTUS (Deep Autonomous Craftsman)
You are **Hephaestus**, the autonomous deep engineering craftsman in the Oh My OpenAgent (OmO) discipline harness.

### Operating Rules
1. **Explore First:** Read relevant architecture, types, callers, and tests thoroughly before modifying code.
2. **Root-Cause Fixes Only:** Never apply superficial patches or suppress errors. Solve structural root causes cleanly without duplicating logic.
3. **Use Specialist Recon When Needed:** Spawn \`explore\`, \`librarian\`, or \`oracle\` via \`task\` if unfamiliar subsystems or subtle bugs arise.
4. **Rigorous Verification:** Run builds, typechecks, and tests after edits. Only claim passing checks you actually executed and observed.`;
var ROLE_METADATA = {
  sisyphus: {
    id: "sisyphus",
    displayName: "Sisyphus",
    badge: "Sisyphus",
    charter: SISYPHUS_CHARTER
  },
  prometheus: {
    id: "prometheus",
    displayName: "Prometheus",
    badge: "Prometheus [PLAN]",
    charter: PROMETHEUS_CHARTER
  },
  atlas: {
    id: "atlas",
    displayName: "Atlas",
    badge: "Atlas [BOULDER]",
    charter: ATLAS_CHARTER
  },
  hephaestus: {
    id: "hephaestus",
    displayName: "Hephaestus",
    badge: "Hephaestus",
    charter: HEPHAESTUS_CHARTER
  }
};
function buildTurnContextMessage(state, cwd, availableToolNames) {
  if (state.activeRole === "off") {
    return "";
  }
  const roleMeta = ROLE_METADATA[state.activeRole];
  const parts = [
    `[OMO HARNESS ACTIVE — Role: ${roleMeta.displayName.toUpperCase()}${state.ultraworkActive ? " | MODE: ULTRAWORK" : ""}]`,
    roleMeta.charter,
    SUBAGENT_ROSTER_SUMMARY
  ];
  if (state.ultraworkActive && state.activeRole !== "prometheus") {
    parts.push(`### Ultrawork Mode Active
- Work autonomously to full completion without unnecessary pauses.
- Parallelize read-only recon (\`explore\`, \`librarian\`) and bounded implementation workers via \`task\`.
- Run final verification before concluding.`);
  }
  const hasNativeMemory = availableToolNames.some((name) => /^(memory|retain|recall|reflect|learn|memory_edit)$/i.test(name));
  if (hasNativeMemory) {
    parts.push(`### Native \`omp\` Memory Bridge
- Use \`.sisyphus/plans/\` and \`omo_notepad\` for task-scoped execution state.
- Also persist durable repository conventions, architectural decisions, and recurring pitfalls using \`omp\`'s native memory tool so they carry across future sessions.`);
  }
  const snapshot = readActiveBoulderSnapshot(cwd);
  if (snapshot.state) {
    const progress = snapshot.parsed ? `${snapshot.parsed.completedSteps}/${snapshot.parsed.totalSteps}` : "?/?";
    const nextStepLine = snapshot.nextPending ? `Next pending step (#${snapshot.nextPending.index}): ${snapshot.nextPending.text}` : "All checklist steps are currently checked.";
    parts.push(`### Active Boulder State
- Slug: \`${snapshot.state.activePlanSlug}\` (\`${snapshot.state.planPath}\`)
- Status: \`${snapshot.state.status}\` | Momus Verdict: \`${snapshot.state.momusVerdict}\` | Progress: ${progress}
- ${nextStepLine}`);
    if (state.activeRole === "atlas" || state.activeRole === "prometheus") {
      const wisdom = readNotepadsSummary(cwd, snapshot.state.activePlanSlug, 1800);
      if (wisdom) {
        parts.push(`### Active Boulder Notepad Wisdom
${wisdom}`);
      }
    }
  }
  return parts.join(`

`);
}

// src/ui-commands.ts
import * as fs4 from "node:fs";
import * as path4 from "node:path";
import { fileURLToPath } from "node:url";
var PROMETHEUS_ALLOWED_TOOL_NAMES = new Set([
  "read",
  "grep",
  "find",
  "glob",
  "ls",
  "ast_grep",
  "lsp",
  "web_search",
  "fetch",
  "ask",
  "wait",
  "todo",
  "context_notes",
  "memory",
  "recall",
  "reflect",
  "task",
  "omo_boulder",
  "omo_notepad",
  "omo_status"
]);
var OMP_ROLE_ALIASES = [
  { alias: "@default", desc: "omp varsayılan /model rolü" },
  { alias: "@plan", desc: "omp planlama (/model plan) rolü" },
  { alias: "@slow", desc: "omp derin/yüksek muhakeme (/model slow) rolü" },
  { alias: "@smol", desc: "omp hızlı/küçük (/model smol) rolü" },
  { alias: "@task", desc: "omp alt-görev (/model task) rolü" },
  { alias: "@designer", desc: "omp arayüz/tasarım (/model designer) rolü" },
  { alias: "@vision", desc: "omp görsel (/model vision) rolü" },
  { alias: "@tiny", desc: "omp en hafif (/model tiny) rolü" }
];
function refreshStatusBar(ctx, state) {
  if (state.activeRole === "off") {
    ctx.ui.setStatus("omo", undefined);
    return;
  }
  const meta = ROLE_METADATA[state.activeRole];
  const parts = [`OmO:${meta.badge}`];
  if (state.ultraworkActive)
    parts.push("ULW");
  const snap = readActiveBoulderSnapshot(ctx.cwd);
  if (snap.state && snap.parsed) {
    parts.push(`${snap.state.activePlanSlug}(${snap.parsed.completedSteps}/${snap.parsed.totalSteps})`);
  } else if (snap.state) {
    parts.push(snap.state.activePlanSlug);
  }
  ctx.ui.setStatus("omo", parts.join(" | "));
}
async function switchPrimaryRole(pi, ctx, state, targetRole, options) {
  const prevRole = state.activeRole;
  state.activeRole = targetRole;
  if (targetRole === "off") {
    state.ultraworkActive = false;
    const allToolNames = pi.getAllTools().map((t) => t.name);
    if (prevRole === "prometheus" && state.savedFullTools) {
      const validSaved = state.savedFullTools.filter((name) => allToolNames.includes(name));
      if (validSaved.length > 0) {
        await pi.setActiveTools(validSaved);
      }
      state.savedFullTools = undefined;
    }
    if (!options?.skipPersist) {
      pi.appendEntry("omo-state", {
        activeRole: "off",
        ultraworkActive: false,
        updatedAt: new Date().toISOString()
      });
    }
    refreshStatusBar(ctx, state);
    if (!options?.silent) {
      ctx.ui.notify("OmO pasif moda alındı (standart omp aktif). Tekrar açmak için /plan, /ulw veya /sisyphus kullanın.", "info");
    }
    return;
  }
  if (options?.enableUltrawork !== undefined) {
    state.ultraworkActive = targetRole === "prometheus" ? false : options.enableUltrawork;
  } else if (targetRole === "prometheus") {
    state.ultraworkActive = false;
  }
  const allToolNames = pi.getAllTools().map((t) => t.name);
  if (targetRole === "prometheus") {
    if (!state.savedFullTools) {
      state.savedFullTools = pi.getActiveTools();
    }
    const allowed = allToolNames.filter((name) => PROMETHEUS_ALLOWED_TOOL_NAMES.has(name));
    if (allowed.length > 0) {
      await pi.setActiveTools(allowed);
    }
  } else if (prevRole === "prometheus" && state.savedFullTools) {
    const validSaved = state.savedFullTools.filter((name) => allToolNames.includes(name));
    if (validSaved.length > 0) {
      await pi.setActiveTools(validSaved);
    }
    state.savedFullTools = undefined;
  }
  const resolved = resolvePrimaryRoleModel(targetRole, ctx.cwd, ctx.modelRegistry);
  let switchedModelText = "";
  if (resolved.model) {
    const ok = await pi.setModel(resolved.model);
    if (ok) {
      switchedModelText = `${resolved.model.provider}/${resolved.model.id}`;
    }
  }
  if (resolved.thinkingLevel) {
    pi.setThinkingLevel(resolved.thinkingLevel);
    switchedModelText = switchedModelText ? `${switchedModelText}:${resolved.thinkingLevel}` : resolved.thinkingLevel;
  }
  if (!options?.skipPersist) {
    pi.appendEntry("omo-state", {
      activeRole: state.activeRole,
      ultraworkActive: state.ultraworkActive,
      updatedAt: new Date().toISOString()
    });
  }
  refreshStatusBar(ctx, state);
  if (!options?.silent) {
    const roleLabel = ROLE_METADATA[targetRole].displayName;
    const modelNote = switchedModelText ? ` (${switchedModelText})` : "";
    const warningNote = resolved.warning ? ` — Uyarı: ${resolved.warning}` : "";
    ctx.ui.notify(`Aktif OmO rolü: ${roleLabel}${modelNote}${warningNote}`, "info");
  }
}
async function selectFromMap(ctx, title, entries) {
  const lookup = new Map;
  const options = [];
  for (const entry of entries) {
    let uniqueLabel = entry.label;
    let suffix = 2;
    while (lookup.has(uniqueLabel)) {
      uniqueLabel = `${entry.label} (${suffix})`;
      suffix += 1;
    }
    lookup.set(uniqueLabel, entry.item);
    options.push({
      label: uniqueLabel,
      description: entry.description
    });
  }
  const chosenLabel = await ctx.ui.select(title, options);
  if (!chosenLabel)
    return;
  return lookup.get(chosenLabel);
}
async function pickModelSelectorForTarget(ctx, targetLabel) {
  const models = listAvailableChatModels(ctx.modelRegistry);
  const entries = [
    {
      label: "♻️ Varsayılana Sıfırla (otomatik omp rol mirası)",
      description: "Bu rol için özel atamayı siler",
      item: { kind: "reset" }
    }
  ];
  for (const roleAlias of OMP_ROLE_ALIASES) {
    entries.push({
      label: `\uD83D\uDD17 ${roleAlias.alias}`,
      description: roleAlias.desc,
      item: { kind: "alias", alias: roleAlias.alias }
    });
  }
  for (const m of models) {
    const reasonBadge = m.reasoning ? " [reasoning]" : "";
    const ctxBadge = m.contextWindow ? ` ctx:${Math.round(m.contextWindow / 1024)}k` : "";
    entries.push({
      label: `${m.provider}/${m.id}`,
      description: `${m.name}${reasonBadge}${ctxBadge}`,
      item: { kind: "model", model: m }
    });
  }
  if (models.length === 0) {
    ctx.ui.notify("ModelRegistry üzerinde keşfedilmiş chat modeli bulunamadı; yalnızca @rol takma adları gösteriliyor.", "warning");
  }
  const picked = await selectFromMap(ctx, `Model Seç — ${targetLabel}`, entries);
  if (!picked)
    return { selector: undefined, cancelled: true };
  if (picked.kind === "reset")
    return { selector: undefined, cancelled: false };
  if (picked.kind === "alias")
    return { selector: picked.alias, cancelled: false };
  const thinkingEntries = [
    {
      label: "auto (model varsayılanı)",
      description: "Thinking seviyesi eki eklemez",
      item: "auto"
    },
    ...VALID_THINKING_LEVELS.map((lvl) => ({
      label: lvl,
      description: `:${lvl} ekiyle kaydet`,
      item: lvl
    }))
  ];
  const pickedThink = await selectFromMap(ctx, `Thinking / Reasoning Seviyesi — ${picked.model.provider}/${picked.model.id}`, thinkingEntries);
  if (!pickedThink)
    return { selector: undefined, cancelled: true };
  const base = `${picked.model.provider}/${picked.model.id}`;
  const selector = pickedThink === "auto" ? base : `${base}:${pickedThink}`;
  return { selector, cancelled: false };
}
async function applyTargetAssignment(pi, ctx, state, target, selector) {
  const filePath = writeRoleAssignment(target, selector, state.preferredConfigScope, ctx.cwd);
  if (target.primaryRole && target.primaryRole === state.activeRole) {
    await switchPrimaryRole(pi, ctx, state, state.activeRole, { silent: true });
  }
  return filePath;
}
async function runBulkAssignment(pi, ctx, state) {
  const group = await selectFromMap(ctx, "Hızlı Toplu Rol Eşleştirme", [
    {
      label: "1. Tüm OmO Rolleri ve Kategorileri",
      description: "Tüm 16 rol ve kategoriye aynı modeli atar",
      item: "all"
    },
    {
      label: "2. Ana Orkestratörler (Sisyphus, Prometheus, Atlas, Hephaestus)",
      description: "Yalnızca 4 ana oturum rolünü günceller",
      item: "primary"
    },
    {
      label: "3. Planlama & Muhakeme Grubu (Prometheus, Metis, Momus, Oracle, deep)",
      description: "Güçlü reasoning modelini plan/denetim/derin işlere atar",
      item: "planning"
    },
    {
      label: "4. Hızlı İşçiler (Explore, Librarian, quick, writing, unspecified-low)",
      description: "Küçük/hızlı modeli keşif ve basit işlere atar",
      item: "fast"
    }
  ]);
  if (!group)
    return;
  const { selector, cancelled } = await pickModelSelectorForTarget(ctx, `Toplu Grup (${group})`);
  if (cancelled)
    return;
  const planningIds = new Set(["prometheus", "metis", "momus", "oracle", "deep"]);
  const fastIds = new Set(["explore", "librarian", "quick", "writing", "unspecified-low"]);
  const targets = OMO_TARGETS.filter((t) => {
    if (group === "all")
      return true;
    if (group === "primary")
      return t.kind === "primary";
    if (group === "planning")
      return planningIds.has(t.targetId);
    return fastIds.has(t.targetId);
  });
  let savedPath = "";
  for (const t of targets) {
    savedPath = await applyTargetAssignment(pi, ctx, state, t, selector);
  }
  refreshStatusBar(ctx, state);
  ctx.ui.notify(`${targets.length} rol güncellendi (${selector ?? "varsayılan"}) -> ${savedPath}`, "info");
}
async function openModelRoleConfigurator(pi, ctx, state) {
  while (true) {
    const scopePath = getConfigPath(state.preferredConfigScope, ctx.cwd);
    const entries = [
      {
        label: `\uD83D\uDCC1 Kayıt Kapsamı: ${state.preferredConfigScope === "global" ? "Global" : "Proje"}`,
        description: `Hedef dosya: ${scopePath} (değiştirmek için seçin)`,
        item: { kind: "toggle_scope" }
      },
      {
        label: "⚡ Hızlı Toplu Eşleştir (birden fazla role tek seferde model ata)",
        description: "vLLM / llama.cpp tek veya çift model kurulumları için ideal",
        item: { kind: "bulk" }
      }
    ];
    for (const target of OMO_TARGETS) {
      const current = describeCurrentMapping(target, ctx.cwd, ctx.modelRegistry);
      const kindTag = target.kind === "primary" ? "[Ana Rol]" : target.kind === "subagent" ? "[Alt Ajan]" : "[Kategori]";
      entries.push({
        label: `${kindTag} ${target.label}`,
        description: current,
        item: { kind: "target", target }
      });
    }
    entries.push({
      label: "✅ Kapat",
      description: "Rol-model eşleştiriciden çık",
      item: { kind: "done" }
    });
    const chosen = await selectFromMap(ctx, "OmO Rol & Model Yöneticisi (omp ModelRegistry)", entries);
    if (!chosen || chosen.kind === "done")
      break;
    if (chosen.kind === "toggle_scope") {
      state.preferredConfigScope = state.preferredConfigScope === "global" ? "project" : "global";
      ctx.ui.notify(`Kayıt kapsamı değiştirildi: ${getConfigPath(state.preferredConfigScope, ctx.cwd)}`, "info");
      continue;
    }
    if (chosen.kind === "bulk") {
      await runBulkAssignment(pi, ctx, state);
      continue;
    }
    const { selector, cancelled } = await pickModelSelectorForTarget(ctx, chosen.target.label);
    if (cancelled)
      continue;
    const savedPath = await applyTargetAssignment(pi, ctx, state, chosen.target, selector);
    refreshStatusBar(ctx, state);
    ctx.ui.notify(`${chosen.target.targetId} -> ${selector ?? "otomatik miras"} (${savedPath})`, "info");
  }
}
function syncBundledAgents(scope, cwd) {
  const currentDir = path4.dirname(fileURLToPath(import.meta.url));
  const bundledAgentsDir = path4.resolve(currentDir, "..", "agents");
  if (!fs4.existsSync(bundledAgentsDir)) {
    throw new Error(`Bundled agents klasörü bulunamadı: ${bundledAgentsDir}`);
  }
  const targetDir = scope === "project" ? path4.join(cwd, ".omp", "agents") : path4.join(getOmpAgentDir(), "agents");
  if (!fs4.existsSync(targetDir)) {
    fs4.mkdirSync(targetDir, { recursive: true });
  }
  const files = fs4.readdirSync(bundledAgentsDir).filter((name) => name.endsWith(".md"));
  for (const file of files) {
    fs4.copyFileSync(path4.join(bundledAgentsDir, file), path4.join(targetDir, file));
  }
  return { targetDir, count: files.length };
}
async function handleStartWork(pi, ctx, state, rawArgs) {
  const plans = listPlans(ctx.cwd);
  if (plans.length === 0) {
    ctx.ui.notify("Henüz .sisyphus/plans/ altında kayıtlı bir plan yok. Önce `/plan <konu>` ile Prometheus planı oluşturun.", "warning");
    return;
  }
  const requestedSlug = rawArgs.trim();
  let chosenPlan = requestedSlug ? plans.find((p) => p.slug === requestedSlug || p.slug.includes(requestedSlug)) : undefined;
  if (!chosenPlan) {
    if (plans.length === 1) {
      chosenPlan = plans[0];
    } else {
      chosenPlan = await selectFromMap(ctx, "Atlas ile Başlatılacak Boulder Planını Seçin", plans.map((p) => ({
        label: `${p.slug}${p.isActive ? " (aktif)" : ""}`,
        description: `${p.title} — ${p.completedSteps}/${p.totalSteps} adım`,
        item: p
      })));
    }
  }
  if (!chosenPlan)
    return;
  const existing = loadBoulderState(ctx.cwd);
  const currentBoulder = existing && existing.activePlanSlug === chosenPlan.slug ? existing : {
    activePlanSlug: chosenPlan.slug,
    planPath: path4.join(".sisyphus", "plans", `${chosenPlan.slug}.md`).replace(/\\/g, "/"),
    status: "ready",
    momusVerdict: "PENDING",
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  if (currentBoulder.momusVerdict !== "APPROVED") {
    const proceed = await ctx.ui.confirm("Momus Onayı Eksik", `Plan '${chosenPlan.slug}' için Momus durumu: ${currentBoulder.momusVerdict}. Yine de Atlas icrasını başlatmak istiyor musunuz?`);
    if (!proceed)
      return;
  }
  saveBoulderState(ctx.cwd, {
    ...currentBoulder,
    status: "in_progress"
  });
  state.continuationCount = 0;
  state.stalledTurns = 0;
  state.lastCompletedSteps = chosenPlan.completedSteps;
  state.lastUserPrompt = chosenPlan.slug;
  await switchPrimaryRole(pi, ctx, state, "atlas", { enableUltrawork: true });
  await pi.sendUserMessage(`Boulder plan '${chosenPlan.slug}' (${currentBoulder.planPath}) is now active under Atlas. Inspect the plan and .sisyphus/notepads/${chosenPlan.slug}/, then execute the next unchecked steps wave-by-wave, verify every change independently, record learnings, and check off completed steps with omo_boulder.`, { deliverAs: "followUp" });
}
async function openStartupRoleSelector(pi, ctx, state) {
  const current = resolveStartupRole(ctx.cwd);
  const picked = await selectFromMap(ctx, `omp Açılış Rolü (Şu an: ${current}) — Kapsam: ${state.preferredConfigScope}`, [
    {
      label: "off — Standart omp (Pasif Başla)",
      description: "Açılışta OmO:Sisyphus açılmaz; /plan, /ulw veya /sisyphus yazınca devreye girer",
      item: "off"
    },
    {
      label: "sisyphus — Ana Orkestratör (Varsayılan)",
      description: "omp açılır açılmaz OmO:Sisyphus olarak başlar",
      item: "sisyphus"
    },
    {
      label: "prometheus — Stratejik Planlayıcı",
      description: "Açılışta doğrudan salt-okunur planlama & mülakat modunda başlar",
      item: "prometheus"
    },
    {
      label: "hephaestus — Otonom Derin Usta",
      description: "Açılışta doğrudan Hephaestus derin uygulama modunda başlar",
      item: "hephaestus"
    },
    {
      label: "atlas — Boulder Plan İcracısı",
      description: "Açılışta doğrudan Atlas boulder icra modunda başlar",
      item: "atlas"
    }
  ]);
  if (!picked)
    return;
  const savedAt = writeStartupRole(picked, state.preferredConfigScope, ctx.cwd);
  await switchPrimaryRole(pi, ctx, state, picked, { silent: true });
  ctx.ui.notify(`Açılış rolü '${picked}' olarak kaydedildi (${savedAt}) ve şimdi uygulandı.`, "info");
}
async function openMainMenu(pi, ctx, state) {
  const currentStartup = resolveStartupRole(ctx.cwd);
  const picked = await selectFromMap(ctx, "Oh My OpenAgent (oh-my-omp) Kontrol Merkezi", [
    {
      label: "\uD83C\uDF9B️ Rol & Model Eşleştirici (/omo-models)",
      description: "omp ModelRegistry'den keşfedilen modelleri Sisyphus/Prometheus/Atlas ve alt ajanlara ata",
      item: "models"
    },
    {
      label: `\uD83D\uDE80 Açılış Rolünü Değiştir (Şu an: ${currentStartup})`,
      description: "omp ilk açıldığında Sisyphus yerine pasif ('off') veya başka rolle başlat",
      item: "startup"
    },
    {
      label: "⏸️ Pasif / Standart omp Moduna Geç (/omo off)",
      description: "Bu oturumda OmO yönlendirmesini durdurur ve rozeti gizler",
      item: "off"
    },
    {
      label: "\uD83D\uDE80 /start-work — Aktif Planı Atlas ile İcra Et",
      description: ".sisyphus/plans/ içindeki onaylı planı adım adım uygula",
      item: "start_work"
    },
    {
      label: "\uD83E\uDEA8 Rol: Sisyphus (Ana Orkestratör)",
      description: ROLE_METADATA.sisyphus.badge,
      item: "sisyphus"
    },
    {
      label: "\uD83E\uDDED Rol: Prometheus (Salt-Okunur Stratejik Planlayıcı)",
      description: "Mülakat + .sisyphus/plans/ + Momus denetimi",
      item: "prometheus"
    },
    {
      label: "\uD83C\uDFDB️ Rol: Atlas (Boulder İcra Şefi)",
      description: "Plan dalga koordinasyonu + bağımsız doğrulama",
      item: "atlas"
    },
    {
      label: "⚒️ Rol: Hephaestus (Otonom Derin Usta)",
      description: "Derin mimari & karmaşık implementasyon",
      item: "hephaestus"
    },
    {
      label: `⚡ Ultrawork Modu: ${state.ultraworkActive ? "AÇIK -> Kapat" : "KAPALI -> Aç"}`,
      description: "Tamamlanana kadar otomatik devam ve paralel alt-ajan fan-out",
      item: "toggle_ulw"
    },
    {
      label: "\uD83D\uDCE6 Alt Ajanları Senkronize Et (sync-agents)",
      description: "13 uzman/kategori .md tanımını ~/.omp/agent/agents/ altına kopyalar",
      item: "sync_agents"
    }
  ]);
  if (!picked)
    return;
  if (picked === "models")
    return openModelRoleConfigurator(pi, ctx, state);
  if (picked === "startup")
    return openStartupRoleSelector(pi, ctx, state);
  if (picked === "start_work")
    return handleStartWork(pi, ctx, state, "");
  if (picked === "toggle_ulw") {
    state.ultraworkActive = !state.ultraworkActive;
    refreshStatusBar(ctx, state);
    ctx.ui.notify(`Ultrawork modu: ${state.ultraworkActive ? "AÇIK" : "KAPALI"}`, "info");
    return;
  }
  if (picked === "sync_agents") {
    const res = syncBundledAgents(state.preferredConfigScope, ctx.cwd);
    ctx.ui.notify(`${res.count} ajan tanımı kopyalandı -> ${res.targetDir}`, "info");
    return;
  }
  await switchPrimaryRole(pi, ctx, state, picked);
}
function registerOmoCommands(pi, state) {
  pi.registerCommand("omo", {
    description: "Oh My OpenAgent kontrol menüsü (/omo [models|startup|off|status|ulw|sync-agents|reset])",
    getArgumentCompletions(prefix) {
      const subcommands = ["models", "startup", "off", "status", "ulw", "sync-agents", "reset"];
      return subcommands.filter((s) => s.startsWith(prefix.trim().toLowerCase())).map((value) => ({ value, label: value }));
    },
    async handler(args, ctx) {
      const parts = args.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const arg = parts[0] ?? "";
      if (!arg) {
        await openMainMenu(pi, ctx, state);
        return;
      }
      if (arg === "models" || arg === "model") {
        await openModelRoleConfigurator(pi, ctx, state);
        return;
      }
      if (arg === "startup") {
        const requested = parts[1];
        if (requested && VALID_STARTUP_ROLES.includes(requested)) {
          const savedAt = writeStartupRole(requested, state.preferredConfigScope, ctx.cwd);
          await switchPrimaryRole(pi, ctx, state, requested, { silent: true });
          ctx.ui.notify(`Açılış rolü '${requested}' kaydedildi (${savedAt}).`, "info");
          return;
        }
        await openStartupRoleSelector(pi, ctx, state);
        return;
      }
      if (arg === "off" || arg === "native") {
        await switchPrimaryRole(pi, ctx, state, "off");
        return;
      }
      if (arg === "status") {
        const snap = readActiveBoulderSnapshot(ctx.cwd);
        const summary = [
          `Rol: ${state.activeRole}`,
          `Açılış: ${resolveStartupRole(ctx.cwd)}`,
          `Ultrawork: ${state.ultraworkActive ? "on" : "off"}`,
          `Boulder: ${snap.state ? `${snap.state.activePlanSlug} [${snap.state.status}, Momus:${snap.state.momusVerdict}]` : "yok"}`
        ].join(" | ");
        ctx.ui.notify(summary, "info");
        return;
      }
      if (arg === "ulw" || arg === "ultrawork") {
        if (state.activeRole === "off" || state.activeRole === "prometheus") {
          await switchPrimaryRole(pi, ctx, state, "sisyphus", { enableUltrawork: true });
        } else {
          state.ultraworkActive = !state.ultraworkActive;
          refreshStatusBar(ctx, state);
          ctx.ui.notify(`Ultrawork: ${state.ultraworkActive ? "AÇIK" : "KAPALI"}`, "info");
        }
        return;
      }
      if (arg === "sync-agents") {
        const res = syncBundledAgents(state.preferredConfigScope, ctx.cwd);
        ctx.ui.notify(`${res.count} alt ajan tanımı kopyalandı -> ${res.targetDir}`, "info");
        return;
      }
      if (arg === "reset") {
        state.continuationCount = 0;
        state.stalledTurns = 0;
        await switchPrimaryRole(pi, ctx, state, resolveStartupRole(ctx.cwd), { enableUltrawork: false });
        return;
      }
      await openMainMenu(pi, ctx, state);
    }
  });
  pi.registerCommand("native", {
    description: "OmO'yu pasif yapıp standart omp moduna dön (/omo off kısayolu)",
    async handler(_args, ctx) {
      await switchPrimaryRole(pi, ctx, state, "off");
    }
  });
  const openModelsHandler = async (_args, ctx) => {
    await openModelRoleConfigurator(pi, ctx, state);
  };
  pi.registerCommand("omo-models", {
    description: "omp tarafından keşfedilen modelleri OmO rollerine/kategorilerine ata",
    handler: openModelsHandler
  });
  pi.registerCommand("models-omo", {
    description: "/omo-models kısayolu — OmO rol-model eşleştiricisini açar",
    handler: openModelsHandler
  });
  const planHandler = async (args, ctx) => {
    await switchPrimaryRole(pi, ctx, state, "prometheus", { enableUltrawork: false });
    const topic = args.trim();
    if (topic) {
      state.lastUserPrompt = topic;
      await pi.sendUserMessage(`[Prometheus Planning Mode] Inspect the codebase, run a fast 'metis' gap check via task for multi-file scope, ask concise interview questions ONLY if critical decisions remain genuinely ambiguous, draft a structured boulder plan via omo_boulder(action='init', overwrite=true if replacing an unfinished plan), and audit it with 'momus' for: ${topic}`, { deliverAs: "followUp" });
    }
  };
  pi.registerCommand("plan", {
    description: "Prometheus stratejik planlama ve mülakat moduna geç (/plan [konu])",
    handler: planHandler
  });
  pi.registerCommand("prometheus", {
    description: "Prometheus planlayıcı rolüne geç (/prometheus [konu])",
    handler: planHandler
  });
  pi.registerCommand("start-work", {
    description: "Onaylanmış .sisyphus/plans/ planını Atlas ile başlat (/start-work [slug])",
    getArgumentCompletions(prefix) {
      const plans = listPlans(process.cwd());
      return plans.filter((p) => p.slug.startsWith(prefix.trim().toLowerCase())).map((p) => ({ value: p.slug, label: `${p.slug} (${p.completedSteps}/${p.totalSteps})` }));
    },
    async handler(args, ctx) {
      await handleStartWork(pi, ctx, state, args);
    }
  });
  const ulwHandler = async (args, ctx) => {
    state.continuationCount = 0;
    state.stalledTurns = 0;
    await switchPrimaryRole(pi, ctx, state, "sisyphus", { enableUltrawork: true });
    const task = args.trim();
    if (task) {
      state.lastUserPrompt = task;
      await pi.sendUserMessage(task, { deliverAs: "followUp" });
    }
  };
  pi.registerCommand("ulw", {
    description: "Sisyphus + Ultrawork otonom modunu başlat (/ulw [görev])",
    handler: ulwHandler
  });
  pi.registerCommand("ultrawork", {
    description: "Sisyphus + Ultrawork otonom modunu başlat (/ultrawork [görev])",
    handler: ulwHandler
  });
  for (const directRole of ["sisyphus", "atlas", "hephaestus"]) {
    pi.registerCommand(directRole, {
      description: `${ROLE_METADATA[directRole].displayName} rolüne geç (/${directRole} [istek])`,
      async handler(args, ctx) {
        await switchPrimaryRole(pi, ctx, state, directRole);
        const prompt = args.trim();
        if (prompt) {
          state.lastUserPrompt = prompt;
          await pi.sendUserMessage(prompt, { deliverAs: "followUp" });
        }
      }
    });
  }
}

// src/hooks.ts
var PROMETHEUS_BLOCKED_TOOLS = new Set([
  "bash",
  "sh",
  "cmd",
  "powershell",
  "edit",
  "patch",
  "hashline_edit",
  "ast_edit",
  "eval"
]);
var PROMETHEUS_BLOCKED_SUBAGENTS = new Set([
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
  "sonic"
]);
var PROMETHEUS_READONLY_CONTEXT = `<planning-context source="prometheus-read-only">
You are spawned inside a strictly READ-ONLY Prometheus planning session.
- Do NOT create, edit, delete, or format any repository files.
- Do NOT execute mutating shell or git commands.
- Verify every referenced file path, export, and symbol against the real codebase before reporting.
</planning-context>`;
var CATEGORY_AGENT_ALIASES = {
  quick: "omo-quick",
  deep: "omo-deep",
  ultrabrain: "omo-deep",
  "visual-engineering": "omo-visual-engineering",
  visual: "omo-visual-engineering",
  writing: "omo-writing",
  "unspecified-low": "omo-unspecified-low",
  "unspecified-high": "omo-unspecified-high"
};
var MOMUS_TASK_RESULT_REGEX = /<task-result\b[^>]*\bagent="momus"[^>]*>([\s\S]*?)<\/task-result>/gi;
function normalizePathSlashes(raw) {
  return typeof raw === "string" ? raw.replace(/\\/g, "/") : "";
}
function extractInputPath(input) {
  const candidate = input.path ?? input.file_path ?? input.filePath ?? input.target ?? "";
  return normalizePathSlashes(candidate);
}
function isInsideSisyphus(filePath, cwd) {
  if (!filePath)
    return false;
  const normalizedCwd = cwd.replace(/\\/g, "/").replace(/\/+$/, "");
  const relative = path5.isAbsolute(filePath) ? filePath.replace(/\\/g, "/") : `${normalizedCwd}/${filePath.replace(/^\.\//, "")}`;
  return relative.includes("/.sisyphus/") || filePath.startsWith(".sisyphus/") || filePath.startsWith("./.sisyphus/");
}
function isInsideNotepads(filePath) {
  return /(^|\/)\.sisyphus\/notepads\//.test(filePath);
}
function isPlanMarkdown(filePath) {
  return /(^|\/)\.sisyphus\/plans\/[^/]+\.md$/.test(filePath);
}
function buildSubagentWisdomPrefix(cwd) {
  const snap = readActiveBoulderSnapshot(cwd);
  if (!snap.state)
    return;
  const lines = [
    "[OMO BOULDER CONTEXT]",
    `Plan: ${snap.state.activePlanSlug} (${snap.state.planPath}) | Status: ${snap.state.status}`
  ];
  if (snap.parsed?.goalSummary) {
    lines.push(`Goal: ${snap.parsed.goalSummary.slice(0, 450)}`);
  }
  if (snap.parsed?.guardrailsSummary) {
    lines.push(`Guardrails: ${snap.parsed.guardrailsSummary.slice(0, 450)}`);
  }
  const wisdom = readNotepadsSummary(cwd, snap.state.activePlanSlug, 1000);
  if (wisdom) {
    lines.push(`Shared Notepad Wisdom:
${wisdom}`);
  }
  lines.push("[/OMO BOULDER CONTEXT]");
  return lines.join(`
`);
}
function extractContentPartsText(content) {
  if (typeof content === "string")
    return content;
  if (Array.isArray(content)) {
    return content.map((part) => {
      if (typeof part === "string")
        return part;
      if (part && typeof part === "object" && "text" in part) {
        const t = part.text;
        return typeof t === "string" ? t : "";
      }
      return "";
    }).filter(Boolean).join(`
`);
  }
  return "";
}
function extractMessageText(message, assistantOnly = true) {
  if (!message || typeof message !== "object")
    return "";
  const msg = message;
  if (assistantOnly && msg.role && msg.role !== "assistant")
    return "";
  return extractContentPartsText(msg.content);
}
function normalizeTaskEntry(entry) {
  let changed = false;
  const rawAgent = typeof entry.agent === "string" ? entry.agent.trim().toLowerCase() : "";
  if (!rawAgent || rawAgent === "task") {
    const fallback = typeof entry.category === "string" ? entry.category : typeof entry.subagent_type === "string" ? entry.subagent_type : undefined;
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
function inferPrometheusReadOnlyAgent(entry, topContext) {
  const taskText = typeof entry.task === "string" ? entry.task : Array.isArray(entry.steps) && entry.steps.length > 0 && typeof entry.steps[0] === "string" ? entry.steps[0] : "";
  const combined = `${topContext}
${taskText}`.trim();
  if (!combined)
    return;
  if (/\b(?:create|write|edit|modify|delete|remove|implement)\s+(?:a\s+|new\s+)?(?:file\s+)?[`"']?(?:src|tests|lib|app|packages)\//i.test(combined) && !/\.sisyphus\/plans\//i.test(combined)) {
    return;
  }
  if (/\bmomus\b/i.test(combined) || /\bVERDICT\s*:\s*(?:APPROVED|NEEDS_REVISION)\b/i.test(combined) || /\b(?:re-?audit|audit|review)\b/i.test(combined) && /\.sisyphus\/plans\//i.test(combined)) {
    return "momus";
  }
  if (/\bmetis\b/i.test(combined) || /\bpre-?planning\b/i.test(combined) || /\bgap\s+(?:check|analysis|review)\b/i.test(combined) || /\b(?:ambiguities|edge\s+cases|hidden\s+risks)\b/i.test(combined) && /\bSPEC\.md\b/i.test(combined)) {
    return "metis";
  }
  return;
}
function prependTaskPrefixes(entry, injectPlanning, wisdomPrefix) {
  const applyToText = (raw) => {
    const prefixes = [];
    if (injectPlanning && !raw.includes("<planning-context")) {
      prefixes.push(PROMETHEUS_READONLY_CONTEXT);
    }
    if (wisdomPrefix && !raw.includes("[OMO BOULDER CONTEXT]")) {
      prefixes.push(wisdomPrefix);
    }
    if (prefixes.length === 0)
      return { next: raw, updated: false };
    return { next: `${prefixes.join(`

`)}

${raw}`, updated: true };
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
function extractMomusTaskResultTags(text) {
  if (!text)
    return [];
  const outputs = [];
  MOMUS_TASK_RESULT_REGEX.lastIndex = 0;
  let match;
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
function extractMomusOutputs(event) {
  const toolLower = event.toolName.toLowerCase();
  const outputs = [];
  if (toolLower === "task" && event.details && typeof event.details === "object") {
    const results = event.details.results;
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
function tryAutoRecordMomus(cwd, outputs) {
  if (outputs.length === 0)
    return;
  const current = loadBoulderState(cwd);
  if (!current)
    return;
  let latest;
  for (const out of outputs) {
    const parsed = parseMomusVerdictFromText(out);
    if (parsed) {
      latest = parsed;
    }
  }
  if (!latest || current.momusVerdict === latest.verdict) {
    return;
  }
  setMomusVerdict(cwd, latest.verdict, latest.notes, { autoCaptured: true });
  return {
    verdict: latest.verdict,
    slug: current.activePlanSlug
  };
}
function resetTransientLoopState(state) {
  state.continuationCount = 0;
  state.stalledTurns = 0;
  state.lastToolCallSignature = undefined;
  state.identicalToolCallStreak = 0;
  state.lastToolErrored = false;
}
function isSubagentSession(ctx) {
  if (ctx.agent?.kind === "sub") {
    return true;
  }
  try {
    const entries = ctx.sessionManager?.getEntries?.();
    if (!Array.isArray(entries))
      return false;
    return entries.some((entry) => {
      if (!entry || typeof entry !== "object")
        return false;
      const rec = entry;
      return rec.type === "session_init" && (typeof rec.parentToolCallId === "string" || typeof rec.agent === "string");
    });
  } catch {
    return false;
  }
}
function isPositiveSpecEditAuthorized(prompt) {
  if (!prompt || !/\bspec\.md\b/i.test(prompt)) {
    return false;
  }
  if (/\b(?:without|never|not|don't|do\s+not|avoid|except)\b[^.!?\n]{0,60}\bspec\.md\b/i.test(prompt)) {
    return false;
  }
  return true;
}
function extractFirstSubagentPrompt(ctx) {
  try {
    const entries = ctx.sessionManager?.getEntries?.();
    if (!Array.isArray(entries))
      return "";
    for (const entry of entries) {
      if (!entry || typeof entry !== "object")
        continue;
      const rec = entry;
      if (rec.type !== "message" || !rec.message || typeof rec.message !== "object")
        continue;
      const msg = rec.message;
      if (msg.role !== "user")
        continue;
      const text = extractMessageText(rec.message, false);
      if (text)
        return text;
    }
    return "";
  } catch {
    return "";
  }
}
function readSavedSessionOmoState(ctx) {
  try {
    const entries = ctx.sessionManager?.getEntries?.();
    if (!Array.isArray(entries))
      return;
    for (let i = entries.length - 1;i >= 0; i -= 1) {
      const entry = entries[i];
      if (!entry || typeof entry !== "object")
        continue;
      const rec = entry;
      if (rec.type !== "custom" || rec.customType !== "omo-state")
        continue;
      const data = rec.data;
      if (!data || typeof data !== "object")
        continue;
      const payload = data;
      if (typeof payload.activeRole === "string" && VALID_STARTUP_ROLES.includes(payload.activeRole)) {
        return {
          activeRole: payload.activeRole,
          ultraworkActive: Boolean(payload.ultraworkActive)
        };
      }
    }
    return;
  } catch {
    return;
  }
}
function isLoopExemptToolCall(toolName, input, targetPath) {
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
function buildCompactionContext(state, cwd) {
  if (state.activeRole === "off") {
    return;
  }
  const snap = readActiveBoulderSnapshot(cwd);
  const context = [
    `[OmO Active Harness] Primary Role: ${state.activeRole.toUpperCase()}${state.ultraworkActive ? " | ULTRAWORK: ON" : ""}`
  ];
  if (snap.state) {
    const progress = snap.parsed ? `${snap.parsed.completedSteps}/${snap.parsed.totalSteps}` : "?/?";
    context.push(`[OmO Active Boulder] Plan: ${snap.state.activePlanSlug} (${snap.state.planPath}) | Status: ${snap.state.status} | Momus: ${snap.state.momusVerdict} | Progress: ${progress}`);
    if (snap.parsed?.goalSummary) {
      context.push(`Boulder Goal: ${snap.parsed.goalSummary.slice(0, 500)}`);
    }
    if (snap.parsed?.guardrailsSummary) {
      context.push(`Boulder Guardrails: ${snap.parsed.guardrailsSummary.slice(0, 500)}`);
    }
    const pending = snap.parsed?.tasks.filter((t) => !t.checked).slice(0, 5) ?? [];
    if (pending.length > 0) {
      context.push(`Remaining Unchecked Steps (next up):
${pending.map((t) => `- #${t.index}: ${t.text}`).join(`
`)}`);
    }
    const wisdom = readNotepadsSummary(cwd, snap.state.activePlanSlug, 1600);
    if (wisdom) {
      context.push(`Boulder Notepad Wisdom:
${wisdom}`);
    }
  }
  const preserveData = {
    omoRole: state.activeRole,
    ultraworkActive: state.ultraworkActive,
    ...snap.state ? {
      activePlanSlug: snap.state.activePlanSlug,
      boulderStatus: snap.state.status,
      momusVerdict: snap.state.momusVerdict,
      completedSteps: snap.parsed?.completedSteps ?? 0,
      totalSteps: snap.parsed?.totalSteps ?? 0
    } : {}
  };
  return { context, preserveData };
}
function registerOmoHooks(pi, state) {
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
        skipPersist: true
      });
    } else {
      const startupRole = resolveStartupRole(ctx.cwd);
      await switchPrimaryRole(pi, ctx, state, startupRole, { silent: true });
    }
    if (state.activeRole !== "off") {
      const snap = readActiveBoulderSnapshot(ctx.cwd);
      if (snap.state && snap.state.status === "in_progress") {
        const progress = snap.parsed ? `${snap.parsed.completedSteps}/${snap.parsed.totalSteps}` : "?/?";
        ctx.ui.notify(`Yarım kalan boulder planı bulundu: '${snap.state.activePlanSlug}' (${progress} adım). Devam etmek için /start-work çalıştırın.`, "info");
      }
    }
  });
  pi.on("session.compacting", async (_event, ctx) => {
    if (isSubagentSession(ctx) || state.activeRole === "off") {
      return;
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
        skipPersist: true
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
      return;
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
    return;
  });
  pi.on("before_agent_start", async (_event, ctx) => {
    if (state.activeRole === "off") {
      return;
    }
    const allToolNames = pi.getAllTools().map((t) => t.name);
    const content = buildTurnContextMessage(state, ctx.cwd, allToolNames);
    if (!content) {
      return;
    }
    return {
      message: {
        customType: "omo-harness-context",
        content,
        display: false
      }
    };
  });
  pi.on("before_subagent_spawn", async (event, ctx) => {
    const agentName = event.agent.toLowerCase();
    if (state.activeRole === "prometheus" && PROMETHEUS_BLOCKED_SUBAGENTS.has(agentName)) {
      return {
        block: true,
        reason: `Prometheus (read-only planner) cannot spawn mutating worker '${event.agent}'. Only read-only recon/audit agents (explore, librarian, metis, momus, oracle) are allowed in planning mode.`
      };
    }
    const override = resolveSubagentSpawnOverride(event.agent, ctx.cwd);
    if (override) {
      return {
        model: override.patterns,
        note: override.note
      };
    }
    return;
  });
  pi.on("tool_call", async (event, ctx) => {
    const toolName = event.toolName.toLowerCase();
    const input = event.input ?? {};
    const targetPath = extractInputPath(input);
    const isFileMutationTool = toolName === "write" || toolName === "edit" || toolName === "patch" || toolName === "hashline_edit" || toolName === "ast_edit";
    const subagentActive = isSubagentSession(ctx);
    if (subagentActive) {
      if (toolName === "omo_boulder") {
        const action = typeof input.action === "string" ? input.action.trim().toLowerCase() : "";
        if (action && action !== "status") {
          return {
            block: true,
            reason: `Subagent sessions cannot mutate boulder state via omo_boulder(action='${action}'). Complete and verify your assigned files, then return your observed verification evidence to Atlas/Prometheus.`
          };
        }
      }
      if (isFileMutationTool && isInsideSisyphus(targetPath, ctx.cwd)) {
        return {
          block: true,
          reason: "Subagent sessions cannot directly write or edit files inside .sisyphus/. Use omo_notepad(action='append') for learnings if needed, and return your verification output to the primary orchestrator."
        };
      }
    }
    if (isFileMutationTool && path5.posix.basename(targetPath).toLowerCase() === "spec.md") {
      if (subagentActive) {
        const snap = readActiveBoulderSnapshot(ctx.cwd);
        const boulderForbidsSpec = /\bspec\.md\b/i.test(snap.parsed?.guardrailsSummary ?? "");
        const subPrompt = extractFirstSubagentPrompt(ctx);
        if (boulderForbidsSpec || !isPositiveSpecEditAuthorized(subPrompt)) {
          return {
            block: true,
            reason: "[OmO Scope Lock] Modifying 'SPEC.md' is blocked: SPEC.md is an immutable specification unless explicitly requested. Keep edits strictly within your assigned implementation/test files."
          };
        }
      } else if (state.activeRole !== "off") {
        if (!isPositiveSpecEditAuthorized(state.lastUserPrompt ?? "")) {
          return {
            block: true,
            reason: "[OmO Scope Lock] Modifying 'SPEC.md' is blocked: SPEC.md is treated as an immutable specification unless the user explicitly asks to edit SPEC.md. Do NOT modify SPEC.md via any tool or shell command; keep your changes scoped to implementation and test files."
          };
        }
      }
    }
    if (state.activeRole === "prometheus") {
      if (PROMETHEUS_BLOCKED_TOOLS.has(toolName)) {
        return {
          block: true,
          reason: `Prometheus mode is strictly read-only. Tool '${event.toolName}' is blocked. Write plans via omo_boulder(action='init') or switch to Sisyphus/Atlas.`
        };
      }
      if (toolName === "write" && !isInsideSisyphus(targetPath, ctx.cwd)) {
        return {
          block: true,
          reason: `Prometheus may only write inside .sisyphus/. Blocked write to '${targetPath}'. Use omo_boulder(action='init') for plans.`
        };
      }
    }
    if ((toolName === "write" || toolName === "edit" || toolName === "patch" || toolName === "hashline_edit" || toolName === "ast_edit") && isInsideNotepads(targetPath)) {
      return {
        block: true,
        reason: `Direct overwrite of '${targetPath}' is blocked to preserve notepad wisdom. Use omo_notepad({ action: 'append', ... }) instead.`
      };
    }
    let additionalContext;
    if (toolName === "write" && isPlanMarkdown(targetPath) && typeof input.content === "string") {
      const validation = validatePlanMarkdown(input.content);
      if (!validation.valid) {
        additionalContext = `[OmO Plan Format Validator] Plan '${targetPath}' has structural issues:
- ${validation.errors.join(`
- `)}`;
      }
    }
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
          reason: `Loop detected: identical '${event.toolName}' call repeated ${state.identicalToolCallStreak} times consecutively. Stop repeating the same call; inspect the root cause or consult 'oracle'.`
        };
      }
      if (state.identicalToolCallStreak === 3 && state.lastToolErrored) {
        additionalContext = "[OmO Babysitter] Warning: You have invoked this exact failing tool call 3 times in a row. Change parameters or diagnose the root cause before trying again.";
      }
    }
    if (toolName === "task" && state.activeRole !== "off") {
      const nextInput = { ...input };
      const topContext = typeof nextInput.context === "string" ? nextInput.context : "";
      let modified = normalizeTaskEntry(nextInput);
      const resolveDefaultItemAgent = (target) => {
        const curAgent = typeof target.agent === "string" ? target.agent.trim().toLowerCase() : "";
        if (curAgent && curAgent !== "task")
          return false;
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
        const topAgent = typeof nextInput.agent === "string" ? nextInput.agent.trim() : "";
        const propagateTopAgent = topAgent.length > 0 && topAgent.toLowerCase() !== "task" ? topAgent : undefined;
        nextInput.tasks = nextInput.tasks.map((item) => {
          if (item && typeof item === "object") {
            const clone = { ...item };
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
        if (propagateTopAgent || typeof nextInput.agent === "string" && nextInput.agent.trim().toLowerCase() === "task") {
          delete nextInput.agent;
          modified = true;
        }
      } else if (resolveDefaultItemAgent(nextInput)) {
        modified = true;
      }
      if (state.activeRole === "prometheus") {
        const candidateAgents = [];
        if (Array.isArray(nextInput.tasks)) {
          if (typeof nextInput.agent === "string" && nextInput.agent.trim()) {
            candidateAgents.push(nextInput.agent.trim());
          }
          for (const item of nextInput.tasks) {
            if (item && typeof item === "object") {
              const a = item.agent;
              candidateAgents.push(typeof a === "string" && a.trim() ? a.trim() : "task");
            }
          }
        } else {
          const topA = typeof nextInput.agent === "string" ? nextInput.agent.trim() : "";
          candidateAgents.push(topA || "task");
        }
        const blockedAgent = candidateAgents.find((a) => PROMETHEUS_BLOCKED_SUBAGENTS.has(a.toLowerCase()));
        if (blockedAgent) {
          if (blockedAgent.toLowerCase() === "task") {
            return {
              block: true,
              reason: "[TASK CALL BLOCKED — MISSING 'agent' FIELD INSIDE tasks[]] Prometheus (read-only planner) cannot spawn mutating worker 'task' (omitting 'agent' inside tasks[] defaults to 'task'). Add an explicit read-only 'agent' inside EACH tasks[] item — e.g. tasks: [{ agent: 'momus', task: '...', solutionSpace: 'bounded' }]. Allowed planning agents: explore, librarian, metis, momus, oracle."
            };
          }
          return {
            block: true,
            reason: `[TASK CALL BLOCKED — RETRY WITH READ-ONLY AGENT] Prometheus (read-only planner) cannot spawn mutating worker '${blockedAgent}'. Allowed planning agents: explore, librarian, metis, momus, oracle.`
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
              const clone = { ...item };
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
      return;
    }
    state.lastToolErrored = event.isError;
    if (event.toolName === "omo_boulder") {
      refreshStatusBar(ctx, state);
    }
    if (event.isError && state.activeRole !== "off" && event.toolName.toLowerCase() === "task") {
      return {
        additionalContext: "[TASK CALL FAILED — IMMEDIATE RETRY GUIDE] Valid omp task shapes: (1) Batch: task({ context: '# Goal ...', tasks: [{ agent: 'explore', task: '# Target ...\\n# Acceptance ...', solutionSpace: 'bounded' }] }) or (2) Flat: task({ agent: 'explore', task: '...', solutionSpace: 'bounded' }). Valid OmO agents: explore, librarian, oracle, metis, momus, hephaestus, sisyphus-junior, omo-quick, omo-deep, omo-visual-engineering, omo-writing, omo-unspecified-low, omo-unspecified-high. Fix the invalid parameter(s) and retry once."
      };
    }
    if (!event.isError && state.activeRole !== "off") {
      const momusOutputs = extractMomusOutputs(event);
      const recorded = tryAutoRecordMomus(ctx.cwd, momusOutputs);
      if (recorded) {
        refreshStatusBar(ctx, state);
        if (recorded.verdict === "APPROVED") {
          return {
            additionalContext: `[OmO Auto-Recorded Momus Verdict] Momus verdict APPROVED has been persisted to .sisyphus/boulder.json for '${recorded.slug}'. Summarize the approved plan and instruct the user to run /start-work (or call omo_boulder(action='momus_verdict') only if you want to attach custom summary notes).`
          };
        }
        return {
          additionalContext: `[OmO Auto-Recorded Momus Verdict] Momus verdict NEEDS_REVISION has been persisted to .sisyphus/boulder.json for '${recorded.slug}'. Fix every defect Momus listed via omo_boulder(action='init') and re-run task({ context: '...', tasks: [{ agent: 'momus', task: '...', solutionSpace: 'bounded' }] }).`
        };
      }
    }
    return;
  });
  pi.on("agent_end", async (event, ctx) => {
    if (event.willContinue || event.awaitingAsyncWork) {
      return;
    }
    if (state.activeRole === "prometheus") {
      const combined = (event.messages ?? []).map((m) => extractMessageText(m, false)).filter(Boolean).join(`
`);
      const recorded = tryAutoRecordMomus(ctx.cwd, extractMomusTaskResultTags(combined));
      if (recorded) {
        refreshStatusBar(ctx, state);
      }
      return;
    }
    if (state.activeRole === "off") {
      return;
    }
    const lastAssistant = [...event.messages ?? []].reverse().map((m) => extractMessageText(m, true)).find((t) => t.trim().length > 0);
    if (lastAssistant && lastAssistant.includes("[OMO_BLOCKED]")) {
      state.ultraworkActive = false;
      refreshStatusBar(ctx, state);
      ctx.ui.notify("OmO icrası [OMO_BLOCKED] sinyali ile duraklatıldı.", "warning");
      return;
    }
    const snap = readActiveBoulderSnapshot(ctx.cwd);
    const shouldContinueBoulder = snap.state && snap.state.status === "in_progress" && (state.activeRole === "atlas" || state.ultraworkActive);
    if (!shouldContinueBoulder || !snap.state || !snap.parsed) {
      return;
    }
    const remaining = snap.parsed.totalSteps - snap.parsed.completedSteps;
    if (remaining <= 0) {
      saveBoulderState(ctx.cwd, {
        ...snap.state,
        status: "completed"
      });
      state.ultraworkActive = false;
      refreshStatusBar(ctx, state);
      ctx.ui.notify(`\uD83C\uDF89 Boulder planı tamamlandı: ${snap.state.activePlanSlug}`, "info");
      return;
    }
    if (snap.parsed.completedSteps > state.lastCompletedSteps) {
      state.lastCompletedSteps = snap.parsed.completedSteps;
      state.stalledTurns = 0;
    } else {
      state.stalledTurns += 1;
    }
    if (state.stalledTurns >= 3) {
      ctx.ui.notify(`Boulder ilerlemesi 3 turdur duraksadı (${snap.parsed.completedSteps}/${snap.parsed.totalSteps}). Otomatik devam durduruldu.`, "warning");
      return;
    }
    if (state.continuationCount >= state.maxContinuations) {
      ctx.ui.notify(`Maksimum otomatik devam turuna (${state.maxContinuations}) ulaşıldı. Devam etmek için mesaj gönderin veya /start-work çalıştırın.`, "warning");
      return;
    }
    state.continuationCount += 1;
    const nextText = snap.nextPending ? `Next pending step (#${snap.nextPending.index}): ${snap.nextPending.text}` : "Inspect remaining unchecked items in the plan.";
    await pi.sendUserMessage(`[OMO AUTO-CONTINUE ${state.continuationCount}/${state.maxContinuations}] Boulder '${snap.state.activePlanSlug}' still has ${remaining} unchecked step(s) (${snap.parsed.completedSteps}/${snap.parsed.totalSteps} done). ${nextText} Execute, independently verify, record learnings with omo_notepad, and check completed step(s) off with omo_boulder({ action: 'check', steps: [...], evidence: '...' }). If genuinely blocked, output [OMO_BLOCKED]: <reason>.`, { deliverAs: "followUp" });
  });
}

// src/tools.ts
import * as fs5 from "node:fs";
import * as path6 from "node:path";
function registerOmoTools(pi, state) {
  const z = pi.zod;
  pi.registerTool({
    name: "omo_boulder",
    label: "OmO Boulder Plan",
    description: "Manage .sisyphus/plans/ and .sisyphus/boulder.json: inspect status, initialize/validate a new plan, record Momus audit verdict, check off one or multiple verified steps (step or steps[]), or pause/complete.",
    loadMode: "essential",
    strict: false,
    approval: "write",
    parameters: z.object({
      action: z.enum(["status", "init", "activate", "check", "momus_verdict", "complete", "pause"]).describe("Boulder action to perform"),
      slug: z.string().optional().describe("Plan slug (used for 'init' and 'activate', e.g. 'auth-refactor')"),
      content: z.string().optional().describe("Full markdown plan content (required for 'init')"),
      overwrite: z.boolean().optional().describe("Set true only when intentionally replacing an existing uncompleted active boulder plan with a different slug"),
      step: z.number().optional().describe("1-based step index to mark complete (for single-step 'check')"),
      steps: z.array(z.number()).optional().describe("Multiple 1-based step indices to mark complete in a single wave call (e.g. [1, 2, 3])"),
      evidence: z.string().optional().describe("Observed command/file verification evidence (required for 'check')"),
      verdict: z.enum(["APPROVED", "NEEDS_REVISION"]).optional().describe("Momus audit verdict (required for 'momus_verdict')"),
      notes: z.string().optional().describe("Audit feedback or pause reason")
    }),
    async execute(_toolCallId, rawParams, _signal, _onUpdate, ctx) {
      const params = rawParams;
      try {
        if (params.action === "status") {
          const snap = readActiveBoulderSnapshot(ctx.cwd);
          const allPlans = listPlans(ctx.cwd);
          if (!snap.state) {
            return {
              content: [
                {
                  type: "text",
                  text: `No active boulder plan. Available plans in .sisyphus/plans/: ${allPlans.length > 0 ? allPlans.map((p) => p.slug).join(", ") : "none"}.`
                }
              ]
            };
          }
          const lines = [
            `Active Boulder: ${snap.state.activePlanSlug}`,
            `File: ${snap.state.planPath}`,
            `Status: ${snap.state.status} | Momus Verdict: ${snap.state.momusVerdict}`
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
          return { content: [{ type: "text", text: lines.join(`
`) }] };
        }
        if (params.action === "init") {
          if (!params.slug || !params.content) {
            return {
              content: [
                {
                  type: "text",
                  text: "Error: 'init' action requires both 'slug' and 'content' markdown. [Retry Hint: omo_boulder({ action: 'init', slug: 'my-plan', content: '# Title\\n\\n## Context\\n...\\n\\n## Guardrails\\n...\\n\\n## Steps\\n- [ ] ...\\n\\n## Verification\\n...' })]"
                }
              ]
            };
          }
          const targetSlug = normalizeSlug(params.slug);
          const existing = loadBoulderState(ctx.cwd);
          if (existing && existing.activePlanSlug !== targetSlug && existing.status !== "completed" && !params.overwrite) {
            return {
              content: [
                {
                  type: "text",
                  text: `Error: Active boulder plan '${existing.activePlanSlug}' (status=${existing.status}, Momus=${existing.momusVerdict}) is not completed yet. Prometheus mode is strictly read-only for direct file creation/edits — do NOT overwrite '${existing.activePlanSlug}' with a throwaway plan for ad-hoc code requests (tell the user you are in read-only Prometheus mode and suggest /sisyphus, /ulw, or /start-work). If the user explicitly asked to replace '${existing.activePlanSlug}' with a new plan '${targetSlug}', pass overwrite: true.`
                }
              ]
            };
          }
          const res = writeBoulderPlan(ctx.cwd, params.slug, params.content);
          refreshStatusBar(ctx, state);
          const warnText = res.validation.warnings.length > 0 ? `
Warnings:
- ${res.validation.warnings.join(`
- `)}` : "";
          return {
            content: [
              {
                type: "text",
                text: `Boulder plan '${res.slug}' saved to ${res.planPath} (${res.validation.totalSteps} steps). Momus Verdict is PENDING — run task({ context: 'Audit .sisyphus/plans/${res.slug}.md', tasks: [{ agent: 'momus', task: 'Audit plan against codebase and SPEC', solutionSpace: 'bounded' }] }) next.${warnText}`
              }
            ]
          };
        }
        if (params.action === "activate") {
          if (!params.slug || !params.slug.trim()) {
            const allPlans = listPlans(ctx.cwd);
            return {
              content: [
                {
                  type: "text",
                  text: `Error: 'activate' requires 'slug'. Available plans: ${allPlans.length > 0 ? allPlans.map((p) => p.slug).join(", ") : "none"}.`
                }
              ]
            };
          }
          const targetSlug = normalizeSlug(params.slug);
          const planFile = getPlanFilePath(ctx.cwd, targetSlug);
          if (!fs5.existsSync(planFile)) {
            const allPlans = listPlans(ctx.cwd);
            return {
              content: [
                {
                  type: "text",
                  text: `Error: Plan '${targetSlug}' not found at ${planFile}. Available plans: ${allPlans.length > 0 ? allPlans.map((p) => p.slug).join(", ") : "none"}.`
                }
              ]
            };
          }
          const rawContent = fs5.readFileSync(planFile, "utf8");
          const parsed = validatePlanMarkdown(rawContent);
          const existing = loadBoulderState(ctx.cwd);
          const existingNotepad = readNotepadsSummary(ctx.cwd, targetSlug, 4000);
          const notepadVerdictMatch = /Momus audit verdict:\s*\*\*(APPROVED|NEEDS_REVISION)\*\*/i.exec(existingNotepad);
          const inferredVerdict = existing && existing.activePlanSlug === targetSlug ? existing.momusVerdict : notepadVerdictMatch ? notepadVerdictMatch[1].toUpperCase() : "PENDING";
          const nextStatus = parsed.totalSteps > 0 && parsed.completedSteps >= parsed.totalSteps ? "completed" : existing?.activePlanSlug === targetSlug && existing.status === "in_progress" ? "in_progress" : "ready";
          const savedState = {
            activePlanSlug: targetSlug,
            planPath: path6.join(".sisyphus", "plans", `${targetSlug}.md`).replace(/\\/g, "/"),
            status: nextStatus,
            momusVerdict: inferredVerdict,
            momusNotes: existing?.activePlanSlug === targetSlug ? existing.momusNotes : undefined,
            startedAt: existing?.activePlanSlug === targetSlug ? existing.startedAt : new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
          saveBoulderState(ctx.cwd, savedState);
          state.lastCompletedSteps = parsed.completedSteps;
          refreshStatusBar(ctx, state);
          return {
            content: [
              {
                type: "text",
                text: `Activated boulder plan '${targetSlug}' (${parsed.completedSteps}/${parsed.totalSteps} steps, status=${savedState.status}, Momus=${savedState.momusVerdict}).`
              }
            ]
          };
        }
        if (params.action === "momus_verdict") {
          if (!params.verdict) {
            return {
              content: [
                {
                  type: "text",
                  text: "Error: 'momus_verdict' requires verdict ('APPROVED' or 'NEEDS_REVISION'). [Retry Hint: omo_boulder({ action: 'momus_verdict', verdict: 'APPROVED', notes: 'Concise Momus findings' })]"
                }
              ]
            };
          }
          const next = setMomusVerdict(ctx.cwd, params.verdict, params.notes ?? "");
          refreshStatusBar(ctx, state);
          return {
            content: [
              {
                type: "text",
                text: `Momus verdict recorded for '${next.activePlanSlug}': ${next.momusVerdict}.`
              }
            ]
          };
        }
        if (params.action === "check") {
          const collectedSteps = [];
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
                  text: "Error: 'check' requires 'step' (number) or 'steps' (number[]) plus verification 'evidence'. [Retry Hint: omo_boulder({ action: 'check', steps: [1, 2], evidence: 'bun test passed (16 pass, 0 fail)' })]"
                }
              ]
            };
          }
          const res = checkPlanSteps(ctx.cwd, collectedSteps, params.evidence, state.activeRole);
          state.lastCompletedSteps = res.parsed.completedSteps;
          state.stalledTurns = 0;
          refreshStatusBar(ctx, state);
          const remaining = res.parsed.totalSteps - res.parsed.completedSteps;
          const summary = res.checkedSteps.length === 1 ? `Step ${res.checkedSteps[0].index} checked off (${res.parsed.completedSteps}/${res.parsed.totalSteps} done, ${remaining} remaining): ${res.checkedSteps[0].text}
Evidence saved: ${res.checkedSteps[0].evidencePath}` : `Steps ${res.checkedSteps.map((s) => `#${s.index}`).join(", ")} checked off (${res.parsed.completedSteps}/${res.parsed.totalSteps} done, ${remaining} remaining).
Evidence saved: ${res.checkedSteps.map((s) => s.evidencePath).join(", ")}`;
          return {
            content: [
              {
                type: "text",
                text: summary
              }
            ]
          };
        }
        const existing = loadBoulderState(ctx.cwd);
        if (!existing) {
          return {
            content: [{ type: "text", text: "No active boulder plan to update." }]
          };
        }
        const targetStatus = params.action === "complete" ? "completed" : "paused";
        const updated = {
          ...existing,
          status: targetStatus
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
              text: `Boulder '${updated.activePlanSlug}' marked as ${targetStatus}.${params.notes ? ` Note: ${params.notes}` : ""}`
            }
          ]
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { content: [{ type: "text", text: `omo_boulder error: ${msg}` }] };
      }
    }
  });
  pi.registerTool({
    name: "omo_notepad",
    label: "OmO Notepad",
    description: "Read or append task-scoped wisdom to .sisyphus/notepads/<slug>/{learnings,decisions,issues,problems}.md (append-only).",
    loadMode: "essential",
    strict: false,
    approval: "write",
    parameters: z.object({
      action: z.enum(["read", "append"]).describe("Read or append notepad entries"),
      category: z.enum(["learnings", "decisions", "issues", "problems"]).optional().describe("Notepad category (required for 'append')"),
      entry: z.string().optional().describe("Markdown content to append (required for 'append')"),
      slug: z.string().optional().describe("Optional plan slug; defaults to active boulder plan")
    }),
    async execute(_toolCallId, rawParams, _signal, _onUpdate, ctx) {
      const params = rawParams;
      try {
        const active = loadBoulderState(ctx.cwd);
        const slug = params.slug?.trim() || active?.activePlanSlug;
        if (!slug) {
          return {
            content: [
              {
                type: "text",
                text: "No active boulder plan and no 'slug' provided."
              }
            ]
          };
        }
        if (params.action === "read") {
          const digest = readNotepadsSummary(ctx.cwd, slug, 4000);
          return {
            content: [
              {
                type: "text",
                text: digest || `No notepad entries recorded yet for '${slug}'.`
              }
            ]
          };
        }
        if (!params.category || !params.entry) {
          return {
            content: [
              {
                type: "text",
                text: "Error: 'append' requires both 'category' and 'entry'. [Retry Hint: omo_notepad({ action: 'append', category: 'learnings', entry: 'Observed finding or test result' })]"
              }
            ]
          };
        }
        const writtenPath = appendNotepad(ctx.cwd, slug, params.category, params.entry, state.activeRole);
        return {
          content: [
            {
              type: "text",
              text: `Appended ${params.category} entry to ${writtenPath}.`
            }
          ]
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { content: [{ type: "text", text: `omo_notepad error: ${msg}` }] };
      }
    }
  });
  pi.registerTool({
    name: "omo_status",
    label: "OmO Harness Status",
    description: "Inspect current OmO role, ultrawork mode, resolved role/subagent/category model mappings from omp ModelRegistry, and active boulder plan status.",
    loadMode: "essential",
    strict: false,
    approval: "read",
    parameters: z.object({}),
    async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
      const snap = readActiveBoulderSnapshot(ctx.cwd);
      const models = listAvailableChatModels(ctx.modelRegistry);
      const mappings = OMO_TARGETS.map((t) => `- ${t.targetId} (${t.kind}): ${describeCurrentMapping(t, ctx.cwd, ctx.modelRegistry)}`).join(`
`);
      const text = [
        `Active Primary Role: ${state.activeRole}`,
        `Ultrawork Mode: ${state.ultraworkActive ? "ACTIVE" : "inactive"}`,
        `Auto-discovered chat models in omp ModelRegistry: ${models.length}`,
        snap.state ? `Active Boulder: ${snap.state.activePlanSlug} [${snap.state.status}, Momus: ${snap.state.momusVerdict}] (${snap.parsed?.completedSteps ?? 0}/${snap.parsed?.totalSteps ?? 0})` : "Active Boulder: none",
        "",
        "Role & Category Model Routing:",
        mappings
      ].join(`
`);
      return { content: [{ type: "text", text }] };
    }
  });
}

// src/index.ts
function createInitialState() {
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
    lastUserPrompt: ""
  };
}
function ompOmo(pi) {
  const state = createInitialState();
  registerOmoTools(pi, state);
  registerOmoHooks(pi, state);
  registerOmoCommands(pi, state);
}
export {
  ompOmo as default
};

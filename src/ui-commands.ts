import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  listPlans,
  loadBoulderState,
  readActiveBoulderSnapshot,
  saveBoulderState,
} from "./boulder.ts";
import {
  describeCurrentMapping,
  getConfigPath,
  getOmpAgentDir,
  listAvailableChatModels,
  OMO_TARGETS,
  type OmoTargetSpec,
  resolvePrimaryRoleModel,
  resolveStartupRole,
  VALID_STARTUP_ROLES,
  VALID_THINKING_LEVELS,
  writeRoleAssignment,
  writeStartupRole,
} from "./config-bridge.ts";
import type {
  ActiveOmoMode,
  ConfigScope,
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  ExtensionUISelectOption,
  OmpModel,
  OmoRuntimeState,
  ThinkingLevel,
} from "./omp-types.ts";
import { ROLE_METADATA } from "./roles.ts";

export const PROMETHEUS_ALLOWED_TOOL_NAMES = new Set([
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
  "omo_status",
]);

const OMP_ROLE_ALIASES = [
  { alias: "@default", desc: "omp varsayılan /model rolü" },
  { alias: "@plan", desc: "omp planlama (/model plan) rolü" },
  { alias: "@slow", desc: "omp derin/yüksek muhakeme (/model slow) rolü" },
  { alias: "@smol", desc: "omp hızlı/küçük (/model smol) rolü" },
  { alias: "@task", desc: "omp alt-görev (/model task) rolü" },
  { alias: "@designer", desc: "omp arayüz/tasarım (/model designer) rolü" },
  { alias: "@vision", desc: "omp görsel (/model vision) rolü" },
  { alias: "@tiny", desc: "omp en hafif (/model tiny) rolü" },
];

export function refreshStatusBar(ctx: ExtensionContext, state: OmoRuntimeState): void {
  if (state.activeRole === "off") {
    ctx.ui.setStatus("omo", undefined);
    return;
  }
  const meta = ROLE_METADATA[state.activeRole];
  const parts = [`OmO:${meta.badge}`];
  if (state.ultraworkActive) parts.push("ULW");

  const snap = readActiveBoulderSnapshot(ctx.cwd);
  if (snap.state && snap.parsed) {
    parts.push(`${snap.state.activePlanSlug}(${snap.parsed.completedSteps}/${snap.parsed.totalSteps})`);
  } else if (snap.state) {
    parts.push(snap.state.activePlanSlug);
  }

  ctx.ui.setStatus("omo", parts.join(" | "));
}

export async function switchPrimaryRole(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  state: OmoRuntimeState,
  targetRole: ActiveOmoMode,
  options?: { enableUltrawork?: boolean; silent?: boolean; skipPersist?: boolean },
): Promise<void> {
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
        updatedAt: new Date().toISOString(),
      });
    }
    refreshStatusBar(ctx, state);
    if (!options?.silent) {
      ctx.ui.notify(
        "OmO pasif moda alındı (standart omp aktif). Tekrar açmak için /plan, /ulw veya /sisyphus kullanın.",
        "info",
      );
    }
    return;
  }

  if (options?.enableUltrawork !== undefined) {
    state.ultraworkActive = targetRole === "prometheus" ? false : options.enableUltrawork;
  } else if (targetRole === "prometheus") {
    state.ultraworkActive = false;
  }

  // Adjust tool availability: Prometheus is read-only (+ planning tools)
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
    switchedModelText = switchedModelText
      ? `${switchedModelText}:${resolved.thinkingLevel}`
      : resolved.thinkingLevel;
  }

  if (!options?.skipPersist) {
    pi.appendEntry("omo-state", {
      activeRole: state.activeRole,
      ultraworkActive: state.ultraworkActive,
      updatedAt: new Date().toISOString(),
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

async function selectFromMap<T>(
  ctx: ExtensionContext,
  title: string,
  entries: Array<{ label: string; description?: string; item: T }>,
): Promise<T | undefined> {
  const lookup = new Map<string, T>();
  const options: ExtensionUISelectOption[] = [];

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
      description: entry.description,
    });
  }

  const chosenLabel = await ctx.ui.select(title, options);
  if (!chosenLabel) return undefined;
  return lookup.get(chosenLabel);
}

async function pickModelSelectorForTarget(
  ctx: ExtensionContext,
  targetLabel: string,
): Promise<{ selector: string | undefined; cancelled: boolean }> {
  const models: OmpModel[] = listAvailableChatModels(ctx.modelRegistry);

  type Choice =
    | { kind: "reset" }
    | { kind: "alias"; alias: string }
    | { kind: "model"; model: OmpModel };

  const entries: Array<{ label: string; description?: string; item: Choice }> = [
    {
      label: "♻️ Varsayılana Sıfırla (otomatik omp rol mirası)",
      description: "Bu rol için özel atamayı siler",
      item: { kind: "reset" },
    },
  ];

  for (const roleAlias of OMP_ROLE_ALIASES) {
    entries.push({
      label: `🔗 ${roleAlias.alias}`,
      description: roleAlias.desc,
      item: { kind: "alias", alias: roleAlias.alias },
    });
  }

  for (const m of models) {
    const reasonBadge = m.reasoning ? " [reasoning]" : "";
    const ctxBadge = m.contextWindow ? ` ctx:${Math.round(m.contextWindow / 1024)}k` : "";
    entries.push({
      label: `${m.provider}/${m.id}`,
      description: `${m.name}${reasonBadge}${ctxBadge}`,
      item: { kind: "model", model: m },
    });
  }

  if (models.length === 0) {
    ctx.ui.notify(
      "ModelRegistry üzerinde keşfedilmiş chat modeli bulunamadı; yalnızca @rol takma adları gösteriliyor.",
      "warning",
    );
  }

  const picked = await selectFromMap<Choice>(
    ctx,
    `Model Seç — ${targetLabel}`,
    entries,
  );
  if (!picked) return { selector: undefined, cancelled: true };
  if (picked.kind === "reset") return { selector: undefined, cancelled: false };
  if (picked.kind === "alias") return { selector: picked.alias, cancelled: false };

  const thinkingEntries: Array<{ label: string; description?: string; item: ThinkingLevel | "auto" }> = [
    {
      label: "auto (model varsayılanı)",
      description: "Thinking seviyesi eki eklemez",
      item: "auto",
    },
    ...VALID_THINKING_LEVELS.map((lvl) => ({
      label: lvl,
      description: `:${lvl} ekiyle kaydet`,
      item: lvl,
    })),
  ];

  const pickedThink = await selectFromMap<ThinkingLevel | "auto">(
    ctx,
    `Thinking / Reasoning Seviyesi — ${picked.model.provider}/${picked.model.id}`,
    thinkingEntries,
  );
  if (!pickedThink) return { selector: undefined, cancelled: true };

  const base = `${picked.model.provider}/${picked.model.id}`;
  const selector = pickedThink === "auto" ? base : `${base}:${pickedThink}`;
  return { selector, cancelled: false };
}

async function applyTargetAssignment(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  state: OmoRuntimeState,
  target: OmoTargetSpec,
  selector: string | undefined,
): Promise<string> {
  const filePath = writeRoleAssignment(target, selector, state.preferredConfigScope, ctx.cwd);
  if (target.primaryRole && target.primaryRole === state.activeRole) {
    await switchPrimaryRole(pi, ctx, state, state.activeRole, { silent: true });
  }
  return filePath;
}

async function runBulkAssignment(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  state: OmoRuntimeState,
): Promise<void> {
  type GroupKey = "all" | "primary" | "planning" | "fast";
  const group = await selectFromMap<GroupKey>(ctx, "Hızlı Toplu Rol Eşleştirme", [
    {
      label: "1. Tüm OmO Rolleri ve Kategorileri",
      description: "Tüm 16 rol ve kategoriye aynı modeli atar",
      item: "all",
    },
    {
      label: "2. Ana Orkestratörler (Sisyphus, Prometheus, Atlas, Hephaestus)",
      description: "Yalnızca 4 ana oturum rolünü günceller",
      item: "primary",
    },
    {
      label: "3. Planlama & Muhakeme Grubu (Prometheus, Metis, Momus, Oracle, deep)",
      description: "Güçlü reasoning modelini plan/denetim/derin işlere atar",
      item: "planning",
    },
    {
      label: "4. Hızlı İşçiler (Explore, Librarian, quick, writing, unspecified-low)",
      description: "Küçük/hızlı modeli keşif ve basit işlere atar",
      item: "fast",
    },
  ]);
  if (!group) return;

  const { selector, cancelled } = await pickModelSelectorForTarget(ctx, `Toplu Grup (${group})`);
  if (cancelled) return;

  const planningIds = new Set(["prometheus", "metis", "momus", "oracle", "deep"]);
  const fastIds = new Set(["explore", "librarian", "quick", "writing", "unspecified-low"]);

  const targets = OMO_TARGETS.filter((t) => {
    if (group === "all") return true;
    if (group === "primary") return t.kind === "primary";
    if (group === "planning") return planningIds.has(t.targetId);
    return fastIds.has(t.targetId);
  });

  let savedPath = "";
  for (const t of targets) {
    savedPath = await applyTargetAssignment(pi, ctx, state, t, selector);
  }

  refreshStatusBar(ctx, state);
  ctx.ui.notify(
    `${targets.length} rol güncellendi (${selector ?? "varsayılan"}) -> ${savedPath}`,
    "info",
  );
}

export async function openModelRoleConfigurator(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  state: OmoRuntimeState,
): Promise<void> {
  while (true) {
    const scopePath = getConfigPath(state.preferredConfigScope, ctx.cwd);
    type MenuAction =
      | { kind: "done" }
      | { kind: "toggle_scope" }
      | { kind: "bulk" }
      | { kind: "target"; target: OmoTargetSpec };

    const entries: Array<{ label: string; description?: string; item: MenuAction }> = [
      {
        label: `📁 Kayıt Kapsamı: ${state.preferredConfigScope === "global" ? "Global" : "Proje"}`,
        description: `Hedef dosya: ${scopePath} (değiştirmek için seçin)`,
        item: { kind: "toggle_scope" },
      },
      {
        label: "⚡ Hızlı Toplu Eşleştir (birden fazla role tek seferde model ata)",
        description: "vLLM / llama.cpp tek veya çift model kurulumları için ideal",
        item: { kind: "bulk" },
      },
    ];

    for (const target of OMO_TARGETS) {
      const current = describeCurrentMapping(target, ctx.cwd, ctx.modelRegistry);
      const kindTag =
        target.kind === "primary" ? "[Ana Rol]" : target.kind === "subagent" ? "[Alt Ajan]" : "[Kategori]";
      entries.push({
        label: `${kindTag} ${target.label}`,
        description: current,
        item: { kind: "target", target },
      });
    }

    entries.push({
      label: "✅ Kapat",
      description: "Rol-model eşleştiriciden çık",
      item: { kind: "done" },
    });

    const chosen = await selectFromMap<MenuAction>(
      ctx,
      "OmO Rol & Model Yöneticisi (omp ModelRegistry)",
      entries,
    );
    if (!chosen || chosen.kind === "done") break;

    if (chosen.kind === "toggle_scope") {
      state.preferredConfigScope = state.preferredConfigScope === "global" ? "project" : "global";
      ctx.ui.notify(
        `Kayıt kapsamı değiştirildi: ${getConfigPath(state.preferredConfigScope, ctx.cwd)}`,
        "info",
      );
      continue;
    }

    if (chosen.kind === "bulk") {
      await runBulkAssignment(pi, ctx, state);
      continue;
    }

    const { selector, cancelled } = await pickModelSelectorForTarget(ctx, chosen.target.label);
    if (cancelled) continue;

    const savedPath = await applyTargetAssignment(pi, ctx, state, chosen.target, selector);
    refreshStatusBar(ctx, state);
    ctx.ui.notify(
      `${chosen.target.targetId} -> ${selector ?? "otomatik miras"} (${savedPath})`,
      "info",
    );
  }
}

export function syncBundledAgents(scope: ConfigScope, cwd: string): { targetDir: string; count: number } {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const bundledAgentsDir = path.resolve(currentDir, "..", "agents");
  if (!fs.existsSync(bundledAgentsDir)) {
    throw new Error(`Bundled agents klasörü bulunamadı: ${bundledAgentsDir}`);
  }

  const targetDir =
    scope === "project"
      ? path.join(cwd, ".omp", "agents")
      : path.join(getOmpAgentDir(), "agents");

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const files = fs.readdirSync(bundledAgentsDir).filter((name) => name.endsWith(".md"));
  for (const file of files) {
    fs.copyFileSync(path.join(bundledAgentsDir, file), path.join(targetDir, file));
  }
  return { targetDir, count: files.length };
}

async function handleStartWork(
  pi: ExtensionAPI,
  ctx: ExtensionCommandContext,
  state: OmoRuntimeState,
  rawArgs: string,
): Promise<void> {
  const plans = listPlans(ctx.cwd);
  if (plans.length === 0) {
    ctx.ui.notify(
      "Henüz .sisyphus/plans/ altında kayıtlı bir plan yok. Önce `/plan <konu>` ile Prometheus planı oluşturun.",
      "warning",
    );
    return;
  }

  const requestedSlug = rawArgs.trim();
  let chosenPlan = requestedSlug
    ? plans.find((p) => p.slug === requestedSlug || p.slug.includes(requestedSlug))
    : undefined;

  if (!chosenPlan) {
    if (plans.length === 1) {
      chosenPlan = plans[0];
    } else {
      chosenPlan = await selectFromMap(
        ctx,
        "Atlas ile Başlatılacak Boulder Planını Seçin",
        plans.map((p) => ({
          label: `${p.slug}${p.isActive ? " (aktif)" : ""}`,
          description: `${p.title} — ${p.completedSteps}/${p.totalSteps} adım`,
          item: p,
        })),
      );
    }
  }
  if (!chosenPlan) return;

  const existing = loadBoulderState(ctx.cwd);
  const currentBoulder =
    existing && existing.activePlanSlug === chosenPlan.slug
      ? existing
      : {
          activePlanSlug: chosenPlan.slug,
          planPath: path.join(".sisyphus", "plans", `${chosenPlan.slug}.md`).replace(/\\/g, "/"),
          status: "ready" as const,
          momusVerdict: "PENDING" as const,
          startedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

  if (currentBoulder.momusVerdict !== "APPROVED") {
    const proceed = await ctx.ui.confirm(
      "Momus Onayı Eksik",
      `Plan '${chosenPlan.slug}' için Momus durumu: ${currentBoulder.momusVerdict}. Yine de Atlas icrasını başlatmak istiyor musunuz?`,
    );
    if (!proceed) return;
  }

  saveBoulderState(ctx.cwd, {
    ...currentBoulder,
    status: "in_progress",
  });

  state.continuationCount = 0;
  state.stalledTurns = 0;
  state.lastCompletedSteps = chosenPlan.completedSteps;
  state.lastUserPrompt = chosenPlan.slug;

  await switchPrimaryRole(pi, ctx, state, "atlas", { enableUltrawork: true });

  await pi.sendUserMessage(
    `Boulder plan '${chosenPlan.slug}' (${currentBoulder.planPath}) is now active under Atlas. Inspect the plan and .sisyphus/notepads/${chosenPlan.slug}/, then execute the next unchecked steps wave-by-wave, verify every change independently, record learnings, and check off completed steps with omo_boulder.`,
    { deliverAs: "followUp" },
  );
}

async function openStartupRoleSelector(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  state: OmoRuntimeState,
): Promise<void> {
  const current = resolveStartupRole(ctx.cwd);
  const picked = await selectFromMap<ActiveOmoMode>(
    ctx,
    `omp Açılış Rolü (Şu an: ${current}) — Kapsam: ${state.preferredConfigScope}`,
    [
      {
        label: "off — Standart omp (Pasif Başla)",
        description: "Açılışta OmO:Sisyphus açılmaz; /plan, /ulw veya /sisyphus yazınca devreye girer",
        item: "off",
      },
      {
        label: "sisyphus — Ana Orkestratör (Varsayılan)",
        description: "omp açılır açılmaz OmO:Sisyphus olarak başlar",
        item: "sisyphus",
      },
      {
        label: "prometheus — Stratejik Planlayıcı",
        description: "Açılışta doğrudan salt-okunur planlama & mülakat modunda başlar",
        item: "prometheus",
      },
      {
        label: "hephaestus — Otonom Derin Usta",
        description: "Açılışta doğrudan Hephaestus derin uygulama modunda başlar",
        item: "hephaestus",
      },
      {
        label: "atlas — Boulder Plan İcracısı",
        description: "Açılışta doğrudan Atlas boulder icra modunda başlar",
        item: "atlas",
      },
    ],
  );
  if (!picked) return;

  const savedAt = writeStartupRole(picked, state.preferredConfigScope, ctx.cwd);
  await switchPrimaryRole(pi, ctx, state, picked, { silent: true });
  ctx.ui.notify(`Açılış rolü '${picked}' olarak kaydedildi (${savedAt}) ve şimdi uygulandı.`, "info");
}

async function openMainMenu(
  pi: ExtensionAPI,
  ctx: ExtensionCommandContext,
  state: OmoRuntimeState,
): Promise<void> {
  type Action =
    | "models"
    | "startup"
    | "off"
    | "sisyphus"
    | "prometheus"
    | "atlas"
    | "hephaestus"
    | "toggle_ulw"
    | "start_work"
    | "sync_agents";

  const currentStartup = resolveStartupRole(ctx.cwd);
  const picked = await selectFromMap<Action>(ctx, "Oh My OpenAgent (oh-my-omp) Kontrol Merkezi", [
    {
      label: "🎛️ Rol & Model Eşleştirici (/omo-models)",
      description: "omp ModelRegistry'den keşfedilen modelleri Sisyphus/Prometheus/Atlas ve alt ajanlara ata",
      item: "models",
    },
    {
      label: `🚀 Açılış Rolünü Değiştir (Şu an: ${currentStartup})`,
      description: "omp ilk açıldığında Sisyphus yerine pasif ('off') veya başka rolle başlat",
      item: "startup",
    },
    {
      label: "⏸️ Pasif / Standart omp Moduna Geç (/omo off)",
      description: "Bu oturumda OmO yönlendirmesini durdurur ve rozeti gizler",
      item: "off",
    },
    {
      label: "🚀 /start-work — Aktif Planı Atlas ile İcra Et",
      description: ".sisyphus/plans/ içindeki onaylı planı adım adım uygula",
      item: "start_work",
    },
    {
      label: "🪨 Rol: Sisyphus (Ana Orkestratör)",
      description: ROLE_METADATA.sisyphus.badge,
      item: "sisyphus",
    },
    {
      label: "🧭 Rol: Prometheus (Salt-Okunur Stratejik Planlayıcı)",
      description: "Mülakat + .sisyphus/plans/ + Momus denetimi",
      item: "prometheus",
    },
    {
      label: "🏛️ Rol: Atlas (Boulder İcra Şefi)",
      description: "Plan dalga koordinasyonu + bağımsız doğrulama",
      item: "atlas",
    },
    {
      label: "⚒️ Rol: Hephaestus (Otonom Derin Usta)",
      description: "Derin mimari & karmaşık implementasyon",
      item: "hephaestus",
    },
    {
      label: `⚡ Ultrawork Modu: ${state.ultraworkActive ? "AÇIK -> Kapat" : "KAPALI -> Aç"}`,
      description: "Tamamlanana kadar otomatik devam ve paralel alt-ajan fan-out",
      item: "toggle_ulw",
    },
    {
      label: "📦 Alt Ajanları Senkronize Et (sync-agents)",
      description: "13 uzman/kategori .md tanımını ~/.omp/agent/agents/ altına kopyalar",
      item: "sync_agents",
    },
  ]);

  if (!picked) return;
  if (picked === "models") return openModelRoleConfigurator(pi, ctx, state);
  if (picked === "startup") return openStartupRoleSelector(pi, ctx, state);
  if (picked === "start_work") return handleStartWork(pi, ctx, state, "");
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

export function registerOmoCommands(pi: ExtensionAPI, state: OmoRuntimeState): void {
  pi.registerCommand("omo", {
    description: "Oh My OpenAgent kontrol menüsü (/omo [models|startup|off|status|ulw|sync-agents|reset])",
    getArgumentCompletions(prefix: string) {
      const subcommands = ["models", "startup", "off", "status", "ulw", "sync-agents", "reset"];
      return subcommands
        .filter((s) => s.startsWith(prefix.trim().toLowerCase()))
        .map((value) => ({ value, label: value }));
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
        const requested = parts[1] as ActiveOmoMode | undefined;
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
          `Boulder: ${snap.state ? `${snap.state.activePlanSlug} [${snap.state.status}, Momus:${snap.state.momusVerdict}]` : "yok"}`,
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
    },
  });

  pi.registerCommand("native", {
    description: "OmO'yu pasif yapıp standart omp moduna dön (/omo off kısayolu)",
    async handler(_args, ctx) {
      await switchPrimaryRole(pi, ctx, state, "off");
    },
  });

  const openModelsHandler = async (_args: string, ctx: ExtensionCommandContext) => {
    await openModelRoleConfigurator(pi, ctx, state);
  };
  pi.registerCommand("omo-models", {
    description: "omp tarafından keşfedilen modelleri OmO rollerine/kategorilerine ata",
    handler: openModelsHandler,
  });
  pi.registerCommand("models-omo", {
    description: "/omo-models kısayolu — OmO rol-model eşleştiricisini açar",
    handler: openModelsHandler,
  });

  const planHandler = async (args: string, ctx: ExtensionCommandContext) => {
    await switchPrimaryRole(pi, ctx, state, "prometheus", { enableUltrawork: false });
    const topic = args.trim();
    if (topic) {
      state.lastUserPrompt = topic;
      await pi.sendUserMessage(
        `[Prometheus Planning Mode] Inspect the codebase, run a fast 'metis' gap check via task for multi-file scope, ask concise interview questions ONLY if critical decisions remain genuinely ambiguous, draft a structured boulder plan via omo_boulder(action='init', overwrite=true if replacing an unfinished plan), and audit it with 'momus' for: ${topic}`,
        { deliverAs: "followUp" },
      );
    }
  };
  pi.registerCommand("plan", {
    description: "Prometheus stratejik planlama ve mülakat moduna geç (/plan [konu])",
    handler: planHandler,
  });
  pi.registerCommand("prometheus", {
    description: "Prometheus planlayıcı rolüne geç (/prometheus [konu])",
    handler: planHandler,
  });

  pi.registerCommand("start-work", {
    description: "Onaylanmış .sisyphus/plans/ planını Atlas ile başlat (/start-work [slug])",
    getArgumentCompletions(prefix: string) {
      const plans = listPlans(process.cwd());
      return plans
        .filter((p) => p.slug.startsWith(prefix.trim().toLowerCase()))
        .map((p) => ({ value: p.slug, label: `${p.slug} (${p.completedSteps}/${p.totalSteps})` }));
    },
    async handler(args, ctx) {
      await handleStartWork(pi, ctx, state, args);
    },
  });

  const ulwHandler = async (args: string, ctx: ExtensionCommandContext) => {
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
    handler: ulwHandler,
  });
  pi.registerCommand("ultrawork", {
    description: "Sisyphus + Ultrawork otonom modunu başlat (/ultrawork [görev])",
    handler: ulwHandler,
  });

  for (const directRole of ["sisyphus", "atlas", "hephaestus"] as const) {
    pi.registerCommand(directRole, {
      description: `${ROLE_METADATA[directRole].displayName} rolüne geç (/${directRole} [istek])`,
      async handler(args, ctx) {
        await switchPrimaryRole(pi, ctx, state, directRole);
        const prompt = args.trim();
        if (prompt) {
          state.lastUserPrompt = prompt;
          await pi.sendUserMessage(prompt, { deliverAs: "followUp" });
        }
      },
    });
  }
}

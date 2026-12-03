#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const VALID_ROLES = new Set(["off", "sisyphus", "prometheus", "hephaestus", "atlas"]);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pkgRoot = path.resolve(__dirname, "..");

function getAgentDir() {
  const fromEnv =
    process.env.PI_CODING_AGENT_DIR?.trim() || process.env.OMP_CODING_AGENT_DIR?.trim();
  return fromEnv || path.join(os.homedir(), ".omp", "agent");
}

function getPluginsDir() {
  return path.resolve(getAgentDir(), "..", "plugins");
}

function hasOmpCli() {
  const probe = spawnSync("omp", ["--version"], { stdio: "ignore" });
  return probe.status === 0;
}

function runOmp(args) {
  return spawnSync("omp", args, { stdio: "inherit" });
}

function copyDirFiles(srcDir, dstDir, extFilter) {
  if (!fs.existsSync(srcDir)) return 0;
  fs.mkdirSync(dstDir, { recursive: true });
  let count = 0;
  for (const name of fs.readdirSync(srcDir)) {
    if (extFilter && !name.endsWith(extFilter)) continue;
    fs.copyFileSync(path.join(srcDir, name), path.join(dstDir, name));
    count += 1;
  }
  return count;
}

function setStartupRole(role, scope, targetDir) {
  if (!VALID_ROLES.has(role)) {
    throw new Error(`Invalid startup role '${role}'. Expected one of: ${[...VALID_ROLES].join(", ")}`);
  }

  if (scope === "project") {
    const overridePath = path.join(targetDir, ".omp", "plugin-overrides.json");
    fs.mkdirSync(path.dirname(overridePath), { recursive: true });
    let data = {};
    if (fs.existsSync(overridePath)) {
      try {
        data = JSON.parse(fs.readFileSync(overridePath, "utf8"));
      } catch {
        data = {};
      }
    }
    data.settings = data.settings ?? {};
    data.settings["oh-my-omp"] = data.settings["oh-my-omp"] ?? {};
    data.settings["oh-my-omp"].startupRole = role;
    fs.writeFileSync(overridePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
    return overridePath;
  }

  if (hasOmpCli()) {
    const res = runOmp(["plugin", "config", "set", "oh-my-omp", "startupRole", role]);
    if (res.status === 0) {
      return path.join(getPluginsDir(), "omp-plugins.lock.json");
    }
  }

  const lockPath = path.join(getPluginsDir(), "omp-plugins.lock.json");
  if (fs.existsSync(lockPath)) {
    const data = JSON.parse(fs.readFileSync(lockPath, "utf8"));
    data.settings = data.settings ?? {};
    data.settings["oh-my-omp"] = data.settings["oh-my-omp"] ?? {};
    data.settings["oh-my-omp"].startupRole = role;
    fs.writeFileSync(lockPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
    return lockPath;
  }

  const cfgPath = path.join(getAgentDir(), "config.yml");
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  const raw = fs.existsSync(cfgPath) ? fs.readFileSync(cfgPath, "utf8") : "";
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw ? raw.split(/\r?\n/) : [];
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  const idx = lines.findIndex((l) => /^omoStartupRole\s*:/.test(l));
  if (idx >= 0) lines[idx] = `omoStartupRole: ${role}`;
  else lines.push(`omoStartupRole: ${role}`);
  fs.writeFileSync(cfgPath, `${lines.join(eol)}${eol}`, "utf8");
  return cfgPath;
}

function parseFlags(argv) {
  const positional = [];
  const flags = { project: false, copyOnly: false, target: process.cwd(), startupRole: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--project" || arg === "-p") flags.project = true;
    else if (arg === "--copy-only") flags.copyOnly = true;
    else if (arg === "--target" && argv[i + 1]) flags.target = path.resolve(argv[++i]);
    else if (arg === "--startup-role" && argv[i + 1]) flags.startupRole = argv[++i].toLowerCase();
    else if (arg === "--help" || arg === "-h") flags.help = true;
    else positional.push(arg);
  }
  return { positional, flags };
}

function printHelp() {
  console.log(`oh-my-omp CLI

Usage:
  oh-my-omp install [--project] [--target <dir>] [--startup-role <role>] [--copy-only]
  oh-my-omp startup <off|sisyphus|prometheus|hephaestus|atlas> [--project] [--target <dir>]
  oh-my-omp uninstall [--project] [--target <dir>]
  oh-my-omp status
`);
}

function main() {
  const { positional, flags } = parseFlags(process.argv.slice(2));
  const cmd = positional[0] ?? "help";

  if (flags.help || cmd === "help") {
    printHelp();
    return;
  }

  if (cmd === "install") {
    const scope = flags.project ? "project" : "global";
    if (!flags.project && !flags.copyOnly && hasOmpCli()) {
      const res = runOmp(["plugin", "install", pkgRoot, "--force"]);
      if (res.status !== 0) {
        process.exit(res.status ?? 1);
      }
    } else {
      const extDest = flags.project
        ? path.join(flags.target, ".omp", "extensions", "oh-my-omp")
        : path.join(getAgentDir(), "extensions", "oh-my-omp");
      const agentDest = flags.project
        ? path.join(flags.target, ".omp", "agents")
        : path.join(getAgentDir(), "agents");

      fs.mkdirSync(extDest, { recursive: true });
      fs.copyFileSync(path.join(pkgRoot, "package.json"), path.join(extDest, "package.json"));
      copyDirFiles(path.join(pkgRoot, "dist"), path.join(extDest, "dist"), ".js");
      copyDirFiles(path.join(pkgRoot, "src"), path.join(extDest, "src"), ".ts");
      const agentCount = copyDirFiles(path.join(pkgRoot, "agents"), agentDest, ".md");
      console.log(`[OK] Extension installed -> ${extDest}`);
      console.log(`[OK] ${agentCount} agents installed -> ${agentDest}`);
    }

    if (flags.startupRole) {
      const saved = setStartupRole(flags.startupRole, scope, flags.target);
      console.log(`[OK] startupRole='${flags.startupRole}' saved -> ${saved}`);
    }
    return;
  }

  if (cmd === "startup") {
    const role = positional[1]?.toLowerCase();
    if (!role) {
      console.error("Usage: oh-my-omp startup <off|sisyphus|prometheus|hephaestus|atlas>");
      process.exit(1);
    }
    const saved = setStartupRole(role, flags.project ? "project" : "global", flags.target);
    console.log(`[OK] startupRole='${role}' saved -> ${saved}`);
    return;
  }

  if (cmd === "uninstall") {
    if (!flags.project && hasOmpCli()) {
      runOmp(["plugin", "uninstall", "oh-my-omp"]);
    }
    const extDest = flags.project
      ? path.join(flags.target, ".omp", "extensions", "oh-my-omp")
      : path.join(getAgentDir(), "extensions", "oh-my-omp");
    if (fs.existsSync(extDest)) {
      fs.rmSync(extDest, { recursive: true, force: true });
      console.log(`[OK] Removed ${extDest}`);
    }
    return;
  }

  if (cmd === "status") {
    const agentDir = getAgentDir();
    const lockPath = path.join(getPluginsDir(), "omp-plugins.lock.json");
    let startupRole = process.env.OMP_OMO_STARTUP_ROLE || "sisyphus (default)";
    if (fs.existsSync(lockPath)) {
      try {
        const data = JSON.parse(fs.readFileSync(lockPath, "utf8"));
        const configured = data?.settings?.["oh-my-omp"]?.startupRole;
        if (configured) startupRole = configured;
      } catch {
        // Ignore parse error
      }
    }
    console.log(`Package root: ${pkgRoot}`);
    console.log(`omp CLI detected: ${hasOmpCli()}`);
    console.log(`Agent dir: ${agentDir}`);
    console.log(`Configured startupRole: ${startupRole}`);
    return;
  }

  printHelp();
  process.exit(1);
}

main();

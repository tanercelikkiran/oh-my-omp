import { afterEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  getTargetSpec,
  readOmpModelConfig,
  resolveSubagentSpawnOverride,
  writeRoleAssignment,
} from "../src/config-bridge.ts";

const tempRoots: string[] = [];

function makeTempEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "oh-my-omp-test-"));
  tempRoots.push(root);
  const agentDir = path.join(root, "agent");
  const cwd = path.join(root, "project");
  fs.mkdirSync(agentDir, { recursive: true });
  fs.mkdirSync(cwd, { recursive: true });
  process.env.PI_CODING_AGENT_DIR = agentDir;
  return { root, agentDir, cwd, configPath: path.join(agentDir, "config.yml") };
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

describe("config-bridge YAML writer and resolver", () => {
  it("preserves comments/other keys, never nests agentModelOverrides, and handles CRLF", () => {
    const { cwd, configPath } = makeTempEnv();

    const initialCrlf = [
      "# Top comment",
      "modelRoles:",
      "  default: llama.cpp/qwen3.8-27b",
      "  plan: llama.cpp/qwen3.8-27b",
      "  smol: llama.cpp/qwen3.8-27b",
      "provider:",
      "  appendOnlyContext: on",
      "",
      "task:",
      "  # Task comment",
      "  agentModelOverrides:",
      '    hephaestus: "@omo_hephaestus"',
      "",
    ].join("\r\n");

    fs.writeFileSync(configPath, initialCrlf, "utf8");

    const hephaestus = getTargetSpec("hephaestus")!;
    const explore = getTargetSpec("explore")!;
    const quick = getTargetSpec("quick")!;
    const metis = getTargetSpec("metis")!;

    writeRoleAssignment(hephaestus, "llama.cpp/qwen3.8-27b:high", "global", cwd);
    writeRoleAssignment(explore, "@smol", "global", cwd);
    writeRoleAssignment(quick, "llama.cpp/qwen3.8-27b:off", "global", cwd);
    writeRoleAssignment(metis, "@plan", "global", cwd);
    // Reset explore back to undefined
    writeRoleAssignment(explore, undefined, "global", cwd);

    const finalYaml = fs.readFileSync(configPath, "utf8");
    const overrideHeaders = finalYaml.match(/^\s*agentModelOverrides\s*:/gm) ?? [];
    expect(overrideHeaders.length).toBe(1);
    expect(finalYaml).toContain("# Top comment");
    expect(finalYaml).toContain("# Task comment");
    expect(finalYaml).toContain("appendOnlyContext: on");
    // No dangling @omo_* written to agentModelOverrides
    expect(finalYaml).not.toContain("@omo_hephaestus");
    expect(finalYaml).not.toContain("@omo_quick");

    const parsed = readOmpModelConfig(cwd);
    expect(parsed.modelRoles.omo_hephaestus).toBe("llama.cpp/qwen3.8-27b:high");
    expect(parsed.modelRoles.omo_quick).toBe("llama.cpp/qwen3.8-27b:off");
    expect(parsed.agentModelOverrides.hephaestus).toBe("llama.cpp/qwen3.8-27b:high");
    expect(parsed.agentModelOverrides["omo-quick"]).toBe("llama.cpp/qwen3.8-27b:off");
    expect(parsed.agentModelOverrides.metis).toBe("@plan");
    expect(parsed.agentModelOverrides.explore).toBeUndefined();
  });

  it("ignores dangling @omo_* agentModelOverrides and falls back to active modelRoles", () => {
    const { cwd, configPath } = makeTempEnv();

    fs.writeFileSync(
      configPath,
      [
        "modelRoles:",
        "  default: llama.cpp/qwen3.8-27b",
        "  plan: llama.cpp/qwen3.8-27b",
        "  smol: llama.cpp/qwen3.8-27b",
        "task:",
        "  agentModelOverrides:",
        '    hephaestus: "@omo_hephaestus"',
        '    omo-quick: "@omo_quick"',
        '    metis: "@plan"',
        "",
      ].join("\n"),
      "utf8",
    );

    const heph = resolveSubagentSpawnOverride("hephaestus", cwd);
    expect(heph?.patterns).not.toContain("@omo_hephaestus");
    expect(heph?.patterns).toContain("@default");

    const quick = resolveSubagentSpawnOverride("omo-quick", cwd);
    expect(quick?.patterns).not.toContain("@omo_quick");
    expect(quick?.patterns).toEqual(["@smol", "@default"]);

    const metis = resolveSubagentSpawnOverride("metis", cwd);
    expect(metis?.patterns[0]).toBe("@plan");
  });
});

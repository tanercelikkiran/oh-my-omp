import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");

const distDir = path.join(repoRoot, "dist");
const distOut = path.join(distDir, "index.js");
fs.mkdirSync(distDir, { recursive: true });

execFileSync(
  "bun",
  [
    "build",
    path.join(repoRoot, "src", "index.ts"),
    "--outfile",
    distOut,
    "--target",
    "node",
    "--format",
    "esm",
    "--external",
    "@oh-my-pi/*",
  ],
  { cwd: repoRoot, stdio: "inherit" },
);

const bundleRoot = path.join(repoRoot, "oh_my_omp", "bundle");
fs.rmSync(bundleRoot, { recursive: true, force: true });
fs.mkdirSync(path.join(bundleRoot, "dist"), { recursive: true });
fs.mkdirSync(path.join(bundleRoot, "src"), { recursive: true });
fs.mkdirSync(path.join(bundleRoot, "agents"), { recursive: true });

// Write a slim runtime package.json inside the Python bundle so `omp plugin install <bundle>` stays 100% offline.
const rootPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
const bundlePkg = {
  name: rootPkg.name,
  version: rootPkg.version,
  description: rootPkg.description,
  type: rootPkg.type,
  license: rootPkg.license,
  main: "./dist/index.js",
  omp: rootPkg.omp,
  pi: rootPkg.pi,
};
fs.writeFileSync(
  path.join(bundleRoot, "package.json"),
  `${JSON.stringify(bundlePkg, null, 2)}\n`,
  "utf8",
);

fs.copyFileSync(distOut, path.join(bundleRoot, "dist", "index.js"));
fs.copyFileSync(path.join(repoRoot, "README.md"), path.join(bundleRoot, "README.md"));

for (const file of fs.readdirSync(path.join(repoRoot, "src"))) {
  if (file.endsWith(".ts")) {
    fs.copyFileSync(path.join(repoRoot, "src", file), path.join(bundleRoot, "src", file));
  }
}

for (const file of fs.readdirSync(path.join(repoRoot, "agents"))) {
  if (file.endsWith(".md")) {
    fs.copyFileSync(path.join(repoRoot, "agents", file), path.join(bundleRoot, "agents", file));
  }
}

console.log(`[build] Bundled ESM entrypoint -> ${distOut}`);
console.log(`[build] Synced Python package bundle -> ${bundleRoot}`);

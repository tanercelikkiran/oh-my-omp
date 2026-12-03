import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");

function computeNextVersion(current, arg) {
  if (/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(arg)) {
    return arg;
  }
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(current);
  if (!m) {
    throw new Error(`Unsupported current version format: ${current}`);
  }
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  if (arg === "patch") return `${major}.${minor}.${patch + 1}`;
  if (arg === "minor") return `${major}.${minor + 1}.0`;
  if (arg === "major") return `${major + 1}.0.0`;
  throw new Error(`Invalid bump target '${arg}'. Use patch | minor | major | X.Y.Z`);
}

function main() {
  const arg = process.argv[2];
  if (!arg) {
    console.error("Usage: bun run version:bump <patch|minor|major|X.Y.Z>");
    process.exit(1);
  }

  const pkgPath = path.join(repoRoot, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const nextVersion = computeNextVersion(pkg.version, arg);

  pkg.version = nextVersion;
  if (pkg.omp && typeof pkg.omp === "object") {
    pkg.omp.version = nextVersion;
  }
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");

  const pyprojectPath = path.join(repoRoot, "pyproject.toml");
  const pyprojectRaw = fs.readFileSync(pyprojectPath, "utf8");
  const pyprojectNext = pyprojectRaw.replace(
    /^(version\s*=\s*)"[^"]+"/m,
    `$1"${nextVersion}"`,
  );
  fs.writeFileSync(pyprojectPath, pyprojectNext, "utf8");

  const initPyPath = path.join(repoRoot, "oh_my_omp", "__init__.py");
  const initPyRaw = fs.readFileSync(initPyPath, "utf8");
  const initPyNext = initPyRaw.replace(
    /^(__version__\s*=\s*)"[^"]+"/m,
    `$1"${nextVersion}"`,
  );
  fs.writeFileSync(initPyPath, initPyNext, "utf8");

  execFileSync("bun", [path.join(repoRoot, "scripts", "build.mjs")], {
    cwd: repoRoot,
    stdio: "inherit",
  });

  console.log(`\n[OK] Bumped version -> ${nextVersion} across package.json, pyproject.toml, oh_my_omp/__init__.py, and dist/index.js`);
  console.log("\nNext steps to publish release:");
  console.log("  git add -A");
  console.log(`  git commit -m "chore: release v${nextVersion}"`);
  console.log(`  git tag v${nextVersion}`);
  console.log("  git push origin main --follow-tags");
}

main();

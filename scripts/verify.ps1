$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Failures = 0

function Pass([string]$Msg) {
    Write-Host "[PASS] $Msg" -ForegroundColor Green
}

function Fail([string]$Msg) {
    Write-Host "[FAIL] $Msg" -ForegroundColor Red
    $script:Failures++
}

# 1. Check package.json and tsconfig.json
try {
    $Pkg = Get-Content (Join-Path $RepoRoot "package.json") -Raw | ConvertFrom-Json
    if ($Pkg.omp.extensions -contains "./dist/index.js") {
        Pass "package.json parses cleanly and declares omp.extensions -> ./dist/index.js"
    } else {
        Fail "package.json missing omp.extensions -> ./dist/index.js"
    }
    if ($Pkg.omp.settings.startupRole.values -contains "off") {
        Pass "package.json declares omp.settings.startupRole with 'off' standby mode"
    } else {
        Fail "package.json missing omp.settings.startupRole.values -> 'off'"
    }
    if (-not $Pkg.dependencies) {
        Pass "package.json has zero external runtime dependencies"
    } else {
        Fail "package.json must not declare external runtime dependencies"
    }
} catch {
    Fail "package.json parse error: $_"
}

try {
    $null = Get-Content (Join-Path $RepoRoot "tsconfig.json") -Raw | ConvertFrom-Json
    Pass "tsconfig.json parses cleanly"
} catch {
    Fail "tsconfig.json parse error: $_"
}

# 2. Check all 13 agent markdown definitions
$ExpectedAgents = @(
    "metis", "momus", "oracle", "librarian", "explore", "hephaestus", "sisyphus-junior",
    "omo-quick", "omo-deep", "omo-visual-engineering", "omo-writing",
    "omo-unspecified-low", "omo-unspecified-high"
)

$AgentsDir = Join-Path $RepoRoot "agents"
foreach ($Agent in $ExpectedAgents) {
    $File = Join-Path $AgentsDir "$Agent.md"
    if (-not (Test-Path $File)) {
        Fail "Missing agent definition: agents/$Agent.md"
        continue
    }
    $Raw = Get-Content $File -Raw
    if ($Raw -notmatch "(?s)^---\r?\n(.*?)\r?\n---\r?\n(.*)$") {
        Fail "Agent agents/$Agent.md missing valid YAML frontmatter"
        continue
    }
    $Fm = $Matches[1]
    $Body = $Matches[2].Trim()
    if ($Fm -notmatch "(?m)^name:\s*$Agent\s*$") {
        Fail "Agent agents/$Agent.md frontmatter 'name:' does not match '$Agent'"
        continue
    }
    if ($Fm -match "(?m)^name:\s*(main|sub)\s*$") {
        Fail "Agent agents/$Agent.md uses reserved name 'main' or 'sub'"
        continue
    }
    if ($Fm -notmatch "(?m)^description:\s*\S+") {
        Fail "Agent agents/$Agent.md missing 'description:'"
        continue
    }
    if ($Fm -notmatch "(?m)^thinkingLevel:\s*(off|minimal|low|medium|high|xhigh)\s*$") {
        Fail "Agent agents/$Agent.md missing valid 'thinkingLevel:'"
        continue
    }
    if ($Body.Length -lt 200) {
        Fail "Agent agents/$Agent.md body too short ($($Body.Length) chars)"
        continue
    }
    Pass "Agent definition valid: agents/$Agent.md"
}

# 3. Check TypeScript files under src/
$SrcDir = Join-Path $RepoRoot "src"
$TsFiles = Get-ChildItem -Path $SrcDir -Filter "*.ts"
if ($TsFiles.Count -lt 7) {
    Fail "Expected at least 7 TypeScript files in src/, found $($TsFiles.Count)"
}

foreach ($Ts in $TsFiles) {
    $Content = Get-Content $Ts.FullName -Raw
    $Name = $Ts.Name

    # Check relative imports resolve to real files
    $ImportMatches = [regex]::Matches($Content, 'from\s+["''](\.[^"'']+)["'']')
    foreach ($M in $ImportMatches) {
        $Rel = $M.Groups[1].Value
        $TargetPath = Join-Path $SrcDir ($Rel -replace '^\./', '')
        if (-not (Test-Path $TargetPath)) {
            Fail "${Name}: unresolved relative import '$Rel' ($TargetPath)"
        }
    }

    # Check no non-node, non-relative runtime imports (only `import type ... from "@oh-my-pi/pi-coding-agent"`)
    $AllImports = [regex]::Matches($Content, '(?m)^\s*import\s+(?!type\b).*?from\s+["'']([^"'']+)["'']')
    foreach ($M in $AllImports) {
        $Spec = $M.Groups[1].Value
        if (-not ($Spec.StartsWith("./") -or $Spec.StartsWith("../") -or $Spec.StartsWith("node:"))) {
            Fail "${Name}: disallowed runtime external import '$Spec'"
        }
    }

    # Verify ExtensionUISelectOption objects do not include 'value:' passed to ctx.ui.select
    if ($Name -eq "ui-commands.ts" -and $Content -match 'ctx\.ui\.select') {
        if ($Content -match 'options\.push\(\{\s*label:[^}]*\bvalue\s*:') {
            Fail "${Name}: ExtensionUISelectOption must NOT have a 'value' property"
        } else {
            Pass "ui-commands.ts ctx.ui.select adheres to { label, description } contract"
        }
    }

    # Verify registerTool uses 5-param execute(toolCallId, params, signal, onUpdate, ctx) and pi.zod
    if ($Name -eq "tools.ts") {
        if ($Content -match 'const\s+z\s*=\s*pi\.zod') {
            Pass "tools.ts uses runtime schema builder pi.zod"
        } else {
            Fail "tools.ts must use pi.zod"
        }
        $ExecMatches = [regex]::Matches($Content, 'async\s+execute\s*\(([^)]+)\)')
        if ($ExecMatches.Count -eq 3) {
            $AllFive = $true
            foreach ($EM in $ExecMatches) {
                $ArgCount = ($EM.Groups[1].Value -split ',').Count
                if ($ArgCount -ne 5) { $AllFive = $false }
            }
            if ($AllFive) {
                Pass "tools.ts registers 3 tools all using 5-argument execute(toolCallId, params, signal, onUpdate, ctx)"
            } else {
                Fail "tools.ts registerTool execute signature must have 5 arguments"
            }
        } else {
            Fail "tools.ts expected 3 registerTool execute handlers, found $($ExecMatches.Count)"
        }
    }

    # Basic balanced brace/paren sanity check (accounting for strings/comments coarsely via AST-free heuristic? No, check non-empty & export check)
    if ($Name -eq "index.ts") {
        if ($Content -match 'export\s+default\s+function\s+ompOmo\s*\(\s*pi\s*:\s*ExtensionAPI\s*\)') {
            Pass "src/index.ts exports default function ompOmo(pi: ExtensionAPI)"
        } else {
            Fail "src/index.ts missing default ExtensionAPI entrypoint"
        }
    }
    Pass "TypeScript module checks passed: src/$Name"
}

# 3b. Run real tsc --noEmit and bundled runtime checks when available
$TscCmd = Get-Command "tsc" -ErrorAction SilentlyContinue
if ((Test-Path (Join-Path $RepoRoot "node_modules")) -and $TscCmd) {
    Push-Location $RepoRoot
    try {
        & tsc --noEmit
        if ($LASTEXITCODE -eq 0) {
            Pass "tsc --noEmit passed with zero errors"
        } else {
            Fail "tsc --noEmit exited with code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
}

$DistIndex = Join-Path $RepoRoot "dist\index.js"
if (Test-Path $DistIndex) {
    Pass "Bundled entrypoint exists: dist/index.js"
    $BunCmd = Get-Command "bun" -ErrorAction SilentlyContinue
    if ($BunCmd) {
        Push-Location $RepoRoot
        try {
            $SmokeScript = @'
import ompOmo from "./dist/index.js";
const tools = [], hooks = [], commands = [];
const mk = () => { const s = { optional: () => s, describe: () => s }; return s; };
ompOmo({
  zod: { object: mk, string: mk, number: mk, boolean: mk, enum: mk, array: mk },
  registerTool(t) { tools.push(t.name); },
  on(ev) { hooks.push(ev); },
  registerCommand(name) { commands.push(name); },
  getAllTools() { return []; },
  getActiveTools() { return []; },
  setActiveTools: async () => {},
  setModel: async () => true,
  setThinkingLevel() {},
  getThinkingLevel() { return undefined; },
  appendEntry() {},
  sendUserMessage: async () => {},
});
if (tools.length !== 3 || hooks.length !== 9 || commands.length !== 12) {
  throw new Error(`Unexpected counts: tools=${tools.length} hooks=${hooks.length} commands=${commands.length}`);
}
'@
            $SmokeScript | & bun run -
            if ($LASTEXITCODE -eq 0) {
                Pass "dist/index.js runtime load check passed (3 tools, 9 hooks, 12 commands)"
            } else {
                Fail "dist/index.js runtime load check failed with exit code $LASTEXITCODE"
            }
        } finally {
            Pop-Location
        }
    }
} else {
    Fail "Missing bundled entrypoint: dist/index.js (run 'bun run build')"
}

# 3c. Verify Node and Python package CLIs and unit tests
$BunTestCmd = Get-Command "bun" -ErrorAction SilentlyContinue
if ($BunTestCmd -and (Test-Path (Join-Path $RepoRoot "tests"))) {
    Push-Location $RepoRoot
    try {
        & bun test
        if ($LASTEXITCODE -eq 0) {
            Pass "bun test unit suite passed"
        } else {
            Fail "bun test exited with code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
}

$NodeCmd = Get-Command "node" -ErrorAction SilentlyContinue
if ($NodeCmd) {
    & node (Join-Path $RepoRoot "bin\oh-my-omp.mjs") status | Out-Null
    if ($LASTEXITCODE -eq 0) {
        Pass "bin/oh-my-omp.mjs CLI status check passed"
    } else {
        Fail "bin/oh-my-omp.mjs CLI status check failed"
    }
}

$PyCmd = Get-Command "python" -ErrorAction SilentlyContinue
if ($PyCmd) {
    Push-Location $RepoRoot
    try {
        & python -m oh_my_omp status | Out-Null
        if ($LASTEXITCODE -eq 0) {
            Pass "python -m oh_my_omp CLI status check passed"
        } else {
            Fail "python -m oh_my_omp CLI status check failed"
        }
    } finally {
        Pop-Location
    }
}

# 4. Validate install.ps1 PowerShell AST syntax
$InstallPs1 = Join-Path $RepoRoot "scripts\install.ps1"
$ParseErrors = $null
$Tokens = $null
$null = [System.Management.Automation.Language.Parser]::ParseFile($InstallPs1, [ref]$Tokens, [ref]$ParseErrors)
if ($ParseErrors.Count -eq 0) {
    Pass "scripts/install.ps1 PowerShell syntax is valid"
} else {
    Fail "scripts/install.ps1 syntax errors: $($ParseErrors | Out-String)"
}

# 5. Smoke test install.ps1 -Scope Project into a temporary directory
$TempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("oh-my-omp-verify-" + [System.Guid]::NewGuid().ToString("N"))
try {
    New-Item -ItemType Directory -Force -Path $TempDir | Out-Null
    & $InstallPs1 -Scope Project -TargetDir $TempDir -CopyOnly | Out-Null

    $InstalledEntry = Join-Path $TempDir ".omp\extensions\oh-my-omp\dist\index.js"
    $InstalledSrcEntry = Join-Path $TempDir ".omp\extensions\oh-my-omp\src\index.ts"
    $InstalledAgents = Get-ChildItem (Join-Path $TempDir ".omp\agents") -Filter "*.md"
    if ((Test-Path $InstalledEntry) -and (Test-Path $InstalledSrcEntry) -and ($InstalledAgents.Count -eq 13)) {
        Pass "install.ps1 smoke test succeeded (installed dist + src + 13 agents to temp project)"
    } else {
        Fail "install.ps1 smoke test missing expected installed files"
    }
} finally {
    if (Test-Path $TempDir) {
        Remove-Item -Path $TempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}

Write-Host ""
if ($Failures -eq 0) {
    Write-Host "ALL CHECKS PASSED" -ForegroundColor Green
    exit 0
} else {
    Write-Host "$Failures CHECK(S) FAILED" -ForegroundColor Red
    exit 1
}

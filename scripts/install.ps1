param(
    [ValidateSet("Global", "Project")]
    [string]$Scope = "Global",
    [string]$TargetDir = (Get-Location).Path,
    [switch]$CopyOnly
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$DistDir = Join-Path $RepoRoot "dist"
$SrcDir = Join-Path $RepoRoot "src"
$AgentsDir = Join-Path $RepoRoot "agents"

if (-not (Test-Path (Join-Path $SrcDir "index.ts"))) {
    throw "Cannot locate src\index.ts under $RepoRoot"
}

if ($Scope -eq "Global") {
    $OmpAgentDir = if ($env:PI_CODING_AGENT_DIR) {
        $env:PI_CODING_AGENT_DIR
    } elseif ($env:OMP_CODING_AGENT_DIR) {
        $env:OMP_CODING_AGENT_DIR
    } else {
        Join-Path $HOME ".omp\agent"
    }
    $ExtDest = Join-Path $OmpAgentDir "extensions\oh-my-omp"
    $AgentDest = Join-Path $OmpAgentDir "agents"
} else {
    $ResolvedTarget = (Resolve-Path $TargetDir).Path
    $ExtDest = Join-Path $ResolvedTarget ".omp\extensions\oh-my-omp"
    $AgentDest = Join-Path $ResolvedTarget ".omp\agents"
}

New-Item -ItemType Directory -Force -Path (Join-Path $ExtDest "src") | Out-Null
New-Item -ItemType Directory -Force -Path $AgentDest | Out-Null

Copy-Item -Path (Join-Path $RepoRoot "package.json") -Destination (Join-Path $ExtDest "package.json") -Force
Copy-Item -Path (Join-Path $RepoRoot "tsconfig.json") -Destination (Join-Path $ExtDest "tsconfig.json") -Force
if (Test-Path $DistDir) {
    New-Item -ItemType Directory -Force -Path (Join-Path $ExtDest "dist") | Out-Null
    Copy-Item -Path (Join-Path $DistDir "*.js") -Destination (Join-Path $ExtDest "dist") -Force
}
Copy-Item -Path (Join-Path $SrcDir "*.ts") -Destination (Join-Path $ExtDest "src") -Force
Copy-Item -Path (Join-Path $AgentsDir "*.md") -Destination $AgentDest -Force

Write-Host "[OK] Extension installed to: $ExtDest"
Write-Host "[OK] Agents installed to:    $AgentDest"

if (-not $CopyOnly -and $Scope -eq "Global") {
    $OmpCmd = Get-Command "omp" -ErrorAction SilentlyContinue
    if ($OmpCmd) {
        Write-Host "[INFO] Detected omp CLI at $($OmpCmd.Source). You can also link directly via: omp plugin link `"$RepoRoot`""
    }
}

Write-Host ""
Write-Host "Next steps:"
Write-Host "  1. Start omp in your workspace"
Write-Host "  2. Run /omo-models to map auto-discovered vLLM / llama.cpp models to OmO roles"
Write-Host "  3. Run /plan <topic> (Prometheus) -> /start-work (Atlas) or /ulw <task> (Sisyphus)"

#!/usr/bin/env bash
set -euo pipefail

SCOPE="global"
TARGET_DIR="$(pwd)"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --scope)
      SCOPE="${2:-global}"
      shift 2
      ;;
    --target)
      TARGET_DIR="${2:-$(pwd)}"
      shift 2
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

if [[ "$SCOPE" == "global" ]]; then
  OMP_AGENT_DIR="${PI_CODING_AGENT_DIR:-${OMP_CODING_AGENT_DIR:-$HOME/.omp/agent}}"
  EXT_DEST="${OMP_AGENT_DIR}/extensions/oh-my-omp"
  AGENT_DEST="${OMP_AGENT_DIR}/agents"
elif [[ "$SCOPE" == "project" ]]; then
  EXT_DEST="${TARGET_DIR}/.omp/extensions/oh-my-omp"
  AGENT_DEST="${TARGET_DIR}/.omp/agents"
else
  echo "Invalid --scope '$SCOPE'. Expected 'global' or 'project'." >&2
  exit 1
fi

mkdir -p "${EXT_DEST}/src" "${AGENT_DEST}"
cp -f "${REPO_ROOT}/package.json" "${EXT_DEST}/package.json"
cp -f "${REPO_ROOT}/tsconfig.json" "${EXT_DEST}/tsconfig.json"
if [[ -d "${REPO_ROOT}/dist" ]]; then
  mkdir -p "${EXT_DEST}/dist"
  cp -f "${REPO_ROOT}/dist/"*.js "${EXT_DEST}/dist/"
fi
cp -f "${REPO_ROOT}/src/"*.ts "${EXT_DEST}/src/"
cp -f "${REPO_ROOT}/agents/"*.md "${AGENT_DEST}/"

echo "[OK] Extension installed to: ${EXT_DEST}"
echo "[OK] Agents installed to:    ${AGENT_DEST}"
echo ""
echo "Next steps:"
echo "  1. Start omp in your workspace (or run: omp plugin link \"${REPO_ROOT}\")"
echo "  2. Run /omo-models to bind auto-discovered vLLM / llama.cpp models to OmO roles"
echo "  3. Run /plan <topic> (Prometheus) -> /start-work (Atlas) or /ulw <task> (Sisyphus)"

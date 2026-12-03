from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

VALID_ROLES = ("off", "sisyphus", "prometheus", "hephaestus", "atlas")


def _get_agent_dir() -> Path:
    env_dir = (
        os.environ.get("PI_CODING_AGENT_DIR", "").strip()
        or os.environ.get("OMP_CODING_AGENT_DIR", "").strip()
    )
    if env_dir:
        return Path(env_dir)
    return Path.home() / ".omp" / "agent"


def _get_plugins_dir() -> Path:
    return _get_agent_dir().parent / "plugins"


def _get_bundle_dir() -> Path:
    pkg_dir = Path(__file__).resolve().parent
    bundled = pkg_dir / "bundle"
    if (bundled / "package.json").is_file():
        return bundled
    # Fallback when running directly from repository root without building first
    repo_root = pkg_dir.parent
    if (repo_root / "package.json").is_file():
        return repo_root
    raise FileNotFoundError("Could not locate oh-my-omp bundle directory. Run `bun run build` first.")


def _find_omp_cli() -> str | None:
    return shutil.which("omp")


def _run_omp(args: list[str]) -> int:
    omp_bin = _find_omp_cli()
    if not omp_bin:
        return 127
    completed = subprocess.run([omp_bin, *args], check=False)
    return completed.returncode


def _copy_matching(src_dir: Path, dst_dir: Path, suffix: str) -> int:
    if not src_dir.is_dir():
        return 0
    dst_dir.mkdir(parents=True, exist_ok=True)
    count = 0
    for item in src_dir.iterdir():
        if item.is_file() and item.name.endswith(suffix):
            shutil.copy2(item, dst_dir / item.name)
            count += 1
    return count


def _set_startup_role(role: str, project: bool, target: Path) -> Path:
    if role not in VALID_ROLES:
        raise ValueError(f"Invalid startup role '{role}'. Expected one of: {', '.join(VALID_ROLES)}")

    if project:
        override_path = target / ".omp" / "plugin-overrides.json"
        override_path.parent.mkdir(parents=True, exist_ok=True)
        data: dict = {}
        if override_path.is_file():
            try:
                data = json.loads(override_path.read_text(encoding="utf-8"))
            except Exception:
                data = {}
        settings = data.setdefault("settings", {})
        omo_settings = settings.setdefault("oh-my-omp", {})
        omo_settings["startupRole"] = role
        override_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
        return override_path

    if _find_omp_cli():
        rc = _run_omp(["plugin", "config", "set", "oh-my-omp", "startupRole", role])
        if rc == 0:
            return _get_plugins_dir() / "omp-plugins.lock.json"

    lock_path = _get_plugins_dir() / "omp-plugins.lock.json"
    if lock_path.is_file():
        data = json.loads(lock_path.read_text(encoding="utf-8"))
        settings = data.setdefault("settings", {})
        omo_settings = settings.setdefault("oh-my-omp", {})
        omo_settings["startupRole"] = role
        lock_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
        return lock_path

    cfg_path = _get_agent_dir() / "config.yml"
    cfg_path.parent.mkdir(parents=True, exist_ok=True)
    raw = cfg_path.read_text(encoding="utf-8") if cfg_path.is_file() else ""
    lines = raw.splitlines()
    replaced = False
    for idx, line in enumerate(lines):
        if line.lstrip() == line and line.strip().startswith("omoStartupRole:"):
            lines[idx] = f"omoStartupRole: {role}"
            replaced = True
            break
    if not replaced:
        lines.append(f"omoStartupRole: {role}")
    cfg_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return cfg_path


def _cmd_install(args: argparse.Namespace) -> int:
    bundle_dir = _get_bundle_dir()
    target = Path(args.target).resolve()

    if not args.project and not args.copy_only and _find_omp_cli():
        rc = _run_omp(["plugin", "install", str(bundle_dir), "--force"])
        if rc != 0:
            return rc
    else:
        base_dest = (target / ".omp") if args.project else _get_agent_dir()
        ext_dest = base_dest / "extensions" / "oh-my-omp"
        agent_dest = base_dest / "agents"
        ext_dest.mkdir(parents=True, exist_ok=True)
        shutil.copy2(bundle_dir / "package.json", ext_dest / "package.json")
        _copy_matching(bundle_dir / "dist", ext_dest / "dist", ".js")
        _copy_matching(bundle_dir / "src", ext_dest / "src", ".ts")
        agent_count = _copy_matching(bundle_dir / "agents", agent_dest, ".md")
        print(f"[OK] Extension installed -> {ext_dest}")
        print(f"[OK] {agent_count} agents installed -> {agent_dest}")

    if args.startup_role:
        saved = _set_startup_role(args.startup_role, args.project, target)
        print(f"[OK] startupRole='{args.startup_role}' saved -> {saved}")
    return 0


def _cmd_startup(args: argparse.Namespace) -> int:
    target = Path(args.target).resolve()
    saved = _set_startup_role(args.role, args.project, target)
    print(f"[OK] startupRole='{args.role}' saved -> {saved}")
    return 0


def _cmd_uninstall(args: argparse.Namespace) -> int:
    target = Path(args.target).resolve()
    if not args.project and _find_omp_cli():
        _run_omp(["plugin", "uninstall", "oh-my-omp"])
    base_dest = (target / ".omp") if args.project else _get_agent_dir()
    ext_dest = base_dest / "extensions" / "oh-my-omp"
    if ext_dest.exists():
        shutil.rmtree(ext_dest)
        print(f"[OK] Removed {ext_dest}")
    return 0


def _cmd_status(_args: argparse.Namespace) -> int:
    bundle_dir = _get_bundle_dir()
    agent_dir = _get_agent_dir()
    lock_path = _get_plugins_dir() / "omp-plugins.lock.json"
    startup_role = os.environ.get("OMP_OMO_STARTUP_ROLE", "").strip() or "sisyphus (default)"
    if lock_path.is_file():
        try:
            data = json.loads(lock_path.read_text(encoding="utf-8"))
            configured = data.get("settings", {}).get("oh-my-omp", {}).get("startupRole")
            if configured:
                startup_role = str(configured)
        except Exception:
            pass
    print(f"Bundle root: {bundle_dir}")
    print(f"omp CLI detected: {_find_omp_cli() is not None}")
    print(f"Agent dir: {agent_dir}")
    print(f"Configured startupRole: {startup_role}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="oh-my-omp",
        description="Install and configure oh-my-omp (Oh My OpenAgent for Oh My Pi).",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_install = sub.add_parser("install", help="Install oh-my-omp extension and agents")
    p_install.add_argument("--project", "-p", action="store_true", help="Install into project .omp/")
    p_install.add_argument("--target", default=".", help="Project target directory")
    p_install.add_argument("--startup-role", choices=VALID_ROLES, help="Set initial omp startup role")
    p_install.add_argument("--copy-only", action="store_true", help="Copy files directly instead of calling omp plugin install")
    p_install.set_defaults(func=_cmd_install)

    p_startup = sub.add_parser("startup", help="Change default omp startup role (use 'off' for native omp)")
    p_startup.add_argument("role", choices=VALID_ROLES)
    p_startup.add_argument("--project", "-p", action="store_true", help="Write project .omp/plugin-overrides.json")
    p_startup.add_argument("--target", default=".", help="Project target directory")
    p_startup.set_defaults(func=_cmd_startup)

    p_uninstall = sub.add_parser("uninstall", help="Uninstall oh-my-omp")
    p_uninstall.add_argument("--project", "-p", action="store_true")
    p_uninstall.add_argument("--target", default=".")
    p_uninstall.set_defaults(func=_cmd_uninstall)

    p_status = sub.add_parser("status", help="Show oh-my-omp installation and startupRole status")
    p_status.set_defaults(func=_cmd_status)

    parsed = parser.parse_args(argv)
    return parsed.func(parsed)


if __name__ == "__main__":
    sys.exit(main())

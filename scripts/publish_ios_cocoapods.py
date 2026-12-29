#!/usr/bin/env python3
"""
Publish iOS podspecs to the pod-specs branch of this repository.

CocoaPods trunk stopped accepting new versions on 2026-12-02. The pod-specs
branch replaces it: it holds only podspecs and index files, laid out as a
CocoaPods CDN source, and is served by raw.githubusercontent.com. Consumers add
that URL as a `source` in their Podfile.

The repository and branch are configured in scripts/ios_specs.json, the pods in
scripts/ios_pods.json. The first release creates the branch. All pods of a
release land in a single commit, so consumers never see a partially published
version.

Usage:
  python3 scripts/publish_ios_cocoapods.py <version> [--artifacts-dir <dir>] [--dry-run]
  python3 scripts/publish_ios_cocoapods.py <version> --check-published
  python3 scripts/publish_ios_cocoapods.py --check-auth

Modes:
  (default)          Commit the podspecs and push them.
  --dry-run          Print the publish plan without reading artifacts or using git.
  --check-published  Report whether the pods of <version> are already published,
                     as `already_published` in $GITHUB_OUTPUT.
  --check-auth       Verify that the token can push, without changing the repository.

Requirements:
  - GITHUB_TOKEN env var with write access to the repository contents
    (not needed for --dry-run)
  - git, Python 3.8+
  - Podspec JSON files already built under <artifacts-dir>
"""

import argparse
import base64
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

RED = '\033[0;31m'
GREEN = '\033[0;32m'
YELLOW = '\033[1;33m'
BLUE = '\033[0;34m'
NC = '\033[0m'

def info(msg):    print(f"{BLUE}[INFO]{NC}    {msg}", flush=True)
def success(msg): print(f"{GREEN}[OK]{NC}      {msg}", flush=True)
def warn(msg):    print(f"{YELLOW}[WARN]{NC}    {msg}", flush=True)
def die(msg):     print(f"{RED}[ERROR]{NC}   {msg}", file=sys.stderr); sys.exit(1)


PODS_CONFIG_FILE = Path(__file__).parent / "ios_pods.json"
SPECS_CONFIG_FILE = Path(__file__).parent / "ios_specs.json"
TOKEN_ENV = "GITHUB_TOKEN"
PUSH_ATTEMPTS = 3

# CocoaPods treats a source as a CDN when CocoaPods-version.yml has `last`.
# Without `prefix_lengths`, specs are not sharded: Specs/<pod>/<version>/.
CDN_METADATA = "---\nmin: 1.8.0\nlast: 1.16.2\n"


def load_pod_names() -> list:
    return [cfg["pod_name"] for cfg in json.loads(PODS_CONFIG_FILE.read_text())]


def git_env(token: str) -> dict:
    """Pass the token through the environment so it never appears in a URL,
    in the process list or in .git/config."""
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0"}
    if token:
        credentials = base64.b64encode(f"x-access-token:{token}".encode()).decode()
        if os.environ.get("GITHUB_ACTIONS") == "true":
            print(f"::add-mask::{credentials}", flush=True)
        env.update({
            "GIT_CONFIG_COUNT": "1",
            "GIT_CONFIG_KEY_0": "http.https://github.com/.extraheader",
            "GIT_CONFIG_VALUE_0": f"Authorization: Basic {credentials}",
        })
    return env


def git(args: list, cwd: Path, env: dict, check: bool = True) -> subprocess.CompletedProcess:
    result = subprocess.run(["git", *args], cwd=cwd, env=env, capture_output=True, text=True)
    if check and result.returncode != 0:
        die(f"git {args[0]} failed (exit {result.returncode}):\n{result.stderr.strip()}")
    return result


def checkout_specs(remote: str, branch: str, dest: Path, env: dict) -> None:
    """Check out the latest `branch`, or start it without history if missing."""
    dest.mkdir()
    git(["init", "--quiet"], dest, env)
    git(["remote", "add", "origin", remote], dest, env)
    git(["config", "user.name", "github-actions[bot]"], dest, env)
    git(["config", "user.email", "github-actions[bot]@users.noreply.github.com"], dest, env)

    heads = git(["ls-remote", "--heads", "origin", f"refs/heads/{branch}"], dest, env).stdout.split()
    if heads:
        git(["fetch", "--quiet", "--depth", "1", "origin", branch], dest, env)
        git(["checkout", "--quiet", "-B", branch, "FETCH_HEAD"], dest, env)
    else:
        info(f"Branch '{branch}' does not exist yet; it will be created")
        git(["checkout", "--quiet", "--orphan", branch], dest, env)


def load_specs(pod_names: list, version: str, artifacts_dir: Path) -> dict:
    """Read and validate every podspec before anything is published."""
    specs = {}
    for pod_name in pod_names:
        path = artifacts_dir / f"{pod_name}.podspec.json"
        if not path.is_file():
            die(f"Podspec not found: {path}")
        content = path.read_text(encoding="utf-8")
        spec = json.loads(content)
        if spec.get("name") != pod_name or spec.get("version") != version:
            die(f"{path} describes {spec.get('name')} {spec.get('version')}, "
                f"expected {pod_name} {version}")
        specs[pod_name] = content.rstrip("\n") + "\n"
    return specs


def write_specs(specs_dir: Path, specs: dict, version: str) -> list:
    """Write missing podspecs. Published versions are immutable."""
    added = []
    for pod_name, content in specs.items():
        path = specs_dir / "Specs" / pod_name / version / f"{pod_name}.podspec.json"
        if path.exists():
            if json.loads(path.read_text(encoding="utf-8")) != json.loads(content):
                die(f"{pod_name} {version} is already published with different content")
            warn(f"{pod_name} {version} already published — skipping")
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
        added.append(pod_name)
    return added


def write_index(specs_dir: Path) -> None:
    """Write the files CocoaPods needs because a CDN cannot list directories."""
    pods = sorted(path for path in (specs_dir / "Specs").iterdir() if path.is_dir())
    versions = ["/".join([pod.name, *sorted(v.name for v in pod.iterdir())]) for pod in pods]
    (specs_dir / "CocoaPods-version.yml").write_text(CDN_METADATA)
    (specs_dir / "all_pods.txt").write_text("".join(f"{pod.name}\n" for pod in pods))
    (specs_dir / "all_pods_versions.txt").write_text("".join(f"{line}\n" for line in versions))
    # `pod repo update` fails if this file is missing.
    (specs_dir / "deprecated_podspecs.txt").touch()


def publish(remote: str, branch: str, specs: dict, version: str, env: dict) -> None:
    last_error = ""
    for attempt in range(1, PUSH_ATTEMPTS + 1):
        # Start from a fresh checkout each time, so a concurrent push is
        # picked up instead of overwritten.
        with tempfile.TemporaryDirectory() as tmp:
            specs_dir = Path(tmp) / "specs"
            checkout_specs(remote, branch, specs_dir, env)
            added = write_specs(specs_dir, specs, version)
            if not added:
                success(f"All pods already published at {version}")
                return
            write_index(specs_dir)
            git(["add", "--all"], specs_dir, env)
            git(["commit", "--quiet", "-m", f"[Release] Sparkling {version}"], specs_dir, env)
            result = git(["push", "origin", f"HEAD:refs/heads/{branch}"], specs_dir, env, check=False)
            if result.returncode == 0:
                for pod_name in added:
                    success(f"{pod_name} {version} published")
                return
            last_error = result.stderr.strip()
            warn(f"Push attempt {attempt}/{PUSH_ATTEMPTS} failed:\n{last_error}")
    die(f"Could not push to {remote}:\n{last_error}")


def check_published(remote: str, branch: str, pod_names: list, version: str, env: dict) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        specs_dir = Path(tmp) / "specs"
        checkout_specs(remote, branch, specs_dir, env)
        missing = [
            pod_name for pod_name in pod_names
            if not (specs_dir / "Specs" / pod_name / version / f"{pod_name}.podspec.json").is_file()
        ]
    if missing and len(missing) < len(pod_names):
        die(f"{version} is only partly published, missing: {', '.join(missing)}")
    published = not missing
    info(f"iOS pods {version} are {'already' if published else 'not yet'} published")
    output = os.environ.get("GITHUB_OUTPUT")
    if output:
        with open(output, "a", encoding="utf-8") as file:
            file.write(f"already_published={str(published).lower()}\n")


def check_auth(remote: str, branch: str, env: dict) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        specs_dir = Path(tmp) / "specs"
        checkout_specs(remote, branch, specs_dir, env)
        git(["commit", "--quiet", "--allow-empty", "-m", "auth check"], specs_dir, env)
        git(["push", "--dry-run", "origin", f"HEAD:refs/heads/{branch}"], specs_dir, env)
    success(f"Token can push to {remote} ({branch})")


def main() -> None:
    config = json.loads(SPECS_CONFIG_FILE.read_text())

    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("version", nargs="?", help="Release version, e.g. 2.1.0 or 2.1.0-rc.12")
    parser.add_argument("--artifacts-dir", default="dist/ios",
                        help="Directory containing built .podspec.json files (default: dist/ios)")
    parser.add_argument("--remote", default=f"https://github.com/{config['repository']}.git",
                        help="Override the repository URL, e.g. a local path for testing")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true",
                      help="Print the publish plan without reading artifacts or using git")
    mode.add_argument("--check-published", action="store_true",
                      help="Report whether the version is already published")
    mode.add_argument("--check-auth", action="store_true",
                      help="Verify push access without changing the repository")
    args = parser.parse_args()

    branch = config["branch"]
    token = os.environ.get(TOKEN_ENV, "")
    if not token and not args.dry_run and args.remote.startswith("https://"):
        die(f"{TOKEN_ENV} is not set")

    if args.check_auth:
        check_auth(args.remote, branch, git_env(token))
        return

    version = args.version or ""
    if not re.match(r"^\d+\.\d+\.\d+(-[a-zA-Z0-9.]+)?$", version):
        die(f"Invalid version format: '{version}' (expected e.g. 2.1.0 or 2.1.0-rc.12)")

    pod_names = load_pod_names()
    if args.check_published:
        check_published(args.remote, branch, pod_names, version, git_env(token))
        return

    info(f"Publishing iOS podspecs {version} to {args.remote} ({branch})")
    if args.dry_run:
        for pod_name in pod_names:
            info(f"[dry-run] would add Specs/{pod_name}/{version}/{pod_name}.podspec.json")
        return

    specs = load_specs(pod_names, version, Path(args.artifacts_dir))
    publish(args.remote, branch, specs, version, git_env(token))


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""
Build the app template against iOS pod artifacts that are not published yet.

The Playground uses the pods by path and builds the macro plugin itself, so it
cannot find problems in the packaged pods. This script serves the artifacts
from a local spec repository, installs them like an app does and compiles the
template for the simulator.

Usage:
  python3 scripts/verify_ios_pods.py <version> [--artifacts-dir <dir>] [--workspace-dir <dir>] [--archive]

Requirements: macOS with Xcode, Bundler, git, Python 3.8+, and the output of
scripts/build_ios_pod_artifacts.py under <artifacts-dir>
"""

import argparse
import json
import platform
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
TEMPLATE_IOS = Path("template/sparkling-app-template/ios")
PODS = [cfg["pod_name"] for cfg in json.loads((REPO_ROOT / "scripts/ios_pods.json").read_text())]
_SPECS = json.loads((REPO_ROOT / "scripts/ios_specs.json").read_text())
SPECS_URL = f"https://raw.githubusercontent.com/{_SPECS['repository']}/{_SPECS['branch']}/"
INSTALL_ATTEMPTS = 3
BUILDS = [("SparklingGoInHouse", "Debug"), ("SparklingGo", "Release")]


def run(args: list, cwd: Path) -> None:
    print(f"$ {' '.join(map(str, args))}", flush=True)
    subprocess.run(args, cwd=cwd, check=True)


def create_spec_repo(artifacts_dir: Path, version: str, dest: Path) -> None:
    """Write the podspecs with their release URLs replaced by the local archives."""
    for pod in PODS:
        spec = json.loads((artifacts_dir / f"{pod}.podspec.json").read_text(encoding="utf-8"))
        archive = artifacts_dir / f"{pod}-{version}.zip"
        if not archive.is_file():
            raise SystemExit(f"Archive not found: {archive}")
        spec["source"] = {"http": archive.as_uri()}
        path = dest / pod / version / f"{pod}.podspec.json"
        path.parent.mkdir(parents=True)
        path.write_text(json.dumps(spec, indent=2), encoding="utf-8")
    identity = ["-c", "user.name=verify", "-c", "user.email=verify@localhost"]
    run(["git", "init", "--quiet"], dest)
    run(["git", "add", "--all"], dest)
    run(["git", *identity, "commit", "--quiet", "-m", f"Sparkling {version}"], dest)


def local_podfile(podfile: str, spec_repo: Path, version: str) -> str:
    """Use the local spec repository and install every pod at `version`."""
    if SPECS_URL not in podfile:
        raise SystemExit(f"The template Podfile does not use {SPECS_URL}")
    podfile = podfile.replace(SPECS_URL, str(spec_repo))
    for pod in PODS:
        podfile, count = re.subn(rf"(pod '{pod}', )'[^']*'", rf"\g<1>'{version}'", podfile)
        if not count:
            # Optional modules are not part of the default template.
            podfile = re.sub(r"(def sparkling_methods_dep\n)", rf"\1  pod '{pod}', '{version}'\n", podfile)
    return podfile


def install(app: Path) -> None:
    run(["bundle", "install"], app)
    for attempt in range(1, INSTALL_ATTEMPTS + 1):
        try:
            run(["bundle", "exec", "pod", "install", "--repo-update"], app)
            return
        except subprocess.CalledProcessError:
            # The public CDN sometimes answers with a rate limit.
            if attempt == INSTALL_ATTEMPTS:
                raise
            time.sleep(60 * attempt)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("version", help="Release version, e.g. 2.1.0 or 2.1.0-rc.12")
    parser.add_argument("--artifacts-dir", default="dist/ios", help="Directory with the built pods (default: dist/ios)")
    parser.add_argument("--workspace-dir", help="New directory for the app; kept afterwards (default: a temporary one)")
    parser.add_argument("--archive", action="store_true", help="Also archive every scheme for devices, without signing")
    args = parser.parse_args()

    workspace = Path(args.workspace_dir or tempfile.mkdtemp(prefix="sparkling-pods-")).resolve()
    spec_repo = workspace / "specs"
    app = workspace / "app" / "ios"
    spec_repo.mkdir(parents=True)
    create_spec_repo(Path(args.artifacts_dir).resolve(), args.version, spec_repo)

    shutil.copytree(REPO_ROOT / TEMPLATE_IOS, app, ignore=shutil.ignore_patterns("Pods", "build", "Podfile.lock"))
    podfile = app / "Podfile"
    podfile.write_text(local_podfile(podfile.read_text(), spec_repo, args.version))

    install(app)
    for scheme, configuration in BUILDS:
        run(["xcodebuild", "-workspace", "SparklingGo.xcworkspace", "-scheme", scheme,
             "-configuration", configuration, "-sdk", "iphonesimulator",
             "-destination", "generic/platform=iOS Simulator",
             "-derivedDataPath", str(workspace / "build"), "-quiet",
             f"ARCHS={platform.machine()}", "CODE_SIGNING_ALLOWED=NO", "build"], app)
    if args.archive:
        for scheme, _ in BUILDS:
            run(["xcodebuild", "-workspace", "SparklingGo.xcworkspace", "-scheme", scheme,
                 "-configuration", "Release", "-destination", "generic/platform=iOS",
                 "-derivedDataPath", str(workspace / "build"), "-quiet",
                 "-archivePath", str(workspace / f"{scheme}.xcarchive"),
                 "CODE_SIGNING_ALLOWED=NO", "archive"], app)
    print(f"The app template builds with the iOS pods {args.version}")


if __name__ == "__main__":
    main()

import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock


SCRIPTS = Path(__file__).resolve().parents[1]
PUBLISH = SCRIPTS / "publish_ios_cocoapods.py"
PODS = [entry["pod_name"] for entry in json.loads((SCRIPTS / "ios_pods.json").read_text())]
BRANCH = json.loads((SCRIPTS / "ios_specs.json").read_text())["branch"]
VERSION = "9.9.9-rc.1"


def load(name):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class PublishSpecsTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.remote = self.root / "specs.git"
        self.artifacts = self.root / "artifacts"
        self.artifacts.mkdir()
        self.git("init", "--quiet", "--bare", str(self.remote))
        self.write_artifacts()

    def git(self, *args):
        return subprocess.run(["git", *args], check=True, capture_output=True, text=True).stdout

    def remote_git(self, *args):
        return self.git(f"--git-dir={self.remote}", *args)

    def write_artifacts(self, version=VERSION, summary="test"):
        for pod in PODS:
            (self.artifacts / f"{pod}.podspec.json").write_text(
                json.dumps({"name": pod, "version": version, "summary": summary}))

    def publish(self, *args):
        env = {k: v for k, v in os.environ.items() if k != "GITHUB_TOKEN"}
        return subprocess.run(
            [sys.executable, str(PUBLISH), *args,
             "--artifacts-dir", str(self.artifacts), "--remote", str(self.remote)],
            capture_output=True, text=True, env=env)

    def spec_files(self):
        return self.remote_git("ls-tree", "-r", "--name-only", BRANCH, "Specs/").split()

    def commits(self):
        return int(self.remote_git("rev-list", "--count", BRANCH))

    def test_publishes_all_pods_in_one_commit_and_is_idempotent(self):
        result = self.publish(VERSION)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.spec_files(), sorted(f"Specs/{pod}/{VERSION}/{pod}.podspec.json" for pod in PODS))
        self.assertEqual(self.publish(VERSION).returncode, 0)
        self.assertEqual(self.commits(), 1)

    def test_keeps_older_versions(self):
        self.assertEqual(self.publish(VERSION).returncode, 0)
        self.write_artifacts(version="9.9.9-rc.2")
        self.assertEqual(self.publish("9.9.9-rc.2").returncode, 0)
        self.assertEqual(len(self.spec_files()), 2 * len(PODS))
        index = self.remote_git("show", f"{BRANCH}:all_pods_versions.txt").splitlines()
        self.assertEqual(index, [f"{pod}/9.9.9-rc.1/9.9.9-rc.2" for pod in sorted(PODS)])

    def test_refuses_to_change_a_published_version(self):
        self.assertEqual(self.publish(VERSION).returncode, 0)
        self.write_artifacts(summary="changed")
        result = self.publish(VERSION)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("different content", result.stderr)
        self.assertEqual(self.commits(), 1)

    def test_missing_or_mismatched_artifacts_publish_nothing(self):
        self.assertNotEqual(self.publish("9.9.9-rc.2").returncode, 0)
        (self.artifacts / f"{PODS[-1]}.podspec.json").unlink()
        self.assertNotEqual(self.publish(VERSION).returncode, 0)
        self.assertEqual(self.remote_git("for-each-ref"), "")

    def test_check_published_reports_whether_the_version_exists(self):
        output = self.root / "output"
        with mock.patch.dict(os.environ, {"GITHUB_OUTPUT": str(output)}):
            self.assertEqual(self.publish(VERSION, "--check-published").returncode, 0)
            self.assertEqual(self.remote_git("for-each-ref"), "")
            self.assertEqual(self.publish(VERSION).returncode, 0)
            self.assertEqual(self.publish(VERSION, "--check-published").returncode, 0)
        self.assertEqual(output.read_text().split(), ["already_published=false", "already_published=true"])

    def test_check_published_fails_when_the_specs_cannot_be_read(self):
        self.remote = self.root / "missing.git"
        self.assertNotEqual(self.publish(VERSION, "--check-published").returncode, 0)

    def test_check_auth_does_not_change_the_repository(self):
        result = self.publish("--check-auth")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.remote_git("for-each-ref"), "")


class PodArtifactsTest(unittest.TestCase):
    def test_version_pattern_matches_every_podspec(self):
        build = load("build_ios_pod_artifacts")
        for config in build.load_pod_configs():
            podspec = build.find_podspec(SCRIPTS.parent, config["pod_name"], config["search_dir"])
            with self.subTest(pod=config["pod_name"]):
                self.assertEqual(len(build._PODSPEC_VERSION_RE.findall(podspec.read_text())), 1)

    def test_rejects_preserve_paths_that_subspec_installs_would_lose(self):
        build = load("build_ios_pod_artifacts")
        with self.assertRaises(SystemExit):
            build.check_preserve_paths({"name": "Pod", "preserve_paths": "Release/x", "subspecs": [{"name": "A"}]})
        build.check_preserve_paths({"name": "Pod", "preserve_paths": "Release/x"})
        build.check_preserve_paths({"name": "Pod", "subspecs": [{"name": "A", "preserve_paths": "Release/x"}]})

    def test_rejects_a_macro_binary_without_both_architectures(self):
        build = load("build_ios_pod_artifacts")
        for archs, accepted in (("x86_64 arm64\n", True), ("arm64\n", False), ("", False)):
            lipo = subprocess.CompletedProcess([], 0, stdout=archs, stderr="")
            with self.subTest(archs=archs), mock.patch.object(build.subprocess, "run", return_value=lipo):
                if accepted:
                    build.check_macro_archs(Path("SparklingMacro"))
                else:
                    with self.assertRaises(SystemExit):
                        build.check_macro_archs(Path("SparklingMacro"))

    def test_archive_ships_what_the_method_prepare_command_needs(self):
        build = load("build_ios_pod_artifacts")
        repo_root = SCRIPTS.parent
        with tempfile.TemporaryDirectory() as tmp:
            podspec = Path(tmp) / "SparklingMethod.podspec.json"
            podspec.write_text("{}")
            archive = Path(tmp) / "pod.zip"
            build.build_zip(repo_root / "packages/sparkling-method/ios", repo_root, archive, podspec)
            names = zipfile.ZipFile(archive).namelist()
        self.assertIn("Package.swift", names)
        self.assertIn("Scripts/build_cocoapods_macro.sh", names)
        self.assertTrue(any(n.startswith("Sources/SparklingMethodMacroPlugin/") for n in names))


class VerifyPodsTest(unittest.TestCase):
    def test_app_installs_every_pod_from_the_local_artifacts(self):
        verify = load("verify_ios_pods")
        podfile = (SCRIPTS.parent / verify.TEMPLATE_IOS / "Podfile").read_text()
        result = verify.local_podfile(podfile, Path("/tmp/specs"), VERSION)
        self.assertIn("source '/tmp/specs'", result)
        self.assertNotIn(verify.SPECS_URL, result)
        for pod in PODS:
            with self.subTest(pod=pod):
                versions = re.findall(rf"^\s*pod '{pod}', '([^']*)'", result, re.M)
                self.assertTrue(versions)
                self.assertEqual(set(versions), {VERSION})


if __name__ == "__main__":
    unittest.main()

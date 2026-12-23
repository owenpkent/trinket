"""Checks for the parts of run.py that decide whether Trinket can start.

    python -m unittest discover -s tests
"""

import argparse
import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import run  # noqa: E402


class MissingDeps(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.repo = Path(folder.name)
        packages = {
            "": {},
            "node_modules/vite": {"version": "8.0.0"},
            "node_modules/only-on-mac": {"version": "1.0.0", "optional": True},
        }
        (self.repo / "package-lock.json").write_text(json.dumps({"packages": packages}))

    def install(self, marker='{"packages": {"node_modules/vite": {}}}'):
        vite = self.repo / "node_modules" / "vite"
        vite.mkdir(parents=True)
        (vite / "package.json").write_text("{}")
        if marker is not None:
            (self.repo / "node_modules" / ".package-lock.json").write_text(marker)

    def test_a_finished_install_is_accepted_without_other_platforms_packages(self):
        self.install()
        self.assertIsNone(run.missing_deps(self.repo))

    def test_nothing_installed(self):
        self.assertEqual(run.missing_deps(self.repo), "not installed")

    def test_an_interrupted_install_is_not_accepted(self):
        (self.repo / "node_modules").mkdir()
        self.assertIn("did not finish", run.missing_deps(self.repo))

    def test_packages_without_npms_finishing_mark_are_not_accepted(self):
        for marker in (None, "", '{"packages": {'):
            with self.subTest(marker=marker):
                self.setUp()
                self.install(marker)
                self.assertIn("did not finish", run.missing_deps(self.repo))

    def test_a_package_that_has_gone_is_named(self):
        self.install()
        (self.repo / "node_modules" / "vite" / "package.json").unlink()
        self.assertIn("node_modules/vite", run.missing_deps(self.repo))


class EnsureDeps(unittest.TestCase):
    def ensure(self, states, code):
        """Run ensure_deps with a faked npm; return how often it installed."""
        with mock.patch.object(run, "missing_deps", side_effect=states), mock.patch.object(
            run, "node_problem", return_value=None
        ), mock.patch.object(run, "need", return_value="npm"), mock.patch.object(
            run, "run", return_value=code
        ) as npm, contextlib.redirect_stdout(io.StringIO()):
            run.ensure_deps()
        return npm.call_count

    def test_installs_only_when_something_is_missing(self):
        self.assertEqual(self.ensure([None], 0), 0)
        self.assertEqual(self.ensure(["the last install did not finish", None], 0), 1)

    def test_a_failed_or_useless_install_stops_the_launch(self):
        for states, code in ((["not installed"], 1), (["not installed", "x is missing"], 0)):
            with self.subTest(code=code), self.assertRaises(SystemExit) as stop:
                self.ensure(states, code)
            self.assertIsInstance(stop.exception.code, str)


class Versions(unittest.TestCase):
    def test_the_range_in_package_json(self):
        wanted = "^22.22.2 || ^24.15.0 || >=26"
        for version in ("v22.22.2", "v22.30.0", "v24.15.0", "v26.0.0", "v31.2.1"):
            self.assertTrue(run.version_ok(version, wanted), version)
        for version in ("v20.19.0", "v22.22.1", "v23.5.0", "v24.14.9", "v25.1.0", "", "x"):
            self.assertFalse(run.version_ok(version, wanted), version)


class Doctor(unittest.TestCase):
    def doctor(self, present):
        with mock.patch.object(
            run, "tool", side_effect=lambda name: name if name in present else None
        ), mock.patch.object(
            run.subprocess, "run", return_value=mock.Mock(stdout="v24.15.0\n")
        ), contextlib.redirect_stdout(io.StringIO()) as out:
            code = run.cmd_doctor(argparse.Namespace())
        return code, out.getvalue()

    def test_fails_without_node_or_npm_and_not_without_rust(self):
        self.assertEqual(self.doctor({"node", "npm"})[0], 0)
        code, out = self.doctor(set())
        self.assertEqual(code, 1)
        self.assertIn("Node.js was not found", out)
        self.assertIn("npm was not found", out)
        self.assertEqual(self.doctor({"node"})[0], 1)


if __name__ == "__main__":
    unittest.main()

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


class Install(unittest.TestCase):
    """ensure_deps against a throwaway project, with only npm itself faked."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.repo = Path(folder.name)
        self.lock({"node_modules/lib": {}})
        self.modules = self.repo / "node_modules"

    def lock(self, packages):
        names = {name.replace("node_modules/", ""): "*" for name in packages}
        (self.repo / "package.json").write_text(json.dumps({"devDependencies": names}))
        (self.repo / "package-lock.json").write_text(json.dumps({"packages": packages}))

    def unpack(self, afresh=False):
        """Put every package the lockfile names in place, each with a command.

        Like npm, it leaves a package that is there alone unless told to start
        afresh, and only puts its launcher back.
        """
        locked = json.loads((self.repo / "package-lock.json").read_text())["packages"]
        (self.modules / ".bin").mkdir(parents=True, exist_ok=True)
        for path, entry in locked.items():
            name = path.replace("node_modules/", "")
            package = self.repo / path / "package.json"
            found = {"version": entry.get("version"), "bin": {name: "cli.js"}}
            if afresh or not package.exists() or json.loads(package.read_text()) != found:
                package.parent.mkdir(exist_ok=True)
                package.write_text(json.dumps(found))
                (package.parent / "cli.js").write_text("")
            (self.modules / ".bin" / (name + run.SHIM)).write_text("")

    def launch(self, npm=None):
        """One launch. Returns how often it ran npm."""
        calls = []

        def fake(command):
            calls.append(command)
            self.modules.mkdir(exist_ok=True)
            code = npm() if npm else 0
            if code == 0:
                self.unpack(afresh="ci" in command)
            return code

        with mock.patch.object(run, "REPO", self.repo), mock.patch.object(
            run, "tool_problem", return_value=None
        ), mock.patch.object(run, "need", return_value="npm"), mock.patch.object(
            run, "run", side_effect=fake
        ), mock.patch.object(
            run.missing_deps, "__defaults__", (self.repo,)
        ), mock.patch.object(
            run.lock_id, "__defaults__", (self.repo,)
        ), contextlib.redirect_stdout(io.StringIO()):
            run.ensure_deps()
        return len(calls)

    def test_installs_once_and_then_leaves_it_alone(self):
        self.assertEqual([self.launch(), self.launch()], [1, 0])

    def test_a_folder_left_by_someone_elses_install_is_not_trusted(self):
        self.modules.mkdir()
        (self.modules / ".package-lock.json").write_text('{"packages": {"node_modules/lib": {}}}')
        self.assertEqual([self.launch(), self.launch()], [1, 0])

    def test_an_install_cut_short_is_repeated(self):
        def killed():
            raise KeyboardInterrupt

        for end in (killed, lambda: 1):
            with self.subTest(end=end), self.assertRaises((KeyboardInterrupt, SystemExit)):
                self.launch(end)
        self.assertEqual([self.launch(), self.launch()], [1, 0])

    def test_an_update_cut_short_after_a_good_install_is_repeated(self):
        self.launch()
        self.lock({"node_modules/lib": {}, "node_modules/cli": {}})
        with self.assertRaises(SystemExit):
            self.launch(lambda: 1)
        # Even back on the first lockfile: npm may have changed half of it.
        self.lock({"node_modules/lib": {}})
        self.assertEqual([self.launch(), self.launch()], [1, 0])

    def test_a_lockfile_that_npm_rewrites_does_not_cause_another_install(self):
        def rewrites():
            self.lock({"node_modules/lib": {"version": "1.0.1"}})
            return 0

        self.assertEqual([self.launch(rewrites), self.launch()], [1, 0])

    def test_damage_done_by_running_npm_directly_is_repaired(self):
        self.lock({"node_modules/lib": {"version": "1.0.0"}})
        self.launch()
        package = self.modules / "lib" / "package.json"
        for damage in (
            package.unlink,
            (self.modules / ".bin" / ("lib" + run.SHIM)).unlink,
            lambda: package.write_text('{"version": "2.0.0"}'),
        ):
            damage()
            self.assertEqual([self.launch(), self.launch()], [1, 0])

    def test_a_package_that_npm_wrongly_calls_up_to_date_is_installed_afresh(self):
        self.launch()
        (self.modules / "lib" / "cli.js").unlink()
        # npm install, which does not notice, and then npm ci.
        self.assertEqual([self.launch(), self.launch()], [2, 0])

    def test_a_failed_install_leaves_no_record_even_if_another_launch_finished(self):
        def overlapped():
            self.unpack()
            (self.modules / ".trinket-installed").write_text(run.lock_id(self.repo))
            return 1

        with self.assertRaises(SystemExit):
            self.launch(overlapped)
        self.assertEqual([self.launch(), self.launch()], [1, 0])

    def test_an_install_that_leaves_a_package_out_is_not_recorded(self):
        with mock.patch.object(self, "unpack"), self.assertRaises(SystemExit) as stopped:
            self.launch()
        self.assertIn("lib is missing", str(stopped.exception))
        self.assertEqual([self.launch(), self.launch()], [1, 0])

    def test_a_project_that_changes_during_an_install_is_installed_again(self):
        def switches_branch():
            self.lock({"node_modules/lib": {}, "node_modules/cli": {}})
            return 0

        self.assertEqual([self.launch(switches_branch), self.launch(), self.launch()], [1, 1, 0])

    def test_line_endings_do_not_matter(self):
        lock = self.repo / "package-lock.json"
        lock.write_bytes(b"{\n}\n")
        before = run.lock_id(self.repo)
        lock.write_bytes(b"{\r\n}\r\n")
        self.assertEqual(run.lock_id(self.repo), before)


class Settings(unittest.TestCase):
    """What the toys remember goes from one throwaway browser profile to the next."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        patch = mock.patch.object(run, "REPO", self.root)
        patch.start()
        self.addCleanup(patch.stop)

    def profile(self, name, saved=None):
        path = self.root / name
        path.mkdir()
        if saved is not None:
            (path / "Default" / "Local Storage" / "leveldb").mkdir(parents=True)
            (path / "Default" / "Local Storage" / "leveldb" / "1.log").write_text(saved)
            (path / "Default" / "Cookies").write_text("private")
        return path

    def read(self, profile):
        return (profile / "Default" / "Local Storage" / "leveldb" / "1.log").read_text()

    def test_settings_and_nothing_else_reach_the_next_window(self):
        for saved in ("one", "two"):
            run.keep_settings(str(self.profile(f"from {saved}", saved)))
            after = self.profile(f"after {saved}")
            run.restore_settings(str(after))
            self.assertEqual(self.read(after), saved)
            self.assertFalse((after / "Default" / "Cookies").exists())

    def test_a_window_that_saved_nothing_does_not_lose_what_was_kept(self):
        run.keep_settings(str(self.profile("first", "one")))
        run.keep_settings(str(self.profile("empty")))
        after = self.profile("after")
        run.restore_settings(str(after))
        self.assertEqual(self.read(after), "one")

    def test_a_copy_that_fails_leaves_the_last_settings_and_does_not_stop_anything(self):
        run.keep_settings(str(self.profile("first", "one")))
        with mock.patch.object(run.shutil, "copytree", side_effect=OSError("full")):
            with contextlib.redirect_stdout(io.StringIO()) as out:
                run.keep_settings(str(self.profile("second", "two")))
                run.restore_settings(str(self.profile("third")))
        self.assertIn("Could not keep your settings", out.getvalue())
        after = self.profile("after")
        run.restore_settings(str(after))
        self.assertEqual(self.read(after), "one")


class Versions(unittest.TestCase):
    def test_the_range_in_package_json(self):
        wanted = "^22.22.2 || ^24.15.0 || >=26"
        for version in ("v22.22.2", "v22.30.0", "v24.15.0", "v26.0.0", "v31.2.1"):
            self.assertTrue(run.version_ok(version, wanted), version)
        for version in ("v20.19.0", "v22.22.1", "v23.5.0", "v24.14.9", "v25.1.0", "", "x"):
            self.assertFalse(run.version_ok(version, wanted), version)


class Doctor(unittest.TestCase):
    def doctor(self, tools):
        """Run doctor where each named tool answers --version with (code, text)."""

        def version(command, **_options):
            code, text = tools[command[0]]
            return mock.Mock(returncode=code, stdout=text)

        with mock.patch.object(
            run, "tool", side_effect=lambda name: name if name in tools else None
        ), mock.patch.object(
            run.subprocess, "run", side_effect=version
        ), contextlib.redirect_stdout(io.StringIO()) as out:
            code = run.cmd_doctor(argparse.Namespace())
        return code, out.getvalue()

    def test_passes_without_rust(self):
        self.assertEqual(self.doctor({"node": (0, "v24.15.0\n"), "npm": (0, "11.0.0\n")})[0], 0)

    def test_fails_when_a_tool_is_missing_broken_or_too_old(self):
        node, npm = (0, "v24.15.0\n"), (0, "11.0.0\n")
        for tools, words in (
            ({}, "Node.js was not found"),
            ({"node": node}, "npm was not found"),
            ({"node": node, "npm": (1, "")}, "npm does not run"),
            ({"node": node, "npm": (0, "broken\n")}, "npm does not run"),
            ({"node": (0, "v20.0.0\n"), "npm": npm}, "v20.0.0 is not supported"),
        ):
            with self.subTest(words=words):
                code, out = self.doctor(tools)
                self.assertEqual(code, 1)
                self.assertIn(words, out)


if __name__ == "__main__":
    unittest.main()

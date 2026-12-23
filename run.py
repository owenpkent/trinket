#!/usr/bin/env python3
"""Trinket launcher.

One command to play with Trinket, so you don't have to remember the npm and
tauri invocations. Run with no arguments to open the shelf in a window, or
pass a subcommand:

    python run.py                  # the shelf, in its own app window
    python run.py menu             # interactive menu of everything below
    python run.py toy              # list the toys
    python run.py toy lava-lamp    # open straight into one toy
    python run.py desktop          # the native Tauri window (needs Rust)
    python run.py build            # static site into dist/
    python run.py installer        # desktop installers (needs Rust, slow)
    python run.py verify           # types, lint, tests
    python run.py icon             # regenerate the icons from assets/icon.svg
    python run.py doctor           # check prerequisites

Stdlib only; works with any Python 3.8+.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import webbrowser
from pathlib import Path

REPO = Path(__file__).resolve().parent
TOYS = REPO / "src" / "toys"
# Vite is pinned to port 5173 (strictPort) in vite.config.ts. The launcher binds
# it to IPv4 loopback explicitly, so the address it opens is the one Vite holds.
DEV_HOST = "127.0.0.1"
# How long to wait for Vite to report that it is listening.
STARTUP_TIMEOUT = 90.0
WINDOW_SIZE = "1100,720"
# Written into node_modules after an install that finished. See missing_deps.
STAMP = Path("node_modules") / ".trinket-installed"
# Where the window's settings wait between launches. See keep_settings.
SETTINGS = Path(".trinket")
# The part of a Chromium profile that localStorage is in.
PROFILE_STORAGE = Path("Default") / "Local Storage"
# What npm adds to a command's name in node_modules/.bin to run it from here.
SHIM = ".cmd" if os.name == "nt" else ""


# --- small helpers ---------------------------------------------------------


def tool(name: str) -> "str | None":
    """Resolve an executable, tolerating Windows .cmd/.exe shims."""
    return shutil.which(name)


def need(name: str) -> str:
    path = tool(name)
    if not path:
        sys.exit(f"error: '{name}' not found on PATH. Run `python run.py doctor`.")
    return path


def run(cmd: "list[str]", *, cwd: Path = REPO) -> int:
    """Run a command, streaming its output; return its exit code."""
    print(f"\n$ {' '.join(cmd)}  (in {cwd})\n")
    return subprocess.run(cmd, cwd=str(cwd)).returncode


def read_json(path: Path) -> dict:
    """A JSON object from disk, or {} if it is missing, cut short or not one."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def lock_id(repo: Path = REPO) -> str:
    """A fingerprint of what package.json and the lockfile ask for."""
    digest = hashlib.sha256()
    for name in ("package.json", "package-lock.json"):
        path = repo / name
        # Line endings differ between checkouts of the same commit.
        digest.update(path.read_bytes().replace(b"\r\n", b"\n") if path.is_file() else b"")
        digest.update(b"\0")
    return digest.hexdigest()


def damaged_package(repo: Path) -> "str | None":
    """The first package this project asks for by name that is visibly broken.

    Looks at its folder, its version against the lockfile, and its commands: the
    file each one runs, and the launcher npm calls it by on this system. Any
    other file could be gone too, and is not looked for: README.md says what to
    do then.
    """
    modules = repo / "node_modules"
    wanted = read_json(repo / "package.json")
    locked = read_json(repo / "package-lock.json").get("packages", {})
    for name in [*wanted.get("dependencies", {}), *wanted.get("devDependencies", {})]:
        found = read_json(modules / name / "package.json")
        if not found:
            return name
        lock = locked.get(f"node_modules/{name}", {})
        if lock.get("version") and found.get("version") != lock["version"]:
            return name
        commands = lock.get("bin") or found.get("bin", {})
        if isinstance(commands, str):
            commands = {name.split("/")[-1]: commands}
        for command, script in commands.items():
            launcher = modules / ".bin" / (command + SHIM)
            if not launcher.exists() or not (modules / name / script).exists():
                return name
    return None


def missing_deps(repo: Path = REPO) -> "str | None":
    """Why the packages must be installed (again), or None if they need not be.

    What npm leaves in node_modules cannot answer this: an interrupted update
    looks much like a finished install. So this launcher writes a stamp of its
    own, naming what was asked for, and only once npm has succeeded.

    The stamp speaks only for installs this launcher ran, one at a time. Someone
    may have run npm directly since, so the packages asked for by name are looked
    at as well. What those bring in with them is not.
    """
    if not (repo / "node_modules").is_dir():
        return "not installed"
    try:
        stamp = (repo / STAMP).read_text(encoding="utf-8").strip()
    except (OSError, ValueError):
        return "no finished install is on record"
    if stamp != lock_id(repo):
        return "the project now needs different packages"
    damaged = damaged_package(repo)
    if damaged:
        return f"{damaged} is missing or incomplete"
    return None


def install_failed(why: str) -> None:
    # Another launcher may have finished an install while this one was failing.
    (REPO / STAMP).unlink(missing_ok=True)
    sys.exit(f"{why} The next launch will try again.")


def ensure_deps() -> None:
    problem = tool_problem("node")
    if problem:
        # Only a warning: an untested version may still work, and npm and Vite
        # say so themselves if it does not.
        print(f"warning: {problem}")
    reason = missing_deps()
    if reason is None:
        return
    print(f"Installing dependencies first ({reason})...")
    npm = need("npm")
    # Gone before npm touches anything, so an install cut short leaves none.
    (REPO / STAMP).unlink(missing_ok=True)
    asked = read_json(REPO / "package.json")
    # Vite and the rest are development packages. npm leaves those out, and
    # reports success, when NODE_ENV is set to production.
    options = ["--include=dev", "--no-audit", "--no-fund"]
    if run([npm, "install", *options]) != 0:
        install_failed("npm install failed.")
    damaged = damaged_package(REPO)
    if damaged:
        # npm calls a package up to date when only some of its files are gone.
        # Starting node_modules again from nothing is slower, and does fix it.
        print(f"{damaged} is still incomplete, so installing everything afresh...")
        if run([npm, "ci", *options]) != 0:
            install_failed("npm ci failed.")
        damaged = damaged_package(REPO)
    if damaged:
        install_failed(f"npm finished, but {damaged} is missing or incomplete.")
    if read_json(REPO / "package.json") != asked:
        print("package.json changed during the install, so the next launch installs again.")
        return
    # Taken now and not before: npm may have brought the lockfile up to date.
    (REPO / STAMP).write_text(lock_id() + "\n", encoding="utf-8")


def version_ok(version: str, wanted: str) -> bool:
    """Whether a version meets an npm range made of ^x.y.z and >=x parts."""
    found = re.match(r"v?(\d+)\.(\d+)\.(\d+)", version.strip())
    if not found:
        return False
    have = tuple(int(part) for part in found.groups())
    for option in wanted.split("||"):
        match = re.fullmatch(r"(\^|>=)(\d+)(?:\.(\d+))?(?:\.(\d+))?", option.strip())
        if not match:
            continue
        least = tuple(int(part or 0) for part in match.groups()[1:])
        if have >= least and (match.group(1) == ">=" or have[0] == least[0]):
            return True
    return False


def tool_problem(name: str) -> "str | None":
    """What is wrong with node or npm on PATH, or None if it runs and is supported.

    Being found is not enough: a stale npm shim is found, and then fails.
    """
    title = {"node": "Node.js"}.get(name, name)
    path = tool(name)
    if not path:
        return f"{title} was not found on PATH"
    try:
        result = subprocess.run([path, "--version"], capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.SubprocessError):
        return f"{title} does not run ({path})"
    version = result.stdout.strip()
    if result.returncode != 0 or not re.match(r"v?\d+\.\d+\.\d+", version):
        return f"{title} does not run ({path})"
    # package.json gives a range for Node.js and none for npm.
    wanted = read_json(REPO / "package.json").get("engines", {}).get(name, "")
    if wanted and not version_ok(version, wanted):
        return f"{title} {version} is not supported (needs {wanted})"
    return None


def toys() -> "list[tuple[str, str]]":
    """Every registered toy as (id, name), read straight from the toy sources.

    Parsing the files keeps this list correct when someone adds a toy without
    thinking about the launcher, which is the whole point of the SDK.
    """
    found = []
    for index in sorted(TOYS.glob("*/index.ts")):
        text = index.read_text(encoding="utf-8")
        toy_id = re.search(r"^\s*id:\s*'([^']+)'", text, re.M)
        name = re.search(r"^\s*name:\s*'([^']+)'", text, re.M)
        if toy_id:
            found.append((toy_id.group(1), name.group(1) if name else toy_id.group(1)))
    return found


def find_browser() -> "str | None":
    """Locate a Chromium-based browser for app-window mode.

    App mode gives the toy a clean window with no tab strip or address bar, and
    lets us stop the dev server when that window closes.
    """
    override = os.environ.get("BROWSER_PATH")
    if override and Path(override).exists():
        return override
    candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe",
    ]
    for candidate in candidates:
        if Path(candidate).exists():
            return candidate
    for name in ("chrome", "google-chrome", "chromium", "msedge", "brave"):
        found = shutil.which(name)
        if found:
            return found
    return None


def kill_tree(proc: subprocess.Popen) -> None:
    """Terminate a process and its children (npm spawns node and vite underneath)."""
    if proc.poll() is not None:
        return
    if sys.platform == "win32":
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], capture_output=True)
    else:
        proc.terminate()


ANSI = re.compile(rb"\x1b\[[0-9;]*m")
LOCAL_URL = re.compile(r"Local:\s+(http://\S+)")


def start_dev_server() -> "tuple[subprocess.Popen, str | None]":
    """Start Vite and wait until it reports that it is listening.

    Returns the server process and the exact URL it bound. The URL is None if
    the server exited first (most often because port 5173 is taken) or never
    came up. Nothing else counts as a readiness signal: a bare TCP connect would
    also succeed against any other program that happens to own the port.
    """
    env = dict(os.environ)
    if sys.stdout.isatty():
        env.setdefault("FORCE_COLOR", "1")  # keep Vite's colours through the pipe
    command = [need("npm"), "run", "dev", "--", "--host", DEV_HOST]
    found: "list[str]" = []
    ready = threading.Event()
    server: "subprocess.Popen | None" = None

    def pump(proc: subprocess.Popen) -> None:
        # Echo everything Vite prints, and keep draining the pipe after startup
        # so a chatty server can never block on a full buffer.
        assert proc.stdout is not None
        for raw in iter(proc.stdout.readline, b""):
            sys.stdout.buffer.write(raw)
            sys.stdout.flush()
            if not ready.is_set():
                match = LOCAL_URL.search(ANSI.sub(b"", raw).decode("utf-8", "replace"))
                if match:
                    found.append(match.group(1))
                    ready.set()
        ready.set()  # output ended, so the server has exited

    # Everything from the moment the child exists until the caller has its
    # handle is guarded: an interrupt anywhere in here (starting the reader
    # thread included) stops the server, or nothing else would.
    try:
        server = subprocess.Popen(
            command,
            cwd=str(REPO),
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
        threading.Thread(target=pump, args=(server,), daemon=True).start()
        ready.wait(STARTUP_TIMEOUT)
        if found and server.poll() is None:
            return server, found[0]
    except BaseException:
        if server is not None:
            stop(server)
        raise
    stop(server)
    return server, None


def stop(proc: subprocess.Popen) -> None:
    """Terminate a process tree and reap it, waiting a bounded time."""
    kill_tree(proc)
    try:
        proc.wait(timeout=15)
    except subprocess.TimeoutExpired:
        pass


def remove_profile(profile: str) -> None:
    """Delete a throwaway browser profile, retrying while Windows releases locks."""
    for _ in range(20):
        shutil.rmtree(profile, ignore_errors=True)
        if not os.path.exists(profile):
            return
        time.sleep(0.25)
    print(f"(Could not remove the temporary browser profile at {profile}.)")


def restore_settings(profile: str) -> None:
    """Give a fresh browser profile the settings the last window left."""
    try:
        if (REPO / SETTINGS).is_dir():
            shutil.copytree(REPO / SETTINGS, Path(profile) / PROFILE_STORAGE)
    except (OSError, shutil.Error) as error:
        print(f"(Could not bring back your settings: {error})")


def keep_settings(profile: str) -> None:
    """Keep what the toys remember, and nothing else, from a closed window.

    The whole profile would do it too, but that is history, cookies and a cache,
    and Chromium can add gigabytes of its own to one that stays.
    """
    source, kept = Path(profile) / PROFILE_STORAGE, REPO / SETTINGS
    fresh = kept.with_name(kept.name + ".new")
    try:
        if source.is_dir():
            # Whole before the old one goes, so a copy cut short loses nothing.
            shutil.rmtree(fresh, ignore_errors=True)
            shutil.copytree(source, fresh)
            shutil.rmtree(kept, ignore_errors=True)
            fresh.rename(kept)
    except (OSError, shutil.Error) as error:
        print(f"(Could not keep your settings: {error})")


# --- actions ---------------------------------------------------------------


def cmd_doctor(_args) -> int:
    """Report what is here. Fails if something no launch can supply is missing."""
    broken = {name: tool_problem(name) for name in ("node", "npm")}
    problems = [problem for problem in broken.values() if problem]
    checks = [
        ("node", "Node.js 22.22.2+, 24.15+ or 26+ (required for everything)"),
        ("npm", "npm (install deps, run the toys)"),
        ("cargo", "Rust/Cargo (only for the native desktop build)"),
        ("rustc", "Rust compiler (only for the native desktop build)"),
    ]
    print("Trinket prerequisites:\n")
    for name, description in checks:
        path = tool(name)
        mark = "OK " if path and not broken.get(name) else "-- "
        print(f"  [{mark}] {name:6s} {description}")
        if path:
            print(f"         {path}")

    reason = missing_deps()
    state = "installed" if reason is None else f"{reason} (the next launch installs them)"
    print(f"\n  [{'OK ' if reason is None else '-- '}] node_modules   {state}")

    browser = find_browser()
    state = browser if browser else "none found (falls back to your default browser)"
    print(f"  [{'OK ' if browser else '-- '}] app window     {state}")

    print(f"\n  {len(toys())} toys on the shelf:")
    for toy_id, name in toys():
        print(f"    - {name} (#/{toy_id})")

    if problems:
        print("\nTrinket cannot run yet:")
        for problem in problems:
            print(f"  - {problem}")
        return 1
    return 0


def serve(route: str = "") -> int:
    """Start the dev server and open the app, blocking until it is closed.

    With a Chromium browser present the toy gets its own frameless-ish window and
    the server stops when that window closes, which is the behaviour you want
    from something you open, fiddle with, and shut again. Returns non-zero if
    the server could not start.
    """
    ensure_deps()
    browser = find_browser()
    print("\nStarting the Vite dev server...\n")
    try:
        server, base = start_dev_server()
    except KeyboardInterrupt:
        return 0
    if base is None:
        code = server.returncode or 1
        print(f"\nThe dev server did not start (exit code {code}). If another program")
        print("is using port 5173, close it and try again.")
        return code
    url = base + (f"#/{route}" if route else "")

    if not browser:
        print(f"\nOpening {url}. Press Ctrl+C to stop.\n")
        try:
            # In the background: on Unix the fallback can be a text browser that
            # blocks until it quits, and the server must stay watched meanwhile.
            threading.Thread(target=webbrowser.open, args=(url,), daemon=True).start()
            return server.wait()
        except KeyboardInterrupt:
            return 0
        finally:
            stop(server)

    print("\nTrinket is open; the dev server stops when you close the window.\n")
    # A throwaway profile keeps this window out of your real browser session,
    # so closing it cannot take your tabs with it. It keeps history and cookies,
    # so it is deleted on every way out, Ctrl+C included. Only what the toys
    # remember goes from one window to the next.
    profile = tempfile.mkdtemp(prefix="trinket_win_")
    restore_settings(profile)
    window = None
    try:
        window = subprocess.Popen(
            [
                browser,
                f"--app={url}",
                f"--user-data-dir={profile}",
                f"--window-size={WINDOW_SIZE}",
                "--new-window",
                "--no-first-run",
                "--no-default-browser-check",
            ]
        )
        while window.poll() is None:
            if server.poll() is not None:
                print("\nThe dev server stopped; closing the window.")
                return server.returncode or 1
            time.sleep(0.3)
        print("\nWindow closed; stopping the dev server.")
        return 0
    except KeyboardInterrupt:
        return 0
    finally:
        stop(server)
        if window is not None:
            stop(window)
            keep_settings(profile)
        remove_profile(profile)


def cmd_dev(_args) -> int:
    return serve()


def cmd_toy(args) -> int:
    available = toys()
    wanted = getattr(args, "toy", None)

    if not wanted:
        print("Toys on the shelf:\n")
        for toy_id, name in available:
            print(f"  {name:14s} python run.py toy {toy_id}")
        return 0

    ids = [toy_id for toy_id, _ in available]
    if wanted not in ids:
        print(f"No toy called '{wanted}'. Available: {', '.join(ids)}")
        return 1
    return serve(wanted)


def cmd_desktop(_args) -> int:
    ensure_deps()
    need("cargo")
    return run([need("npm"), "run", "tauri", "dev"])


def cmd_build(_args) -> int:
    ensure_deps()
    code = run([need("npm"), "run", "build"])
    if code == 0:
        print(f"\nStatic site written to {REPO / 'dist'}")
    return code


def cmd_installer(_args) -> int:
    ensure_deps()
    need("cargo")
    print("Building desktop installers. The first Rust build takes a while.\n")
    code = run([need("npm"), "run", "tauri", "build"])
    if code == 0:
        bundle = REPO / "src-tauri" / "target" / "release" / "bundle"
        print(f"\nInstallers written to {bundle}")
    return code


def cmd_verify(_args) -> int:
    ensure_deps()
    return run([need("npm"), "run", "verify"])


def cmd_icon(_args) -> int:
    ensure_deps()
    return run([need("npm"), "run", "icon"])


# --- interactive menu ------------------------------------------------------

MENU = [
    ("Open the shelf", cmd_dev),
    ("Open one toy", cmd_toy),
    ("Native desktop window (needs Rust)", cmd_desktop),
    ("Build the static site", cmd_build),
    ("Build desktop installers (needs Rust, slow)", cmd_installer),
    ("Verify (types, lint, tests)", cmd_verify),
    ("Check prerequisites", cmd_doctor),
]


def interactive() -> int:
    print("What do you want to do?\n")
    for index, (label, _) in enumerate(MENU, 1):
        print(f"  {index}. {label}")
    print("  0. Quit")
    try:
        choice = input("\nChoose [1]: ").strip() or "1"
    except (EOFError, KeyboardInterrupt):
        print()
        return 0
    if choice == "0":
        return 0
    try:
        _, action = MENU[int(choice) - 1]
    except (ValueError, IndexError):
        print("Invalid choice.")
        return 1

    if action is cmd_toy:
        available = toys()
        print()
        for index, (_, name) in enumerate(available, 1):
            print(f"  {index}. {name}")
        try:
            pick = input("\nWhich toy [1]: ").strip() or "1"
            toy_id = available[int(pick) - 1][0]
        except (EOFError, KeyboardInterrupt):
            print()
            return 0
        except (ValueError, IndexError):
            print("Invalid choice.")
            return 1
        return serve(toy_id)

    return action(argparse.Namespace(toy=None))


# --- entrypoint ------------------------------------------------------------


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Run Trinket (browser window, desktop app, or a build).",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__,
    )
    sub = parser.add_subparsers(dest="command")
    sub.add_parser("dev", help="the shelf in its own app window; the default")
    sub.add_parser("menu", help="interactive menu of everything below")
    p_toy = sub.add_parser("toy", help="open one toy directly, or list them")
    p_toy.add_argument("toy", nargs="?", help="toy id, for example lava-lamp")
    sub.add_parser("desktop", help="the native Tauri window (needs Rust)")
    sub.add_parser("build", help="static site into dist/")
    sub.add_parser("installer", help="desktop installers (needs Rust, slow)")
    sub.add_parser("verify", help="types, lint and tests")
    sub.add_parser("icon", help="regenerate the icons from assets/icon.svg")
    sub.add_parser("doctor", help="check prerequisites")

    args = parser.parse_args()
    dispatch = {
        "dev": cmd_dev,
        "menu": lambda _a: interactive(),
        "toy": cmd_toy,
        "desktop": cmd_desktop,
        "build": cmd_build,
        "installer": cmd_installer,
        "verify": cmd_verify,
        "icon": cmd_icon,
        "doctor": cmd_doctor,
    }
    if args.command is None:
        return cmd_dev(args)
    return dispatch[args.command](args)


if __name__ == "__main__":
    sys.exit(main())

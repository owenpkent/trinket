# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Security

- A `security` workflow (from the security-tooling bootstrap): gitleaks,
  semgrep, zizmor, npm and cargo audits on every push and pull request, plus a
  daily run with OpenSSF Scorecard that files issues for high findings. A
  pre-commit config runs gitleaks and pins Action SHAs locally.
- Scan reports never carry matched text: gitleaks runs with `--redact`,
  Semgrep writes SARIF to a file only (not stdout), and only sanitized copies
  are uploaded or posted, each result rebuilt from its rule's static
  description and location. cargo audit reads `src-tauri/Cargo.lock`. The
  daily run requires the scan's reports, and files one issue per vulnerable
  package from the npm and cargo audits as well as the SARIF scanners.
- The pre-push hook scans every commit the destination remote does not have
  yet, merge commits included, rather than the index.
- The security bootstrap is updated to the reviewed template (security-tooling
  #31). A failed Semgrep scan now fails CI instead of passing as clean. Each
  scanner's report and PR comments survive another scanner failing. The
  pre-push hook blocks when git rejects its options, covers merges with any
  number of parents, and prints only fingerprints. A SARIF finding whose issue
  was closed as completed reopens if a scan of the current default branch
  reports it again; closing it as not planned keeps it closed. pip-audit runs in
  its own read-only job, and the whitespace hooks leave fuzz seeds alone.
- `npm audit` is clean. The last affected package, `tar` 7 under Jazzer.js's
  `cmake-js` 8, is cleared by overriding `cmake-js` to 9, which uses `tar` 8.
- The minimum Node version is now 22.22.2, 24.15 or 26, up from 20, because
  `cmake-js` 9 requires it and is part of the standard development install.
- Tauri is updated to 2.13, which moves the Linux GTK stack to `glib` 0.22 and
  clears the `VariantStrIter` unsoundness advisory. The desktop build now needs
  Rust 1.92.
- `cargo audit` is clean: `serde_json` 1.0.157 and `url` 2.5.9 fix four
  advisories, and `tokio`, `serde` and `pin-project-lite` move off unsound or
  withdrawn releases.
- Every GitHub Action in CI and Pages is pinned to a commit SHA, and checkouts
  no longer keep the token on disk.
- `hexToRgb` rejects strings `parseInt` would only partly read, such as `12zzzz`
  or `0x1234`, and falls back to white instead of an unrelated colour.
- Nightly coverage-guided fuzzing (Jazzer.js) of the URL hash routing and color
  parsing. Crashes open a `Fuzz crash: <target>` issue; it is not a PR gate.
- Vite is now 8.4 and Vitest 5.1. An earlier step to Vite 7.3.8 fixed a remote
  code execution flaw in the dev server (GHSA-p4f5-76q4-ffq7) and a Windows
  command injection in its editor integration (GHSA-587h-7wmj-h5pm). Only `run.py` and `npm run dev` were
  affected; the Pages site and desktop builds serve static files.
- `run.py` opens the app window only after Vite reports that it is listening,
  binds it to `127.0.0.1` and opens exactly that address, so another program on
  port 5173 can no longer stand in for Trinket. A failed start now exits non-zero.
- `run.py` deletes its temporary browser profile on every exit, Ctrl+C included.
- The Pages workflow grants `pages: write` and `id-token: write` only to the
  deploy job; the build job, which runs npm install scripts, is read-only.
- The desktop webview's capability is cut from `core:default` to the single
  always-on-top permission, and pinning now uses Tauri's window API rather than
  a custom command.

### Fixed

- `python run.py desktop` no longer logs "file watcher error" lines while Cargo
  builds: Vite now ignores `src-tauri/`.

## [0.1.0] - 2026-08-18

First cut. The platform and four toys.

### Added

- **Toy SDK** (`src/sdk/`): the contract toys are written against. Fixed-timestep
  loop, per-tick sampled pointer, declarative controls with a generated panel,
  seeded PRNG, colour and maths helpers, and a full-screen WebGL2 shader helper.
- **Shell** (`src/shell/`): a shelf of toys with hash routing, a toy host that
  owns canvas sizing and lifecycle, and a control panel generated from each toy's
  declared controls.
- **Lava Lamp**: buoyancy-driven wax blobs rendered as GPU metaballs, with heat
  exchange between touching blobs. Drag to stir, right-drag to chill.
- **Falling Sand**: a cellular-automata sandbox with sand, water, oil, wood,
  stone, fire and smoke. Left-drag to draw, right-drag to erase, wheel to resize
  the brush.
- **Ripple Pool**: a two-buffer wave equation, refracted and lit per pixel over
  three selectable bottoms. Ripples on hover, heavier drops on click.
- **Ferrofluid**: anisotropic metaballs stretched along the field lines to the
  cursor, which is what produces the spikes.
- **Desktop build**: Tauri v2 window with an always-on-top pin, offline by
  design, sharing the exact bundle the web build uses.
- `run.py`: a stdlib-only launcher matching the convention used across the
  other repos here. Opens the shelf or a single toy in a dedicated app window,
  stops the dev server when that window closes, and carries subcommands for the
  desktop build, the installers, verification, icons and a prerequisite check.
- Documentation: `docs/TOY_API.md` and `CONTRIBUTING.md`.

[Unreleased]: https://github.com/owenpkent/trinket/compare/805742b4feba90039a420cc3a6d9111c2ba78ae4...main
[0.1.0]: https://github.com/owenpkent/trinket/tree/805742b4feba90039a420cc3a6d9111c2ba78ae4

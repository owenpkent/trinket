# Security Policy

## Supported versions

There are no tagged releases yet. The current `main`, which is also what the live
demo runs, is the only supported version.

## Reporting a vulnerability

Please report security issues privately through
[GitHub Security Advisories](https://github.com/owenpkent/trinket/security/advisories/new)
rather than opening a public issue.

Expect an acknowledgement within a few days.

## Scope

Trinket runs entirely offline. It makes no network requests, and the desktop
build grants its webview a single native permission: setting the window always
on top. The only thing it stores is which toy was open, how each toy's controls
were set, how its panel is laid out and whether sound is on. That stays in the browser's or the
desktop window's local storage, and is checked against what the toy declares
before it is used. It writes a file only when Save picture is pressed, as an
ordinary download.

The realistic surface is therefore small: the desktop webview and its content
security policy, the Tauri capability set in `src-tauri/capabilities/`, the local
development server that `run.py` starts, and the release artifacts themselves.

Reports about the simulations producing odd visual results are bugs, not security
issues. Please open a normal issue for those.

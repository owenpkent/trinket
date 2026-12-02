"""File GitHub issues for new high or critical findings from the security workflow.

Reads every report the scan job uploads (SARIF from gitleaks, semgrep and
zizmor; JSON from npm audit, cargo audit and pip-audit) and keeps the findings
worth an issue:

- a SARIF result gets one issue per rule and location;
- dependency advisories get one issue per package, listing every advisory
  against it, deduplicated by advisory id. One old transitive package can carry
  a dozen advisories, and a dozen issues for one upgrade is noise.

Issues are matched by title under the `security-finding` label, in any state:
closing one marks it triaged (fixed, or not applicable) and it is not filed
again. If a new advisory later appears for a package that already has an
issue, the new ids are added as a comment and a closed issue is reopened.

    python file_security_issues.py ARTIFACTS_DIR            # files issues (needs gh)
    python file_security_issues.py ARTIFACTS_DIR --dry-run  # prints them instead

Exits non-zero if any report could not be read or any issue could not be filed,
so a broken reporter never passes as "nothing found".
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

LABELS = {
    "security-finding": ("b60205", "Found by the security workflow"),
    "automated": ("ededed", "Opened by a workflow"),
}
SARIF_MIN_SEVERITY = 7.0
NPM_SEVERITIES = {"high", "critical"}
FOOTER = "\n\n---\n_Auto-filed by the security workflow._"


class Finding:
    """One issue's worth. `ids` holds advisory ids, empty for SARIF results."""

    def __init__(self, title: str, body: str, ids: "dict[str, str] | None" = None) -> None:
        self.title = title
        self.body = body
        self.ids = ids or {}  # advisory id -> one-line description


class Advisory:
    def __init__(self, tool: str, package: str, advisory_id: str, line: str) -> None:
        self.tool = tool
        self.package = package
        self.id = advisory_id
        self.line = line


def sarif_findings(path: Path) -> "list[Finding]":
    data = json.loads(path.read_text(encoding="utf-8"))
    tool = path.stem
    found = []
    for run in data.get("runs", []):
        driver = (run.get("tool") or {}).get("driver") or {}
        rules = {r.get("id"): r for r in (driver.get("rules") or [])}
        for res in run.get("results", []):
            level = (res.get("level") or "warning").lower()
            rule_id = res.get("ruleId", "?")
            props = (rules.get(rule_id) or {}).get("properties") or {}
            severity = float(props.get("security-severity") or 0)
            # Gitleaks gives no severity, and any detected secret is worth an issue.
            if tool != "gitleaks" and level != "error" and severity < SARIF_MIN_SEVERITY:
                continue
            where = ""
            locs = res.get("locations") or []
            if locs:
                phys = locs[0].get("physicalLocation") or {}
                uri = (phys.get("artifactLocation") or {}).get("uri", "")
                line = (phys.get("region") or {}).get("startLine", "?")
                where = f"{uri}:{line}"
            # The message only, never a snippet: the scan job strips snippets
            # before upload, and this must not reintroduce a matched secret.
            msg = (res.get("message") or {}).get("text", "")
            found.append(
                Finding(
                    f"[security] {tool}/{rule_id} - {where}",
                    f"**Tool:** `{tool}`\n**Rule:** `{rule_id}`\n**Location:** `{where}`\n\n{msg}",
                )
            )
    return found


def npm_advisories(path: Path) -> "list[Advisory]":
    data = json.loads(path.read_text(encoding="utf-8"))
    if "vulnerabilities" not in data:
        raise ValueError(f"npm audit reported no results: {data.get('error')}")
    found = []
    for name, vuln in data["vulnerabilities"].items():
        # `via` holds advisory objects for the package that is itself
        # vulnerable, and bare package names for ones that only depend on it.
        # Taking only the objects files each advisory against its own package.
        for via in vuln.get("via") or []:
            if not isinstance(via, dict):
                continue
            severity = (via.get("severity") or "").lower()
            if severity not in NPM_SEVERITIES:
                continue
            url = via.get("url") or ""
            advisory_id = url.rsplit("/", 1)[-1] if url else str(via.get("source", "?"))
            line = f"{severity}: {via.get('title', '')} (`{via.get('range', '?')}`) {url}".strip()
            found.append(Advisory("npm", via.get("name") or name, advisory_id, line))
    return found


def cargo_advisories(path: Path) -> "list[Advisory]":
    data = json.loads(path.read_text(encoding="utf-8"))
    if "vulnerabilities" not in data:
        raise ValueError("cargo audit JSON has no vulnerabilities section")
    found = []
    # RustSec advisories carry no severity label, so every vulnerability is
    # filed. Unmaintained and yanked notices sit under `warnings` and are not.
    for item in data["vulnerabilities"].get("list") or []:
        adv = item.get("advisory") or {}
        pkg = item.get("package") or {}
        line = f"{adv.get('title', '')} (locked `{pkg.get('version')}`) {adv.get('url') or ''}".strip()
        found.append(Advisory("cargo", pkg.get("name", "?"), adv.get("id", "?"), line))
    return found


def pip_advisories(path: Path) -> "list[Advisory]":
    data = json.loads(path.read_text(encoding="utf-8"))
    found = []
    for dep in data.get("dependencies") or []:
        for vuln in dep.get("vulns") or []:
            line = f"installed `{dep.get('version')}`, fixed in {vuln.get('fix_versions')}"
            found.append(Advisory("pip", dep.get("name", "?"), vuln.get("id", "?"), line))
    return found


ADVISORY_READERS = {
    "npm-audit.json": npm_advisories,
    "cargo-audit.json": cargo_advisories,
    "pip-audit.json": pip_advisories,
}


def by_package(advisories: "list[Advisory]") -> "list[Finding]":
    groups: "dict[tuple[str, str], dict[str, str]]" = {}
    for a in advisories:
        groups.setdefault((a.tool, a.package), {}).setdefault(a.id, a.line)
    found = []
    for (tool, package), ids in sorted(groups.items()):
        lines = "\n".join(f"- {i}: {line}" for i, line in sorted(ids.items()))
        found.append(
            Finding(
                f"[security] {tool}/{package}",
                f"**Tool:** `{tool}`\n**Package:** `{package}`\n\n{lines}",
                ids,
            )
        )
    return found


def collect(root: Path) -> "tuple[list[Finding], list[str]]":
    findings: "list[Finding]" = []
    advisories: "list[Advisory]" = []
    errors: "list[str]" = []
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        try:
            if path.suffix == ".sarif":
                findings.extend(sarif_findings(path))
            elif path.name in ADVISORY_READERS:
                advisories.extend(ADVISORY_READERS[path.name](path))
        except (ValueError, OSError) as error:
            errors.append(f"{path}: {error}")
    findings.extend(by_package(advisories))
    unique = {f.title: f for f in findings}
    return list(unique.values()), errors


def gh(*args: str) -> str:
    return subprocess.run(["gh", *args], capture_output=True, text=True, check=True).stdout


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("artifacts", type=Path)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    findings, errors = collect(args.artifacts)
    for error in errors:
        print(f"::error::could not read report {error}")

    if args.dry_run:
        for f in findings:
            extra = f" ({len(f.ids)} advisories)" if f.ids else ""
            print(f"would file: {f.title}{extra}")
        print(f"{len(findings)} finding(s), {len(errors)} unreadable report(s).")
        return 1 if errors else 0

    for name, (color, description) in LABELS.items():
        # --force makes this idempotent: it creates the label or updates it.
        gh("label", "create", name, "--color", color, "--description", description, "--force")
    # All states, so a finding closed as triaged is not filed again every night.
    listing = gh("issue", "list", "--state", "all", "--label", "security-finding",
                 "--json", "number,title,state,body,comments", "-L", "2000")
    issues = {i["title"]: i for i in json.loads(listing or "[]")}

    opened = updated = failed = 0
    for f in findings:
        issue = issues.get(f.title)
        try:
            if issue is None:
                gh("issue", "create", "--title", f.title, "--body", f.body + FOOTER,
                   "--label", ",".join(LABELS))
                opened += 1
                continue
            if not f.ids:
                continue
            seen = issue.get("body") or ""
            seen += "".join(c.get("body") or "" for c in issue.get("comments") or [])
            new = {i: line for i, line in f.ids.items() if i not in seen}
            if not new:
                continue
            lines = "\n".join(f"- {i}: {line}" for i, line in sorted(new.items()))
            number = str(issue["number"])
            gh("issue", "comment", number, "--body", f"New advisories:\n\n{lines}{FOOTER}")
            if issue.get("state") == "CLOSED":
                gh("issue", "reopen", number)
            updated += 1
        except subprocess.CalledProcessError as error:
            print(f"::error::gh failed for {f.title}: {error.stderr.strip()}")
            failed += 1
    print(f"Opened {opened}, updated {updated}, {failed} failed; "
          f"{len(errors)} unreadable report(s).")
    return 1 if failed or errors else 0


if __name__ == "__main__":
    sys.exit(main())

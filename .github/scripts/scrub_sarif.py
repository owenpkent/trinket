"""Strip matched text from SARIF reports before they leave the scan job.

Gitleaks writes the matched credential into `region.snippet.text`, and Semgrep
writes matched source lines the same way and can quote a match in a rule's
message. Uploaded as an artifact, or posted to a pull request by reviewdog, a
real detection would leave a second copy of the secret behind. So, in place:

- every `snippet` object anywhere in the file is removed;
- for secret-detection results (all of gitleaks, and Semgrep rules under a
  `.secrets.` id), the message is replaced by the rule's own description.

A file that is not valid SARIF is truncated to nothing rather than kept, so an
unreadable report cannot carry a secret either; the issue filer then reports it
as unreadable.

    python scrub_sarif.py gitleaks.sarif semgrep.sarif [...]
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any


def drop_snippets(node: Any) -> Any:
    if isinstance(node, dict):
        return {k: drop_snippets(v) for k, v in node.items() if k != "snippet"}
    if isinstance(node, list):
        return [drop_snippets(v) for v in node]
    return node


def is_secret_rule(tool: str, rule_id: str) -> bool:
    return tool == "gitleaks" or ".secrets." in rule_id


def scrub(path: Path) -> None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        path.write_text("", encoding="utf-8")
        print(f"::warning::{path} was not valid SARIF and was emptied")
        return
    data = drop_snippets(data)
    tool = path.stem
    replaced = 0
    for run in data.get("runs", []):
        driver = (run.get("tool") or {}).get("driver") or {}
        rules = {r.get("id"): r for r in (driver.get("rules") or [])}
        for res in run.get("results", []):
            rule_id = res.get("ruleId", "")
            if not is_secret_rule(tool, rule_id):
                continue
            rule = rules.get(rule_id) or {}
            text = (rule.get("shortDescription") or {}).get("text") or f"{rule_id} matched"
            res["message"] = {"text": text}
            replaced += 1
    path.write_text(json.dumps(data), encoding="utf-8")
    print(f"{path}: snippets removed, {replaced} secret message(s) replaced")


def main() -> int:
    for name in sys.argv[1:]:
        path = Path(name)
        if path.exists():
            scrub(path)
    return 0


if __name__ == "__main__":
    sys.exit(main())

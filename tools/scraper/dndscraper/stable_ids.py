"""Ids that saved characters point to must survive an extraction.

The id of an Unearthed Arcana page changes when it is revised ("circle-of-spores-ua" →
"circle-of-spores-ua17-10-12-2026") or published. A subclass that is still there, by class and name,
keeps the id it had in the data of the previous extraction. Whatever id is gone all the same goes to
the report, to look at before the data is published.
"""

from __future__ import annotations

import json
from pathlib import Path

from .html import slug


def previous(path: Path) -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else []


def keep(entries: list[dict], before: list[dict]) -> dict[str, str]:
    """Gives the subclasses back the id they had (in place). Returns new id → the one kept."""
    name = lambda e: (e["classId"], slug(e["name"]))
    subclasses = [e for e in entries if e["type"] == "subclass"]
    taken = {e["id"] for e in subclasses}
    lost: dict[tuple, list[str]] = {}
    for e in before:
        if e["id"] not in taken:
            lost.setdefault(name(e), []).append(e["id"])
    known = {e["id"] for e in before}
    kept = {}
    for e in subclasses:
        old = lost.get(name(e), [])
        if e["id"] not in known and len(old) == 1:
            kept[e["id"]] = old[0]
            e["id"] = old[0]
            old.clear()
    return kept


def gone(entries: list[dict], before: list[dict]) -> list[str]:
    ids = {e["id"] for e in entries}
    return sorted(e["id"] for e in before if e["id"] not in ids)

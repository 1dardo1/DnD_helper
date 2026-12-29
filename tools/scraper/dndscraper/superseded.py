"""Repeated subclasses: older versions of a concept that a later one, with another name, replaces.

python -m dndscraper.superseded   applies superseded.yaml to data/subclasses.json and
                                  data/es/subclasses.json in place, and updates data/meta.json.
                                  No network.

Unlike successors.yaml, nothing is dropped: saved characters may use an older version. It stays in the
data with `supersededBy` = id of the one that replaces it, and the app neither offers nor lists it.
The pipeline calls apply() after the merge; it starts from scratch every time, so it is idempotent.
"""

from __future__ import annotations

import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import yaml

from .html import slug

FIELD = "supersededBy"
PATH = "tools/scraper/superseded.yaml"


def load(path: Path) -> dict[tuple[str, str], str]:
    """(class id, slug of the older name) → name of the one that replaces it."""
    data = (yaml.safe_load(path.read_text(encoding="utf-8")) or {}) if path.exists() else {}
    out: dict[tuple[str, str], str] = {}
    for cid, groups in (data.get("subclass") or {}).items():
        for current, group in (groups or {}).items():
            for old in group["replaces"]:
                if (cid, slug(old)) in out:
                    raise ValueError(f"{path.name}: {cid} '{old}' is replaced twice")
                out[(cid, slug(old))] = current
        for current in groups or {}:
            if (cid, slug(current)) in out:
                raise ValueError(f"{path.name}: {cid} '{current}' replaces others and is itself replaced")
    return out


def apply(entries: list[dict], rules: dict[tuple[str, str], str], report=None) -> list[str]:
    """Pipeline step: sets `supersededBy` on the subclasses of the rules (in place). Names, not ids: the id
    of an Unearthed Arcana page changes when it's published. Returns the rules that couldn't be applied."""
    by_name: dict[tuple[str, str], list[dict]] = {}
    for e in entries:
        if e["type"] == "subclass":
            e.pop(FIELD, None)
            by_name.setdefault((e["classId"], slug(e["name"])), []).append(e)
    problems = []
    for (cid, old), current in rules.items():
        olds, targets = by_name.get((cid, old), []), by_name.get((cid, slug(current)), [])
        if len(targets) != 1 or not olds:
            problems.append(f"superseded.yaml: {cid} '{old}' → '{current}': not found ({len(olds)} → {len(targets)})")
            continue
        for e in olds:
            e[FIELD] = targets[0]["id"]
    if report is not None:
        for p in problems:
            report.warn("superseded subclasses", [p])
    return problems


def set_counts(meta: dict, subclasses: list[dict]) -> None:
    """meta.json counts what the compendium lists: without the older versions."""
    listed = [e for e in subclasses if FIELD not in e]
    meta["counts"]["subclass"] = len(listed)
    meta["byEdition"]["subclass"] = dict(Counter(e["edition"] for e in listed))


def errors_in(subclasses: list[dict], rules: dict[tuple[str, str], str]) -> list[str]:
    """For validate: every reference exists, is of the same class, makes no chain and comes from the rules."""
    errors = []
    by_id = {e["id"]: e for e in subclasses}
    for e in subclasses:
        if FIELD not in e:
            continue
        target = by_id.get(e[FIELD])
        where = f"subclass '{e['id']}': {FIELD}"
        if target is None:
            errors.append(f"{where} unknown subclass '{e[FIELD]}'")
        elif target["classId"] != e["classId"]:
            errors.append(f"{where} '{target['id']}', of another class")
        elif FIELD in target:   # itself included
            errors.append(f"{where} '{target['id']}', which is superseded too")
    fresh = [{k: e[k] for k in ("id", "type", "name", "classId")} for e in subclasses]
    apply(fresh, rules)
    for e, f in zip(subclasses, fresh):
        if e.get(FIELD) != f.get(FIELD):
            errors.append(f"subclass '{e['id']}': {FIELD} is {e.get(FIELD)!r}, superseded.yaml says {f.get(FIELD)!r}"
                          " (python3 -m dndscraper.superseded)")
    return errors


def update_files(root: Path) -> dict:
    """Offline: applies superseded.yaml to the English and Spanish subclasses."""
    data = root / "data"
    read = lambda n: json.loads((data / f"{n}.json").read_text(encoding="utf-8"))

    def write(name: str, content) -> None:
        (data / f"{name}.json").write_text(json.dumps(content, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    subclasses = read("subclasses")
    problems = apply(subclasses, load(root / PATH))
    if problems:
        raise SystemExit("\n".join(problems))
    current = {e["id"]: e.get(FIELD) for e in subclasses}
    spanish = read("es/subclasses")
    for e in spanish:   # its names are translated: by id
        e.pop(FIELD, None)
        if current.get(e["id"]):
            e[FIELD] = current[e["id"]]
    meta = read("meta")
    set_counts(meta, subclasses)
    meta["translatedAt"] = datetime.now(timezone.utc).isoformat(timespec="seconds")   # devices download data again
    write("subclasses", subclasses)
    write("es/subclasses", spanish)
    write("meta", meta)
    return {"superseded": sum(1 for x in current.values() if x), "listed": meta["counts"]["subclass"]}


if __name__ == "__main__":
    print(update_files(Path(__file__).resolve().parents[3]))

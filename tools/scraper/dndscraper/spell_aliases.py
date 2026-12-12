"""Other Spanish names of the spells, as the machine translation wrote them inside the texts.

python -m dndscraper.spell_aliases   writes app/src/app/shared/spell-links/spell-aliases.es.json
                                     from data/spells.json, data/es/spells.json and the translation
                                     cache (translations.es.json). No network. translate.py runs it
                                     after every translation.

The official Spanish name of a spell comes from names.es.yaml ("Faerie Fire" -> "Fuego feérico"),
but the descriptions were translated by machine, which named the spell its own way ("Nivel 3: Fuego
de hadas"). The app links every spell named in a text to its compendium entry (SpellLinker): this
file gives it, for each spell, the name the machine translation used, when it differs from the
English and the official Spanish ones. It is the same lookup the translation does (protected terms,
fixes), so it stays in step with data/es.
"""

from __future__ import annotations

import json
from pathlib import Path

from .translate import HERE, ROOT, Translator, apply_fixes, load_fixes, load_terms, protect, restore

OUT = "app/src/app/shared/spell-links/spell-aliases.es.json"


def aliases(root: Path) -> dict[str, str]:
    """{machine-translated name: spell id}, only the names that differ from the known ones."""
    terms = load_terms(HERE / "terms.es.yaml", root / "app/src/app/core/i18n/glossary.es.json")
    cache_path = HERE / "translations.es.json"
    cache: dict[str, str] = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.exists() else {}
    fixes = load_fixes(HERE / "fixes.es.yaml")
    spells = json.loads((root / "data" / "spells.json").read_text(encoding="utf-8"))
    es_path = root / "data" / "es" / "spells.json"
    official = ({s["id"]: s["name"] for s in json.loads(es_path.read_text(encoding="utf-8"))}
                if es_path.exists() else {})
    known = {s["name"].lower() for s in spells} | {n.lower() for n in official.values()}
    out: dict[str, str] = {}
    for s in spells:
        text, values = protect(s["name"], terms)
        es = cache.get(Translator.key(text))
        if not es:
            continue
        name = apply_fixes(restore(es, values), fixes).strip()
        if len(name) < 3 or name.lower() in known or name.lower() in {k.lower() for k in out}:
            continue
        out[name] = s["id"]
    return dict(sorted(out.items(), key=lambda kv: kv[0].lower()))


def write(root: Path) -> int:
    found = aliases(root)
    path = root / OUT
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(found, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return len(found)


def main() -> None:
    print(f"{write(ROOT)} spell aliases -> {OUT}")


if __name__ == "__main__":
    main()

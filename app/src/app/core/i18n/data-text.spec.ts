import classes from '../../../../../data/classes.json';
import subclasses from '../../../../../data/subclasses.json';
import options from '../../../../../data/options.json';
import spells from '../../../../../data/spells.json';
import feats from '../../../../../data/feats.json';
import species from '../../../../../data/species.json';
import backgrounds from '../../../../../data/backgrounds.json';
import items from '../../../../../data/items.json';
import rules from '../../../../../data/rules.json';
import monsters from '../../../../../data/monsters.json';
import classesEs from '../../../../../data/es/classes.json';
import subclassesEs from '../../../../../data/es/subclasses.json';
import optionsEs from '../../../../../data/es/options.json';
import spellsEs from '../../../../../data/es/spells.json';
import featsEs from '../../../../../data/es/feats.json';
import speciesEs from '../../../../../data/es/species.json';
import backgroundsEs from '../../../../../data/es/backgrounds.json';
import itemsEs from '../../../../../data/es/items.json';
import rulesEs from '../../../../../data/es/rules.json';
import monstersEs from '../../../../../data/es/monsters.json';
import { Background, ENTRY_TYPES, Entry, EntryType } from '../models/compendium';
import { Translations, pair } from './data-text.service';

const DATA: Record<EntryType, [unknown, unknown]> = {
  class: [classes, classesEs],
  subclass: [subclasses, subclassesEs],
  option: [options, optionsEs],
  spell: [spells, spellsEs],
  feat: [feats, featsEs],
  species: [species, speciesEs],
  background: [backgrounds, backgroundsEs],
  item: [items, itemsEs],
  rule: [rules, rulesEs],
  monster: [monsters, monstersEs],
};

/** The dictionaries of one type. */
function translationsOf(type: EntryType): Translations {
  const [en, es] = DATA[type] as [Entry[], Entry[]];
  const byId = new Map(es.map((e) => [e.id, e]));
  const t: Translations = { names: new Map(), texts: new Map(), entries: new Map() };
  for (const e of en) pair(e, byId.get(e.id), '', t);
  return t;
}

describe('translations of the real data, type by type', () => {
  const byType = new Map(ENTRY_TYPES.map((t) => [t, translationsOf(t)]));

  it('no text is translated differently in two types: the order they load in is the same', () => {
    const conflicts: string[] = [];
    for (const kind of ['names', 'texts'] as const) {
      const seen = new Map<string, string>();
      for (const [type, t] of byType)
        for (const [en, es] of t[kind]) {
          if ((seen.get(en) ?? es) !== es) conflicts.push(`${type}: ${en.slice(0, 60)}`);
          seen.set(en, es);
        }
    }
    expect(conflicts).toEqual([]);
  });

  it('the names a background shows are those of the feats (loaded with it)', () => {
    const names = byType.get('feat')!.names;
    const official = new Set((feats as unknown as Entry[]).map((f) => f.name));
    const given = (backgrounds as unknown as Background[]).flatMap((b) => b.feat ?? []);
    const known = given.filter((n) => official.has(n));
    expect(known.length).toBeGreaterThan(40);
    expect(known.filter((n) => !names.has(n))).toEqual([]);
  });
});

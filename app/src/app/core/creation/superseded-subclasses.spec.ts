import subclassesEs from '../../../../../data/es/subclasses.json';
import meta from '../../../../../data/meta.json';
import { buildCorpus } from '../assistant/corpus';
import { Entry, Subclass, isCurrent } from '../models/compendium';
import { classFeatureViews, featureChoiceKey } from '../rules/class-picks';
import { computeSheet } from '../rules/engine';
import { REAL, REAL_CLASSES, REAL_SUBCLASSES, hero } from '../rules/real-data.testing';
import { subclassesFor } from './creation-rules';
import { levelGains } from './level-up';

/** The same concept published several times under other names (tools/scraper/superseded.yaml). */
const OLDER = REAL_SUBCLASSES.filter((s) => !isCurrent(s));
const ids = (list: { id: string }[]) => list.map((s) => s.id);

describe('older versions of a subclass (supersededBy)', () => {
  it('the data: every one points at a current subclass of its class, in both languages', () => {
    expect(OLDER.length).toBeGreaterThan(10);
    const es = new Map((subclassesEs as unknown as Subclass[]).map((s) => [s.id, s]));
    for (const s of OLDER) {
      const current = REAL.subclasses.get(s.supersededBy!);
      expect(current?.classId, s.id).toBe(s.classId);
      expect(isCurrent(current!), s.id).toBe(true);
    }
    for (const s of REAL_SUBCLASSES) expect(es.get(s.id)?.supersededBy, s.id).toBe(s.supersededBy);
    expect(meta.counts.subclass).toBe(REAL_SUBCLASSES.length - OLDER.length);
  });

  it('a revised Unearthed Arcana subclass keeps the id of the characters that use it', () => {
    const subclassIds = new Set(REAL_SUBCLASSES.map((s) => s.id));
    for (const id of [
      'cleric/freedom-domain-ua',
      'druid/circle-of-spores-ua',
      'wizard/imaskarcanist-ua',
    ])
      expect(subclassIds.has(id), id).toBe(true);
  });

  it('the Fighter offers the Psi Warrior once', () => {
    const offered = ids(subclassesFor('fighter', REAL_SUBCLASSES));
    expect(offered).toContain('fighter/psi-warrior');
    expect(offered).not.toContain('fighter/psi-knight');
    expect(offered).not.toContain('fighter/psychic-warrior');
  });

  it('no class offers an older version, and every other subclass is still offered', () => {
    const offered = REAL_CLASSES.flatMap((c) => subclassesFor(c.id, REAL_SUBCLASSES));
    expect(offered.filter((s) => !isCurrent(s))).toEqual([]);
    expect(offered).toHaveLength(REAL_SUBCLASSES.length - OLDER.length);
  });

  it('subclasses with a common theme but another way to play are all offered', () => {
    const all = new Set(ids(REAL_CLASSES.flatMap((c) => subclassesFor(c.id, REAL_SUBCLASSES))));
    for (const id of [
      'fighter/purple-dragon-knight-ua',
      'fighter/brute',
      'sorcerer/favored-soul-ua',
      'warlock/the-undying',
      'paladin/oath-of-treachery-ua',
    ])
      expect(all.has(id), id).toBe(true);
  });

  it('a character with an older version still finds it in the picker, and only that one', () => {
    const offered = ids(subclassesFor('fighter', REAL_SUBCLASSES, ['fighter/psi-knight', null]));
    expect(offered).toContain('fighter/psi-knight');
    expect(offered).toContain('fighter/psi-warrior');
    expect(offered).not.toContain('fighter/psychic-warrior');
    // of its class only
    expect(ids(subclassesFor('rogue', REAL_SUBCLASSES, ['fighter/psi-knight']))).not.toContain(
      'fighter/psi-knight',
    );
  });

  it('its sheet has the same subclass, features and numbers as if nothing replaced it', () => {
    const before = {
      ...REAL,
      subclasses: new Map(
        REAL_SUBCLASSES.map(({ supersededBy: _, ...s }) => [s.id, s as Subclass]),
      ),
    };
    for (const s of OLDER)
      for (const level of [3, 10, 20]) {
        const character = hero(s.classId, level, s.id);
        const sheet = computeSheet(character, REAL);
        expect(sheet, `${s.id} ${level}`).toEqual(computeSheet(character, before));
        const shown = sheet.features.filter((f) => f.source.id === s.id).map((f) => f.name);
        for (const f of s.features.filter((x) => x.level <= level))
          expect(shown, `${s.id} ${level}`).toContain(f.name);
      }
  });

  it('gaining a level keeps it: the subclass is not asked for again', () => {
    const psi = REAL.subclasses.get('fighter/psi-knight')!;
    const before = { id: 'fighter', level: 6, subclassId: psi.id, hp: [] };
    const gains = levelGains(REAL.classes.get('fighter')!, 7, before, psi, [], false);
    expect(gains.needsSubclass).toBe(false);
  });

  it("Theurgy's domains: without the older ones, except the one already chosen", () => {
    const wizard = REAL.classes.get('wizard')!;
    const sub = REAL.subclasses.get('wizard/theurgy-ua')!;
    const key = featureChoiceKey(sub.id, 'Divine Inspiration');
    const view = (chosen?: string) => {
      const { choices } = hero('wizard', 14, sub.id, {
        traitChoices: chosen ? { [key]: chosen } : {},
      });
      const all = classFeatureViews([{ cls: wizard, sub, level: 14 }], choices, REAL.subclasses);
      return all.find((v) => v.key === key)!;
    };
    const names = (chosen?: string) => view(chosen).split!.options.map((o) => o.name);
    expect(names()).toContain('Peace Domain');
    expect(names()).not.toContain('Unity Domain');
    expect(names('Unity Domain')).toContain('Unity Domain');
    expect(view('Unity Domain').chosen).toBe('Unity Domain');
  });

  it('the assistant answers from the current versions only', () => {
    const docs = buildCorpus('en', { subclass: REAL_SUBCLASSES as Entry[] });
    expect(docs).toHaveLength(REAL_SUBCLASSES.length - OLDER.length);
  });
});

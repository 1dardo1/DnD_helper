import rulesRaw from '../../../../../data/rules.json';
import { weaponEntriesOf } from '../characters/weapons';
import { combatRows } from '../combat/combat-actions';
import { review } from '../creation/creation-rules';
import { Rule } from '../models/compendium';
import { playResources } from '../play/play-state';
import { attacksFor } from './attacks';
import { featureChoiceKey } from './class-picks';
import { computeSheet } from './engine';
import { REAL, REAL_SPELLS, hero } from './real-data.testing';
import { pickKey } from './trait-choices';

/**
 * Bard, College of the Moon (Heroes of Faerûn), from the real text of data/subclasses.json:
 * Moon's Inspiration (Inspired Eclipse, Lunar Vitality), Primal Lore (Druidic, a Druid cantrip, a
 * skill from six), Blessing of Moonlight (Moonbeam always prepared, once per Long Rest) and
 * Eventide's Splendor (Shadow of the New Moon, Vibrance of the Full Moon).
 */
const MOON = 'bard/college-of-the-moon';
const lore = featureChoiceKey(MOON, 'Primal Lore');
const CANTRIP = pickKey(lore, 'cantrip');
const SKILL = pickKey(lore, 'skill');
const picked = { traitPicks: { [CANTRIP]: ['shillelagh'], [SKILL]: ['nature'] } };
const moon = (level: number, over = {}) => hero('bard', level, MOON, over);

function rowsOf(level: number) {
  const ch = moon(level, picked);
  const sheet = computeSheet(ch, REAL);
  return combatRows({
    sheet,
    character: ch,
    data: REAL,
    attacks: attacksFor(sheet, weaponEntriesOf(ch.inventory, REAL.items)),
    spells: new Map(REAL_SPELLS.map((s) => [s.id, s])),
    rules: (rulesRaw as unknown as Rule[]).filter((r) => r.category === 'actions'),
    resources: playResources(sheet),
  });
}

describe('College of the Moon', () => {
  it('Primal Lore: Druidic, and a Druid cantrip and one of six skills to pick (warns until then)', () => {
    const s = computeSheet(moon(3), REAL);
    expect(s.languages).toContain('Druidic');
    const picks = s.featureChoices!.find((c) => c.feature === 'Primal Lore')!.picks;
    expect(picks.map((p) => p.key).sort()).toEqual([CANTRIP, SKILL].sort());
    expect(picks.find((p) => p.key === SKILL)!.pick.from).toEqual([
      'animal-handling',
      'insight',
      'medicine',
      'nature',
      'perception',
      'survival',
    ]);
    expect(picks.find((p) => p.key === CANTRIP)!.pick.lists).toEqual(['druid']);
    expect(s.warnings).toContainEqual({
      key: 'sheet.warn.traitPickMissing',
      params: { trait: 'Primal Lore', from: 'class' },
    });
  });

  it('Primal Lore picked: the skill is proficient, the cantrip is a Bard spell on top of the known ones', () => {
    const before = computeSheet(moon(3), REAL);
    const s = computeSheet(moon(3, picked), REAL);
    expect(s.skills.find((k) => k.id === 'nature')!.proficiency).toBe('full');
    const cantrip = s.featSpells.find((f) => f.id === 'shillelagh')!;
    expect(cantrip).toMatchObject({ cantrip: true, classId: 'bard', ability: 'CHA' });
    expect(s.spellcasting.classes[0].cantrips).toBe(before.spellcasting.classes[0].cantrips);
    expect(s.warnings.some((w) => w.params?.['trait'] === 'Primal Lore')).toBe(false);
  });

  it('the creation wizard asks for Primal Lore in its Choices step, not in Species', () => {
    const ch = moon(3);
    const notes = review(ch, {
      classes: [REAL.classes.get('bard')!],
      sheet: computeSheet(ch, REAL),
      feats: new Map(),
      spells: new Map(),
    });
    const trait = (n: { params?: Record<string, unknown> }) =>
      n.params?.['trait'] === 'Primal Lore';
    expect(notes.choices.some(trait)).toBe(true);
    expect(notes.species.some(trait)).toBe(false);
  });

  it('Blessing of Moonlight: Moonbeam always prepared from level 6, its glow once per Long Rest', () => {
    expect(computeSheet(moon(5, picked), REAL).featSpells.some((f) => f.id === 'moonbeam')).toBe(
      false,
    );
    const s = computeSheet(moon(6, picked), REAL);
    expect(s.featSpells.find((f) => f.id === 'moonbeam')).toMatchObject({
      always: true,
      classId: 'bard',
    });
    expect(s.featUses).toContainEqual(
      expect.objectContaining({ label: 'Blessing of Moonlight', max: 1, rest: 'long' }),
    );
  });

  it('combat tab: Inspired Eclipse with the Bonus Action, Lunar Vitality spends a Bardic Inspiration die', () => {
    const rows = rowsOf(6);
    const row = (id: string) => rows.find((r) => r.id === id);
    const base = `feature:subclass:${MOON}`;
    expect(row(`${base}:moons-inspiration@bonus`)?.cost).toBeNull();
    expect(row(`${base}:moons-inspiration@free`)?.cost).toMatchObject({
      k: 'resource',
      name: 'Bardic Inspiration',
    });
    expect(row(`${base}:blessing-of-moonlight@free`)?.cost).toMatchObject({
      k: 'resource',
      name: 'Blessing of Moonlight',
      max: 1,
    });
    expect(rows.find((r) => r.id === 'spell:moonbeam')?.cost).toMatchObject({
      k: 'slot',
      level: 2,
    });
    expect(rows.some((r) => r.id.includes('eventides-splendor'))).toBe(false);
  });

  it("Eventide's Splendor (14): the inspired creature's teleport is not the Bard's Reaction, Vibrance costs nothing", () => {
    const rows = rowsOf(14);
    const mine = rows.filter((r) => r.id.includes('eventides-splendor'));
    expect(mine.map((r) => r.id).sort()).toEqual([
      `feature:subclass:${MOON}:eventides-splendor@bonus`,
      `feature:subclass:${MOON}:eventides-splendor@free`,
    ]);
    expect(mine.every((r) => r.cost === null)).toBe(true);
    const lunar = rows.find((r) => r.id === `feature:subclass:${MOON}:moons-inspiration@free`)!;
    expect(lunar.line).toContainEqual(
      expect.objectContaining({ key: 'combat.stat.lunarVitality', params: { die: 'd10' } }),
    );
  });
});

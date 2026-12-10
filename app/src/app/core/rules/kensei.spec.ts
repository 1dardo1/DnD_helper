import { describe, expect, it } from 'vitest';

import { attacksFor, WeaponEntry } from './attacks';
import { eligibleWeapons, featureChoiceKey, weaponTypePicks } from './class-picks';
import { REAL, REAL_SUBCLASSES, sheetOf } from './real-data.testing';
import { pickKey } from './trait-choices';

const KENSEI = 'monk/way-of-the-kensei';
const FEATURE = 'Path of the Kensei';
const KEY = featureChoiceKey(KENSEI, FEATURE);
const text = REAL_SUBCLASSES.find((s) => s.id === KENSEI)!.features.find(
  (f) => f.name === FEATURE,
)!.description!;

const items = [...REAL.items.values()];
const entry = (name: string): WeaponEntry => ({
  id: name,
  equipped: true,
  item: items.find((i) => i.name === name && i.weapon)!,
});

const missing = (s: ReturnType<typeof sheetOf>) =>
  s.warnings.filter((w) => w.key === 'sheet.warn.traitPickMissing').map((w) => w.params?.['trait']);

describe('Way of the Kensei: Kensei Weapons', () => {
  it('the real text asks for a melee and a ranged weapon, more at 6, 11 and 17', () => {
    expect(text).toContain('one melee weapon and one ranged weapon');
    expect(weaponTypePicks(text, 3).map((p) => [p.kind, p.count])).toEqual([
      ['weapon-melee', 1],
      ['weapon-ranged', 1],
    ]);
    expect(weaponTypePicks(text, 6).map((p) => [p.kind, p.count])).toContainEqual([
      'weapon-any',
      1,
    ]);
    expect(weaponTypePicks(text, 11).at(-1)?.count).toBe(2);
    expect(weaponTypePicks(text, 17).at(-1)?.count).toBe(3);
  });

  it('only simple or martial weapons without Heavy or Special, plus the longbow', () => {
    const [melee, ranged] = weaponTypePicks(text, 3);
    const m = eligibleWeapons(melee, items);
    const r = eligibleWeapons(ranged, items);
    expect(m).toContain('weapon:Longsword');
    expect(m).toContain('weapon:Quarterstaff');
    expect(m).not.toContain('weapon:Greatsword'); // Heavy
    expect(m).not.toContain('weapon:Longbow');
    expect(r).toContain('weapon:Longbow'); // Heavy, but named in the text
    expect(r).toContain('weapon:Shortbow');
    expect(r).not.toContain('weapon:Heavy Crossbow');
    expect(r).not.toContain('weapon:Longsword');
  });

  it('shows the picks on the sheet, one more at level 6', () => {
    const at = (level: number) =>
      sheetOf('monk', level, KENSEI).featureChoices?.find((c) => c.key === KEY)?.picks ?? [];
    expect(at(3).map((p) => p.pick.kind)).toEqual(['weapon-melee', 'weapon-ranged']);
    expect(at(6).map((p) => p.pick.kind)).toEqual(['weapon-melee', 'weapon-ranged', 'weapon-any']);
  });

  const picked = {
    traitPicks: {
      [pickKey(KEY, 'weapon-melee')]: ['weapon:Longsword'],
      [pickKey(KEY, 'weapon-ranged')]: ['weapon:Longbow'],
    },
  };

  it('chosen weapons give proficiency and count as monk weapons', () => {
    const s = sheetOf('monk', 3, KENSEI, picked);
    expect(s.combat?.monkWeapons).toEqual(['Longsword', 'Longbow']);
    expect(s.proficiencies.weapons.join(' ')).toMatch(/Longsword/);
    expect(missing(s)).not.toContain(FEATURE);
  });

  it('warns while the weapons are not chosen and has no monk weapons', () => {
    const s = sheetOf('monk', 3, KENSEI);
    expect(s.combat?.monkWeapons).toBeUndefined();
    expect(missing(s)).toContain(FEATURE);
  });

  it('a kensei longsword uses Dexterity; an unchosen one does not', () => {
    const s = sheetOf('monk', 3, KENSEI, { ...picked, scores: { STR: 8, DEX: 18 } });
    const [sword] = attacksFor(s, [entry('Longsword')]);
    expect(s.combat?.martialArts).toBe('1d6');
    expect(sword.ability).toBe('DEX');
    expect(sword.damage).toBe('1d8+4'); // d8 is higher than the 1d6 die
    expect(sword.proficient).toBe(true);
    const plain = sheetOf('monk', 3, KENSEI, { scores: { STR: 8, DEX: 18 } });
    expect(attacksFor(plain, [entry('Longsword')])[0].ability).toBe('STR');
  });

  it('a kensei weapon with a lower die gets the Martial Arts die; a ranged one keeps Dexterity', () => {
    const s = sheetOf('monk', 5, KENSEI, {
      traitPicks: {
        [pickKey(KEY, 'weapon-melee')]: ['weapon:Handaxe'],
        [pickKey(KEY, 'weapon-ranged')]: ['weapon:Longbow'],
      },
      scores: { STR: 8, DEX: 16 },
    });
    const [bow] = attacksFor(s, [entry('Longbow')]);
    expect(bow.ability).toBe('DEX');
    expect(bow.damage).toBe('1d8+3');
    expect(s.combat?.martialArts).toBe('1d8');
    const [axe] = attacksFor(s, [entry('Handaxe')]);
    expect(axe.damage).toBe('1d8+3'); // Martial Arts die (d8) beats the handaxe's d6
  });
});

import { Item, Spell } from '../models/compendium';
import { attacksFor } from './attacks';
import { cantripAttacks, cantripSteps, knownCantrips } from './cantrip-attacks';
import { computeSheet } from './engine';
import { REAL, REAL_SPELLS, hero } from './real-data.testing';

const SPELLS = new Map<string, Spell>(REAL_SPELLS.map((s) => [s.id, s]));
const item = (id: string) => REAL.items.get(id) as Item;

/** A level 5 Warlock (STR 16, DEX 14, CHA 18: PB +3, spell attack +7, DC 15). */
function setup(cantrips: string[], weapons: string[]) {
  const ch = hero('warlock', 5, null, {
    scores: { CHA: 18 },
    spells: cantrips,
    spellsByClass: { warlock: cantrips },
  });
  const sheet = computeSheet(ch, REAL);
  const attacks = attacksFor(
    sheet,
    weapons.map((id, i) => ({ id: `e${i}`, equipped: i === 0, item: item(id) })),
  );
  return { sheet, attacks, known: knownCantrips(sheet, ch, REAL, SPELLS) };
}

describe('cantrip attacks', () => {
  it('reads the upgrade steps of a cantrip ("5 (2d10)", "5th level (2d10)", "2d8 or 2d12")', () => {
    expect(cantripSteps(SPELLS.get('fire-bolt')!.higherLevels)).toEqual([
      { level: 5, dice: ['2d10'] },
      { level: 11, dice: ['3d10'] },
      { level: 17, dice: ['4d10'] },
    ]);
    expect(cantripSteps(SPELLS.get('toll-the-dead')!.higherLevels)[0]).toEqual({
      level: 5,
      dice: ['2d8', '2d12'],
    });
    expect(cantripSteps(SPELLS.get('primal-savagery')!.higherLevels)[0]).toEqual({
      level: 5,
      dice: ['2d10'],
    });
  });

  it('spell attacks and saves: bonus or DC, damage by level, beams, the other die', () => {
    const { sheet, attacks, known } = setup(['eldritch-blast', 'toll-the-dead', 'light'], []);
    const rows = cantripAttacks(sheet, known, attacks);
    // Light deals no damage: not a line
    expect(rows.map((r) => r.id)).toEqual(['eldritch-blast', 'toll-the-dead']);
    const [eb, toll] = rows;
    expect(eb).toMatchObject({ kind: 'attack', bonus: 7, damage: '1d10', damageType: 'force' });
    expect(eb.notes).toContainEqual({ id: 'beams', params: { n: 2 } });
    expect(toll).toMatchObject({
      kind: 'save',
      bonus: null,
      save: { ability: 'WIS', dc: 15 },
      damage: '2d8',
      altDamage: '2d12',
      damageType: 'necrotic',
    });
  });

  it('True Strike: the chosen weapon with the spellcasting ability, extra Radiant at level 5', () => {
    // a Warlock is proficient with Simple weapons only: no Longsword
    const { sheet, attacks, known } = setup(
      ['true-strike'],
      ['quarterstaff', 'longsword', 'dagger'],
    );
    const [ts] = cantripAttacks(sheet, known, attacks);
    // every weapon is listed; the one without proficiency can't be picked
    expect(ts.weapons.map((w) => [w.name, w.blocked])).toEqual([
      ['Quarterstaff', null],
      ['Longsword', 'notProficient'],
      ['Dagger', null],
    ]);
    // picking it anyway keeps a usable weapon
    expect(cantripAttacks(sheet, known, attacks, { 'true-strike': 'e1' })[0].weaponId).toBe('e0');
    expect(ts).toMatchObject({
      kind: 'weapon',
      weaponId: 'e0',
      ability: 'CHA',
      bonus: 7,
      damage: '1d6+4',
      versatile: '1d8+4',
      damageType: 'bludgeoning',
      extra: { dice: '1d6', type: 'radiant' },
    });
    expect(ts.notes).toContainEqual({ id: 'orType', params: { type: 'radiant' } });
    // the dagger picked instead
    const [withDagger] = cantripAttacks(sheet, known, attacks, { 'true-strike': 'e2' });
    expect(withDagger).toMatchObject({ weaponId: 'e2', bonus: 7, damage: '1d4+4' });
  });

  it('Booming Blade / Green-Flame Blade: the weapon attack plus the spell damage by level', () => {
    const { sheet, attacks, known } = setup(
      ['booming-blade', 'green-flame-blade'],
      ['longsword', 'longbow'],
    );
    const [bb, gfb] = cantripAttacks(sheet, known, attacks);
    // only melee weapons; a weapon without proficiency still works (no PB)
    expect(bb.weapons.map((w) => [w.name, w.blocked])).toEqual([
      ['Longsword', null],
      ['Longbow', 'notMelee'],
    ]);
    expect(bb).toMatchObject({
      bonus: 3,
      ability: 'STR',
      damage: '1d8+3',
      damageType: 'slashing',
      extra: { dice: '1d8', type: 'thunder' },
    });
    expect(bb.notes).toContainEqual({
      id: 'moveRider',
      params: { ft: '5', dmg: '2d8', type: 'thunder' },
    });
    expect(gfb).toMatchObject({ damage: '1d8+3', extra: { dice: '1d8', type: 'fire' } });
    expect(gfb.notes).toContainEqual({ id: 'leapRider', params: { dmg: '1d8+4', type: 'fire' } });
  });

  it('Green-Flame Blade below level 5: no extra damage, the leap deals the modifier', () => {
    const ch = hero('warlock', 1, null, {
      scores: { CHA: 18 },
      spells: ['green-flame-blade'],
      spellsByClass: { warlock: ['green-flame-blade'] },
    });
    const sheet = computeSheet(ch, REAL);
    const attacks = attacksFor(sheet, [{ id: 'e0', equipped: true, item: item('dagger') }]);
    const [gfb] = cantripAttacks(sheet, knownCantrips(sheet, ch, REAL, SPELLS), attacks);
    expect(gfb.extra).toBeNull();
    expect(gfb.notes).toContainEqual({ id: 'leapRider', params: { dmg: '4', type: 'fire' } });
  });

  it('a single usable weapon is still listed (the selector always shows)', () => {
    const { sheet, attacks, known } = setup(['true-strike'], ['dagger']);
    expect(cantripAttacks(sheet, known, attacks)[0].weapons).toHaveLength(1);
  });

  it('a weapon cantrip with no weapon to use says so', () => {
    const { sheet, attacks, known } = setup(['booming-blade'], ['longbow']);
    const [bb] = cantripAttacks(sheet, known, attacks);
    expect(bb.weaponId).toBeNull();
    expect(bb.weapons).toEqual([
      { entryId: 'e0', name: 'Longbow', equipped: true, blocked: 'notMelee' },
    ]);
    expect(bb.notes).toContainEqual({ id: 'noMeleeWeapon' });
  });
});

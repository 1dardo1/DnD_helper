import rawClasses from '../../../../../data/classes.json';
import rawItems from '../../../../../data/items.json';
import { addItem, wearArmor } from '../characters/inventory';
import { Character, newCharacter } from '../models/character';
import { DndClass, Item } from '../models/compendium';
import { computeSheet, RulesData } from '../rules/engine';
import { armorProficient, equipOptions, holdWeapon, wearShieldEntry } from './equip-slots';

const items = new Map((rawItems as unknown as Item[]).map((i) => [i.id, i]));
const classes = new Map((rawClasses as unknown as DndClass[]).map((c) => [c.id, c]));
const rules = (): RulesData => ({
  classes,
  subclasses: new Map(),
  species: new Map(),
  backgrounds: new Map(),
  feats: new Map(),
  items,
});

/** A level 1 character of a class, carrying these items (magic ones with their base). */
function carrying(cls: string, ...list: (string | [string, string])[]): Character {
  let c: Character = {
    ...newCharacter('A', 'x'),
    classes: [{ id: cls, level: 1, subclassId: null, hp: [null] }],
  };
  for (const x of list) {
    const [id, baseId] = typeof x === 'string' ? [x, undefined] : x;
    c = addItem(c, items.get(id)!, '', baseId ? { baseId } : {});
  }
  return c;
}
const profsOf = (c: Character) => computeSheet(c, rules()).proficiencies;

describe('equip screen options (real classes and items)', () => {
  it('reads armor training as the sheet writes it', () => {
    const fighter = profsOf(carrying('fighter')).armor;
    for (const k of ['light', 'medium', 'heavy', 'shield'])
      expect(armorProficient(fighter, k)).toBe(true);
    const rogue = profsOf(carrying('rogue')).armor;
    expect(armorProficient(rogue, 'light')).toBe(true);
    expect(armorProficient(rogue, 'heavy')).toBe(false);
    expect(armorProficient(rogue, 'shield')).toBe(false);
  });

  it('splits what is carried into armor, shields and weapons, marking what is not proficient', () => {
    const c = carrying(
      'wizard',
      'leather-armor',
      'shield',
      'dagger',
      'longsword',
      'arrows',
      'bag-of-holding',
    );
    const o = equipOptions(c, items, profsOf(c));
    expect(o.armor.map((a) => [a.id, a.proficient])).toEqual([['leather-armor', false]]);
    expect(o.shields.map((s) => [s.id, s.proficient])).toEqual([['shield', false]]);
    // arrows are a weapon in the data, but nothing to hold
    expect(o.weapons.map((w) => [w.id, w.proficient])).toEqual([
      ['dagger', true],
      ['longsword', false],
    ]);
  });

  it('uses the base of a magic weapon or armor, unknown until it is chosen', () => {
    const c = carrying(
      'rogue',
      ['weapon-1-2-or-3', 'rapier'],
      ['armor-1-2-or-3', 'plate-armor'],
      'flame-tongue',
    );
    const o = equipOptions(c, items, profsOf(c));
    expect(o.weapons.find((w) => w.id === 'weapon-1-2-or-3')).toMatchObject({
      base: { id: 'rapier' },
      proficient: true,
    });
    expect(o.weapons.find((w) => w.id === 'flame-tongue')).toMatchObject({
      base: null,
      proficient: null,
    });
    expect(o.armor[0]).toMatchObject({ base: { id: 'plate-armor' }, proficient: false });
  });

  it('wears one shield or none, and takes weapons in hand one by one', () => {
    let c = carrying('fighter', 'shield', ['shield-1-2-or-3', 'shield'], 'dagger', 'longsword');
    c = wearShieldEntry(c, 'shield-1-2-or-3', items);
    expect(c.equipped.shield).toBe(true);
    expect(equipOptions(c, items, null).shields.map((s) => [s.id, s.equipped])).toEqual([
      ['shield', false],
      ['shield-1-2-or-3', true],
    ]);
    c = wearShieldEntry(c, null, items);
    expect(c.equipped.shield).toBe(false);
    expect(equipOptions(c, items, null).shields.every((s) => !s.equipped)).toBe(true);

    c = holdWeapon(c, 'dagger', true, items);
    c = holdWeapon(c, 'longsword', true, items);
    c = holdWeapon(c, 'dagger', false, items);
    expect(equipOptions(c, items, null).weapons.map((w) => [w.id, w.equipped])).toEqual([
      ['dagger', false],
      ['longsword', true],
    ]);
    // the armor is still worn as before
    c = wearArmor(carrying('fighter', 'chain-mail'), 'chain-mail', items);
    expect(equipOptions(c, items, null).armor[0].equipped).toBe(true);
  });
});

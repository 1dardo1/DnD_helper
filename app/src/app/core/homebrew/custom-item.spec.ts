import { describe, expect, it } from 'vitest';

import { enhancementOf, gearKind, gearOf } from '../characters/magic-base';
import {
  addItem,
  missingOwnItems,
  removeEntry,
  setAttuned,
  toggleEquip,
} from '../characters/inventory';
import { weaponEntriesOf } from '../characters/weapons';
import { term } from '../i18n/glossary';
import { Character, normalizeCharacter } from '../models/character';
import { Item } from '../models/compendium';
import { attacksFor } from '../rules/attacks';
import { computeSheet } from '../rules/engine';
import { REAL, hero } from '../rules/real-data.testing';
import {
  applyStartingEquipment,
  itemIndex,
  shopCatalog,
  shopPriceCp,
} from '../rules/starting-equipment';
import { spellBinding } from '../spell-items/spell-items';
import {
  ARMOR_KINDS,
  CustomItem,
  GEAR_CATEGORIES,
  ItemDraft,
  MAGIC_TYPES,
  MASTERIES,
  PROPERTIES,
  RARITIES,
  baseChoices,
  buildItem,
  draftFrom,
  draftOfItem,
  effectLines,
  emptyItemDraft,
  flatTable,
  newSpellHolder,
  newUpgrade,
  normalizeCustomItem,
  validateItem,
} from './custom-item';
import { normaliseName } from './custom-background';

const ITEMS = [...REAL.items.values()];
const ctx = { device: 'test', now: new Date('2026-12-01T10:00:00.000Z') };
const NONE: ReadonlySet<string> = new Set();

const item = (id: string) => {
  const i = REAL.items.get(id);
  if (!i) throw new Error(`no item ${id}`);
  return i;
};
const make = (patch: Partial<ItemDraft>): CustomItem => {
  const d = { ...emptyItemDraft(), ...patch };
  expect(validateItem(d, NONE)).toEqual([]);
  // as the app keeps it: through a file and back
  return normalizeCustomItem(JSON.parse(JSON.stringify(buildItem(d, ctx))))!;
};
const withItems = (...own: Item[]) => ({
  ...REAL,
  items: new Map([...REAL.items, ...own.map((i) => [i.id, i] as const)]),
});
/** The character with the items added and, when they can be, equipped. */
const carrying = (ch: Character, own: Item[], data = withItems(...own)) =>
  own.reduce((c, i) => {
    const added = addItem(c, i, '');
    return toggleEquip(added, added.inventory.at(-1)!.id, data.items);
  }, ch);
const attacksOf = (ch: Character, data = REAL) =>
  attacksFor(computeSheet(ch, data), weaponEntriesOf(ch.inventory, data.items));

const sword = (): ItemDraft => {
  const d = emptyItemDraft();
  return {
    ...d,
    name: 'Hoja del alba',
    kind: 'weapon',
    weapon: {
      ...d.weapon,
      kind: 'martial',
      dice: 2,
      die: 6,
      type: 'radiant',
      properties: ['Finesse', 'Versatile'],
      versatile: '2d8',
      mastery: 'Vex',
    },
    magical: true,
    rarity: 'rare',
    attunement: true,
    bonus: 2,
  };
};

describe('own items from nothing', () => {
  it('a simple thing only needs a name', () => {
    expect(validateItem(emptyItemDraft(), NONE)).toEqual([{ field: 'name', key: 'nameEmpty' }]);
    const i = make({ name: 'Diario de Elara' });
    expect(i).toMatchObject({ type: 'item', category: 'gear', cost: null, custom: true });
    expect(i.id).toMatch(/^custom-diario-de-elara-/);
    expect(i.weapon ?? i.armor ?? i.magic ?? i.effects).toBeUndefined();
    const ch = addItem(hero('fighter', 1), i, '');
    expect(ch.inventory.at(-1)).toMatchObject({ itemId: i.id, name: 'Diario de Elara' });
    expect(computeSheet(ch, withItems(i)).warnings).toEqual(
      computeSheet(hero('fighter', 1), REAL).warnings,
    );
    expect(effectLines(i)).toEqual([{ key: 'nothing' }]);
  });

  it('a weapon attacks with its damage, its bonus and its own name', () => {
    const w = make(sword());
    const data = withItems(w);
    const ch = carrying(hero('fighter', 1), [w], data);
    const row = attacksOf(ch, data).find((a) => a.name === 'Hoja del alba')!;
    // Strength +3, proficiency +2, magic +2
    expect(row).toMatchObject({
      bonus: 7,
      damage: '2d6+5',
      versatile: '2d8+5',
      damageType: 'radiant',
      proficient: true,
      equipped: true,
      base: null,
    });
    expect(row.properties).toContain('Finesse');
  });

  it('a weapon that counts as a longsword uses its proficiency and mastery', () => {
    const d = sword();
    d.weapon.countsAs = 'longsword';
    d.weapon.kind = 'martial';
    const w = make(d);
    const data = withItems(w);
    const fighter = carrying(
      hero('fighter', 1, null, { weaponMasteries: ['longsword'] }),
      [w],
      data,
    );
    const row = attacksOf(fighter, data).find((a) => a.name === 'Hoja del alba')!;
    expect(row).toMatchObject({ base: 'Longsword', mastery: 'Vex', bonus: 7 });
    // a wizard isn't proficient with it
    const wizard = carrying(hero('wizard', 1), [w], data);
    expect(attacksOf(wizard, data).find((a) => a.name === 'Hoja del alba')).toMatchObject({
      proficient: false,
      bonus: 5,
    });
  });

  it('an armor and a shield change the Armor Class', () => {
    const base = emptyItemDraft();
    const armor = make({
      name: 'Coraza de escamas',
      kind: 'armor',
      armor: { ...base.armor, kind: 'medium', baseAC: 15, dexCap: 1 },
      magical: true,
      bonus: 1,
    });
    const shield = make({ name: 'Rodela', kind: 'shield', shieldAC: 3 });
    const data = withItems(armor, shield);
    const ch = carrying(hero('fighter', 1), [armor, shield], data);
    // 15 + 1 (magic) + 1 (Dexterity +2, at most 1) + 3 (shield)
    expect(computeSheet(ch, data).armorClass.value).toBe(20);
    const off = toggleEquip(ch, ch.inventory.find((e) => e.itemId === armor.id)!.id, data.items);
    expect(computeSheet(off, data).armorClass.value).toBe(15);
  });

  it('an upgrade adds its bonus to the weapon it is on', () => {
    const oil = make({ name: 'Aceite rúnico', kind: 'magic', upgrade: newUpgrade() });
    const data = withItems(oil);
    let ch = carrying(hero('fighter', 1), [item('longsword')], data);
    const before = attacksOf(ch, data).find((a) => a.name === 'Longsword')!;
    ch = addItem(ch, oil, '', { onEntryId: ch.inventory[0].id });
    const row = attacksOf(ch, data).find((a) => a.name === 'Longsword')!;
    expect(row.bonus).toBe(before.bonus + 1);
    expect(row.upgrades).toEqual([expect.objectContaining({ name: 'Aceite rúnico', plus: 1 })]);
  });

  it('an item that holds a spell gives its save DC and attack', () => {
    const spell = { ...newSpellHolder(), minLevel: 1, maxLevel: 3 };
    const ring = make({
      name: 'Anillo de los susurros',
      kind: 'magic',
      magicType: 'ring',
      spell: { ...spell, table: flatTable(spell, 15, 7) },
    });
    expect(spellBinding(ring)).toMatchObject({ kind: 'bound', minLevel: 1, maxLevel: 3 });
    expect(spellBinding(ring)!.table[2]).toMatchObject({ level: 3, dc: 15, attack: 7 });
  });
});

describe('validation', () => {
  const keys = (d: ItemDraft, taken = NONE) => validateItem(d, taken).map((e) => e.key);

  it('asks for what the kind needs and rejects impossible values', () => {
    const weapon = { ...emptyItemDraft(), name: 'X', kind: 'weapon' as const };
    expect(keys(weapon)).toEqual(['damage', 'damageType']);
    const w = sword();
    w.weapon.properties = ['Versatile', 'Two-Handed', 'Light', 'Heavy', 'Thrown'];
    w.weapon.versatile = 'mucho';
    expect(keys(w)).toEqual(['versatile', 'versatileTwoHanded', 'lightHeavy', 'range']);
    w.weapon.properties = ['Thrown'];
    Object.assign(w.weapon, { normal: 60, long: 20 });
    expect(keys(w)).toEqual(['range']);
    w.weapon.long = 60;
    expect(keys(w)).toEqual([]);
    const armor = { ...emptyItemDraft(), name: 'X', kind: 'armor' as const };
    expect(keys(armor)).toEqual(['ac']);
    expect(keys({ ...armor, kind: 'shield', shieldAC: 0 })).toEqual(['shieldAC']);
    const gear = { ...emptyItemDraft(), name: 'X', weight: -1, cost: { amount: -5, unit: 'gp' } };
    expect(keys(gear)).toEqual(['cost', 'weight']);
  });

  it('does not take the name of another item', () => {
    const taken = new Set([normaliseName('Longsword')]);
    expect(keys({ ...emptyItemDraft(), name: ' longsword ' }, taken)).toEqual(['nameTaken']);
  });

  it('offers every value of the real items', () => {
    const magic = ITEMS.filter((i) => i.magic);
    const missing = {
      rarity: magic.filter((i) => i.magic!.rarity && !RARITIES.some((r) => r === i.magic!.rarity)),
      type: magic.filter(
        (i) => ![...MAGIC_TYPES, 'weapon', 'armor', 'shield'].some((t) => t === i.magic!.type),
      ),
      mastery: ITEMS.filter(
        (i) => i.weapon?.mastery && !MASTERIES.some((m) => m === i.weapon!.mastery),
      ),
      armor: ITEMS.filter(
        (i) => i.armor && ![...ARMOR_KINDS, 'shield'].some((k) => k === i.armor!.kind),
      ),
      category: ITEMS.filter(
        (i) =>
          !i.magic &&
          !i.weapon &&
          !i.armor &&
          ![...GEAR_CATEGORIES, 'other'].some((c) => c === i.category),
      ),
    };
    for (const [what, list] of Object.entries(missing))
      expect(
        list.map((i) => i.id),
        what,
      ).toEqual([]);
  });

  it('has a Spanish name for every value it offers', () => {
    const same = (domain: Parameters<typeof term>[1], values: readonly string[]) =>
      values.filter((v) => term('es', domain, v) === v);
    expect(same('property', PROPERTIES)).toEqual([]);
    expect(same('mastery', MASTERIES)).toEqual([]);
    expect(same('rarity', RARITIES)).toEqual([]);
    expect(same('magicType', MAGIC_TYPES)).toEqual([]);
    expect(same('itemCategory', GEAR_CATEGORIES)).toEqual([]);
  });
});

describe('own items from another one', () => {
  it('a changed copy of a magic weapon: +1 becomes +3 with more damage, the original as it was', () => {
    const original = item('weapon-1-2-or-3');
    const before = structuredClone(original);
    expect(baseChoices(original, ITEMS).map((b) => b.id)).toContain('longsword');
    const d = draftFrom(
      original,
      REAL.items,
      { name: 'Colmillo', description: 'Muerde.' },
      {
        baseId: 'longsword',
        bonus: 1,
      },
    );
    expect(d).toMatchObject({ kind: 'weapon', bonus: 1, rarity: 'uncommon', magical: true });
    expect(d.weapon).toMatchObject({ die: 8, type: 'slashing', countsAs: 'longsword' });
    const w = make({ ...d, bonus: 3, weapon: { ...d.weapon, die: 10, type: 'cold' } });
    expect(w.basedOn).toEqual({ id: original.id, name: original.name });
    const data = withItems(w);
    const row = attacksOf(carrying(hero('fighter', 1), [w], data), data).find(
      (a) => a.name === 'Colmillo',
    )!;
    expect(row).toMatchObject({ bonus: 8, damage: '1d10+6', damageType: 'cold' });
    expect(original).toEqual(before);
    expect(REAL.items.get(original.id)).toBe(original);
  });

  it('keeps the effects the sheet knew from the id or the text of the original', () => {
    for (const i of ITEMS) {
      const copy = normalizeCustomItem(
        buildItem({ ...draftFrom(i, REAL.items), name: `Copia de ${i.name}` }, ctx),
      )!;
      expect(enhancementOf(copy), i.id).toEqual(enhancementOf(i));
      expect(spellBinding(copy), i.id).toEqual(spellBinding(i));
      expect(copy.magic?.attunement, i.id).toBe(i.magic?.attunement);
      if (i.magic?.rarity && gearKind(i) === null) expect(copy.magic?.rarity).toBe(i.magic.rarity);
    }
  });

  it('attacks and Armor Class of an unchanged copy are those of the original', () => {
    const fighter = hero('fighter', 5, null, { weaponMasteries: ['longsword', 'longbow'] });
    let weapons = 0;
    let armors = 0;
    for (const i of ITEMS) {
      const bases = baseChoices(i, ITEMS);
      // one kind is enough for each of the items that can be any weapon
      for (const baseId of bases.length ? [bases[0].id, bases.at(-1)!.id] : [undefined]) {
        const gear = gearOf({ baseId }, i, REAL.items);
        if (!gear?.base || gear.kind === 'ammunition') continue;
        const draft = draftFrom(i, REAL.items, { name: 'Copia', description: '' }, { baseId });
        const copy = normalizeCustomItem(buildItem(draft, ctx))!;
        const data = withItems(copy);
        const with1 = addItem(fighter, i, '', baseId ? { baseId } : {});
        const with2 = addItem(fighter, copy, '');
        const at = (c: Character) => toggleEquip(c, c.inventory[0].id, data.items);
        if (gear.kind === 'weapon') {
          const strip = (c: Character) =>
            attacksOf(at(c), data)
              .filter((a) => a.entryId)
              .map(({ name: _n, base: _b, entryId: _e, ...rest }) => ({
                ...rest,
                // 2014 ones: "light", and "range (30/120)", which the range already says
                properties: rest.properties
                  .map((p) => p.toLowerCase())
                  .filter((p) => p !== 'range')
                  .sort(),
              }));
          expect(strip(with2), `${i.id} ${baseId}`).toEqual(strip(with1));
          weapons++;
        } else {
          const ac = (c: Character) => computeSheet(at(c), data).armorClass.value;
          expect(ac(with2), `${i.id} ${baseId}`).toBe(ac(with1));
          armors++;
        }
      }
    }
    expect(weapons).toBeGreaterThan(100);
    expect(armors).toBeGreaterThan(50);
  });

  it('a copy of an own item is another item', () => {
    const w = make(sword());
    const copy = buildItem({ ...draftFrom(w, REAL.items), name: 'Otra' }, ctx);
    expect(copy.id).not.toBe(w.id);
    expect(copy).toMatchObject({ weapon: w.weapon, effects: w.effects, dmApproved: false });
    expect(copy.basedOn).toEqual({ id: w.id, name: w.name });
  });

  it('editing keeps the id, the date and the approval', () => {
    const w = { ...make(sword()), dmApproved: true };
    const d = draftOfItem(w);
    const edited = buildItem({ ...d, bonus: 0 }, { device: 'b' }, w);
    expect(edited).toMatchObject({ id: w.id, createdAt: w.createdAt, dmApproved: true });
    expect(edited.effects).toBeUndefined();
    expect(edited.weapon).toEqual(w.weapon);
  });
});

describe('own items and the official ones', () => {
  const w = make({ ...sword(), magical: false, bonus: 0, cost: { amount: 30, unit: 'gp' } });
  const shield = make({ name: 'Rodela', kind: 'shield', shieldAC: 3 });

  it('do not change what the official ones offer', () => {
    const items = withItems(w, shield).items;
    const official = item('shield-1-2-or-3');
    expect(gearOf({ bonus: 1 }, official, items)).toEqual(
      gearOf({ bonus: 1 }, official, REAL.items),
    );
    const sameName = { ...w, name: 'Longsword' };
    expect(itemIndex(withItems(sameName).items.values()).get('longsword')!.id).toBe('longsword');
  });

  it('are sold in the shop when they have a price, or a rarity that has one', () => {
    const shop = shopCatalog(withItems(w, shield).items.values()).map((i) => i.id);
    expect(shop).toContain(w.id);
    expect(shop).not.toContain(shield.id);
    expect(shopPriceCp(w)).toBe(3000);
    expect(shopPriceCp(make(sword()))).toBe(400000);
    // "Potion of Healing (mine)" does not hide the official one
    const mine = make({ name: 'Longsword (mía)', cost: { amount: 1, unit: 'gp' } });
    expect(shopCatalog(withItems(mine).items.values()).length).toBe(
      shopCatalog(REAL.items.values()).length + 1,
    );
  });
});

describe('a character with an own item that is not here', () => {
  const armor = make({
    name: 'Coraza',
    kind: 'armor',
    armor: { ...emptyItemDraft().armor, kind: 'medium', baseAC: 16, dexCap: 2 },
  });
  const w = make(sword());
  const ch = carrying(hero('fighter', 1), [armor, w]);

  it('keeps the entries, with their names, and the sheet says so', () => {
    const sheet = computeSheet(ch, REAL);
    expect(sheet.warnings.filter((x) => x.key === 'sheet.warn.customItemMissing')).toEqual([
      { key: 'sheet.warn.customItemMissing', params: { name: 'Coraza' } },
      { key: 'sheet.warn.customItemMissing', params: { name: 'Hoja del alba' } },
    ]);
    expect(sheet.armorClass.value).toBe(12); // unarmored
    expect(attacksOf(ch).some((a) => a.name === 'Hoja del alba')).toBe(false);
    expect(missingOwnItems(ch.inventory, withItems(armor, w).items)).toEqual([]);
    expect(normalizeCharacter(JSON.parse(JSON.stringify(ch)))!.inventory).toEqual(ch.inventory);
  });

  it('it can be taken off, thrown away or replaced', () => {
    const [a] = ch.inventory;
    expect(toggleEquip(ch, a.id, REAL.items).equipped.armorId).toBeNull();
    expect(removeEntry(ch, a.id, REAL.items).equipped.armorId).toBeNull();
    const other = carrying(ch, [item('chain-mail')], REAL);
    expect(other.equipped.armorId).toBe('chain-mail');
    expect(other.inventory[0].equipped).toBe(false);
  });
});

describe('an own item bought in the shop of the wizard', () => {
  it('is carried with its name, and is not lost where the item is not here', () => {
    const w = make({ ...sword(), cost: { amount: 1, unit: 'gp' } });
    const start = (ch: Character, items: Map<string, Item>) =>
      applyStartingEquipment(
        ch,
        { class: null, background: null, bought: [{ itemId: w.id, qty: 1 }] },
        { class: null, background: null },
        items,
        { class: [], background: [] },
        itemIndex(items.values()),
      );
    const ch = start(hero('fighter', 1), withItems(w).items);
    expect(ch.inventory).toMatchObject([{ itemId: w.id, name: 'Hoja del alba', source: 'start' }]);
    expect(start(ch, REAL.items).inventory).toEqual(ch.inventory);
  });
});

describe('attunement', () => {
  it('is a mark on the entry, and nothing else changes for characters without it', () => {
    const w = make(sword());
    const ch = addItem(hero('fighter', 1), w, '');
    const id = ch.inventory[0].id;
    const on = setAttuned(ch, id, true);
    expect(on.inventory[0].attuned).toBe(true);
    expect(setAttuned(on, id, false)).toEqual(ch);
    const odd = { ...on, inventory: [{ ...on.inventory[0], attuned: 'yes' }] };
    expect(normalizeCharacter(odd)!.inventory[0]).not.toHaveProperty('attuned');
    expect(normalizeCharacter(on)!.inventory[0].attuned).toBe(true);
  });
});

describe('reading files', () => {
  it('rejects what is not an own item and fixes odd values', () => {
    expect(normalizeCustomItem(null)).toBeNull();
    expect(
      normalizeCustomItem({ type: 'background', id: 'custom-a-aaaaaa', name: 'A' }),
    ).toBeNull();
    expect(normalizeCustomItem({ type: 'item', id: '../a', name: 'A' })).toBeNull();
    const odd = normalizeCustomItem({
      type: 'item',
      id: 'custom-a-aaaaaa',
      name: 'A',
      cost: { amount: 'x' },
      weapon: { damage: [{ dice: 'a lot' }], properties: 'none' },
      effects: { bonus: '3' },
    })!;
    expect(odd).toMatchObject({ category: 'weapon', cost: null });
    expect(odd.weapon).toMatchObject({ damage: [], properties: [] });
    expect(odd.effects).toBeUndefined();
  });

  it('a file written by the app reads back the same', () => {
    const w = buildItem(sword(), ctx);
    expect(normalizeCustomItem(JSON.parse(JSON.stringify(w)))).toEqual(w);
  });
});

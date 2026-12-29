import { Character, newCharacter } from '../models/character';
import { REAL } from '../rules/real-data.testing';
import {
  applyStartingEquipment,
  itemIndex,
  parseStartingEquipment,
  StartingChoice,
} from '../rules/starting-equipment';
import { addItem } from './inventory';
import { addPack, packLineNotes, packParts, packSummary, unpackEntry } from './packs';

const items = REAL.items;
const index = itemIndex(items.values());
const item = (id: string) => items.get(id)!;
const parts = (id: string) => packParts(item(id), index)!;
const hero = () => newCharacter('Test', 'test');
const qtys = (ch: Character) => Object.fromEntries(ch.inventory.map((e) => [e.itemId, e.qty]));

const EXPECTED: Record<string, Record<string, number>> = {
  'burglars-pack': {
    backpack: 1,
    'ball-bearings': 1,
    bell: 1,
    candle: 10,
    crowbar: 1,
    'lantern-hooded': 1,
    oil: 7,
    rations: 5,
    rope: 1,
    tinderbox: 1,
    waterskin: 1,
  },
  'diplomats-pack': {
    chest: 1,
    'clothes-fine': 1,
    ink: 1,
    'ink-pen': 5,
    lamp: 1,
    'case-map-or-scroll': 2,
    oil: 4,
    paper: 5,
    parchment: 5,
    perfume: 1,
    tinderbox: 1,
  },
  'dungeoneers-pack': {
    backpack: 1,
    caltrops: 1,
    crowbar: 1,
    oil: 2,
    rations: 10,
    rope: 1,
    tinderbox: 1,
    torch: 10,
    waterskin: 1,
  },
  'entertainers-pack': {
    backpack: 1,
    bedroll: 1,
    bell: 1,
    'lantern-bullseye': 1,
    costume: 3,
    mirror: 1,
    oil: 8,
    rations: 9,
    tinderbox: 1,
    waterskin: 1,
  },
  'explorers-pack': {
    backpack: 1,
    bedroll: 1,
    oil: 2,
    rations: 10,
    rope: 1,
    tinderbox: 1,
    torch: 10,
    waterskin: 1,
  },
  'priests-pack': {
    backpack: 1,
    blanket: 1,
    'holy-water': 1,
    lamp: 1,
    rations: 7,
    robe: 1,
    tinderbox: 1,
  },
  'scholars-pack': {
    backpack: 1,
    book: 1,
    ink: 1,
    'ink-pen': 1,
    lamp: 1,
    oil: 10,
    parchment: 10,
    tinderbox: 1,
  },
};

describe('equipment packs', () => {
  it('reads the seven real packs, every component linked to an existing item', () => {
    const found = [...items.values()].filter((i) => packParts(i, index)).map((i) => i.id);
    expect(found.sort()).toEqual(Object.keys(EXPECTED).sort());
    for (const [id, expected] of Object.entries(EXPECTED)) {
      for (const p of parts(id)) expect(items.has(p.itemId!), `${id}: ${p.name}`).toBe(true);
      expect(Object.fromEntries(parts(id).map((p) => [p.itemId, p.qty]))).toEqual(expected);
    }
  });

  it('leaves the backpack, the balloon pack and the pack alone', () => {
    for (const id of ['backpack', 'balloon-pack', 'pack'])
      expect(packParts(item(id), index)).toBeNull();
  });

  it('keeps a component that is not in the compendium, with its name', () => {
    const list = packParts(
      { description: "A X's Pack contains the following items: Rope and 3 Moonbeams." },
      index,
    )!;
    expect(list[1]).toEqual({ itemId: null, name: 'Moonbeams', qty: 3 });
    expect(addPack(hero(), list, items).inventory[1]).toMatchObject({ name: 'Moonbeams', qty: 3 });
  });

  it('adds the contents, not the pack; two packs give twice as much', () => {
    const one = addPack(hero(), parts('explorers-pack'), items);
    expect(qtys(one)).toEqual(EXPECTED['explorers-pack']);
    const two = addPack(one, parts('explorers-pack'), items);
    expect(qtys(two)['torch']).toBe(20);
    expect(two.inventory.length).toBe(one.inventory.length);
    expect(two.money).toEqual(hero().money);
  });

  it('stacks on what the character already carries', () => {
    let ch = addItem(hero(), item('torch'));
    ch = addPack(ch, parts('explorers-pack'), items);
    expect(ch.inventory.filter((e) => e.itemId === 'torch')).toEqual([
      expect.objectContaining({ qty: 11 }),
    ]);
  });

  it('unpacks one saved pack, or several at once, without touching the money', () => {
    for (const n of [1, 3]) {
      let ch = addItem({ ...hero(), money: { pp: 0, gp: 7, ep: 0, sp: 0, cp: 0 } }, item('torch'));
      for (let i = 0; i < n; i++) ch = addItem(ch, item('explorers-pack'));
      const out = unpackEntry(ch, 'explorers-pack', items, index);
      expect(qtys(out)['explorers-pack']).toBeUndefined();
      expect(qtys(out)['torch']).toBe(1 + 10 * n);
      expect(qtys(out)['oil']).toBe(2 * n);
      expect(out.money).toEqual(ch.money);
      // the change is a new list: undoing is putting the old one back
      expect(qtys(ch)['explorers-pack']).toBe(n);
      expect(qtys(ch)['torch']).toBe(1);
    }
  });

  it('does nothing to a line that is not a pack', () => {
    const ch = addItem(hero(), item('backpack'));
    expect(unpackEntry(ch, 'backpack', items, index)).toBe(ch);
  });

  it("tells the player's own texts of the line, and multiplies the summary", () => {
    const entry = addItem(hero(), item('explorers-pack')).inventory[0];
    expect(packLineNotes(entry)).toEqual([]);
    expect(packLineNotes({ ...entry, name: 'El de mi padre' })).toEqual(['El de mi padre']);
    expect(packSummary(parts('explorers-pack'), (n) => n, 2)).toContain('20 × Torch');
  });
});

describe('equipment packs in the starting equipment', () => {
  const fighter = REAL.classes.get('fighter')!;
  const packages = {
    class: parseStartingEquipment(fighter.startingEquipment, index),
    background: null,
  };
  const letter = packages.class!.find((p) =>
    p.lines.some((l) => l.itemId === 'dungeoneers-pack'),
  )!.letter;
  const choice: StartingChoice = { class: letter, background: null, bought: [] };
  const apply = (ch: Character, c = choice) =>
    applyStartingEquipment(ch, c, packages, items, { class: [], background: [] }, index);
  /** A character saved before packs were opened: the start inventory holds the pack itself. */
  const legacy = (): Character => ({
    ...hero(),
    inventory: [
      {
        id: 'dungeoneers-pack',
        itemId: 'dungeoneers-pack',
        name: '',
        qty: 1,
        equipped: false,
        source: 'start',
      },
    ],
  });

  it('opens the pack of the class package', () => {
    const ch = apply(hero());
    expect(qtys(ch)['dungeoneers-pack']).toBeUndefined();
    expect(qtys(ch)).toMatchObject(EXPECTED['dungeoneers-pack']);
  });

  it('editing again neither duplicates nor loses it', () => {
    const once = apply(hero());
    expect(apply(once).inventory).toEqual(once.inventory);
    const added = addItem(once, item('perfume'));
    expect(apply(added).inventory.map((e) => e.itemId)).toContain('perfume');
  });

  it('charges a bought pack once and puts in its contents', () => {
    const gold = packages.class!.find((p) => !p.lines.length)!;
    const ch = apply(hero(), {
      class: gold.letter,
      background: null,
      bought: [{ itemId: 'explorers-pack', qty: 2 }],
    });
    expect(qtys(ch)['torch']).toBe(20);
    expect(qtys(ch)['explorers-pack']).toBeUndefined();
    expect(ch.money!.gp).toBe(gold.gold - 20);
  });

  it('leaves a saved start pack as it is, and opens only what is new', () => {
    const same = apply(legacy());
    expect(qtys(same)['dungeoneers-pack']).toBe(1);
    expect(qtys(same)['torch']).toBeUndefined();
    const more = apply(legacy(), {
      ...choice,
      bought: [{ itemId: 'dungeoneers-pack', qty: 1 }],
    });
    expect(qtys(more)['dungeoneers-pack']).toBe(1);
    expect(qtys(more)['torch']).toBe(10);
  });

  it('a start pack unpacked in the sheet is not doubled when edited', () => {
    const open = unpackEntry(apply(legacy()), 'dungeoneers-pack', items, index);
    expect(open.inventory.every((e) => e.source === 'start')).toBe(true);
    expect(qtys(apply(open))).toEqual(qtys(open));
  });
});

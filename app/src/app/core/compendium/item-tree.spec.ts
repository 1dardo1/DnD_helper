import rawItems from '../../../../../data/items.json';
import { Item } from '../models/compendium';
import { shopCatalog } from '../rules/starting-equipment';
import { CategoryNode, LIST_UP_TO, itemTree, nodeAt } from './item-tree';

const all = rawItems as unknown as Item[];
const shop = shopCatalog(all);
const tree = itemTree(shop, all);

const at = (...path: string[]) => {
  const { node, trail } = nodeAt(tree, path);
  expect(trail.length - 1).toBe(path.length);
  return node;
};
const childIds = (n: CategoryNode) => (n.children ?? []).map((c) => c.id);
/** Every leaf under a node whose entries include the item. */
const leavesWith = (n: CategoryNode, id: string, path: string[] = []): string[] =>
  !n.ids.includes(id)
    ? []
    : n.children
      ? n.children.flatMap((c) => leavesWith(c, id, [...path, c.id]))
      : [path.join(' › ')];

describe('itemTree (shop catalogue, real data)', () => {
  it('splits first into the categories of the data, magic items apart', () => {
    expect(tree.ids.length).toBe(shop.length);
    expect(tree.question).toBe('itemTree.q.category');
    expect(childIds(tree)).toEqual(['weapon', 'armor', 'gear', 'tool', 'mount', 'poison', 'magic']);
    expect(at('magic').ids.every((id) => !!all.find((i) => i.id === id)?.magic)).toBe(true);
  });

  it('weapons: melee or ranged (weapon.ranged), then simple or martial (weapon.kind)', () => {
    expect(childIds(at('weapon'))).toEqual(['melee', 'ranged', 'other']);
    expect(childIds(at('weapon', 'melee'))).toEqual(['simple', 'martial']);
    expect(leavesWith(tree, 'longsword')).toEqual(['weapon › melee › martial']);
    expect(leavesWith(tree, 'shortbow')).toEqual(['weapon › ranged › simple']);
    // no simple/martial kind in the data: ammunition, explosives
    expect(leavesWith(tree, 'arrows')).toEqual(['weapon › other']);
    expect(at('weapon', 'other').label).toEqual({ key: 'itemTree.range.other' });
    expect(at('weapon', 'ranged', 'martial').label).toEqual({
      term: 'weapon',
      value: 'martial weapons',
    });
  });

  it('armor: heavy, medium, light and shields (armor.kind)', () => {
    expect(childIds(at('armor'))).toEqual(['heavy', 'medium', 'light', 'shield']);
    expect(leavesWith(tree, 'plate-armor')).toEqual(['armor › heavy']);
    expect(leavesWith(tree, 'shield')).toEqual(['armor › shield']);
  });

  it('tools by the tool groups of the rules', () => {
    expect(childIds(at('tool'))).toEqual([
      "Artisan's Tools",
      'Gaming Set',
      'Musical Instrument',
      'other',
    ]);
    expect(leavesWith(tree, 'lute')).toEqual(['tool › Musical Instrument']);
    expect(leavesWith(tree, 'thieves-tools')).toEqual(['tool › other']);
  });

  it('gear, mounts and poisons have no field to split them: a list', () => {
    for (const c of ['gear', 'mount', 'poison']) expect(at(c).children).toBeUndefined();
  });

  it('magic items: by magic.type, magic shields with the shields', () => {
    expect(childIds(at('magic'))).toEqual([
      'weapon',
      'armor',
      'shield',
      'wondrous item',
      'ring',
      'potion',
      'scroll',
      'staff',
      'wand',
      'rod',
    ]);
    expect(at('magic', 'wondrous item').label).toEqual({
      term: 'magicType',
      value: 'wondrous item',
    });
    // "Armor (Shield)" in the data
    expect(at('magic', 'shield').ids).toContain('sentinel-shield');
    expect(at('magic', 'armor').ids).not.toContain('sentinel-shield');
  });

  it('magic weapons and armor by the bases their subtype allows', () => {
    expect(childIds(at('magic', 'weapon'))).toEqual(['melee', 'ranged', 'ammunition', 'other']);
    // "Any Melee Weapon"
    const flame = leavesWith(tree, 'flame-tongue');
    expect(flame.length).toBeGreaterThan(0);
    expect(flame.every((p) => p.startsWith('magic › weapon › melee'))).toBe(true);
    // "Longbow or Shortbow": ranged, simple and martial
    const oath = leavesWith(tree, 'oathbow');
    expect(oath.some((p) => p.startsWith('magic › weapon › ranged › simple'))).toBe(true);
    expect(oath.some((p) => p.startsWith('magic › weapon › ranged › martial'))).toBe(true);
    expect(oath.some((p) => p.includes('melee'))).toBe(false);
    // "Any Light, Medium, or Heavy"
    expect(childIds(at('magic', 'armor'))).toEqual(['heavy', 'medium', 'light']);
    for (const k of ['heavy', 'medium', 'light'])
      expect(at('magic', 'armor', k).ids).toContain('armor-1-2-or-3');
  });

  it('then by rarity (each one of a "+1, +2 or +3" item) and attunement', () => {
    const simple = at('magic', 'weapon', 'melee', 'simple');
    expect(simple.question).toBe('itemTree.q.rarity');
    expect(childIds(simple)).toEqual(['common', 'uncommon', 'rare', 'very rare', 'legendary']);
    for (const r of ['uncommon', 'rare', 'very rare'])
      expect(at('magic', 'weapon', 'melee', 'simple', r).ids).toContain('weapon-1-2-or-3');
    const rare = at('magic', 'wondrous item', 'rare');
    expect(rare.question).toBe('itemTree.q.attunement');
    expect(childIds(rare)).toEqual(['yes', 'no']);
    expect(leavesWith(tree, 'bag-of-holding')).toEqual(['magic › wondrous item › uncommon › no']);
  });

  it('every node holds what its children hold, and small groups are lists', () => {
    const walk = (n: CategoryNode) => {
      if (!n.children) return;
      expect(n.ids.length).toBeGreaterThan(LIST_UP_TO);
      expect(n.children.length).toBeGreaterThan(1);
      const under = new Set(n.children.flatMap((c) => c.ids));
      expect([...under].sort()).toEqual([...n.ids].sort());
      n.children.forEach(walk);
    };
    walk(tree);
  });

  it('only what it is given: a shop of cheap mundane things', () => {
    const cheap = shop.filter((i) => !i.magic && ['cp', 'sp'].includes(i.cost?.unit ?? ''));
    const ids = childIds(itemTree(cheap, all));
    expect(ids).not.toContain('magic');
    expect(ids).not.toContain('armor');
  });

  it('nodeAt stops at the last node of the path that exists', () => {
    const { node, trail } = nodeAt(tree, ['weapon', 'melee', 'nope', 'martial']);
    expect(node.id).toBe('melee');
    expect(trail.map((n) => n.id)).toEqual(['', 'weapon', 'melee']);
  });
});

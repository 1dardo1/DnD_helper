import { TOOL_GROUPS } from '../creation/creation-rules';
import { baseCandidates, bonusOptions, gearKind } from '../characters/magic-base';
import { TermDomain } from '../i18n/glossary';
import { Item } from '../models/compendium';

/**
 * Items sorted into categories to browse one decision at a time: Weapons → Melee → Martial →
 * the list. Every level comes from a field of the data (data/items.json):
 *
 * - top level: `magic` (any magic item) and else `category` (weapon, armor + shield, gear, tool,
 *   mount, poison);
 * - weapons: `weapon.ranged` (melee / ranged), then `weapon.kind` (simple / martial / none);
 * - armor: `armor.kind` (heavy / medium / light / shield);
 * - tools: the PHB tool groups of the creation rules (`TOOL_GROUPS`: artisan's tools, gaming
 *   sets, musical instruments; the rest "other"), matched by name — the data has no field for it;
 * - magic items: `magic.type` (a magic armor whose subtype is a shield goes with the shields),
 *   then for weapons and armor the bases their `magic.subtype` allows (core/characters/magic-base:
 *   melee / ranged / ammunition, simple / martial; light / medium / heavy), then `magic.rarity`
 *   (each rarity of a "+1, +2 or +3" item) and `magic.attunement`.
 *
 * A level where every item falls in the same group is skipped, and a group of a few items is not
 * split any further: it is shown as a list. An item can sit in several groups (a magic weapon that
 * can be any weapon is both melee and ranged). Pure: the browser component and its tests share it.
 */

/** How a node is named: a text key of the app, or a game term of the glossary. */
export type NodeLabel =
  { key: string; params?: Record<string, string | number> } | { term: TermDomain; value: string };

export interface CategoryNode {
  /** Unique among its siblings (the value of the field it groups by). */
  id: string;
  label: NodeLabel;
  /** The entries under it, in the order of the input list. */
  ids: string[];
  /** Text key of what its children are about ("Alcance", "Rareza"...); absent in a leaf. */
  question?: string;
  /** Absent: a leaf, its entries are shown as a list. */
  children?: CategoryNode[];
}

/** Groups of this many items or fewer are not split any further. */
export const LIST_UP_TO = 12;

/** A way of splitting a group: the value(s) of one field for each item. */
interface Level {
  question: string;
  /** Values of the item; none: "other". */
  values(item: Item): string[];
  label(value: string): NodeLabel;
  /** Name of the items without a value (default "Otros"). */
  otherLabel?: NodeLabel;
  /** Order of the values; others go after, then "other". */
  order: string[];
  /** Levels that only apply under one value (the kind of weapon under "weapons"). */
  then?(value: string): Level[];
}

const OTHER = 'other';
const key = (k: string): NodeLabel => ({ key: `itemTree.${k}` });

function split(id: string, label: NodeLabel, items: Item[], levels: Level[]): CategoryNode {
  const node: CategoryNode = { id, label, ids: items.map((i) => i.id) };
  if (items.length <= LIST_UP_TO) return node;
  for (let k = 0; k < levels.length; k++) {
    const level = levels[k];
    const groups = new Map<string, Item[]>();
    for (const item of items) {
      const values = level.values(item);
      for (const v of new Set(values.length ? values : [OTHER]))
        groups.set(v, [...(groups.get(v) ?? []), item]);
    }
    // a level that does not split anything (one group, or every item in every group) is skipped
    if ([...groups.values()].every((g) => g.length === items.length)) continue;
    const rank = (v: string) =>
      v === OTHER ? 1e6 : level.order.includes(v) ? level.order.indexOf(v) : 1e5;
    const rest = levels.slice(k + 1);
    node.question = level.question;
    node.children = [...groups.entries()]
      .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
      .map(([v, list]) =>
        split(v, v === OTHER ? (level.otherLabel ?? key('other')) : level.label(v), list, [
          ...(level.then?.(v) ?? []),
          ...rest,
        ]),
      );
    return node;
  }
  return node;
}

// -- the levels ----------------------------------------------------------------------------------

const RANGE_ORDER = ['melee', 'ranged', 'ammunition'];
const rangeLabel = (v: string): NodeLabel =>
  v === 'ammunition' ? { term: 'magicType', value: 'ammunition' } : key(`range.${v}`);

const weaponRange: Level = {
  question: 'itemTree.q.range',
  // no simple/martial kind: ammunition, explosives, 2014 firearms → "ammunition and others"
  values: (i) => (i.weapon?.kind ? [i.weapon.ranged ? 'ranged' : 'melee'] : []),
  label: rangeLabel,
  otherLabel: key('range.other'),
  order: RANGE_ORDER,
};

const weaponKindLabel = (v: string): NodeLabel => ({ term: 'weapon', value: `${v} weapons` });

const weaponKind: Level = {
  question: 'itemTree.q.weaponKind',
  values: (i) => (i.weapon?.kind ? [i.weapon.kind] : []),
  label: weaponKindLabel,
  order: ['simple', 'martial'],
};

const ARMOR_ORDER = ['heavy', 'medium', 'light', 'shield'];
const armorLabel = (v: string): NodeLabel => ({
  term: 'armor',
  value: v === 'shield' ? 'shields' : `${v} armor`,
});

const armorKind: Level = {
  question: 'itemTree.q.armorKind',
  values: (i) => (i.armor ? [i.armor.kind.toLowerCase()] : []),
  label: armorLabel,
  order: ARMOR_ORDER,
};

const TOOL_OF = new Map(
  Object.entries(TOOL_GROUPS).flatMap(([group, names]) =>
    names.map((n) => [n.toLowerCase(), group] as const),
  ),
);

const toolGroup: Level = {
  question: 'itemTree.q.toolGroup',
  values: (i) => {
    const g = TOOL_OF.get(i.name.toLowerCase());
    return g ? [g] : [];
  },
  label: (v) => ({ term: 'toolGroup', value: v }),
  order: Object.keys(TOOL_GROUPS),
};

const RARITY_ORDER = [
  'common',
  'uncommon',
  'rare',
  'very rare',
  'legendary',
  'artifact',
  'unique',
  'varies',
  'unknown rarity',
];

const rarity: Level = {
  question: 'itemTree.q.rarity',
  values: (i) => {
    const options = bonusOptions(i);
    const list = options.length ? options.map((o) => o.rarity) : [i.magic?.rarity];
    return list.filter((r): r is string => !!r).map((r) => r.toLowerCase());
  },
  label: (v) => ({ term: 'rarity', value: v }),
  order: RARITY_ORDER,
};

const attunement: Level = {
  question: 'itemTree.q.attunement',
  values: (i) => (i.magic ? [i.magic.attunement ? 'yes' : 'no'] : []),
  label: (v) => key(`attunement.${v}`),
  order: ['yes', 'no'],
};

/** The levels of the magic items, with the bases of their weapons and armor worked out once. */
function magicLevels(all: Item[]): Level[] {
  const bases = new Map<string, Item[]>();
  const basesOf = (i: Item) => {
    let b = bases.get(i.id);
    if (!b) bases.set(i.id, (b = gearKind(i) ? baseCandidates(i, all) : []));
    return b;
  };
  const kindOf = (i: Item) => {
    const k = gearKind(i);
    return k === 'shield' ? 'shield' : i.magic!.type.toLowerCase();
  };
  const magicRange: Level = {
    question: 'itemTree.q.range',
    values: (i) =>
      gearKind(i) === 'ammunition'
        ? ['ammunition']
        : basesOf(i).map((b) => (b.weapon?.ranged ? 'ranged' : 'melee')),
    label: rangeLabel,
    order: RANGE_ORDER,
  };
  const magicWeaponKind: Level = {
    ...weaponKind,
    values: (i) => basesOf(i).flatMap((b) => (b.weapon?.kind ? [b.weapon.kind] : [])),
  };
  const magicArmorKind: Level = {
    ...armorKind,
    values: (i) => basesOf(i).map((b) => b.armor!.kind.toLowerCase()),
  };
  const magicType: Level = {
    question: 'itemTree.q.magicType',
    values: (i) => [kindOf(i)],
    label: (v) => ({ term: 'magicType', value: v }),
    order: [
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
    ],
    then: (v) =>
      v === 'weapon' ? [magicRange, magicWeaponKind] : v === 'armor' ? [magicArmorKind] : [],
  };
  return [magicType, rarity, attunement];
}

const TOP_ORDER = ['weapon', 'armor', 'gear', 'tool', 'mount', 'poison', 'magic'];

/**
 * The category tree of `items` (the shop's catalogue, the compendium's list...). `all` is the
 * whole compendium, where the bases of the magic weapons and armor are looked up.
 */
export function itemTree(
  items: readonly Item[],
  all: readonly Item[] = items,
  root: NodeLabel = key('all'),
): CategoryNode {
  const magic = magicLevels([...all]);
  const top: Level = {
    question: 'itemTree.q.category',
    values: (i) => [i.magic ? 'magic' : i.category === 'shield' ? 'armor' : i.category],
    // a category a later extraction adds is named by the glossary, until it gets its own text
    label: (v) => (TOP_ORDER.includes(v) ? key(`top.${v}`) : { term: 'itemCategory', value: v }),
    order: TOP_ORDER,
    then: (v) =>
      v === 'weapon'
        ? [weaponRange, weaponKind]
        : v === 'armor'
          ? [armorKind]
          : v === 'tool'
            ? [toolGroup]
            : v === 'magic'
              ? magic
              : [],
  };
  return split('', root, [...items], [top]);
}

/** The node at the end of a path of ids (the deepest one that still exists) and the way to it. */
export function nodeAt(
  root: CategoryNode,
  path: readonly string[],
): { node: CategoryNode; trail: CategoryNode[] } {
  const trail = [root];
  for (const id of path) {
    const next = trail[trail.length - 1].children?.find((c) => c.id === id);
    if (!next) break;
    trail.push(next);
  }
  return { node: trail[trail.length - 1], trail };
}

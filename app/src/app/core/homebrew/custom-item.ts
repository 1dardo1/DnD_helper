import {
  armorStats,
  baseCandidates,
  bonusOptions,
  enhancementOf,
  gearKind,
  gearOf,
} from '../characters/magic-base';
import type { GearChoice } from '../characters/magic-base';
import { Item, ItemEffects, SpellHolder, WeaponUpgrade } from '../models/compendium';
import { spellBinding } from '../spell-items/spell-items';
import { isSafeCustomId, newCustomId, normaliseName } from './custom-background';

/**
 * Items made by the user, from nothing or from a copy of another one. They follow the schema of
 * the official items (Item in models/compendium.ts) with their numbers always as fields: a weapon
 * has its own damage and properties, an armor its own Armor Class, and `effects` says what else the
 * sheet adds up. So nothing depends on the id, the name or the text of the item it was copied
 * from, which is only remembered (`basedOn`). Pure functions: validation, the conversions between
 * item and form, and reading files. HomebrewStore keeps them and syncs them.
 */

/** Where they live in the repo: homebrew/items/<id>.json */
export const ITEMS_DIR = 'homebrew/items';

export interface CustomItem extends Item {
  custom: true;
  dmApproved: boolean;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  /** The item it was copied from (its id and English name); absent: made from nothing. */
  basedOn?: { id: string; name: string };
}

/** The kinds of item the form makes. */
export const ITEM_KINDS = ['gear', 'weapon', 'armor', 'shield', 'magic'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

// The values offered are those of data/items.json (custom-item.spec.ts checks they all are here).
/** Categories of the mundane things that are neither weapons nor armor. */
export const GEAR_CATEGORIES = ['gear', 'tool', 'mount', 'poison'] as const;
export const MAGIC_TYPES = [
  'wondrous item',
  'ring',
  'potion',
  'scroll',
  'staff',
  'wand',
  'rod',
  'ammunition',
] as const;
export const RARITIES = [
  'common',
  'uncommon',
  'rare',
  'very rare',
  'legendary',
  'artifact',
  'unique',
  'varies',
  'unknown rarity',
] as const;
export const COINS = ['cp', 'sp', 'gp'] as const;
/** Properties without details; Thrown, Versatile and Ammunition carry theirs. */
export const PROPERTIES = [
  'Finesse',
  'Light',
  'Heavy',
  'Reach',
  'Two-Handed',
  'Versatile',
  'Thrown',
  'Ammunition',
  'Loading',
] as const;
export type Property = (typeof PROPERTIES)[number];
export const MASTERIES = [
  'Cleave',
  'Graze',
  'Nick',
  'Push',
  'Sap',
  'Slow',
  'Topple',
  'Vex',
] as const;
export const ARMOR_KINDS = ['light', 'medium', 'heavy'] as const;
export const DICE = [4, 6, 8, 10, 12] as const;
/** A magic item's own bonus: +1, +2 or +3 (0: none). */
export const BONUSES = [0, 1, 2, 3] as const;

export interface WeaponDraft {
  /** The official weapon it is a kind of (Item.countsAs). */
  countsAs: string | null;
  kind: 'simple' | 'martial' | null;
  ranged: boolean;
  /**
   * Number of dice and their faces: 0 is a flat number (the Blowgun's 1), -1 no damage (a Net),
   * null still to be chosen.
   */
  dice: number | null;
  die: number | null;
  type: string;
  properties: Property[];
  /** Die when wielded with two hands ("1d10"), for Versatile. */
  versatile: string;
  /** Feet, for ranged and thrown weapons. */
  normal: number | null;
  long: number | null;
  /** What it shoots ("Arrow"), for Ammunition. */
  ammo: string;
  /** Properties of the original the form doesn't offer ("Reload (6 shots)"), kept as they are. */
  other: string[];
  mastery: string | null;
}

export interface ArmorDraft {
  kind: (typeof ARMOR_KINDS)[number];
  baseAC: number | null;
  /** Most Dexterity it adds: null all of it, 0 none. */
  dexCap: number | null;
  strength: number | null;
  stealthDisadvantage: boolean;
}

/** What the form edits. */
export interface ItemDraft {
  name: string;
  description: string;
  kind: ItemKind;
  category: string;
  cost: { amount: number | null; unit: string };
  weight: number | null;
  weapon: WeaponDraft;
  armor: ArmorDraft;
  /** Armor Class a shield adds. */
  shieldAC: number | null;
  /** Weapons, armor and shields: magic or not. The 'magic' kind always is. */
  magical: boolean;
  magicType: string;
  rarity: string | null;
  attunement: boolean;
  /** "a wizard": who can attune to it; '' anyone. */
  attunementBy: string;
  bonus: number;
  upgrade: WeaponUpgrade | null;
  spell: SpellHolder | null;
  basedOn: { id: string; name: string } | null;
}

export function emptyWeapon(): WeaponDraft {
  return {
    countsAs: null,
    kind: 'simple',
    ranged: false,
    dice: 1,
    die: null,
    type: '',
    properties: [],
    versatile: '',
    normal: null,
    long: null,
    ammo: '',
    other: [],
    mastery: null,
  };
}

export function emptyItemDraft(): ItemDraft {
  return {
    name: '',
    description: '',
    kind: 'gear',
    category: 'gear',
    cost: { amount: null, unit: 'gp' },
    weight: null,
    weapon: emptyWeapon(),
    armor: {
      kind: 'light',
      baseAC: null,
      dexCap: null,
      strength: null,
      stealthDisadvantage: false,
    },
    shieldAC: 2,
    magical: false,
    magicType: 'wondrous item',
    rarity: null,
    attunement: false,
    attunementBy: '',
    bonus: 0,
    upgrade: null,
    spell: null,
    basedOn: null,
  };
}

/** An upgrade to start from: +1 to attack and damage with any weapon. */
export const newUpgrade = (): WeaponUpgrade => ({
  property: '',
  bonus: 1,
  rangedOnly: false,
  ignoresLoading: false,
  freeAmmo: false,
});

/** A spell of any level that stays in the item, without its own DC. */
export const newSpellHolder = (): SpellHolder => ({
  kind: 'bound',
  minLevel: 0,
  maxLevel: 9,
  schools: null,
  table: [],
});

/** The same DC and attack bonus for every level the item can hold. */
export function flatTable(s: SpellHolder, dc: number, attack: number): SpellHolder['table'] {
  return Array.from({ length: Math.max(0, s.maxLevel - s.minLevel + 1) }, (_, i) => ({
    level: s.minLevel + i,
    rarity: '',
    dc,
    attack,
  }));
}

/** The DC and attack bonus shared by every level; null: there are none, or they depend on it. */
export function flatStats(s: SpellHolder): { dc: number; attack: number } | null {
  const first = s.table[0];
  return first && s.table.every((r) => r.dc === first.dc && r.attack === first.attack)
    ? { dc: first.dc, attack: first.attack }
    : null;
}

// -- weapons and armor to and from the form -------------------------------------------------------

const PROPERTY = /^\s*([^()]+?)\s*(?:\((.*)\))?\s*$/;
const RANGE = /(\d+)\s*\/\s*(\d+)/;

/** The numbers of a weapon of the compendium, for the form. */
export function weaponDraftOf(item: Item): WeaponDraft {
  const w = item.weapon!;
  const out = emptyWeapon();
  out.kind = w.kind;
  out.ranged = w.ranged;
  out.mastery = w.mastery;
  const d = w.damage[0];
  const dice = /^(\d+)(?:d(\d+))?$/.exec(d?.dice ?? '');
  out.dice = dice ? Number(dice[1]) : 1;
  out.die = !d ? -1 : dice ? Number(dice[2] ?? 0) : null;
  out.type = d?.type ?? '';
  let range = RANGE.exec(w.range ?? '');
  for (const raw of w.properties) {
    const [, name, detail = ''] = PROPERTY.exec(raw) ?? [raw, raw];
    const known = PROPERTIES.find((p) => p.toLowerCase() === name.toLowerCase());
    range ??= RANGE.exec(detail);
    if (known === 'Versatile') out.versatile = /\d+d\d+/.exec(detail)?.[0] ?? '';
    else if (known === 'Ammunition') out.ammo = /;\s*(.+)$/.exec(detail)?.[1].trim() ?? '';
    // "Two-Handed (unless mounted)": the detail would be lost
    else if (known && known !== 'Thrown' && detail) {
      out.other.push(raw);
      continue;
    }
    if (known) out.properties.push(known);
    // "range (30/120)" says nothing the range doesn't
    else if (name.toLowerCase() !== 'range') out.other.push(raw);
  }
  if (range) {
    out.normal = Number(range[1]);
    out.long = Number(range[2]);
  }
  return out;
}

/** Whether it needs a range: ranged weapons and the thrown ones. */
export const hasRange = (w: WeaponDraft) => w.ranged || w.properties.includes('Thrown');

function buildWeapon(w: WeaponDraft): NonNullable<Item['weapon']> {
  const range = hasRange(w) && w.normal && w.long ? `${w.normal}/${w.long}` : null;
  const text = (p: Property): string => {
    if (p === 'Versatile') return `Versatile (${w.versatile})`;
    if (p === 'Thrown') return range ? `Thrown (Range ${range})` : p;
    if (p !== 'Ammunition') return p;
    const details = [range && `Range ${range}`, w.ammo.trim()].filter(Boolean).join('; ');
    return details ? `Ammunition (${details})` : p;
  };
  return {
    kind: w.kind,
    ranged: w.ranged,
    damage:
      w.die === -1 ? [] : [{ dice: w.die ? `${w.dice}d${w.die}` : `${w.dice}`, type: w.type }],
    properties: [...PROPERTIES.filter((p) => w.properties.includes(p)).map(text), ...w.other],
    range,
    mastery: w.mastery,
  };
}

// -- starting from another item -------------------------------------------------------------------

/** The kinds of weapon or armor the original can be, when it can be several ("any sword"). */
export function baseChoices(item: Item, all: Iterable<Item>): Item[] {
  const list = baseCandidates(item, all);
  return list.length > 1 ? list : [];
}

const NUMBERLESS = { weapon: emptyWeapon, armor: () => emptyItemDraft().armor };

/**
 * The form for a copy of an item: everything the sheet knows of the original, as fields. A magic
 * weapon or armor that can be several ones ("any sword") takes the stats of the one in `choice`;
 * without it they are left to be chosen. `text` is how the original reads in the user's language.
 * The original is never touched.
 */
export function draftFrom(
  item: Item,
  items: Map<string, Item>,
  text: { name: string; description: string } = item,
  choice: GearChoice = {},
): ItemDraft {
  const out: ItemDraft = {
    ...(item.custom ? draftOfItem(item as CustomItem) : emptyItemDraft()),
    name: text.name,
    description: text.description,
    basedOn: { id: item.id, name: item.name },
  };
  if (item.custom) return out;
  const gear = gearOf(choice, item, items);
  const base = gear?.base ?? null;
  if (item.cost)
    out.cost = { amount: item.cost.amount, unit: item.cost.unit.toLowerCase() || 'gp' };
  out.weight = item.weight ?? (item.magic ? (base?.weight ?? null) : null);
  if (item.magic) {
    const m = item.magic;
    out.magical = true;
    out.rarity = m.rarity;
    out.attunement = m.attunement;
    out.attunementBy = m.attunementBy ?? '';
    // "+1, +2 or +3": the rarity goes with the bonus
    const option = bonusOptions(item).find((o) => o.bonus === gear?.bonus);
    if (option) out.rarity = option.rarity;
  }
  out.upgrade = enhancementOf(item);
  out.spell = structuredClone(spellBinding(item));

  // Storm Boomerang and the like: a weapon whose numbers are only in its text
  const loose = item.magic?.type === 'weapon' && !gear && !out.upgrade;
  const isAmmo = item.weapon && !item.weapon.damage.length && !item.weapon.properties.length;
  if ((gear?.kind === 'weapon' && !isAmmo) || loose) {
    out.kind = 'weapon';
    out.weapon = base ? weaponDraftOf(base) : NUMBERLESS.weapon();
    if (base && (base.weapon!.kind || item.magic)) out.weapon.countsAs = base.id;
    out.bonus = gear?.bonus ?? 0;
  } else if (gear?.kind === 'armor') {
    out.kind = 'armor';
    out.armor = armorDraftOf(item, base);
    out.bonus = gear.bonus;
  } else if (gear?.kind === 'shield') {
    out.kind = 'shield';
    out.shieldAC = base?.armor?.baseAC ?? 2;
    out.bonus = gear.bonus;
  } else if (item.magic) {
    out.kind = 'magic';
    out.magicType =
      gear?.kind === 'ammunition'
        ? 'ammunition'
        : (MAGIC_TYPES as readonly string[]).includes(item.magic.type)
          ? item.magic.type
          : 'wondrous item';
  } else {
    out.kind = 'gear';
    out.category = (GEAR_CATEGORIES as readonly string[]).includes(item.category)
      ? item.category
      : 'gear';
  }
  return out;
}

/**
 * The numbers of an armor for the form. `original` is the magic armor being copied: mithral and
 * the like drop the Strength and Stealth penalties of whichever armor they are made of.
 */
export function armorDraftOf(original: Item, base: Item | null): ArmorDraft {
  if (!base?.armor) return NUMBERLESS.armor();
  const a = armorStats({ kind: 'armor', item: original, base, bonus: 0, unresolved: false })!;
  return {
    kind: ARMOR_KINDS.find((k) => k === a.kind) ?? 'light',
    baseAC: a.baseAC,
    dexCap: a.dexCap,
    strength: a.strength,
    stealthDisadvantage: a.stealthDisadvantage,
  };
}

/** The kind of an own item, by what it has. */
export function kindOfItem(i: Pick<Item, 'weapon' | 'armor' | 'magic'>): ItemKind {
  if (i.weapon) return 'weapon';
  if (i.armor) return i.armor.kind === 'shield' ? 'shield' : 'armor';
  return i.magic ? 'magic' : 'gear';
}

/** The form for an item already made. */
export function draftOfItem(i: CustomItem): ItemDraft {
  const out = emptyItemDraft();
  out.name = i.name;
  out.description = i.description;
  out.kind = kindOfItem(i);
  out.cost = i.cost ? { ...i.cost } : out.cost;
  out.weight = i.weight;
  out.basedOn = i.basedOn ? { ...i.basedOn } : null;
  if (i.weapon) out.weapon = { ...weaponDraftOf(i), countsAs: i.countsAs ?? null };
  if (out.kind === 'armor') out.armor = armorDraftOf(i, i);
  if (out.kind === 'shield') out.shieldAC = i.armor!.baseAC;
  if (out.kind === 'gear') out.category = i.category;
  if (i.magic) {
    out.magical = true;
    if (out.kind === 'magic') out.magicType = i.magic.type;
    out.rarity = i.magic.rarity;
    out.attunement = i.magic.attunement;
    out.attunementBy = i.magic.attunementBy ?? '';
  }
  out.bonus = i.effects?.bonus ?? 0;
  out.upgrade = i.effects?.upgrade ? { ...i.effects.upgrade } : null;
  out.spell = i.effects?.spell ? structuredClone(i.effects.spell) : null;
  return out;
}

// -- validation -----------------------------------------------------------------------------------

export type ItemField =
  | 'name'
  | 'damage'
  | 'versatile'
  | 'range'
  | 'properties'
  | 'ac'
  | 'strength'
  | 'cost'
  | 'weight'
  | 'spell';

export interface ItemError {
  field: ItemField;
  /** i18n key under hbitem.err.* */
  key:
    | 'nameEmpty'
    | 'nameTaken'
    | 'damage'
    | 'damageType'
    | 'versatile'
    | 'versatileTwoHanded'
    | 'lightHeavy'
    | 'range'
    | 'ac'
    | 'shieldAC'
    | 'strength'
    | 'cost'
    | 'weight'
    | 'spellLevels'
    | 'spellStats';
}

const whole = (n: number | null, min: number, max: number) =>
  n !== null && Number.isInteger(n) && n >= min && n <= max;
const amount = (n: number | null, max: number) => n === null || (n >= 0 && n <= max);

const DICE_TEXT = /^([1-9]|1\d|20)d(4|6|8|10|12)$/;

/**
 * What is wrong with the form (empty: it can be saved). Only a name is needed for a simple thing.
 * `taken`: the normalised names of every other item, official or own.
 */
export function validateItem(d: ItemDraft, taken: ReadonlySet<string>): ItemError[] {
  const errors: ItemError[] = [];
  const name = d.name.trim();
  if (!name) errors.push({ field: 'name', key: 'nameEmpty' });
  else if (taken.has(normaliseName(name))) errors.push({ field: 'name', key: 'nameTaken' });
  if (d.kind === 'weapon') {
    const w = d.weapon;
    const has = (p: Property) => w.properties.includes(p);
    if (w.die === null || (w.die !== -1 && !whole(w.dice, 1, 20)))
      errors.push({ field: 'damage', key: 'damage' });
    if (w.die !== -1 && !w.type) errors.push({ field: 'damage', key: 'damageType' });
    if (has('Versatile') && !DICE_TEXT.test(w.versatile))
      errors.push({ field: 'versatile', key: 'versatile' });
    if (has('Versatile') && has('Two-Handed'))
      errors.push({ field: 'properties', key: 'versatileTwoHanded' });
    if (has('Light') && has('Heavy')) errors.push({ field: 'properties', key: 'lightHeavy' });
    if (hasRange(w) && (!whole(w.normal, 1, 10000) || !whole(w.long, w.normal!, 10000)))
      errors.push({ field: 'range', key: 'range' });
  }
  if (d.kind === 'armor') {
    if (!whole(d.armor.baseAC, 1, 30)) errors.push({ field: 'ac', key: 'ac' });
    if (d.armor.strength !== null && !whole(d.armor.strength, 1, 30))
      errors.push({ field: 'strength', key: 'strength' });
  }
  if (d.kind === 'shield' && !whole(d.shieldAC, 1, 10))
    errors.push({ field: 'ac', key: 'shieldAC' });
  if (!amount(d.cost.amount, 1e9)) errors.push({ field: 'cost', key: 'cost' });
  if (!amount(d.weight, 1e6)) errors.push({ field: 'weight', key: 'weight' });
  if (d.spell && holdsSpell(d)) {
    if (d.spell.minLevel > d.spell.maxLevel) errors.push({ field: 'spell', key: 'spellLevels' });
    if (d.spell.table.some((r) => !whole(r.dc, 1, 30) || !whole(r.attack, 0, 20)))
      errors.push({ field: 'spell', key: 'spellStats' });
  }
  return errors;
}

export const isMagical = (d: ItemDraft) => d.kind === 'magic' || (d.kind !== 'gear' && d.magical);

/** Magic items can hold a spell; a mundane one too (the Spell Scrolls sold in the shop). */
export const holdsSpell = (d: ItemDraft) => !!d.spell && (d.kind === 'gear' || isMagical(d));

// -- building the item ----------------------------------------------------------------------------

/** The item for a valid form. `previous` is the one being edited: it keeps its id and approval. */
export function buildItem(
  d: ItemDraft,
  ctx: { device: string; now?: Date },
  previous?: CustomItem,
): CustomItem {
  const now = (ctx.now ?? new Date()).toISOString();
  const name = d.name.trim();
  const magic = isMagical(d);
  const effects: ItemEffects = {
    ...(magic && d.kind !== 'magic' && d.bonus ? { bonus: d.bonus } : {}),
    ...(d.kind === 'magic' && d.upgrade ? { upgrade: { ...d.upgrade } } : {}),
    ...(holdsSpell(d) ? { spell: structuredClone(d.spell!) } : {}),
  };
  return {
    id: previous?.id ?? newCustomId(name, Math.random, 'item'),
    type: 'item',
    name,
    edition: '2024',
    source: null,
    description: d.description.trim(),
    url: '',
    category: d.kind === 'gear' ? d.category : d.kind === 'magic' ? 'other' : d.kind,
    cost: d.cost.amount === null ? null : { amount: d.cost.amount, unit: d.cost.unit },
    weight: d.weight,
    ...(d.kind === 'weapon' ? { weapon: buildWeapon(d.weapon) } : {}),
    ...(d.kind === 'weapon' && d.weapon.countsAs ? { countsAs: d.weapon.countsAs } : {}),
    ...(d.kind === 'armor' ? { armor: { ...d.armor } } : {}),
    ...(d.kind === 'shield'
      ? {
          armor: {
            kind: 'shield',
            baseAC: d.shieldAC,
            dexCap: null,
            strength: null,
            stealthDisadvantage: false,
          },
        }
      : {}),
    ...(magic
      ? {
          magic: {
            rarity: d.rarity,
            type: d.kind === 'magic' ? d.magicType : d.kind,
            subtype: null,
            attunement: d.attunement,
            attunementBy: (d.attunement && d.attunementBy.trim()) || null,
          },
        }
      : {}),
    ...(Object.keys(effects).length ? { effects } : {}),
    custom: true,
    dmApproved: previous?.dmApproved ?? false,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    updatedBy: ctx.device,
    ...(d.basedOn ? { basedOn: { ...d.basedOn } } : {}),
  };
}

// -- what the sheet adds up ------------------------------------------------------------------------

export interface EffectLine {
  /** i18n key under hbitem.does.* */
  key: 'weapon' | 'weaponBonus' | 'armor' | 'shield' | 'acBonus' | 'upgrade' | 'spell' | 'nothing';
  n?: number;
}

/** What the sheet works out of an own item, to say so in the form and in the compendium. */
export function effectLines(i: Item): EffectLine[] {
  const out: EffectLine[] = [];
  const e = i.effects ?? {};
  if (i.weapon) out.push({ key: 'weapon' });
  if (i.weapon && e.bonus) out.push({ key: 'weaponBonus', n: e.bonus });
  if (i.armor?.kind === 'shield')
    out.push({ key: 'shield', n: (i.armor.baseAC ?? 0) + (e.bonus ?? 0) });
  else if (i.armor) {
    out.push({ key: 'armor', n: (i.armor.baseAC ?? 0) + (e.bonus ?? 0) });
    if (e.bonus) out.push({ key: 'acBonus', n: e.bonus });
  }
  if (e.upgrade) out.push({ key: 'upgrade', n: e.upgrade.bonus });
  if (e.spell) out.push({ key: 'spell' });
  return out.length ? out : [{ key: 'nothing' }];
}

// -- reading files ---------------------------------------------------------------------------------

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const pick = <T extends string>(list: readonly T[], v: unknown): T | null =>
  list.find((x) => x === v) ?? null;

function readWeapon(raw: Record<string, unknown>): NonNullable<Item['weapon']> {
  return {
    kind: pick(['simple', 'martial'], raw['kind']),
    ranged: raw['ranged'] === true,
    damage: (Array.isArray(raw['damage']) ? raw['damage'] : []).flatMap((d) => {
      const dice = text(obj(d)?.['dice']);
      return /^\d+(d\d+)?$/.test(dice) ? [{ dice, type: text(obj(d)?.['type']) }] : [];
    }),
    properties: strings(raw['properties']),
    range: text(raw['range']) || null,
    mastery: text(raw['mastery']) || null,
  };
}

function readArmor(raw: Record<string, unknown>): NonNullable<Item['armor']> {
  return {
    kind: pick([...ARMOR_KINDS, 'shield'], raw['kind']) ?? 'light',
    baseAC: num(raw['baseAC']),
    dexCap: num(raw['dexCap']),
    strength: num(raw['strength']),
    stealthDisadvantage: raw['stealthDisadvantage'] === true,
  };
}

function readEffects(raw: Record<string, unknown>): ItemEffects {
  const out: ItemEffects = {};
  const bonus = num(raw['bonus']);
  if (bonus) out.bonus = Math.floor(bonus);
  const u = obj(raw['upgrade']);
  if (u)
    out.upgrade = {
      property: text(u['property']),
      bonus: Math.floor(num(u['bonus']) ?? 0),
      rangedOnly: u['rangedOnly'] === true,
      ignoresLoading: u['ignoresLoading'] === true,
      freeAmmo: u['freeAmmo'] === true,
    };
  const s = obj(raw['spell']);
  if (s) {
    const level = (v: unknown, or: number) => Math.min(9, Math.floor(num(v) ?? or));
    out.spell = {
      kind: s['kind'] === 'scroll' ? 'scroll' : 'bound',
      minLevel: level(s['minLevel'], 0),
      maxLevel: level(s['maxLevel'], 9),
      schools: Array.isArray(s['schools']) ? strings(s['schools']) : null,
      table: (Array.isArray(s['table']) ? s['table'] : []).flatMap((r) => {
        const o = obj(r);
        const [l, dc, attack] = [num(o?.['level']), num(o?.['dc']), num(o?.['attack'])];
        return l === null || dc === null || attack === null
          ? []
          : [{ level: l, rarity: text(o!['rarity']), dc, attack }];
      }),
    };
  }
  return out;
}

/** A parsed file as an own item, or null if it isn't one (wrong shape, unsafe id...). */
export function normalizeCustomItem(raw: unknown): CustomItem | null {
  const i = obj(raw);
  if (!i || i['type'] !== 'item') return null;
  const id = text(i['id']);
  const name = text(i['name']).trim();
  if (!isSafeCustomId(id) || !name) return null;
  const w = obj(i['weapon']);
  const a = w ? null : obj(i['armor']);
  const m = obj(i['magic']);
  const effects = readEffects(obj(i['effects']) ?? {});
  const cost = obj(i['cost']);
  const costAmount = num(cost?.['amount']);
  const base = obj(i['basedOn']);
  const countsAs = w ? text(i['countsAs']) : '';
  const stamp = (v: unknown) =>
    typeof v === 'string' && Date.parse(v) ? v : new Date(0).toISOString();
  const weapon = w ? readWeapon(w) : null;
  const armor = a ? readArmor(a) : null;
  const slot = weapon ? 'weapon' : armor ? (armor.kind === 'shield' ? 'shield' : 'armor') : null;
  return {
    id,
    type: 'item',
    name,
    edition: '2024',
    source: null,
    description: text(i['description']),
    url: '',
    category: slot ?? (m ? 'other' : (pick(GEAR_CATEGORIES, i['category']) ?? 'gear')),
    cost: costAmount === null ? null : { amount: costAmount, unit: text(cost!['unit']) || 'gp' },
    weight: num(i['weight']),
    ...(weapon ? { weapon } : {}),
    ...(countsAs ? { countsAs } : {}),
    ...(armor ? { armor } : {}),
    ...(m
      ? {
          magic: {
            rarity: text(m['rarity']) || null,
            type: slot ?? (pick(MAGIC_TYPES, m['type']) || 'wondrous item'),
            subtype: null,
            attunement: m['attunement'] === true,
            attunementBy: text(m['attunementBy']) || null,
          },
        }
      : {}),
    ...(Object.keys(effects).length ? { effects } : {}),
    custom: true,
    dmApproved: i['dmApproved'] === true,
    createdAt: stamp(i['createdAt']),
    updatedAt: stamp(i['updatedAt']),
    updatedBy: text(i['updatedBy']),
    ...(base && text(base['id'])
      ? { basedOn: { id: text(base['id']), name: text(base['name']) || text(base['id']) } }
      : {}),
  };
}

/** Is this official item one the copy has to ask what weapon or armor it is? */
export const needsBase = (item: Item) => !item.custom && gearKind(item) !== null;

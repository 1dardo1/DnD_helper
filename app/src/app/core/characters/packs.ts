import { Character, InventoryEntry } from '../models/character';
import { Item } from '../models/compendium';
import { addItem, uniqueId } from './inventory';

/**
 * Equipment packs (Explorer's Pack, Burglar's Pack...): adding one to an inventory adds what it
 * holds instead of the pack. The contents are read from the item's own English text ("A(n) X's
 * Pack contains the following items: ..."), matched to compendium items by name. Packs already
 * saved in an inventory stay as they are until the player unpacks them.
 */

export interface PackPart {
  /** Matched compendium item, or null (then `name` is kept as a hand-written entry). */
  itemId: string | null;
  /** The compendium name, or the pack's own words for a component that isn't in it. */
  name: string;
  qty: number;
}

/**
 * What the pack holds, or null if the item is not a pack of this kind. `index` is the items by
 * normalised name (itemIndex, core/rules/starting-equipment.ts).
 */
export function packParts(
  item: Pick<Item, 'description'> | null | undefined,
  index: Map<string, Item>,
): PackPart[] | null {
  const list = /\bPack contains the following items:\s*([^.\n]+)/i.exec(item?.description ?? '');
  if (!list) return null;
  return list[1]
    .split(/\s*,\s*(?:and\s+)?|\s+and\s+/)
    .filter((piece) => piece.trim())
    .map((piece) => {
      // "Rope", "10 Torches", "2 flasks of Oil", "10 days of Rations", "5 sheets of Paper"
      const m = /^(?:(\d+)\s+(?:(?:flasks?|days?|sheets?)\s+of\s+)?)?(.+)$/i.exec(piece.trim())!;
      const found = findItem(m[2], index);
      return {
        itemId: found?.id ?? null,
        name: found?.name ?? m[2],
        qty: m[1] ? Number(m[1]) : 1,
      };
    });
}

/** By name, also singular: "Ink Pens", "Torches", "Map or Scroll Cases"; "Ball Bearings" as is. */
function findItem(name: string, index: Map<string, Item>): Item | undefined {
  const n = name.toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
  for (const key of [n, n.replace(/s$/, ''), n.replace(/es$/, ''), n.replace(/ies$/, 'y')]) {
    const hit = index.get(key);
    if (hit) return hit;
  }
  return undefined;
}

/** Adds what `times` packs hold, stacked as any other item added to the inventory. */
export function addPack(
  ch: Character,
  parts: PackPart[],
  items: Map<string, Item>,
  times = 1,
): Character {
  let out = ch;
  for (const p of parts) {
    const item = (p.itemId ? items.get(p.itemId) : null) ?? null;
    for (let n = 0; n < p.qty * times; n++) out = addItem(out, item, p.name);
  }
  return out;
}

/**
 * Opens a pack line of the inventory: the line goes and what all its packs hold comes in. No
 * money changes hands. The contents of a pack of the starting equipment stay 'start' entries, so
 * that editing the character in the wizard rebuilds them instead of adding them a second time.
 */
export function unpackEntry(
  ch: Character,
  entryId: string,
  items: Map<string, Item>,
  index: Map<string, Item>,
): Character {
  const entry = ch.inventory.find((e) => e.id === entryId);
  const parts = entry?.itemId ? packParts(items.get(entry.itemId), index) : null;
  if (!entry || !parts) return ch;
  const without = { ...ch, inventory: ch.inventory.filter((e) => e !== entry) };
  if (entry.source !== 'start') return addPack(without, parts, items, entry.qty);
  const inventory = [...without.inventory];
  for (const p of parts) {
    const i = inventory.findIndex(
      (e) =>
        e.source === 'start' &&
        (p.itemId
          ? e.itemId === p.itemId && !e.baseId && !e.bonus && !e.onEntryId
          : !e.itemId && e.name === p.name),
    );
    if (i >= 0) inventory[i] = { ...inventory[i], qty: inventory[i].qty + p.qty * entry.qty };
    else
      inventory.push({
        id: uniqueId(inventory, p.itemId ?? p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')),
        itemId: p.itemId,
        name: p.itemId ? '' : p.name,
        qty: p.qty * entry.qty,
        equipped: false,
        source: 'start',
      });
  }
  return { ...ch, inventory };
}

/**
 * Texts the player may have on a pack line (its own name, notes...), which the contents cannot
 * carry: they are shown before unpacking.
 */
export function packLineNotes(entry: InventoryEntry): string[] {
  const own = new Set(['id', 'itemId', 'source']);
  return Object.entries(entry).flatMap(([key, value]) =>
    !own.has(key) && typeof value === 'string' && value.trim() ? [value.trim()] : [],
  );
}

/** "Backpack, Bedroll, 2 × Oil...", with the names as `nameOf` shows them. */
export function packSummary(
  parts: PackPart[],
  nameOf: (name: string) => string,
  times = 1,
): string {
  return parts
    .map((p) => (p.qty * times > 1 ? `${p.qty * times} × ` : '') + nameOf(p.name))
    .join(', ');
}

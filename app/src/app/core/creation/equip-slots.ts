import { gearOf } from '../characters/magic-base';
import { toggleEquip } from '../characters/inventory';
import { Character } from '../models/character';
import { Item } from '../models/compendium';
import { proficientWith } from '../rules/attacks';

/**
 * What the wizard's "Equip" screen offers: the armor, the shields and the weapons the character
 * carries, each with whether it is worn or in hand and whether the character is proficient with
 * it (from the sheet's proficiencies, as the rules engine works them out). Not proficient is shown,
 * not hidden: the player may still wear it, with the drawbacks of the rules. Pure, with its tests.
 *
 * The character model only says whether an entry is equipped (`InventoryEntry.equipped`): there
 * is no main or off hand to choose.
 */

export interface EquipOption {
  /** Inventory entry id. */
  id: string;
  item: Item;
  /** The mundane item it is (the item itself, or a magic item's chosen base); null: not chosen. */
  base: Item | null;
  equipped: boolean;
  /** null: unknown (a magic item whose base is still to be chosen, or no sheet yet). */
  proficient: boolean | null;
}

export interface EquipOptions {
  armor: EquipOption[];
  shields: EquipOption[];
  weapons: EquipOption[];
}

export interface Proficiencies {
  armor: string[];
  weapons: string[];
}

/** "Light armor", "Shields"... (the sheet's armor proficiencies) cover this kind of armor. */
export function armorProficient(armor: readonly string[], kind: string): boolean {
  const want = kind.toLowerCase() === 'shield' ? 'shields' : `${kind.toLowerCase()} armor`;
  return armor.some((a) => a.toLowerCase() === want);
}

export function equipOptions(
  ch: Character,
  items: Map<string, Item>,
  profs: Proficiencies | null,
): EquipOptions {
  const out: EquipOptions = { armor: [], shields: [], weapons: [] };
  for (const e of ch.inventory) {
    const item = e.itemId ? items.get(e.itemId) : undefined;
    const gear = gearOf(e, item, items);
    if (!item || !gear) continue;
    const base = gear.base;
    const option = { id: e.id, item, base, equipped: e.equipped };
    if (gear.kind === 'armor' || gear.kind === 'shield') {
      const proficient =
        profs && base?.armor ? armorProficient(profs.armor, base.armor.kind) : null;
      out[gear.kind === 'armor' ? 'armor' : 'shields'].push({ ...option, proficient });
    } else if (gear.kind === 'weapon') {
      // arrows, bolts... are weapons in the data but nothing to hold
      if (base && !base.weapon?.damage.length) continue;
      const proficient = profs && base ? proficientWith(profs.weapons, base) : null;
      out.weapons.push({ ...option, proficient });
    }
  }
  return out;
}

/** Use this shield (an inventory entry id; null: none), and only this one. */
export function wearShieldEntry(
  ch: Character,
  id: string | null,
  items: Map<string, Item>,
): Character {
  const shields = equipOptions(ch, items, null).shields;
  let c = ch;
  for (const s of shields) if (s.equipped && s.id !== id) c = toggleEquip(c, s.id, items);
  const chosen = shields.find((s) => s.id === id);
  if (chosen && !chosen.equipped) c = toggleEquip(c, chosen.id, items);
  return c;
}

/** Take a weapon in hand or put it away. */
export function holdWeapon(
  ch: Character,
  id: string,
  on: boolean,
  items: Map<string, Item>,
): Character {
  const entry = ch.inventory.find((e) => e.id === id);
  return !entry || entry.equipped === on ? ch : toggleEquip(ch, id, items);
}

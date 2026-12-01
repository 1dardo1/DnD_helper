import { spellCasters, spellsByClassOf, spellsOf } from '../creation/spell-choices';
import { Character } from '../models/character';
import { Ability, Spell } from '../models/compendium';
import { Attack, shiftDamage } from './attacks';
import { RulesData } from './engine';
import { Sheet } from './sheet';

/** A cantrip the character knows, with the numbers of whoever casts it (a class or a feat). */
export interface KnownCantrip {
  spell: Spell;
  ability: Ability;
  attack: number;
  saveDc: number;
}

/** A weapon the weapon cantrip can be cast with (a row of the attacks table). */
export interface CantripWeapon {
  entryId: string;
  /** English name of the weapon. */
  name: string;
  equipped: boolean;
  /** Why it can't be used: 'notProficient' (True Strike) or 'notMelee' (the Blades); null = it can. */
  blocked: 'notProficient' | 'notMelee' | null;
}

/** One line of the cantrips table under the weapon attacks. */
export interface CantripAttack {
  id: string;
  /** English name of the spell. */
  name: string;
  /** Spell attack, saving throw, or an attack with a weapon (True Strike, Booming Blade...). */
  kind: 'attack' | 'save' | 'weapon';
  /** Bonus to the attack roll (spell attack, or the weapon attack); null for a save. */
  bonus: number | null;
  /** Ability of the attack roll (weapon cantrips: the weapon's or the spellcasting one). */
  ability: Ability;
  save: { ability: Ability; dc: number } | null;
  /** Damage on a hit ("2d10", the weapon's "1d8+3"); '' when it deals none of its own. */
  damage: string;
  /** English damage type ('' = of a type you choose). */
  damageType: string;
  /** The other damage of a save cantrip (Toll the Dead: 1d12 if the target is missing HP). */
  altDamage: string | null;
  /** Damage of the weapon held with two hands (Versatile), adapted the same way. */
  versatile: string | null;
  /** Extra damage of the spell on a hit, on top of the weapon's ("1d8 Thunder"). */
  extra: { dice: string; type: string } | null;
  /** The weapon's reach (feet) and range ("80/320") for a weapon cantrip. */
  reach: number | null;
  range: string | null;
  /** The spell's range text (English: "120 feet") for the others. */
  spellRange: string | null;
  /** Weapons it can be cast with, and the one shown (weapon cantrips only). */
  weapons: CantripWeapon[];
  weaponId: string | null;
  /** UI text id (sheet.cantrip.note.*) and parameters. */
  notes: { id: string; params?: Record<string, string | number> }[];
}

/** Every cantrip the character knows: picked for a class, or given by a feat, species... */
export function knownCantrips(
  sheet: Sheet,
  character: Character,
  data: Pick<RulesData, 'classes' | 'subclasses'>,
  spells: ReadonlyMap<string, Spell>,
): KnownCantrip[] {
  const out: KnownCantrip[] = [];
  const seen = new Set<string>();
  const by = spellsByClassOf(
    character.choices,
    spellCasters(character, data.classes, data.subclasses),
    spells,
  );
  for (const sc of sheet.spellcasting.classes) {
    for (const id of spellsOf(by, sc.classId)) {
      const spell = spells.get(id);
      if (!spell || spell.level !== 0 || seen.has(id)) continue;
      seen.add(id);
      out.push({ spell, ability: sc.ability, attack: sc.attack, saveDc: sc.saveDc });
    }
  }
  for (const fs of sheet.featSpells) {
    const spell = spells.get(fs.id);
    if (!spell || spell.level !== 0 || seen.has(fs.id)) continue;
    seen.add(fs.id);
    out.push({ spell, ability: fs.ability, attack: fs.attack, saveDc: fs.saveDc });
  }
  return out;
}

const ABILITY: Record<string, Ability> = {
  strength: 'STR',
  dexterity: 'DEX',
  constitution: 'CON',
  intelligence: 'INT',
  wisdom: 'WIS',
  charisma: 'CHA',
};
const SAVE = /\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+saving\s+throw/i;
const SPELL_ATTACK = /\b(melee|ranged) spell attack/i;
/** "1d10 Fire damage", "1d8 damage of a type you choose". */
const DICE_DAMAGE =
  /\b(\d+d\d+)\s+(?:(Acid|Bludgeoning|Cold|Fire|Force|Lightning|Necrotic|Piercing|Poison|Psychic|Radiant|Slashing|Thunder)\s+)?damage/gi;
/** "bludgeoning damage equal to 1d6 + your spellcasting ability modifier" (Magic Stone). */
const DAMAGE_EQUAL = /\b(\w+) damage equal to (\d+d\d+)( \+ your spellcasting ability modifier)?/i;
const WEAPON_CANTRIP = /\bthe weapon used in the spell's casting\b/i;

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `${n}` : '');
const lower = (s: string | undefined) => (s ?? '').toLowerCase();

/**
 * Upgrades of a cantrip by character level, from its text: "levels 5 (2d10), 11 (3d10), and 17
 * (4d10)", "5th level (2d10)", "levels 5 (2d8 or 2d12)": the dice at each level, in order.
 */
export function cantripSteps(
  upgrade: string | null | undefined,
): { level: number; dice: string[] }[] {
  const out: { level: number; dice: string[] }[] = [];
  for (const m of (upgrade ?? '').matchAll(/\b(\d+)(?:st|nd|rd|th)?(?:\s+level)?\s*\(([^)]+)\)/g)) {
    const dice = [...m[2].matchAll(/\d+d\d+/g)].map((d) => d[0]);
    if (dice.length) out.push({ level: Number(m[1]), dice });
  }
  return out;
}

/** The dice of a cantrip at a character level (base dice, raised by its upgrade text). */
function scaled(base: string[], upgrade: string | null | undefined, level: number): string[] {
  let dice = base;
  for (const s of cantripSteps(upgrade)) if (level >= s.level) dice = s.dice;
  return dice;
}

/**
 * The cantrips that attack or deal damage, as lines under the weapon attacks. Weapon cantrips
 * (True Strike, Booming Blade, Green-Flame Blade) are worked out with one of the weapons of the
 * attacks table: picks[spellId] is the inventory entry chosen (else the first equipped one).
 */
export function cantripAttacks(
  sheet: Sheet,
  cantrips: readonly KnownCantrip[],
  attacks: readonly Attack[],
  picks: Readonly<Record<string, string>> = {},
): CantripAttack[] {
  const level = sheet.totalLevel;
  const out: CantripAttack[] = [];
  for (const c of cantrips) {
    const text = c.spell.description ?? '';
    const row = WEAPON_CANTRIP.test(text)
      ? weaponCantrip(sheet, c, attacks, picks[c.spell.id])
      : spellCantrip(c, level, sheet.abilities[c.ability].modifier);
    if (row) out.push(row);
  }
  return out;
}

function spellCantrip(c: KnownCantrip, level: number, spellMod: number): CantripAttack | null {
  const { spell } = c;
  const text = spell.description ?? '';
  const attack = SPELL_ATTACK.test(text);
  const save = SAVE.exec(text);
  if (!attack && !save) return null;
  const found = [...text.matchAll(DICE_DAMAGE)];
  let dice = found.map((m) => m[1]);
  let type = found[0]?.[2] ?? '';
  let plusMod = 0;
  if (!dice.length) {
    const eq = DAMAGE_EQUAL.exec(text);
    if (!eq) return null;
    dice = [eq[2]];
    type = eq[1];
    if (eq[3]) plusMod = spellMod;
  }
  const [damage, alt] = scaled(dice, spell.higherLevels, level);
  const notes: CantripAttack['notes'] = [];
  // Eldritch Blast: "two beams at level 5, three beams at level 11, and four beams at level 17"
  let beams = 1;
  for (const m of (spell.higherLevels ?? '').matchAll(/\b(two|three|four) beams at level (\d+)/gi))
    if (level >= Number(m[2])) beams = { two: 2, three: 3, four: 4 }[lower(m[1])] ?? beams;
  if (beams > 1) notes.push({ id: 'beams', params: { n: beams } });
  if (!type) notes.push({ id: 'anyType' });
  if (alt) notes.push({ id: 'altDamage', params: { dmg: alt } });
  return {
    id: spell.id,
    name: spell.name,
    kind: attack ? 'attack' : 'save',
    bonus: attack ? c.attack : null,
    ability: c.ability,
    save: !attack && save ? { ability: ABILITY[lower(save[1])], dc: c.saveDc } : null,
    damage: plusMod ? `${damage}${signed(plusMod)}` : damage,
    damageType: lower(type),
    altDamage: alt ?? null,
    versatile: null,
    extra: null,
    reach: null,
    range: null,
    spellRange: spell.range ?? null,
    weapons: [],
    weaponId: null,
    notes,
  };
}

/**
 * True Strike, Booming Blade, Green-Flame Blade: an attack with a weapon of the attacks table,
 * with what the spell changes on it, read from its text.
 */
function weaponCantrip(
  sheet: Sheet,
  c: KnownCantrip,
  attacks: readonly Attack[],
  pick: string | undefined,
): CantripAttack {
  const { spell } = c;
  const text = spell.description ?? '';
  const upgrade = spell.higherLevels ?? '';
  const level = sheet.totalLevel;
  const mod = (a: Ability) => sheet.abilities[a].modifier;
  // "make a melee attack with it": a melee weapon; "a weapon with which you have proficiency"
  const melee = /\bmake a melee attack with it\b/i.test(text);
  const proficient = /with which you have proficiency/i.test(spell.components?.material ?? '');
  // every weapon of the inventory, the ones the spell can't use marked (shown, not hidden)
  const blockedOf = (a: Attack): CantripWeapon['blocked'] =>
    melee && a.reach === null ? 'notMelee' : proficient && !a.proficient ? 'notProficient' : null;
  const inventory = attacks.filter((a) => !!a.entryId);
  const usable = inventory.filter((a) => !blockedOf(a));
  const weapons: CantripWeapon[] = inventory.map((a) => ({
    entryId: a.entryId,
    name: a.name,
    equipped: a.equipped,
    blocked: blockedOf(a),
  }));
  const chosen =
    usable.find((a) => a.entryId === pick) ?? usable.find((a) => a.equipped) ?? usable[0] ?? null;
  const notes: CantripAttack['notes'] = [];
  let bonus: number | null = null;
  let damage = '';
  let versatile: string | null = null;
  let ability = c.ability;
  let damageType = '';
  if (chosen) {
    bonus = chosen.bonus;
    damage = chosen.damage;
    versatile = chosen.versatile;
    ability = chosen.ability;
    damageType = chosen.damageType;
    // True Strike: "uses your spellcasting ability for the attack and damage rolls instead of
    // using Strength or Dexterity" (Rage only goes on attacks that use Strength)
    if (/uses your spellcasting ability for the attack and damage rolls/i.test(text)) {
      const delta = mod(c.ability) - mod(chosen.ability);
      const rage = Number(chosen.notes.find((n) => n.id === 'rageOn')?.params?.['n'] ?? 0);
      bonus += delta;
      damage = shiftDamage(damage, delta - rage);
      versatile = versatile ? shiftDamage(versatile, delta - rage) : null;
      ability = c.ability;
    }
  }
  // "it can be Radiant damage or the weapon's normal damage type (your choice)"
  const orType = /can be (\w+) damage or the weapon's normal damage type/i.exec(text);
  if (orType) notes.push({ id: 'orType', params: { type: lower(orType[1]) } });

  // extra damage on a hit and the damage of the second effect, by level
  let extra: CantripAttack['extra'] = null;
  // True Strike: "deals extra Radiant damage when you reach levels 5 (1d6), 11 (2d6), and 17 (3d6)"
  const extraType = /\bextra (\w+) damage when you reach levels?\b/i.exec(upgrade);
  if (extraType) {
    const [dice] = scaled([], upgrade, level);
    if (dice) extra = { dice, type: lower(extraType[1]) };
  }
  // Booming / Green-Flame Blade: "At 5th level, the melee attack deals an extra 1d8 thunder
  // damage ... and the damage ... increases to 2d8. Both damage rolls increase by 1d8 at 11th
  // level (2d8 and 3d8) and again at 17th level (3d8 and 4d8)."
  const first = /At (\d+)\w* level, the melee attack deals an extra (\d+d\d+) (\w+) damage/i.exec(
    upgrade,
  );
  let riderDice: string | null = null;
  if (first) {
    const steps: { level: number; hit: string; rider: string | null }[] = [
      {
        level: Number(first[1]),
        hit: first[2],
        rider: /increases to (\d+d\d+)/i.exec(upgrade)?.[1] ?? null,
      },
    ];
    for (const m of upgrade.matchAll(/(\d+)\w* level \((\d+d\d+) and (\d+d\d+)\)/g))
      steps.push({ level: Number(m[1]), hit: m[2], rider: m[3] });
    for (const s of steps)
      if (level >= s.level) {
        extra = { dice: s.hit, type: lower(first[3]) };
        riderDice = s.rider;
      }
  }
  // the second effect: "If the target willingly moves 5 feet or more ... takes 1d8 thunder
  // damage"; "green fire ... The second creature takes fire damage equal to your spellcasting
  // ability modifier"
  const moved = /willingly moves (\d+) feet or more[^.]*takes (\d+d\d+) (\w+) damage/i.exec(text);
  if (moved)
    notes.push({
      id: 'moveRider',
      params: { ft: moved[1], dmg: riderDice ?? moved[2], type: lower(moved[3]) },
    });
  const leap = /takes (\w+) damage equal to your spellcasting ability modifier/i.exec(text);
  if (leap && /different creature/i.test(text)) {
    const m = mod(c.ability);
    notes.push({
      id: 'leapRider',
      params: {
        dmg: riderDice ? `${riderDice}${signed(m)}` : `${Math.max(0, m)}`,
        type: lower(leap[1]),
      },
    });
  }
  if (!chosen) notes.push({ id: melee ? 'noMeleeWeapon' : 'noWeapon' });
  return {
    id: spell.id,
    name: spell.name,
    kind: 'weapon',
    bonus,
    ability,
    save: null,
    damage,
    damageType,
    altDamage: null,
    versatile,
    extra,
    reach: chosen?.reach ?? null,
    range: chosen?.range ?? null,
    spellRange: null,
    weapons,
    weaponId: chosen?.entryId ?? null,
    notes,
  };
}

import { Ability, Item } from '../models/compendium';
import { activeOnes, stateOn } from './active-states';
import { Sheet } from './sheet';

/** One line of the attacks table. */
export interface Attack {
  /** Inventory entry id ('' for a synthetic row: the unarmed strike or a Psychic Blade). */
  entryId: string;
  /** English name of the weapon (shown with the data texts). */
  name: string;
  /** UI text key for the name of a synthetic row (entryId ''); null for an inventory weapon. */
  nameKey: string | null;
  ability: Ability;
  /** Attack roll bonus: ability modifier + proficiency bonus when proficient. */
  bonus: number;
  proficient: boolean;
  /** "1d8+3", plus the damage type (English, for the glossary). */
  damage: string;
  damageType: string;
  /** Damage when wielded with two hands (Versatile), if any. */
  versatile: string | null;
  /** Reach in feet for melee, "normal/long" in feet for ranged and thrown. */
  reach: number | null;
  range: string | null;
  /** Properties without their parenthesised details ("Finesse", "Thrown"...). */
  properties: string[];
  mastery: string | null;
  equipped: boolean;
  /** English name of the weapon a magic weapon is based on ("Longsword" for a Vorpal Sword). */
  base: string | null;
  /** Magic bonus already added to the attack roll and the damage (0 for plain weapons). */
  magic: number;
  /** Upgrades of the weapon from other magic items (Repeating Shot). */
  upgrades: AttackUpgrade[];
  /** Effects the line already includes or that go with it (fighting styles...): UI text id and parameters. */
  notes: { id: string; params?: Record<string, string | number> }[];
}

/** What an upgrade does to one attack line. */
export interface AttackUpgrade {
  /** English name of the upgrade. */
  name: string;
  plus: number;
  /** Its bonus is already in the attack and damage of the line (else only for ranged use). */
  applied: boolean;
  /** The weapon has Loading and the upgrade ignores it. */
  ignoresLoading: boolean;
  freeAmmo: boolean;
}

/** What the attacks table needs of an inventory entry. */
export interface WeaponEntry {
  id: string;
  equipped: boolean;
  /** The weapon whose damage, properties and mastery it has: the base of a magic weapon. */
  item: Item;
  /** What the line is called when it isn't the weapon's name (the user's own weapons). */
  title?: string;
  /** A magic weapon (Weapon +1, Vorpal Sword...): the item itself and its bonus. */
  magic?: { item: Item; bonus: number };
  /** Upgrades put on this weapon (core/characters/enhancement.ts). */
  upgrades?: {
    item: Item;
    bonus: number;
    rangedOnly: boolean;
    ignoresLoading: boolean;
    freeAmmo: boolean;
  }[];
}

const prop = (item: Item, name: string) =>
  item.weapon?.properties.find((p) => p.toLowerCase().startsWith(name.toLowerCase())) ?? null;

/**
 * Proficiency with a weapon from the sheet's weapon proficiencies: "Simple weapons", "Martial
 * weapons", "Martial weapons that have the Finesse or Light property", or the weapon's name.
 */
export function proficientWith(weapons: string[], item: Item): boolean {
  const kind = item.weapon?.kind;
  const name = item.name.toLowerCase();
  return weapons.some((w) => {
    const t = w.toLowerCase();
    if (t.includes(name)) return true;
    if (kind === 'simple' && /simple weapons/.test(t)) return true;
    if (kind !== 'martial' || !/martial weapons/.test(t)) return false;
    // "Melee Martial weapons without the Two-Handed or Heavy property" (Bladesinger)
    if (/^melee /.test(t) && item.weapon?.ranged) return false;
    const without = /without the (.+?) property/.exec(t);
    if (without && without[1].split(/\s+or\s+/).some((p) => !!prop(item, p.trim()))) return false;
    if (without) return true;
    const needs = [...t.matchAll(/\b(finesse|light)\b/g)].map((m) => m[1]);
    return needs.length === 0 || needs.some((p) => !!prop(item, p));
  });
}

/** "1d8+3" with its modifier moved by delta: "1d8+5". */
export function shiftDamage(damage: string, delta: number): string {
  const m = /^(\d+d\d+)([+-]\d+)?$/.exec(damage);
  if (!m) return damage;
  return `${m[1]}${signed(Number(m[2] ?? 0) + delta)}`;
}

/** Damage dice ("1d8+3") or a flat number ("3") plus n. */
const addFlat = (damage: string, n: number) =>
  /^\d+$/.test(damage) ? `${Number(damage) + n}` : shiftDamage(damage, n);

const faces = (dice: string) => Number(/d(\d+)/.exec(dice)?.[1] ?? 1);

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `${n}` : '');

/**
 * Attacks with the weapons of the inventory, plus the unarmed strike. Melee weapons use STR,
 * ranged ones DEX, and Finesse weapons the higher of the two.
 */
export function attacksFor(sheet: Sheet, weapons: WeaponEntry[]): Attack[] {
  const mod = (a: Ability) => sheet.abilities[a].modifier;
  const pb = sheet.proficiencyBonus;
  const out: Attack[] = [];
  for (const { id, equipped, item, title, magic, upgrades = [] } of weapons) {
    const w = item.weapon;
    if (!w) continue;
    const combat = sheet.combat;
    const notes: Attack['notes'] = [];
    // Martial Arts: Monk weapons are Simple Melee weapons without Two-Handed or Heavy
    const monkBase =
      !!combat?.martialArts &&
      !w.ranged &&
      (w.kind === 'simple' || item.name === 'Shortsword') &&
      !prop(item, 'two-handed') &&
      !prop(item, 'heavy');
    // Kensei Weapons: "Weapons of the chosen types are monk weapons for you"
    const monkWeapon =
      monkBase || (!!combat?.martialArts && !!combat.monkWeapons?.includes(item.name));
    let ability: Ability =
      prop(item, 'finesse') || monkBase || (monkWeapon && !w.ranged)
        ? mod('DEX') > mod('STR')
          ? 'DEX'
          : 'STR'
        : w.ranged
          ? 'DEX'
          : 'STR';
    const proficient = proficientWith(sheet.proficiencies.weapons, item);
    // Arcane Empowerment (a magic weapon) / Bladework (a proficient weapon, in the Bladesong):
    // Intelligence instead of Strength or Dexterity, when it is better; with the state off, a note
    // with the line it would have (added below, once the line is built)
    let intOff: string | null = null;
    for (const x of combat?.intWeapons ?? []) {
      if ((x.only === 'magic' ? !magic : !proficient) || mod('INT') <= mod(ability)) continue;
      const id = x.only === 'magic' ? 'arcaneEmpowerment' : 'bladework';
      if (x.state && !stateOn(combat?.states, x.state)) {
        intOff = `${id}Off`;
        continue;
      }
      ability = 'INT';
      intOff = null;
      notes.push({ id });
    }
    const m = mod(ability);
    // an upgrade for ranged attacks does not reach the melee use of a Thrown weapon
    const ups: AttackUpgrade[] = upgrades.map((u) => ({
      name: u.item.name,
      plus: u.bonus,
      applied: !u.rangedOnly || !!w.ranged,
      ignoresLoading: u.ignoresLoading && !!prop(item, 'loading'),
      freeAmmo: u.freeAmmo,
    }));
    const plus = (magic?.bonus ?? 0) + ups.reduce((n, u) => n + (u.applied ? u.plus : 0), 0);
    // Archery: +2 to attack rolls with Ranged weapons; Dueling: +2 damage with one hand
    const styleAttack = w.ranged ? (combat?.rangedAttack ?? 0) : 0;
    if (styleAttack) notes.push({ id: 'archery', params: { n: styleAttack } });
    const oneHanded = !w.ranged && !prop(item, 'two-handed');
    const dueling = oneHanded ? (combat?.duelingDamage ?? 0) : 0;
    if (dueling) notes.push({ id: 'dueling', params: { n: dueling } });
    const thrownStyle = prop(item, 'thrown') ? (combat?.thrownDamage ?? 0) : 0;
    if (thrownStyle) notes.push({ id: 'thrown', params: { n: thrownStyle } });
    let dice = w.damage[0]?.dice ?? '1';
    if (monkWeapon && combat?.martialArts && faces(combat.martialArts) > faces(dice)) {
      dice = combat.martialArts;
      notes.push({ id: 'martial', params: { die: dice } });
    }
    const versatileDie = /\(([^)]+)\)/.exec(prop(item, 'versatile') ?? '')?.[1] ?? null;
    const thrown = /(\d+\/\d+)/.exec(prop(item, 'thrown') ?? '')?.[1] ?? null;
    if (intOff) {
      const delta = mod('INT') - m;
      notes.push({
        id: intOff,
        params: {
          hit: signed(m + plus + styleAttack + (proficient ? pb : 0) + delta) || '+0',
          dmg: `${dice}${signed(m + plus + dueling + delta)}`,
        },
      });
    }
    out.push({
      entryId: id,
      name: title ?? (magic ? magic.item.name : item.name),
      nameKey: null,
      ability,
      bonus: m + plus + styleAttack + (proficient ? pb : 0),
      proficient,
      damage: `${dice}${signed(m + plus + dueling)}`,
      damageType: w.damage[0]?.type ?? '',
      versatile: versatileDie ? `${versatileDie}${signed(m + plus + dueling)}` : null,
      reach: w.ranged ? null : prop(item, 'reach') ? 10 : 5,
      range: w.ranged ? w.range : thrown,
      properties: w.properties.map((p) => p.replace(/\s*\(.*$/, '')),
      // only the kinds of weapon the player chose for Weapon Mastery show its mastery property
      mastery: combat?.masteryChosen?.includes(item.id) ? w.mastery : null,
      equipped,
      base: (title ?? magic?.item.name ?? item.name) === item.name ? null : item.name,
      magic: plus,
      upgrades: ups,
      notes,
    });
  }
  // equipped weapons first
  out.sort((a, b) => Number(b.equipped) - Number(a.equipped));
  const combat = sheet.combat;
  const unarmedAbility: Ability = combat?.martialArts && mod('DEX') > mod('STR') ? 'DEX' : 'STR';
  const str = mod(unarmedAbility);
  const notes: Attack['notes'] = [];
  // states that change the Unarmed Strike (Arms of the Astral Self: Wisdom and Force damage;
  // Hybrid Transformation: Dexterity and 1d6): the better ability and die
  let fistAbility: Ability = unarmedAbility;
  let fistType = combat?.unarmedType ?? 'bludgeoning';
  // Martial Arts die, or Unarmed Fighting (1d6, 1d8 with no weapon or shield), or 1 + STR
  let unarmedDie: string | null = null;
  if (combat?.martialArts) {
    unarmedDie = combat.martialArts;
    notes.push({ id: 'martial', params: { die: unarmedDie } });
  }
  if (combat?.unarmedFighting && faces('1d6') > faces(unarmedDie ?? '1d1')) {
    unarmedDie = '1d6';
    notes.push({ id: 'unarmedFighting' });
  }
  for (const state of activeOnes(combat?.states))
    for (const { unarmed } of state.changes) {
      if (!unarmed) continue;
      if (unarmed.ability && mod(unarmed.ability) > mod(fistAbility)) fistAbility = unarmed.ability;
      if (unarmed.die && faces(unarmed.die) > faces(unarmedDie ?? '1d1')) unarmedDie = unarmed.die;
      if (unarmed.type) fistType = unarmed.type;
      notes.push({ id: 'stateUnarmed', params: { from: state.source } });
    }
  const fist = mod(fistAbility);
  out.push({
    entryId: '',
    name: 'Unarmed Strike',
    nameKey: 'sheet.unarmedStrike',
    ability: fistAbility,
    bonus: fist + pb,
    proficient: true,
    damage: unarmedDie ? `${unarmedDie}${signed(fist)}` : `${Math.max(0, 1 + fist)}`,
    damageType: fistType,
    versatile: null,
    reach: 5,
    range: null,
    properties: [],
    mastery: null,
    equipped: true,
    base: null,
    magic: 0,
    upgrades: [],
    notes,
  });
  // claws, bite, horns...: Unarmed Strikes whose damage the species trait states
  for (const w of combat?.naturalWeapons ?? []) {
    const dmgMod = w.ability === 'STR' ? str : mod(w.ability);
    out.push({
      entryId: '',
      name: w.name,
      nameKey: null,
      ability: unarmedAbility,
      bonus: str + pb,
      proficient: true,
      damage: `${w.dice}${signed(dmgMod)}`,
      damageType: w.type,
      versatile: null,
      reach: 5,
      range: null,
      properties: [],
      mastery: null,
      equipped: true,
      base: null,
      magic: 0,
      upgrades: [],
      notes: [{ id: 'naturalWeapon' }],
    });
  }
  // Form of the Beast: "when you enter your rage ... you manifest a natural weapon. It counts as a
  // simple melee weapon for you, and you add your Strength modifier to the attack and damage"
  if (stateOn(combat?.states, 'rage')) {
    const simple = sheet.proficiencies.weapons.some((w) => /simple weapons/i.test(w));
    for (const w of combat?.beastWeapons ?? []) {
      const notes: Attack['notes'] = [{ id: 'beastForm' }];
      if (w.heals) notes.push({ id: 'beastBite', params: { n: pb } });
      if (w.extraAttack) notes.push({ id: 'beastClaws' });
      if (w.acReaction) notes.push({ id: 'beastTail' });
      if (combat?.beastMagical) notes.push({ id: 'beastMagical' });
      out.push({
        entryId: '',
        name: w.name,
        nameKey: null,
        ability: 'STR',
        bonus: mod('STR') + (simple ? pb : 0),
        proficient: simple,
        damage: `${w.dice}${signed(mod('STR'))}`,
        damageType: w.type,
        versatile: null,
        reach: w.reach ? 10 : 5,
        range: null,
        properties: w.reach ? ['Reach'] : [],
        mastery: null,
        equipped: true,
        base: null,
        magic: 0,
        upgrades: [],
        notes,
      });
    }
  }
  out.push(...psychicBladesFor(sheet, weapons));
  addRowNotes(sheet, out);
  addStateChanges(sheet, out);
  return out;
}

/**
 * Notes that go on every attack line: the critical hit range of the Champion, and the extra
 * Radiant damage of the Paladin's Radiant Strikes on Melee weapons and Unarmed Strikes.
 */
function addRowNotes(sheet: Sheet, rows: Attack[]): void {
  const combat = sheet.combat;
  if (!combat) return;
  const radiant = !!combat.notes?.some((n) => n.id === 'radiantStrikes');
  // Rage: "When you make an attack using Strength—with either a weapon or an Unarmed Strike—and
  // deal damage to the target, you gain a bonus to the damage" (only while it's on)
  const rage = stateOn(combat.states, 'rage') ? (combat.rageDamage ?? 0) : 0;
  for (const a of rows) {
    if (rage && a.ability === 'STR') {
      a.damage = addFlat(a.damage, rage);
      if (a.versatile) a.versatile = addFlat(a.versatile, rage);
      a.notes.push({ id: 'rageOn', params: { n: rage } });
    }
    if (combat.critRange && combat.critRange < 20)
      a.notes.push({ id: 'crit', params: { n: combat.critRange } });
    // a Melee weapon or an Unarmed Strike (they have a reach), not a ranged weapon
    if (radiant && a.reach !== null) a.notes.push({ id: 'radiantStrikesRow' });
    // Pact of the Blade: the bonded weapon may use Charisma for attack and damage
    if (combat.pactBlade && a.entryId && a.reach !== null && !a.properties.includes('Ammunition')) {
      const cha = sheet.abilities.CHA.modifier;
      const own = sheet.abilities[a.ability].modifier;
      const hit = a.bonus - own + cha + (a.proficient ? 0 : sheet.proficiencyBonus);
      a.notes.push({
        id: 'pactBlade',
        params: { hit: signed(hit) || '+0', dmg: shiftDamage(a.damage, cha - own) },
      });
    }
  }
}

/**
 * What the states that are on change in each attack: the numbers go in the line, with a note that
 * says which state they come from; what is rolled apart or has a limit per turn is only a note.
 */
function addStateChanges(sheet: Sheet, rows: Attack[]): void {
  for (const state of activeOnes(sheet.combat?.states)) {
    const from = state.source;
    // of several reaches of the same state, the longest (Demiurgic Colossus over Giant's Havoc)
    const reach = Math.max(0, ...state.changes.map((c) => c.reach ?? 0));
    // the weapon picked, or the only melee one held
    const held = rows.filter((a) => a.entryId && a.equipped && a.reach !== null);
    const picked =
      held.find((a) => a.entryId === state.weapon) ?? (held.length === 1 ? held[0] : null);
    for (const a of rows) {
      const melee = a.reach !== null;
      const unarmed = a.nameKey === 'sheet.unarmedStrike';
      if (reach && a.reach !== null) {
        a.reach += reach;
        a.notes.push({ id: 'stateReach', params: { n: reach, from } });
      }
      for (const c of state.changes) {
        if (c.meleeDamage && melee) {
          a.damage = addFlat(a.damage, c.meleeDamage);
          if (a.versatile) a.versatile = addFlat(a.versatile, c.meleeDamage);
          a.notes.push({ id: 'stateDamage', params: { n: c.meleeDamage, from } });
        }
        if (unarmed && c.unarmedReach) {
          a.reach! += c.unarmedReach;
          a.notes.push({ id: 'stateReach', params: { n: c.unarmedReach, from } });
        }
        if (unarmed && c.unarmedHit) {
          a.bonus += c.unarmedHit;
          a.notes.push({ id: 'stateHit', params: { n: c.unarmedHit, from } });
        }
        if (c.meleeCrit && melee && !a.notes.some((n) => n.id === 'crit'))
          a.notes.push({ id: 'crit', params: { n: c.meleeCrit } });
        const adv = c.advantage?.attacks;
        if (adv && (adv === 'STR' ? a.ability === 'STR' : !!a.entryId))
          a.notes.push({ id: 'stateAdvantage', params: { from } });
        if (c.extra && (c.extra.on === 'any' || melee))
          a.notes.push({
            id: c.extra.type ? 'stateExtraType' : 'stateExtra',
            params: { dice: c.extra.dice, from, ...(c.extra.type ? { type: c.extra.type } : {}) },
          });
        if (c.weapon && a === picked) {
          if (c.weapon.hit) {
            a.bonus += c.weapon.hit;
            a.notes.push({ id: 'stateHit', params: { n: c.weapon.hit, from } });
          }
          if (c.weapon.extra)
            a.notes.push({ id: 'stateWeaponExtra', params: { dice: c.weapon.extra, from } });
          if (c.weapon.range) a.range ??= c.weapon.range;
        }
      }
    }
  }
}

/**
 * Soulknife Rogue 3+ (Psychic Blades): a Simple Melee weapon manifested on the Attack action or
 * an Opportunity Attack, 1d6 Psychic + the attack's ability modifier, Finesse and Thrown (range
 * 60/120 ft), Vex mastery (doesn't count against the mastery kinds known). It isn't inventory: it
 * manifests in a free hand and vanishes on a hit or a miss.
 *
 * After attacking with it, a second blade can be thrown or swung as a Bonus Action (1d4 instead
 * of 1d6) if the other hand is free. Any equipped Two-Handed weapon makes that calculable (no
 * free hand left); a shield or dual-wielding another one-handed weapon cannot be checked here, so
 * the row carries a note instead of being hidden.
 */
function psychicBladesFor(sheet: Sheet, weapons: WeaponEntry[]): Attack[] {
  const combat = sheet.combat;
  if (!combat?.psychicBlades) return [];
  const mod = (a: Ability) => sheet.abilities[a].modifier;
  const pb = sheet.proficiencyBonus;
  // Finesse: the higher of STR and DEX, as for any other Finesse weapon.
  const ability: Ability = mod('DEX') > mod('STR') ? 'DEX' : 'STR';
  const m = mod(ability);
  const bonus = m + pb; // always proficient: it's a feature, not a weapon the character picked up
  const homingNote: Attack['notes'] = combat.soulBlades ? [{ id: 'soulBladesHoming' }] : [];
  const main: Attack = {
    entryId: '',
    name: 'Psychic Blade',
    nameKey: 'sheet.psychicBlade',
    ability,
    bonus,
    proficient: true,
    damage: `1d6${signed(m)}`,
    damageType: 'psychic',
    versatile: null,
    reach: 5,
    range: '60/120',
    properties: ['Finesse', 'Thrown'],
    mastery: 'Vex',
    equipped: true,
    base: null,
    magic: 0,
    upgrades: [],
    notes: [{ id: 'psychicBlade' }, ...homingNote],
  };
  // a Two-Handed weapon equipped takes both hands: no free hand for the bonus-action blade
  const twoHandedEquipped = weapons.some(
    ({ equipped, item }) => equipped && !!prop(item, 'two-handed'),
  );
  if (twoHandedEquipped) return [main];
  const bonusAction: Attack = {
    ...main,
    name: 'Psychic Blade (bonus action)',
    nameKey: 'sheet.psychicBladeBonus',
    damage: `1d4${signed(m)}`,
    notes: [{ id: 'psychicBlade' }, { id: 'psychicBladeBonus' }, ...homingNote],
  };
  return [main, bonusAction];
}

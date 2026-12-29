import type { RechargeNote } from '../rules/feat-effects';
import { Character } from '../models/character';
import { stateDef } from '../rules/state-defs';
import { Sheet } from '../rules/sheet';
import { poolsOf } from '../rules/pools';
import { Recovery, recover, restKey, restRule } from './rest-rules';

/**
 * In-game state: hit points, spent slots, used resources, Hit Dice, death saves. Every function
 * is pure and returns a new state; the character sheet saves it.
 */
export type PlayState = Character['state'];

/** classId of the resources that come from a feat. */
export const FEAT_CLASS = 'feat';

/** A class resource with a number of uses to spend. */
export interface PlayResource {
  /** Key in state.resources: "<classId>:<normalised name>". */
  key: string;
  classId: string;
  /** English name: a class table column (shown with the glossary) or a feature. */
  name: string;
  /** UI text key for resources that come from a feature instead of a column. */
  labelKey: string | null;
  max: number;
  /** What a Short Rest recovers (a Long Rest recovers everything). */
  short: Recovery;
  /** English name of the feat it comes from (free casts and uses of feats); absent for classes. */
  feat?: string;
  /** Size of the dice it counts ("d8"), for a pool of dice or a resource that is a die. */
  die?: string;
  /** How it really comes back, when not on a plain rest (play.recharge.<id>). */
  recharge?: RechargeNote;
}

/**
 * Uses that a feature's text gives instead of a class table column. from: class level;
 * subclassId: only for that subclass. What a Short Rest recovers is in rest-rules.ts.
 */
export const FEATURE_USES: {
  classId: string;
  subclassId?: string;
  name: string;
  labelKey: string;
  from: number;
  uses: (level: number, mod: (a: 'INT' | 'WIS' | 'CHA') => number) => number;
  /** Class table column that holds the size of the die it counts ("Bardic Die"). */
  dieColumn?: string;
  /** Size of the die it counts when the text says it ("a number of d6s"). */
  die?: string;
  /** The sentence of the feature's text the count comes from (checked against the data by a spec). */
  anchor?: { feature: string; text: RegExp };
  /** How it really comes back, when not on a plain rest (play.recharge.<id>). */
  recharge?: RechargeNote;
}[] = [
  {
    classId: 'artificer',
    name: 'Flash of Genius',
    labelKey: 'play.res.flashOfGenius',
    from: 7,
    uses: (_, m) => m('INT'),
  },
  {
    classId: 'bard',
    name: 'Bardic Inspiration',
    labelKey: 'play.res.bardicInspiration',
    from: 1,
    uses: (_, m) => m('CHA'),
    dieColumn: 'Bardic Die',
  },
  {
    classId: 'blood-hunter',
    name: 'Blood Maledict',
    labelKey: 'play.res.bloodMaledict',
    from: 1,
    uses: (l) => (l >= 17 ? 4 : l >= 13 ? 3 : l >= 6 ? 2 : 1),
    dieColumn: 'Hemocraft Die',
  },
  {
    classId: 'blood-hunter',
    subclassId: 'blood-hunter/order-of-the-lycan',
    name: 'Hybrid Transformation',
    labelKey: 'play.res.hybridTransformation',
    from: 3,
    // Advanced Transformation (11): twice; Hybrid Transformation Mastery (18): without limit
    uses: (level) => (level >= 18 ? 0 : level >= 11 ? 2 : 1),
  },
  {
    classId: 'cleric',
    name: 'Divine Intervention',
    labelKey: 'play.res.divineIntervention',
    from: 10,
    uses: () => 1,
  },
  {
    classId: 'druid',
    name: 'Wild Resurgence',
    labelKey: 'play.res.wildResurgence',
    from: 5,
    uses: () => 1,
  },
  {
    classId: 'fighter',
    name: 'Action Surge',
    labelKey: 'play.res.actionSurge',
    from: 2,
    uses: (l) => (l >= 17 ? 2 : 1),
  },
  {
    classId: 'fighter',
    name: 'Indomitable',
    labelKey: 'play.res.indomitable',
    from: 9,
    uses: (l) => (l >= 17 ? 3 : l >= 13 ? 2 : 1),
  },
  {
    classId: 'fighter',
    subclassId: 'fighter/battle-master',
    name: 'Superiority Dice',
    labelKey: 'play.res.superiorityDice',
    from: 3,
    uses: (l) => (l >= 15 ? 6 : l >= 7 ? 5 : 4),
  },
  {
    // 2014 copy of Combat Superiority: "four superiority dice ... another at 7th level and one
    // more at 15th level", back on a Short or Long Rest
    classId: 'fighter',
    subclassId: 'fighter/monster-hunter',
    name: 'Superiority Dice',
    labelKey: 'play.res.superiorityDice',
    from: 3,
    uses: (l) => (l >= 15 ? 6 : l >= 7 ? 5 : 4),
  },
  {
    // 2014 copy of Combat Superiority: "four superiority dice ... another at 7th level and one
    // more at 15th level", back on a Short or Long Rest
    classId: 'fighter',
    subclassId: 'fighter/scout',
    name: 'Superiority Dice',
    labelKey: 'play.res.superiorityDice',
    from: 3,
    uses: (l) => (l >= 15 ? 6 : l >= 7 ? 5 : 4),
  },
  {
    // "roll two d20s and record the numbers" each Long Rest; Greater Portent (14): three
    classId: 'wizard',
    subclassId: 'wizard/diviner',
    name: 'Portent',
    labelKey: 'play.res.portent',
    from: 3,
    uses: (l) => (l >= 14 ? 3 : 2),
  },
  {
    classId: 'monk',
    name: 'Uncanny Metabolism',
    labelKey: 'play.res.uncannyMetabolism',
    from: 2,
    uses: () => 1,
  },
  {
    classId: 'paladin',
    name: 'Lay On Hands',
    labelKey: 'play.res.layOnHands',
    from: 1,
    uses: (l) => 5 * l,
  },
  {
    classId: 'paladin',
    name: 'Faithful Steed',
    labelKey: 'play.res.faithfulSteed',
    from: 5,
    uses: () => 1,
  },
  {
    classId: 'ranger',
    name: 'Tireless',
    labelKey: 'play.res.tireless',
    from: 10,
    uses: (_, m) => m('WIS'),
  },
  {
    classId: 'ranger',
    name: "Nature's Veil",
    labelKey: 'play.res.naturesVeil',
    from: 14,
    uses: (_, m) => m('WIS'),
  },
  {
    classId: 'rogue',
    name: 'Stroke of Luck',
    labelKey: 'play.res.strokeOfLuck',
    from: 20,
    uses: () => 1,
  },
  {
    classId: 'sorcerer',
    name: 'Innate Sorcery',
    labelKey: 'play.res.innateSorcery',
    from: 1,
    uses: () => 2,
  },
  {
    classId: 'warlock',
    name: 'Magical Cunning',
    labelKey: 'play.res.magicalCunning',
    from: 2,
    uses: () => 1,
  },
  // one use of each arcanum (levels 6, 7, 8 and 9 spells at warlock 11, 13, 15, 17)
  {
    classId: 'warlock',
    name: 'Mystic Arcanum',
    labelKey: 'play.res.mysticArcanum',
    from: 11,
    uses: (l) => (l >= 17 ? 4 : l >= 15 ? 3 : l >= 13 ? 2 : 1),
  },
  // two spells, each cast once without a slot until a Short or Long Rest
  {
    classId: 'wizard',
    name: 'Signature Spells',
    labelKey: 'play.res.signatureSpells',
    from: 20,
    uses: () => 2,
  },
  // -- found by the verification of the test characters (docs/auditoria/verificacion.md) --
  {
    classId: 'fighter',
    subclassId: 'fighter/psi-knight',
    name: 'Psi Replenishment',
    labelKey: 'play.res.psiReplenishment',
    from: 3,
    uses: () => 1,
    anchor: {
      feature: 'Psi Replenishment',
      text: /can't use Psi Replenishment again until you finish a long rest/,
    },
  },
  {
    classId: 'sorcerer',
    subclassId: 'sorcerer/psionic-soul',
    name: 'Psi Replenishment',
    labelKey: 'play.res.psiReplenishment',
    from: 1,
    uses: () => 1,
    anchor: {
      feature: 'Psi Replenishment',
      text: /can't use Psi Replenishment again until you finish a long rest/,
    },
  },
  {
    classId: 'monk',
    subclassId: 'monk/way-of-tranquility',
    name: 'Healing Hands',
    labelKey: 'play.res.healingHands',
    from: 3,
    uses: (l) => 10 * l,
    anchor: { feature: 'Healing Hands', text: /hit points equal to your monk level × 10/ },
  },
  {
    classId: 'bard',
    subclassId: 'bard/college-of-whispers',
    name: 'Mantle of Whispers',
    labelKey: 'play.res.mantleOfWhispers',
    from: 6,
    uses: () => 1,
    anchor: {
      feature: 'Mantle of Whispers',
      text: /can't capture another one with it until you finish a short or long rest/,
    },
  },
  {
    classId: 'wizard',
    subclassId: 'wizard/theurgy-ua',
    name: 'Channel Arcana',
    labelKey: 'play.res.channelArcana',
    from: 2,
    uses: (l) => (l >= 18 ? 3 : l >= 6 ? 2 : 1),
    anchor: {
      feature: 'Channel Arcana',
      text: /twice between rests, and beginning at 18th level, you can use it three times/,
    },
  },
  {
    classId: 'wizard',
    subclassId: 'wizard/onomancy-ua',
    name: 'Resonant Utterance',
    labelKey: 'play.res.resonantUtterance',
    from: 6,
    uses: (l) => Math.floor(l / 2),
    anchor: {
      feature: 'Resonant Utterance',
      text: /a number of times equal to half of your wizard level \(round down\)/,
    },
  },
  {
    classId: 'druid',
    subclassId: 'druid/circle-of-dreams',
    name: 'Balm of the Summer Court',
    labelKey: 'play.res.balmOfTheSummerCourt',
    from: 2,
    uses: (l) => l,
    die: 'd6',
    anchor: {
      feature: 'Balm of the Summer Court',
      text: /a number of d6s equal to your druid level/,
    },
  },
  {
    classId: 'artificer',
    subclassId: 'artificer/alchemist-ua',
    name: 'Experimental Elixir',
    labelKey: 'play.res.experimentalElixir',
    from: 3,
    uses: (l) => (l >= 15 ? 5 : l >= 9 ? 4 : l >= 5 ? 3 : 2),
    anchor: {
      feature: 'Experimental Elixir',
      text: /produce two elixirs.*a total of three at level 5, four at level 9, and five at level 15/,
    },
  },
  {
    // uses of the stored spell (back when a spell is stored again, after a rest)
    classId: 'artificer',
    name: 'Spell-Storing Item',
    labelKey: 'play.res.spellStoringItem',
    from: 11,
    uses: (_, m) => 2 * m('INT'),
    anchor: {
      feature: 'Spell-Storing Item',
      text: /used a number of times equal to twice your Intelligence modifier \(minimum of twice\)/,
    },
  },
  {
    // stored, not spent from a full counter: back to one on a Long Rest, +1 after a Short Rest with
    // none and after ending a spell with Dispel Magic or Counterspell (the note says it)
    classId: 'wizard',
    subclassId: 'wizard/war-magic',
    name: 'Power Surge',
    labelKey: 'play.res.powerSurge',
    from: 6,
    uses: (_, m) => m('INT'),
    anchor: {
      feature: 'Power Surge',
      text: /store a maximum number of power surges equal to your Intelligence modifier \(minimum of one\)\. Whenever you finish a long rest, your number of power surges resets to one/,
    },
    recharge: 'powerSurge',
  },
  {
    classId: 'wizard',
    name: 'Arcane Recovery',
    labelKey: 'play.res.arcaneRecovery',
    from: 1,
    uses: () => 1,
  },
];

/** Lower-case names of the features that have a counter of their own. */
export const COUNTED_FEATURES = new Set(FEATURE_USES.map((f) => f.name.toLowerCase()));

/**
 * Size of the Battle Master's Superiority Dice: "which are d8s", and "Your Superiority Die
 * becomes a d10 / d12" in the features gained later.
 */
function superiorityDie(sheet: Sheet): string | undefined {
  let die: string | undefined;
  for (const f of sheet.features) {
    const base = /Superiority Dice, which are (d\d+)s/i.exec(f.description);
    if (base) die = base[1];
  }
  for (const f of [...sheet.features].sort((a, b) => a.level - b.level)) {
    const up = /Superiority Die becomes a (d\d+)/i.exec(f.description);
    if (up) die = up[1];
  }
  return die;
}

/** Uses read from a text that FEATURE_USES counts already: the same pool, not another one. */
const SHARED_USES = new Set(['hybrid transformation', 'advanced transformation']);

/**
 * The countable resources of a sheet: the class table columns with a number of uses (Rages,
 * Channel Divinity, Focus Points...) plus a few uses defined only in a feature's text.
 */
export function playResources(sheet: Sheet): PlayResource[] {
  const level = (id: string) => sheet.classes.find((c) => c.id === id)?.level ?? 0;
  const make = (
    classId: string,
    name: string,
    max: number,
    labelKey: string | null,
    die?: string,
  ): PlayResource => {
    const rule = restRule(name);
    const short = rule.shortFromLevel && level(classId) < rule.shortFromLevel ? 0 : rule.short;
    const r: PlayResource = {
      key: `${classId}:${restKey(name)}`,
      classId,
      name,
      labelKey,
      max,
      short,
    };
    if (die) r.die = die;
    return r;
  };
  const column = (classId: string, name: string) =>
    sheet.resources
      .find((r) => r.classId === classId && r.name === name)
      ?.value.trim()
      .toLowerCase() || undefined;

  const resources: PlayResource[] = [];
  for (const r of sheet.resources) {
    const rule = restRule(r.name);
    if (rule.passive) continue;
    const value = r.value.trim();
    const count = /^\d+$/.test(value) ? Number(value) : 0;
    if (count > 0) resources.push(make(r.classId, r.name, count, null));
  }

  const mod = (a: 'INT' | 'WIS' | 'CHA') => Math.max(1, sheet.abilities[a].modifier);
  const subclass = (id: string) => sheet.classes.find((c) => c.id === id)?.subclassId ?? null;
  for (const f of FEATURE_USES) {
    const lvl = level(f.classId);
    if (!lvl || lvl < f.from || (f.subclassId && subclass(f.classId) !== f.subclassId)) continue;
    const max = f.uses(lvl, mod);
    const die = f.dieColumn
      ? column(f.classId, f.dieColumn)
      : f.name === 'Superiority Dice'
        ? superiorityDie(sheet)
        : f.die;
    if (max > 0)
      resources.push({
        ...make(f.classId, f.name, max, f.labelKey, die),
        ...(f.recharge ? { recharge: f.recharge } : {}),
      });
  }
  // "You gain an additional use of your Blood Maledict feature" (Curse Specialist)
  for (const feat of sheet.features ?? []) {
    const more = /You gain an additional use of your ([A-Z][\w' ]+?) feature/.exec(
      feat.description ?? '',
    );
    const r = more && resources.find((x) => x.name.toLowerCase() === more[1].toLowerCase());
    if (r) r.max += 1;
  }
  // pools of dice read from the subclass feature's text (Psionic Energy Dice, Warrior of the Gods...)
  for (const p of poolsOf(sheet.features ?? [], sheet.classes))
    resources.push(make(p.classId, p.def.name, p.count, p.def.labelKey, p.die));
  // free casts and benefits of feats (Find Familiar once per Long Rest, Luck Points...)
  for (const u of sheet.featUses ?? []) {
    if (SHARED_USES.has(u.label.toLowerCase())) continue;
    resources.push({
      key: u.key,
      classId: FEAT_CLASS,
      name: u.label,
      labelKey: u.labelKey,
      max: u.max,
      short: u.rest === 'short-or-long' ? 'all' : 0,
      feat: u.feat,
      ...(u.recharge ? { recharge: u.recharge } : {}),
    });
  }
  return resources;
}

// -- hit points ------------------------------------------------------------------------

export function currentHp(state: PlayState, maxHp: number): number {
  return Math.min(state.hpCurrent ?? maxHp, maxHp);
}

/** Sets current HP within 0..max. Full HP is stored as null so it follows the max on level up. */
export function setHp(state: PlayState, value: number, maxHp: number): PlayState {
  const hp = clamp(value, 0, maxHp);
  // regaining any HP ends dying: the death saves start over
  const deathSaves = hp > 0 ? { successes: 0, failures: 0 } : state.deathSaves;
  return { ...state, hpCurrent: hp === maxHp ? null : hp, deathSaves };
}

/** Temporary HP absorb damage first. Damage at 0 HP is a failed death save. */
export function applyDamage(state: PlayState, amount: number, maxHp: number): PlayState {
  if (!(amount > 0)) return state;
  const hp = currentHp(state, maxHp);
  const absorbed = Math.min(state.hpTemp, amount);
  const rest = amount - absorbed;
  const next = { ...state, hpTemp: state.hpTemp - absorbed };
  if (hp === 0 && rest > 0) {
    const failures = Math.min(3, state.deathSaves.failures + 1);
    return { ...next, deathSaves: { ...state.deathSaves, failures } };
  }
  return setHp(next, hp - rest, maxHp);
}

export function heal(state: PlayState, amount: number, maxHp: number): PlayState {
  if (!(amount > 0)) return state;
  return setHp(state, currentHp(state, maxHp) + amount, maxHp);
}

/** Temporary HP don't add up: the new amount replaces the old one. */
export function setTempHp(state: PlayState, value: number): PlayState {
  return { ...state, hpTemp: Math.max(0, Math.floor(value) || 0) };
}

// -- spending ----------------------------------------------------------------------------

/**
 * A row of pips with `used` of them marked: tapping a marked pip unmarks it and those after it,
 * tapping an unmarked one marks it and those before it. Returns the new number used.
 */
export function tapPip(used: number, index: number): number {
  return index < used ? index : index + 1;
}

/** Spell slots of a level (1–9) spent. */
export function setSpentSlots(
  state: PlayState,
  level: number,
  spent: number,
  max: number,
): PlayState {
  const spentSlots = [...state.spentSlots];
  while (spentSlots.length < 9) spentSlots.push(0);
  spentSlots[level - 1] = clamp(spent, 0, max);
  return { ...state, spentSlots };
}

export function setPactSpent(state: PlayState, spent: number, max: number): PlayState {
  return { ...state, pactSlotsSpent: clamp(spent, 0, max) };
}

export function setResourceUsed(state: PlayState, key: string, used: number, max: number) {
  return { ...state, resources: { ...state.resources, [key]: clamp(used, 0, max) } };
}

/** die: "d10". */
export function setHitDiceSpent(state: PlayState, die: string, spent: number, max: number) {
  return { ...state, hitDiceSpent: { ...state.hitDiceSpent, [die]: clamp(spent, 0, max) } };
}

/** The fixed value of a Hit Die (the same as for hit points on level up): d10 → 6. */
export function averageHitDie(die: number): number {
  return Math.floor(die / 2) + 1;
}

/**
 * Spends one Hit Die (usually on a Short Rest): heals the roll + CON modifier.
 * Nothing happens when there are none of that size left.
 */
export function spendHitDie(
  state: PlayState,
  hitDie: { die: number; count: number },
  roll: number,
  conModifier: number,
  maxHp: number,
): PlayState {
  const die = `d${hitDie.die}`;
  const spent = state.hitDiceSpent[die] ?? 0;
  if (spent >= hitDie.count || !(roll >= 1)) return state;
  const healed = heal(state, Math.max(0, roll + conModifier), maxHp);
  return setHitDiceSpent(healed, die, spent + 1, hitDie.count);
}

// -- death saves and inspiration ---------------------------------------------------------

export function setDeathSaves(state: PlayState, successes: number, failures: number): PlayState {
  return {
    ...state,
    deathSaves: { successes: clamp(successes, 0, 3), failures: clamp(failures, 0, 3) },
  };
}

export function setHeroicInspiration(state: PlayState, on: boolean): PlayState {
  return { ...state, heroicInspiration: on };
}

// -- rests -------------------------------------------------------------------------------

/** Pact Magic slots and the short-rest resources come back. Hit Dice are spent separately. */
/** What the character's features add to a rest, read from their text. */
export interface RestPerks {
  /** Tireless: "Whenever you finish a Short Rest, your Exhaustion level, if any, decreases by 1". */
  shortExhaustion: boolean;
  /** Human's Resourceful: "You gain Heroic Inspiration whenever you finish a Long Rest". */
  longInspiration: boolean;
}

export function restPerks(sheet: Pick<Sheet, 'features'>): RestPerks {
  const text = sheet.features.map((f) => f.description ?? '').join('\n');
  return {
    shortExhaustion:
      /Whenever you finish a Short Rest, your Exhaustion level[^.]*decreases by 1/i.test(text),
    longInspiration: /gain Heroic Inspiration whenever you finish a Long Rest/i.test(text),
  };
}

export function shortRest(
  state: PlayState,
  resources: PlayResource[],
  perks?: RestPerks,
): PlayState {
  const used = { ...state.resources };
  for (const r of resources) {
    if (used[r.key]) used[r.key] = recover(used[r.key], r.short);
  }
  const exhaustion = perks?.shortExhaustion
    ? Math.max(0, (state.exhaustion ?? 0) - 1)
    : state.exhaustion;
  return endStatesOnRest({ ...state, pactSlotsSpent: 0, resources: used, exhaustion }, 'short');
}

/**
 * All hit points, all spell slots, all spent Hit Dice and every resource come back; temporary
 * HP are lost and Exhaustion goes down one level. Heroic Inspiration and conditions are kept.
 */
export function longRest(state: PlayState, perks?: RestPerks): PlayState {
  const { tempSlots: _temp, ...rest } = state; // extra slots from Drain Magic Item end here
  return endStatesOnRest(
    {
      ...rest,
      hpCurrent: null,
      hpTemp: 0,
      spentSlots: [0, 0, 0, 0, 0, 0, 0, 0, 0],
      pactSlotsSpent: 0,
      resources: {},
      hitDiceSpent: {},
      deathSaves: { successes: 0, failures: 0 },
      exhaustion: Math.max(0, (state.exhaustion ?? 0) - 1),
      heroicInspiration: perks?.longInspiration ? true : state.heroicInspiration,
    },
    'long',
  );
}

/** Back to the character's own form after Wild Shape (the Temporary Hit Points left stay). */
export function leaveForm(state: PlayState): PlayState {
  if (!state.wildShape) return state;
  const next = { ...state };
  delete next.wildShape;
  return next;
}

/** Hours of each rest: a Short Rest is 1 hour, a Long Rest 8. */
const REST_HOURS = { short: 1, long: 8 } as const;

/**
 * What a rest ends: the states that can't outlast it (active-states.ts' endsOn), and a Wild
 * Shape form whose hours are no more than the rest's (a form without its hours: on a Long Rest).
 */
export function endStatesOnRest(state: PlayState, rest: 'short' | 'long'): PlayState {
  let next = state;
  const list = state.active ?? [];
  const kept = list.filter((id) => !stateDef(id)?.endsOn.includes(rest));
  if (kept.length !== list.length) {
    next = { ...next, active: kept };
    if (!kept.length) delete next.active;
  }
  const ws = state.wildShape;
  if (ws && (ws.hours === undefined ? rest === 'long' : ws.hours <= REST_HOURS[rest]))
    next = leaveForm(next);
  return next;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.floor(n) || 0));
}

import type { Ability } from '../models/compendium';
import type { SpeedKind } from './trait-effects';

/**
 * The closed list of states a character can switch on, and what each one changes. Every state and
 * every effect is backed by a sentence of the compendium (`anchor`): a spec checks them against
 * data/*.json, and the engine only applies an effect when the character's own feature says it
 * (so an option not chosen, or a feature not reached yet, changes nothing).
 *
 * A state without effects is one whose text can't be turned into numbers of the sheet (it depends
 * on a target, a roll or a choice made at the moment): it is shown as on, with its text.
 */
export type ActiveStateId =
  | 'rage'
  | 'wildShape'
  | 'hex'
  | 'huntersMark'
  | 'innateSorcery'
  | 'bladesong'
  | 'wrathOfTheSea'
  | 'formOfDread'
  | 'starryForm'
  | (string & {});

export const DAMAGE_TYPES = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
] as const;

/** Damage types Rage gives Resistance to ("Bludgeoning, Piercing, and Slashing damage"). */
export const RAGE_RESISTANCES = ['bludgeoning', 'piercing', 'slashing'];

/** What a number of an effect may depend on: the level in its class (or total, for species). */
export interface EffectContext {
  level: number;
  pb: number;
  mod: (a: Ability) => number;
  /** Value of a column of its class table ("1d8"), lower case. */
  column: (name: string) => string | undefined;
}
type Per<T> = T | ((c: EffectContext) => T);

/** What an effect changes, with this character's numbers. */
export interface StateChange {
  /** Resistance to these damage types. */
  resist?: readonly string[];
  /** Resistance to these only when the attack is nonmagical: said, not added to the list. */
  resistNonmagical?: readonly string[];
  /** Immunity to these conditions. */
  conditions?: readonly string[];
  /** Speeds: a number of feet, or the walking Speed (times two). */
  speeds?: readonly { kind: SpeedKind; value: number | 'speed' | 'double' }[];
  /** Feet added to the walking Speed. */
  speed?: number;
  /** Any Speed becomes this one, unless it was lower. */
  speedCap?: number;
  ac?: number;
  /** How the AC formula names it (absent: the number). */
  acLabel?: string;
  /** Added to every saving throw. */
  saves?: number;
  /** Added to the spell save DC of its class. */
  saveDc?: number;
  /** Truesight, in feet. */
  truesight?: number;
  advantage?: {
    checks?: readonly Ability[];
    saves?: readonly Ability[];
    skills?: readonly string[];
    /** Attack rolls: with weapons and Unarmed Strikes that use Strength, or any weapon. */
    attacks?: 'STR' | 'weapon';
  };
  /** Wisdom in place of Strength in Strength checks and saving throws, when it is better. */
  wisForStr?: boolean;
  // -- attacks --
  /** Damage of melee attacks. */
  meleeDamage?: number;
  /** Feet of reach added to every melee attack, or to the Unarmed Strike only. */
  reach?: number;
  unarmedReach?: number;
  /** Unarmed Strike: bonus to hit, and a die, an ability and a type it may use. */
  unarmedHit?: number;
  unarmed?: { die?: string; ability?: Ability; type?: string };
  /** Melee attacks score a critical hit from this number. */
  meleeCrit?: number;
  /** Dice on top of a hit that are rolled apart (said on the attack, not added). */
  extra?: { dice: string; type?: string; on: 'melee' | 'any'; oncePerTurn: boolean };
  /** Only for the weapon picked: bonus to hit, extra dice, thrown range. */
  weapon?: { hit?: number; extra?: string; type?: string; range?: string };
}

export interface StateEffect {
  /** The feature that says it (absent: the one the state comes from). */
  from?: string;
  anchor: RegExp;
  /** It needs no armor at all / no Heavy armor. */
  without?: 'armor' | 'heavy';
  change: Per<StateChange>;
}

/** Things to choose while the state is on ("one of the following options of your choice"). */
export interface StateOptions {
  /** The feature with the options (absent: the state's own). */
  from?: string;
  /** One of them (the default), or several, each one more use of the counter. */
  multi?: boolean;
  /** Their names are damage types (glossary) instead of texts state.opt.<id>. */
  damage?: boolean;
  list: readonly { id: string; anchor: RegExp; from?: string; effects?: readonly StateEffect[] }[];
}

/** How long it lasts at most (text state.dur.<lasts>). */
export type Lasts = 'turn' | 'minute' | 'tenMinutes' | 'hour' | 'rest' | 'untilEnded' | 'parent';

export interface ActiveStateDef {
  id: ActiveStateId;
  /** The class (or subclass, `sub`) feature that gives it, or the species trait, or the spell. */
  feature?: { cls: string; name: string; sub?: string };
  species?: { id: string; name: string };
  /**
   * Features whose benefits only hold while it's on (Stormborn while Wrath of the Sea is active,
   * Superior Dread in Form of Dread): their text is read for speeds, resistances and immunities.
   */
  forms?: string[];
  spell?: string;
  /** Sentence of the text that says how long it lasts (checked by a spec). */
  anchor: RegExp;
  /** The counter switching it on spends (PlayResource name), if any, and how many uses. */
  spends?: string;
  cost?: number;
  /**
   * Rests that end it: it can't outlast them (Rage: 10 minutes; Hex, Hunter's Mark: up to 1
   * hour; Innate Sorcery: 1 minute). Wild Shape lasts hours: play-state.ts compares its hours.
   */
  endsOn: ('short' | 'long')[];
  lasts?: Lasts;
  /** Being Incapacitated (or only Unconscious) ends it, or dropping to 0 Hit Points. */
  ends?: 'incapacitated' | 'unconscious' | 'zeroHp';
  /** It can only be switched on while this other state is on; `bound`: and ends with it. */
  during?: ActiveStateId;
  bound?: boolean;
  /** On by itself while concentrating on a spell: no switch. */
  auto?: 'concentration';
  effects?: readonly StateEffect[];
  options?: readonly StateOptions[];
  /** One of the melee weapons held is picked. */
  weapon?: boolean;
  /** Temporary Hit Points gained when it's switched on. */
  tempHp?: { anchor: RegExp; n: (c: EffectContext) => number };
}

const BOTH: ('short' | 'long')[] = ['short', 'long'];
const allBut = (...types: string[]) => DAMAGE_TYPES.filter((t) => !types.includes(t));
const fly = (value: number | 'speed'): StateChange => ({ speeds: [{ kind: 'fly', value }] });
const ELEMENTS = ['acid', 'cold', 'fire', 'lightning', 'thunder'];
const ONE_TYPE = (types: string[], anchor: RegExp) =>
  types.map((id) => ({ id, anchor, effects: [{ anchor, change: { resist: [id] } }] }));

const ASTRAL_ARMS = /use your Wisdom modifier in place of your Strength modifier when making/;
const ASTRAL_VISAGE = /advantage on Wisdom \(Insight\) and Charisma \(Intimidation\) checks/;
/** What the arms of the astral self give, alone or in the full awakening. */
const astralArms: StateEffect[] = [
  { from: 'Arms of the Astral Self', anchor: ASTRAL_ARMS, change: { wisForStr: true } },
  {
    from: 'Arms of the Astral Self',
    anchor: /your reach for it is 5 feet greater than normal/,
    change: { unarmedReach: 5, unarmed: { ability: 'WIS', type: 'force' } },
  },
];

export const ACTIVE_STATES: readonly ActiveStateDef[] = [
  // -- Barbarian ----------------------------------------------------------------------------
  {
    id: 'rage',
    feature: { cls: 'barbarian', name: 'Rage' },
    anchor: /You can maintain a Rage for up to 10 minutes/,
    spends: 'Rages',
    endsOn: BOTH,
    effects: [
      {
        anchor: /You have Resistance to Bludgeoning, Piercing, and Slashing damage/,
        change: { resist: RAGE_RESISTANCES },
      },
      {
        anchor: /You have Advantage on Strength checks and Strength saving throws/,
        change: { advantage: { checks: ['STR'], saves: ['STR'] } },
      },
      {
        from: 'Radiant Rage',
        anchor: /While your Rage is active, you have Resistance to Radiant damage/,
        change: { resist: ['radiant'] },
      },
      // the longer of the two reaches: Demiurgic Colossus raises Giant's Havoc's
      { from: "Giant's Havoc", anchor: /Your reach increases by 5 feet/, change: { reach: 5 } },
      {
        from: 'Demiurgic Colossus',
        anchor: /your reach increases by 10 feet/,
        change: { reach: 10 },
      },
    ],
    options: [
      {
        from: 'Rage of the Wilds',
        list: [
          {
            id: 'bear',
            anchor: /Bear\. While your Rage is active, you have Resistance to every damage type/,
            effects: [
              {
                from: 'Rage of the Wilds',
                anchor:
                  /Resistance to every damage type except Force, Necrotic, Psychic, and Radiant/,
                change: { resist: allBut('force', 'necrotic', 'psychic', 'radiant') },
              },
            ],
          },
          { id: 'eagle', anchor: /Eagle\. When you activate your Rage/ },
          { id: 'wolf', anchor: /Wolf\. While your Rage is active/ },
        ],
      },
      {
        from: 'Power of the Wilds',
        list: [
          {
            id: 'falcon',
            anchor: /Falcon\. While your Rage is active/,
            effects: [
              {
                from: 'Power of the Wilds',
                anchor: /you have a Fly Speed equal to your Speed if you aren't wearing any armor/,
                without: 'armor',
                change: fly('speed'),
              },
            ],
          },
          { id: 'lion', anchor: /Lion\. While your Rage is active/ },
          { id: 'ram', anchor: /Ram\. While your Rage is active/ },
        ],
      },
    ],
  },
  {
    id: 'recklessAttack',
    feature: { cls: 'barbarian', name: 'Reckless Attack' },
    anchor: /until the start of your next turn/,
    endsOn: BOTH,
    lasts: 'turn',
    effects: [
      {
        anchor: /gives you Advantage on attack rolls using Strength/,
        change: { advantage: { attacks: 'STR' } },
      },
    ],
  },
  {
    id: 'rageOfTheGods',
    feature: { cls: 'barbarian', sub: 'barbarian/path-of-the-zealot', name: 'Rage of the Gods' },
    anchor: /This form lasts for 1 minute or until you drop to 0 Hit Points/,
    spends: 'Rage of the Gods',
    endsOn: BOTH,
    lasts: 'minute',
    ends: 'zeroHp',
    during: 'rage',
    effects: [
      { anchor: /You have a Fly Speed equal to your Speed and can hover/, change: fly('speed') },
      {
        anchor: /You have Resistance to Necrotic, Psychic, and Radiant damage/,
        change: { resist: ['necrotic', 'psychic', 'radiant'] },
      },
    ],
  },
  {
    id: 'sorrowForm',
    feature: { cls: 'barbarian', sub: 'barbarian/path-of-lament-ua', name: 'Sorrow Form' },
    anchor: /benefits below for 1 minute or until you drop to 0 Hit Points/,
    spends: 'Sorrow Form',
    endsOn: BOTH,
    lasts: 'minute',
    ends: 'zeroHp',
    during: 'rage',
    effects: [
      {
        anchor: /You have Immunity to the Charmed and Frightened conditions/,
        change: { conditions: ['charmed', 'frightened'] },
      },
    ],
  },
  {
    id: 'elementalCleaver',
    feature: { cls: 'barbarian', sub: 'barbarian/path-of-the-giant', name: 'Elemental Cleaver' },
    anchor: /When you enter your rage, you can choose one weapon that you are holding/,
    endsOn: BOTH,
    lasts: 'parent',
    during: 'rage',
    bound: true,
    weapon: true,
    effects: [
      {
        anchor: /it deals an extra 1d6 damage of the chosen type when it hits/,
        change: ({ level }) => ({
          weapon: { extra: level >= 14 ? '2d6' : '1d6', range: '20/60' },
        }),
      },
    ],
  },
  // -- Blood Hunter ---------------------------------------------------------------------------
  {
    id: 'crimsonRite',
    feature: { cls: 'blood-hunter', name: 'Crimson Rite' },
    anchor: /The effect of the rite lasts until you finish a short or long rest/,
    endsOn: BOTH,
    lasts: 'rest',
    weapon: true,
    effects: [
      {
        anchor: /deal extra damage equal to your hemocraft die/,
        change: ({ column }) => ({ weapon: { extra: column('Hemocraft Die') } }),
      },
    ],
  },
  {
    id: 'hybridTransformation',
    feature: {
      cls: 'blood-hunter',
      sub: 'blood-hunter/order-of-the-lycan',
      name: 'Hybrid Transformation',
    },
    anchor: /you transform into a special hybrid form for up to 1 hour/,
    spends: 'Hybrid Transformation',
    endsOn: BOTH,
    lasts: 'hour',
    ends: 'unconscious',
    effects: [
      {
        anchor: /advantage on Strength checks and Strength saving throws/,
        change: { advantage: { checks: ['STR'], saves: ['STR'] } },
      },
      {
        anchor:
          /\+1 bonus to melee damage rolls\. This bonus increases to \+2 at 11th level and to \+3 at 18th/,
        change: ({ level }) => ({ meleeDamage: level >= 18 ? 3 : level >= 11 ? 2 : 1 }),
      },
      {
        anchor:
          /resistance to bludgeoning, piercing, and slashing damage from nonmagical attacks not made with silvered/,
        change: { resistNonmagical: RAGE_RESISTANCES },
      },
      {
        anchor: /while you are not wearing heavy armor, you have a \+1 bonus to AC/,
        without: 'heavy',
        change: { ac: 1 },
      },
      {
        anchor:
          /which deal 1d6 bludgeoning or slashing damage .* This damage increases to 1d8 at 11/,
        change: ({ level }) => ({
          unarmed: { die: level >= 11 ? '1d8' : '1d6', ability: 'DEX' },
        }),
      },
      {
        from: "Stalker's Prowess",
        anchor:
          /\+1 bonus to attack rolls made with your unarmed strike\. This bonus increases to \+2 at 11th/,
        change: ({ level }) => ({ unarmedHit: level >= 18 ? 3 : level >= 11 ? 2 : 1 }),
      },
    ],
  },
  // -- Cleric ---------------------------------------------------------------------------------
  {
    id: 'verminForm',
    feature: { cls: 'cleric', sub: 'cleric/pestilence-domain-ua', name: 'Vermin Form' },
    anchor: /You revert to your true form after 10 minutes/,
    spends: 'Vermin Form',
    endsOn: BOTH,
    lasts: 'tenMinutes',
    ends: 'incapacitated',
    effects: [
      {
        anchor: /Immunity to the Grappled, Paralyzed, Prone, and Restrained conditions/,
        change: { conditions: ['grappled', 'paralyzed', 'prone', 'restrained'] },
      },
      {
        anchor: /Resistance to Bludgeoning, Piercing, and Slashing damage/,
        change: { resist: RAGE_RESISTANCES },
      },
      {
        anchor: /you have a Climb Speed equal to your Speed/,
        change: { speeds: [{ kind: 'climb', value: 'speed' }] },
      },
    ],
  },
  {
    id: 'stepsOfNight',
    feature: { cls: 'cleric', sub: 'cleric/twilight-domain', name: 'Steps of Night' },
    anchor: /flying speed equal to your walking speed for 1 minute/,
    spends: 'Steps of Night',
    endsOn: BOTH,
    lasts: 'minute',
    effects: [
      { anchor: /flying speed equal to your walking speed for 1 minute/, change: fly('speed') },
    ],
  },
  {
    id: 'invokeDuplicity',
    feature: { cls: 'cleric', sub: 'cleric/trickery-domain', name: 'Invoke Duplicity' },
    anchor: /for 1 minute/,
    spends: 'Channel Divinity',
    endsOn: BOTH,
    lasts: 'minute',
  },
  // -- Druid ----------------------------------------------------------------------------------
  {
    id: 'wildShape',
    feature: { cls: 'druid', name: 'Wild Shape' },
    anchor: /You stay in that form for a number of hours equal to half your Druid level/,
    spends: 'Wild Shape',
    endsOn: [],
  },
  {
    id: 'verminProtectors',
    feature: { cls: 'druid', sub: 'druid/circle-of-vermin', name: 'Vermin Protectors' },
    anchor: /swarm of intangible nature spirits .* that surrounds you for 10 minutes/,
    spends: 'Vermin Protectors',
    endsOn: BOTH,
    lasts: 'tenMinutes',
    ends: 'incapacitated',
    effects: [
      {
        from: 'Vermin Dominion',
        anchor:
          /While Vermin Protectors is active, you gain Resistance to Bludgeoning, Piercing, and Slashing damage/,
        change: { resist: RAGE_RESISTANCES },
      },
    ],
  },
  {
    id: 'wrathOfTheSea',
    feature: { cls: 'druid', sub: 'druid/circle-of-the-sea', name: 'Wrath of the Sea' },
    anchor: /surrounds you for 10 minutes/,
    spends: 'Wild Shape',
    forms: ['Stormborn'],
    endsOn: BOTH,
  },
  {
    id: 'starryForm',
    feature: { cls: 'druid', sub: 'druid/circle-of-the-stars', name: 'Starry Form' },
    anchor: /The form lasts for 10 minutes/,
    spends: 'Wild Shape',
    endsOn: BOTH,
    ends: 'incapacitated',
    effects: [
      {
        from: 'Full of Stars',
        anchor: /giving you Resistance to Bludgeoning, Piercing, and Slashing damage/,
        change: { resist: RAGE_RESISTANCES },
      },
    ],
    options: [
      {
        list: [
          { id: 'archer', anchor: /Archer\. A constellation/ },
          { id: 'chalice', anchor: /Chalice\. A constellation/ },
          {
            id: 'dragon',
            anchor: /Dragon\. A constellation/,
            effects: [
              {
                from: 'Twinkling Constellations',
                anchor: /while the Dragon is active, you have a Fly Speed of 20 feet/,
                change: fly(20),
              },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'symbioticEntity',
    feature: { cls: 'druid', sub: 'druid/circle-of-spores-ua', name: 'Symbiotic Entity' },
    anchor: /This awakening lasts for 10 minutes/,
    spends: 'Wild Shape',
    endsOn: BOTH,
    lasts: 'tenMinutes',
    ends: 'incapacitated',
    tempHp: { anchor: /equal to four times your Druid level/, n: ({ level }) => 4 * level },
    effects: [
      {
        anchor:
          /Once per turn, you can deal an extra 1d6 Necrotic damage to a target you hit with a melee/,
        change: { extra: { dice: '1d6', type: 'necrotic', on: 'melee', oncePerTurn: true } },
      },
    ],
  },
  // -- Fighter --------------------------------------------------------------------------------
  {
    id: 'giantsMight',
    feature: { cls: 'fighter', sub: 'fighter/rune-knight', name: "Giant's Might" },
    anchor: /which last for 1 minute/,
    spends: "Giant's Might",
    endsOn: BOTH,
    lasts: 'minute',
    effects: [
      {
        anchor: /advantage on Strength checks and Strength saving throws/,
        change: { advantage: { checks: ['STR'], saves: ['STR'] } },
      },
      {
        anchor:
          /one of your attacks with a weapon or an unarmed strike can deal an extra 1d6 damage/,
        change: ({ level }) => ({
          extra: {
            dice: level >= 18 ? '1d10' : level >= 10 ? '1d8' : '1d6',
            on: 'any',
            oncePerTurn: true,
          },
        }),
      },
    ],
  },
  {
    id: 'fightingSpirit',
    feature: { cls: 'fighter', sub: 'fighter/samurai', name: 'Fighting Spirit' },
    anchor: /until the end of the current turn/,
    spends: 'Fighting Spirit',
    endsOn: BOTH,
    lasts: 'turn',
    tempHp: {
      anchor: /gain 5 temporary hit points.*increasing to 10 at 10th level and 15 at 15th level/,
      n: ({ level }) => (level >= 15 ? 15 : level >= 10 ? 10 : 5),
    },
    effects: [
      {
        anchor: /advantage on all weapon attack rolls/,
        change: { advantage: { attacks: 'weapon' } },
      },
    ],
  },
  {
    id: 'hellForgedWeapon',
    feature: {
      cls: 'fighter',
      sub: 'fighter/hell-knight-ua14-18-06-2026',
      name: 'Hell-Forged Weapon',
    },
    anchor: /It remains transformed in this way until you use this feature again/,
    endsOn: [],
    lasts: 'untilEnded',
    ends: 'unconscious',
  },
  // -- Monk -----------------------------------------------------------------------------------
  {
    id: 'superiorDefense',
    feature: { cls: 'monk', name: 'Superior Defense' },
    anchor: /for 1 minute or until you have the Incapacitated condition/,
    spends: 'Focus Points',
    cost: 3,
    endsOn: BOTH,
    lasts: 'minute',
    ends: 'incapacitated',
    effects: [
      {
        anchor: /you have Resistance to all damage except Force damage/,
        change: { resist: allBut('force') },
      },
    ],
  },
  {
    id: 'elementalAttunement',
    feature: { cls: 'monk', sub: 'monk/warrior-of-the-elements', name: 'Elemental Attunement' },
    anchor: /The energy lasts for 10 minutes or until you have the Incapacitated condition/,
    spends: 'Focus Points',
    endsOn: BOTH,
    lasts: 'tenMinutes',
    ends: 'incapacitated',
    effects: [
      { anchor: /your reach is 10 feet greater than normal/, change: { unarmedReach: 10 } },
      {
        from: 'Stride of the Elements',
        anchor: /you also have a Fly Speed and a Swim Speed equal to your Speed/,
        change: {
          speeds: [
            { kind: 'fly', value: 'speed' },
            { kind: 'swim', value: 'speed' },
          ],
        },
      },
    ],
    options: [
      {
        from: 'Elemental Epitome',
        damage: true,
        list: ELEMENTS.map((id) => ({
          id,
          anchor: /You gain Resistance to one of the following damage types of your choice/,
          effects: [
            {
              from: 'Elemental Epitome',
              anchor: /You gain Resistance to one of the following damage types of your choice/,
              change: { resist: [id] },
            },
          ],
        })),
      },
    ],
  },
  {
    id: 'astralArms',
    feature: { cls: 'monk', sub: 'monk/way-of-the-astral-self', name: 'Arms of the Astral Self' },
    anchor: /For 10 minutes, these spectral arms hover/,
    spends: 'Focus Points',
    endsOn: BOTH,
    lasts: 'tenMinutes',
    ends: 'incapacitated',
    effects: astralArms,
  },
  {
    id: 'astralVisage',
    feature: {
      cls: 'monk',
      sub: 'monk/way-of-the-astral-self',
      name: 'Visage of the Astral Self',
    },
    anchor: /spend 1 ki point to summon this visage for 10 minutes/,
    spends: 'Focus Points',
    endsOn: BOTH,
    lasts: 'tenMinutes',
    ends: 'incapacitated',
    effects: [
      { anchor: ASTRAL_VISAGE, change: { advantage: { skills: ['insight', 'intimidation'] } } },
    ],
  },
  {
    id: 'awakenedAstralSelf',
    feature: { cls: 'monk', sub: 'monk/way-of-the-astral-self', name: 'Awakened Astral Self' },
    anchor: /summon the arms, visage, and body of your astral self and awaken it for 10 minutes/,
    spends: 'Focus Points',
    cost: 5,
    endsOn: BOTH,
    lasts: 'tenMinutes',
    ends: 'incapacitated',
    effects: [
      { anchor: /You gain a \+2 bonus to Armor Class/, change: { ac: 2 } },
      ...astralArms,
      {
        from: 'Visage of the Astral Self',
        anchor: ASTRAL_VISAGE,
        change: { advantage: { skills: ['insight', 'intimidation'] } },
      },
    ],
  },
  {
    id: 'wingsUnfurled',
    feature: { cls: 'monk', sub: 'monk/way-of-the-ascendant-dragon', name: 'Wings Unfurled' },
    anchor: /vanish at the end of your turn/,
    spends: 'Wings Unfurled',
    endsOn: BOTH,
    lasts: 'turn',
    effects: [
      { anchor: /you have a flying speed equal to your walking speed/, change: fly('speed') },
    ],
  },
  {
    id: 'aspectOfTheWyrm',
    feature: { cls: 'monk', sub: 'monk/way-of-the-ascendant-dragon', name: 'Aspect of the Wyrm' },
    anchor: /radiates 10 feet from you for 1 minute/,
    spends: 'Aspect of the Wyrm',
    endsOn: BOTH,
    lasts: 'minute',
    options: [
      {
        damage: true,
        list: [
          { id: 'presence', anchor: /Frightful Presence\. When you create this aura/ },
          ...ONE_TYPE(
            ['acid', 'cold', 'fire', 'lightning', 'poison'],
            /You and your allies within the aura have resistance to that damage/,
          ),
        ],
      },
    ],
  },
  // -- Paladin --------------------------------------------------------------------------------
  {
    id: 'invincibleConqueror',
    feature: { cls: 'paladin', sub: 'paladin/oath-of-conquest', name: 'Invincible Conqueror' },
    anchor: /gaining the following benefits for 1 minute/,
    spends: 'Invincible Conqueror',
    endsOn: BOTH,
    lasts: 'minute',
    effects: [
      { anchor: /You have resistance to all damage/, change: { resist: DAMAGE_TYPES } },
      {
        anchor: /melee weapon attacks score a critical hit on a roll of 19 or 20/,
        change: { meleeCrit: 19 },
      },
    ],
  },
  {
    id: 'sacredWeapon',
    feature: { cls: 'paladin', sub: 'paladin/oath-of-devotion', name: 'Sacred Weapon' },
    anchor: /For 10 minutes or until you use this feature again/,
    spends: 'Channel Divinity',
    endsOn: BOTH,
    lasts: 'tenMinutes',
    weapon: true,
    effects: [
      {
        anchor:
          /you add your Charisma modifier to attack rolls you make with that weapon \(minimum bonus of \+1\)/,
        change: ({ mod }) => ({ weapon: { hit: Math.max(1, mod('CHA')) } }),
      },
    ],
  },
  {
    id: 'holyNimbus',
    feature: { cls: 'paladin', sub: 'paladin/oath-of-devotion', name: 'Holy Nimbus' },
    anchor: /granting the benefits below for 10 minutes/,
    spends: 'Holy Nimbus',
    endsOn: BOTH,
    lasts: 'tenMinutes',
  },
  {
    id: 'peerlessAthlete',
    feature: { cls: 'paladin', sub: 'paladin/oath-of-glory', name: 'Peerless Athlete' },
    anchor: /For 1 hour, you have Advantage/,
    spends: 'Channel Divinity',
    endsOn: BOTH,
    lasts: 'hour',
    effects: [
      {
        anchor: /Advantage on Strength \(Athletics\) and Dexterity \(Acrobatics\) checks/,
        change: { advantage: { skills: ['athletics', 'acrobatics'] } },
      },
    ],
  },
  {
    id: 'livingLegend',
    feature: { cls: 'paladin', sub: 'paladin/oath-of-glory', name: 'Living Legend' },
    anchor: /you gain the benefits below for 10 minutes/,
    spends: 'Living Legend',
    endsOn: BOTH,
    lasts: 'tenMinutes',
    effects: [
      {
        anchor: /have Advantage on all Charisma checks/,
        change: { advantage: { checks: ['CHA'] } },
      },
    ],
  },
  {
    id: 'elderChampion',
    feature: { cls: 'paladin', sub: 'paladin/oath-of-the-ancients', name: 'Elder Champion' },
    anchor: /granting the benefits below for 1 minute/,
    spends: 'Elder Champion',
    endsOn: BOTH,
    lasts: 'minute',
  },
  {
    id: 'exaltedChampion',
    feature: { cls: 'paladin', sub: 'paladin/oath-of-the-crown', name: 'Exalted Champion' },
    anchor: /to gain the following benefits for 1 hour/,
    spends: 'Exalted Champion',
    endsOn: BOTH,
    lasts: 'hour',
    ends: 'incapacitated',
    effects: [
      {
        anchor: /resistance to bludgeoning, piercing, and slashing damage from nonmagical weapons/,
        change: { resistNonmagical: RAGE_RESISTANCES },
      },
      {
        anchor: /You have advantage on Wisdom saving throws/,
        change: { advantage: { saves: ['WIS'] } },
      },
    ],
  },
  {
    id: 'nobleScion',
    feature: { cls: 'paladin', sub: 'paladin/oath-of-the-noble-genies', name: 'Noble Scion' },
    anchor: /you gain the benefits below for 10 minutes/,
    spends: 'Noble Scion',
    endsOn: BOTH,
    lasts: 'tenMinutes',
    effects: [{ anchor: /You have a Fly Speed of 60 feet/, change: fly(60) }],
  },
  {
    id: 'eternalSpellguard',
    feature: {
      cls: 'paladin',
      sub: 'paladin/oath-of-the-spellguard-ua',
      name: 'Eternal Spellguard',
    },
    anchor: /granting the benefits below for 1 minute/,
    spends: 'Eternal Spellguard',
    endsOn: BOTH,
    lasts: 'minute',
  },
  {
    id: 'mortalBulwark',
    feature: { cls: 'paladin', sub: 'paladin/oath-of-the-watchers', name: 'Mortal Bulwark' },
    anchor: /you gain the following benefits for 1 minute/,
    spends: 'Mortal Bulwark',
    endsOn: BOTH,
    lasts: 'minute',
    effects: [
      { anchor: /You gain truesight with a range of 120 feet/, change: { truesight: 120 } },
    ],
  },
  {
    id: 'iconOfDeceit',
    feature: { cls: 'paladin', sub: 'paladin/oath-of-treachery-ua', name: 'Icon of Deceit' },
    anchor: /gaining the following benefits for 1 minute/,
    spends: 'Icon of Deceit',
    endsOn: BOTH,
    lasts: 'minute',
  },
  {
    id: 'vowOfEnmity',
    feature: { cls: 'paladin', sub: 'paladin/oath-of-vengeance', name: 'Vow of Enmity' },
    anchor: /Advantage on attack rolls against the creature for 1 minute/,
    spends: 'Channel Divinity',
    endsOn: BOTH,
    lasts: 'minute',
  },
  {
    id: 'avengingAngel',
    feature: { cls: 'paladin', sub: 'paladin/oath-of-vengeance', name: 'Avenging Angel' },
    anchor: /you gain the benefits below for 10 minutes/,
    spends: 'Avenging Angel',
    endsOn: BOTH,
    lasts: 'tenMinutes',
    effects: [{ anchor: /have a Fly Speed of 60 feet/, change: fly(60) }],
  },
  // -- Ranger ---------------------------------------------------------------------------------
  {
    id: 'huntersMark',
    spell: 'hunters-mark',
    anchor: /extra 1d6 Force damage to the target whenever you hit it with an attack roll/,
    endsOn: BOTH,
  },
  {
    id: 'wrathOfTheWild',
    feature: { cls: 'ranger', sub: 'ranger/hollow-warden', name: 'Wrath of the Wild' },
    anchor: /gaining the following benefits for 1 minute or until you have the Incapacitated/,
    spends: 'Favored Enemy',
    endsOn: BOTH,
    lasts: 'minute',
    ends: 'incapacitated',
    effects: [
      {
        anchor:
          /You gain a \+1 bonus to AC.*This bonus increases to \+2 when you reach Ranger level 11/,
        change: ({ level }) => ({ ac: level >= 11 ? 2 : 1 }),
      },
    ],
  },
  {
    id: 'guardianSoul',
    feature: { cls: 'ranger', sub: 'ranger/primeval-guardian', name: 'Guardian Soul' },
    anchor: /which lasts until you end it as a bonus action or until you are incapacitated/,
    endsOn: [],
    lasts: 'untilEnded',
    ends: 'incapacitated',
    effects: [
      { anchor: /Any speed you have becomes 5 feet/, change: { speedCap: 5 } },
      { anchor: /Your reach increases by 5 feet/, change: { reach: 5 } },
    ],
  },
  {
    id: 'writhingTide',
    feature: { cls: 'ranger', sub: 'ranger/swarmkeeper', name: 'Writhing Tide' },
    anchor: /This effect lasts for 1 minute or until you are incapacitated/,
    spends: 'Writhing Tide',
    endsOn: BOTH,
    lasts: 'minute',
    ends: 'incapacitated',
    effects: [{ anchor: /you gain a flying speed of 10 feet/, change: fly(10) }],
  },
  // -- Rogue ----------------------------------------------------------------------------------
  {
    id: 'ghostWalk',
    feature: { cls: 'rogue', sub: 'rogue/phantom', name: 'Ghost Walk' },
    anchor: /gaining the benefits below for 10 minutes/,
    spends: 'Ghost Walk',
    endsOn: BOTH,
    lasts: 'tenMinutes',
    effects: [{ anchor: /You gain a Fly Speed of 10 feet/, change: fly(10) }],
  },
  // -- Sorcerer -------------------------------------------------------------------------------
  {
    id: 'innateSorcery',
    feature: { cls: 'sorcerer', name: 'Innate Sorcery' },
    anchor: /unleash that magic for 1 minute/,
    spends: 'Innate Sorcery',
    endsOn: BOTH,
    effects: [
      {
        anchor: /The spell save DC of your Sorcerer spells increases by 1/,
        change: { saveDc: 1 },
      },
    ],
  },
  {
    id: 'revelationInFlesh',
    feature: { cls: 'sorcerer', sub: 'sorcerer/aberrant-sorcery', name: 'Revelation in Flesh' },
    anchor: /magically alter your body for 10 minutes/,
    spends: 'Sorcery Points',
    endsOn: BOTH,
    lasts: 'tenMinutes',
    options: [
      {
        multi: true,
        list: [
          {
            id: 'aquatic',
            anchor: /Aquatic Adaptation\./,
            effects: [
              {
                anchor: /You gain a Swim Speed equal to twice your Speed/,
                change: { speeds: [{ kind: 'swim', value: 'double' }] },
              },
            ],
          },
          {
            id: 'flight',
            anchor: /Glistening Flight\./,
            effects: [{ anchor: /You gain a Fly Speed equal to your Speed/, change: fly('speed') }],
          },
          { id: 'seeInvisible', anchor: /See the Invisible\./ },
          { id: 'wormlike', anchor: /Wormlike Movement\./ },
        ],
      },
    ],
  },
  {
    id: 'tranceOfOrder',
    feature: { cls: 'sorcerer', sub: 'sorcerer/clockwork-sorcery', name: 'Trance of Order' },
    anchor: /you can enter this state for 1 minute/,
    spends: 'Trance of Order',
    endsOn: BOTH,
    lasts: 'minute',
  },
  {
    id: 'dragonWings',
    feature: { cls: 'sorcerer', sub: 'sorcerer/draconic-sorcery', name: 'Dragon Wings' },
    anchor: /The wings last for 1 hour/,
    spends: 'Dragon Wings',
    endsOn: BOTH,
    lasts: 'hour',
    effects: [{ anchor: /you have a Fly Speed of 60 feet/, change: fly(60) }],
  },
  {
    id: 'divineWings',
    feature: { cls: 'sorcerer', sub: 'sorcerer/favored-soul-ua', name: 'Divine Wings' },
    anchor: /They last until you dismiss them as a bonus action/,
    endsOn: [],
    lasts: 'untilEnded',
    effects: [
      { anchor: /a flying speed equal to your current walking speed/, change: fly('speed') },
    ],
  },
  {
    id: 'rageOfFallenOstoria',
    feature: { cls: 'sorcerer', sub: 'sorcerer/giant-soul', name: 'Rage of Fallen Ostoria' },
    anchor: /This increase lasts for 1 minute/,
    spends: 'Rage of Fallen Ostoria',
    endsOn: BOTH,
    lasts: 'minute',
    ends: 'incapacitated',
    effects: [
      { anchor: /Your reach increases by 5 feet/, change: { reach: 5 } },
      { anchor: /Your walking speed increases by 5 feet/, change: { speed: 5 } },
      {
        anchor: /advantage on Strength checks and Strength saving throws/,
        change: { advantage: { checks: ['STR'], saves: ['STR'] } },
      },
      {
        anchor:
          /damage rolls of your melee weapon attacks; the bonus equals your Constitution modifier \(minimum of \+1\)/,
        change: ({ mod }) => ({ meleeDamage: Math.max(1, mod('CON')) }),
      },
    ],
  },
  {
    id: 'mantleOfFlame',
    feature: { cls: 'sorcerer', sub: 'sorcerer/phoenix-sorcery', name: 'Mantle of Flame' },
    anchor: /For 1 minute, you gain the following benefits/,
    spends: 'Mantle of Flame',
    endsOn: BOTH,
    lasts: 'minute',
  },
  {
    id: 'umbralForm',
    feature: { cls: 'sorcerer', sub: 'sorcerer/shadow-sorcery', name: 'Umbral Form' },
    anchor: /gaining the benefits below while your Innate Sorcery is active/,
    spends: 'Umbral Form',
    endsOn: BOTH,
    lasts: 'parent',
    during: 'innateSorcery',
    bound: true,
    effects: [
      {
        anchor: /Resistance to all damage except Force and Radiant damage/,
        change: { resist: allBut('force', 'radiant') },
      },
    ],
  },
  {
    id: 'crownOfSpellfire',
    feature: { cls: 'sorcerer', sub: 'sorcerer/spellfire-sorcery', name: 'Crown of Spellfire' },
    anchor: /gaining the following benefits while this use of Innate Sorcery is active/,
    spends: 'Crown of Spellfire',
    endsOn: BOTH,
    lasts: 'parent',
    during: 'innateSorcery',
    bound: true,
    effects: [{ anchor: /You gain a Fly Speed of 60 feet/, change: fly(60) }],
  },
  // -- Warlock --------------------------------------------------------------------------------
  {
    id: 'hex',
    spell: 'hex',
    anchor: /extra 1d6 Necrotic damage to the target whenever you hit it with an attack roll/,
    endsOn: BOTH,
  },
  {
    id: 'formOfDread',
    feature: { cls: 'warlock', sub: 'warlock/undead-patron', name: 'Form of Dread' },
    anchor: /gaining the benefits below for 1 minute/,
    spends: 'Form of Dread',
    forms: ['Form of Dread', 'Superior Dread'],
    endsOn: BOTH,
  },
  {
    id: 'elementalGift',
    feature: { cls: 'warlock', sub: 'warlock/the-genie', name: 'Elemental Gift' },
    anchor: /a flying speed of 30 feet that lasts for 10 minutes/,
    spends: 'Elemental Gift',
    endsOn: BOTH,
    lasts: 'tenMinutes',
    effects: [{ anchor: /a flying speed of 30 feet that lasts for 10 minutes/, change: fly(30) }],
  },
  {
    id: 'shieldingAurora',
    feature: { cls: 'warlock', sub: 'warlock/the-seeker', name: 'Shielding Aurora' },
    anchor: /Until the end of your next turn/,
    spends: 'Shielding Aurora',
    endsOn: BOTH,
    lasts: 'turn',
    effects: [{ anchor: /you gain resistance to all damage/, change: { resist: DAMAGE_TYPES } }],
  },
  {
    id: 'hexbladesCurse',
    feature: {
      cls: 'warlock',
      sub: 'warlock/hexblade-patron-ua6-26-06-25',
      name: "Hexblade's Curse",
    },
    anchor: /for 1 minute/,
    spends: "Hexblade's Curse",
    endsOn: BOTH,
    lasts: 'minute',
  },
  // -- Wizard ---------------------------------------------------------------------------------
  {
    id: 'bladesong',
    feature: { cls: 'wizard', sub: 'wizard/bladesinger', name: 'Bladesong' },
    anchor: /The Bladesong lasts for 1 minute/,
    spends: 'Bladesong',
    endsOn: BOTH,
    ends: 'incapacitated',
    effects: [
      {
        anchor: /bonus to your AC equal to your Intelligence modifier \(minimum of \+1\)/,
        change: ({ mod }) => ({ ac: Math.max(1, mod('INT')), acLabel: 'INT' }),
      },
      { anchor: /your Speed increases by 10 feet/, change: { speed: 10 } },
      {
        anchor: /Advantage on Dexterity \(Acrobatics\) checks/,
        change: { advantage: { skills: ['acrobatics'] } },
      },
    ],
  },
  {
    id: 'thoughtForm',
    feature: { cls: 'wizard', sub: 'wizard/psionics-ua', name: 'Thought Form' },
    anchor: /The transformation lasts for 10 minutes/,
    spends: 'Thought Form',
    endsOn: BOTH,
    lasts: 'tenMinutes',
    ends: 'incapacitated',
    effects: [
      {
        anchor:
          /You gain resistance to psychic damage and to bludgeoning, piercing, and slashing damage from nonmagical/,
        change: { resist: ['psychic'], resistNonmagical: RAGE_RESISTANCES },
      },
    ],
  },
  {
    id: 'durableMagic',
    feature: { cls: 'wizard', sub: 'wizard/war-magic', name: 'Durable Magic' },
    anchor: /While you maintain concentration on a spell/,
    endsOn: [],
    lasts: 'untilEnded',
    auto: 'concentration',
    effects: [
      {
        anchor: /you have a \+2 bonus to AC and all saving throws/,
        change: { ac: 2, saves: 2 },
      },
    ],
  },
  // -- Species --------------------------------------------------------------------------------
  {
    id: 'celestialRevelation',
    species: { id: 'aasimar', name: 'Celestial Revelation' },
    anchor: /The transformation lasts for 1 minute/,
    spends: 'Celestial Revelation',
    endsOn: BOTH,
    lasts: 'minute',
    effects: [
      {
        anchor: /The extra damage equals your Proficiency Bonus/,
        change: ({ pb }) => ({ extra: { dice: `${pb}`, on: 'any', oncePerTurn: true } }),
      },
    ],
    options: [
      {
        list: [
          {
            id: 'wings',
            anchor: /Heavenly Wings\./,
            effects: [{ anchor: /you have a Fly Speed equal to your Speed/, change: fly('speed') }],
          },
          { id: 'radiance', anchor: /Inner Radiance\./ },
          { id: 'shroud', anchor: /Necrotic Shroud\./ },
        ],
      },
    ],
  },
  {
    id: 'draconicFlight',
    species: { id: 'dragonborn', name: 'Draconic Flight' },
    anchor: /spectral wings on your back that last for 10 minutes/,
    spends: 'Draconic Flight',
    endsOn: BOTH,
    lasts: 'tenMinutes',
    ends: 'incapacitated',
    effects: [{ anchor: /you have a Fly Speed equal to your Speed/, change: fly('speed') }],
  },
  {
    id: 'largeForm',
    species: { id: 'goliath', name: 'Large Form' },
    anchor: /This transformation lasts for 10 minutes/,
    spends: 'Large Form',
    endsOn: BOTH,
    lasts: 'tenMinutes',
    effects: [
      {
        anchor: /you have Advantage on Strength checks/,
        change: { advantage: { checks: ['STR'] } },
      },
      { anchor: /your Speed increases by 10 feet/, change: { speed: 10 } },
    ],
  },
  {
    id: 'shifting',
    species: { id: 'shifter', name: 'Shifting' },
    anchor: /This transformation lasts for 1 minute/,
    spends: 'Shifting',
    endsOn: BOTH,
    lasts: 'minute',
    tempHp: { anchor: /equal to 2 times your Proficiency Bonus/, n: ({ pb }) => 2 * pb },
    // the option chosen with the species is the only one its text keeps
    effects: [
      { anchor: /While shifted, you have a \+1 bonus to your Armor Class/, change: { ac: 1 } },
      { anchor: /While you are shifted, your Speed increases by 10 feet/, change: { speed: 10 } },
      {
        anchor: /While shifted, you have Advantage on Wisdom checks/,
        change: { advantage: { checks: ['WIS'] } },
      },
    ],
  },
];

/** The definition of a state, also from an entry of state.active with its choice ("rage:bear"). */
export const stateDef = (entry: string): ActiveStateDef | undefined => {
  const id = entry.split(':')[0];
  return ACTIVE_STATES.find((d) => d.id === id);
};

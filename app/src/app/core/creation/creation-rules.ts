import { PLAN_GROUP, extraPlanOf } from '../artificer/plans';
import { Character } from '../models/character';
import {
  Ability,
  Background,
  ClassOption,
  DndClass,
  Feat,
  Species,
  Spell,
  Spellcasting,
  Subclass,
  isCurrent,
} from '../models/compendium';
import { TOOL_CHOICE, castingOf } from '../rules/engine';
export {
  expandedSpellIds,
  expandsSpellList,
  extraSpellLists,
  spellSlug,
} from '../rules/expanded-spells';
import { multiclassGains } from '../rules/multiclass';
import { Sheet } from '../rules/sheet';
import { hpMethodAt } from './hp-levels';
import { countsFor, spellCasters, spellsByClassOf } from './spell-choices';
import { ABILITIES, SKILL_ABILITY } from '../rules/tables';

/**
 * Rules of character creation (2024 Player's Handbook), as pure functions the wizard uses
 * to offer choices and to tell what's still missing or doesn't meet a requirement. They never
 * block: an incomplete character, or one with exceptions the DM allows, can still be saved.
 */

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
export const POINT_BUY_BUDGET = 27;
const POINT_COST: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };

export function pointBuyCost(scores: Record<Ability, number>): number {
  return ABILITIES.reduce((n, a) => n + (POINT_COST[scores[a]] ?? Infinity), 0);
}

/** Background increases: +2 and +1 to two of its three abilities, or +1 to all three. */
export function backgroundIncreasesValid(
  bg: Background,
  inc: Partial<Record<Ability, number>>,
): boolean {
  const entries = Object.entries(inc).filter(([, v]) => v) as [Ability, number][];
  if (entries.some(([a]) => !bg.abilityScores.includes(a))) return false;
  const values = entries.map(([, v]) => v).sort();
  return values.join() === '1,2' || values.join() === '1,1,1';
}

export type SlotKind = 'asi' | 'fighting-style' | 'epic-boon';

export interface FeatSlot {
  slot: string;
  classId: string;
  level: number;
  kind: SlotKind;
}

/** Levels at which the class grants a feat choice, read from its progression table. */
export function featSlots(cls: DndClass, level: number): FeatSlot[] {
  const out: FeatSlot[] = [];
  for (const row of cls.progression.rows.slice(0, level)) {
    for (const f of row.features) {
      // "Improvemnt": a typo in the Blood Hunter table on the wiki
      const kind: SlotKind | null = /ability score improvem?e?nt/i.test(f)
        ? 'asi'
        : /^(additional )?fighting style/i.test(f)
          ? 'fighting-style'
          : /epic boon/i.test(f)
            ? 'epic-boon'
            : null;
      if (kind)
        out.push({ slot: `${cls.id}:${row.level}`, classId: cls.id, level: row.level, kind });
    }
  }
  return out;
}

/** Slot (in choices.featSlots) of the feat a species gives, such as Human's Versatile. */
export const SPECIES_SLOT = 'species';

/**
 * The feat a species lets you choose: 'origin' (Human's Versatile: "an Origin feat of your
 * choice") or 'any' (Custom Lineage: "one feat of your choice for which you qualify"); null if none.
 */
export function speciesFeatKind(species: Species | undefined): 'origin' | 'any' | null {
  const traits = species?.traits ?? [];
  if (traits.some((t) => /origin feat of your choice/i.test(t.description))) return 'origin';
  if (traits.some((t) => t.name === 'Feat' && /one feat of your choice/i.test(t.description)))
    return 'any';
  return null;
}

/** The feats a species' feat can be: origin feats, plus the general ones for 'any'. */
export function featsForSpecies(kind: 'origin' | 'any' | null, feats: Feat[]): Feat[] {
  if (!kind) return [];
  return feats
    .filter(
      (f) =>
        f.edition === '2024' &&
        (f.category === 'origin' || (kind === 'any' && f.category === 'general')),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** What the feat rules need of the character's species: its id and the sizes it can be. */
export interface SpeciesRef {
  id: string;
  size: string[];
}

/** Whether a feat's species requirement is met: one of its species, or a size it allows. */
export function speciesFits(feat: Feat, species: SpeciesRef | null): boolean {
  const pre = feat.prerequisites;
  if (!pre?.species?.length) return true;
  if (!species) return false;
  return pre.species.includes(species.id) || !!pre.size?.some((z) => species.size.includes(z));
}

/**
 * Feats that can fill a slot. ASI levels: the Ability Score Improvement feat, a general feat, or
 * a racial feat of the character's species (only those: racial feats of other species are left
 * out; a feat open to several species comes with only the character's one). Other prerequisites that aren't met are included too (featIssues says why).
 */
export function featsForSlot(
  kind: SlotKind,
  feats: Feat[],
  species: SpeciesRef | null = null,
): Feat[] {
  const speciesId = species?.id ?? null;
  const fits = (f: Feat) =>
    kind === 'asi'
      ? f.category === 'general' || (f.category === 'racial' && speciesFits(f, species))
      : f.category === kind;
  return (
    feats
      .filter(fits)
      // a racial feat open to several species is shown under the character's one only
      .map((f) =>
        f.category === 'racial' && speciesId && f.prerequisites
          ? { ...f, prerequisites: { ...f.prerequisites, species: [speciesId], size: undefined } }
          : f,
      )
      .sort((a, b) =>
        a.id === 'ability-score-improvement'
          ? -1
          : b.id === 'ability-score-improvement'
            ? 1
            : a.name.localeCompare(b.name),
      )
  );
}

/**
 * Fighting Style options a class's own Fighting Style feature names: "Instead of choosing one of
 * those feats, you can choose the option below. **Blessed Warrior.** ..." (Paladin; Ranger:
 * Druidic Warrior). Feat id → class id: only that class's Fighting Style slots offer them.
 */
export function classOnlyFeats(
  classes: Iterable<DndClass>,
  feats: readonly Feat[],
): Map<string, string> {
  const out = new Map<string, string>();
  for (const cls of classes)
    for (const f of cls.features) {
      const text = f.description ?? '';
      if (!/fighting style/i.test(f.name) || !/choose the option below/i.test(text)) continue;
      for (const m of text.matchAll(/\*\*([^*]+?)\.\*\*/g)) {
        const feat = feats.find((x) => x.category === 'fighting-style' && x.name === m[1]);
        if (feat) out.set(feat.id, cls.id);
      }
    }
  return out;
}

/** The feats of a slot of this class: those another class keeps for itself left out. */
export function featsForClassSlot(
  feats: readonly Feat[],
  classId: string,
  only: ReadonlyMap<string, string>,
): Feat[] {
  return feats.filter((f) => (only.get(f.id) ?? classId) === classId);
}

/**
 * How many Expertise picks the class gives up to a level: each Expertise feature = 2 skills, and
 * one more for a feature that says "Choose one of your skill proficiencies with which you lack
 * Expertise. You gain Expertise in that skill" (Deft Explorer).
 */
export function expertiseCount(cls: DndClass, level: number): number {
  const named = cls.progression.rows
    .slice(0, level)
    .reduce((n, r) => n + r.features.filter((f) => /^expertise$/i.test(f)).length * 2, 0);
  const inText = (cls.features ?? []).filter(
    (f) =>
      f.level <= level &&
      !/^expertise$/i.test(f.name) &&
      /Choose one of your skill proficiencies with which you lack Expertise\. You gain Expertise in that skill/i.test(
        f.description ?? '',
      ),
  ).length;
  return named + inText;
}

const COUNT_WORDS: Record<string, number> = { one: 1, two: 2, three: 3 };

/** Languages a class feature lets you choose up to a level: "You know two languages of your choice". */
export function extraLanguages(cls: DndClass, level: number): number {
  return (cls.features ?? [])
    .filter((f) => f.level <= level)
    .reduce((n, f) => {
      const m = /You know (one|two|three) languages? of your choice/i.exec(f.description ?? '');
      return n + (m ? COUNT_WORDS[m[1].toLowerCase()] : 0);
    }, 0);
}

/**
 * How many languages the player chooses besides Common: two for every character, plus those a class
 * feature lets you choose (Deft Explorer). `classes` pairs by position with the character's classes.
 */
export function chosenLanguageLimit(
  entries: readonly { level: number }[],
  classes: readonly (DndClass | undefined)[],
): number {
  return (
    2 + entries.reduce((n, c, i) => n + (classes[i] ? extraLanguages(classes[i]!, c.level) : 0), 0)
  );
}

/**
 * The subclasses a class offers, by name. Older versions of another one are left out, except those
 * in `keep`: the one the character has (or had when it was opened for editing).
 */
export function subclassesFor(
  classId: string,
  subclasses: Subclass[],
  keep: readonly (string | null | undefined)[] = [],
): Subclass[] {
  return subclasses
    .filter((s) => s.classId === classId && (isCurrent(s) || keep.includes(s.id)))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Highest spell level a spellcasting table allows at a class level (0 = cantrips only / none). */
export function maxSpellLevel(sc: Spellcasting | null | undefined, level: number): number {
  const row = sc?.slotsByLevel[level - 1] ?? [];
  let max = 0;
  row.forEach((n, i) => n > 0 && (max = i + 1));
  return max;
}

/**
 * Spells a caster can pick at a class level: from its list (a subclass caster may use another
 * class's, e.g. Eldritch Knight → wizard), up to the highest slot level its table gives.
 */
export function spellsFor(
  listId: string,
  sc: Spellcasting,
  level: number,
  spells: Spell[],
  /** Spell ids added to the list for this character (a 2014 Warlock patron's expanded list). */
  extra: readonly string[] = [],
  /** Other lists its leveled spells may come from (Magical Secrets); never its cantrips. */
  alsoLists: readonly string[] = [],
): { cantrips: Spell[]; leveled: Spell[] } {
  const max = maxSpellLevel(sc, level);
  const added = new Set(extra);
  const mine = spells
    .filter(
      (s) =>
        s.classes.includes(listId) ||
        added.has(s.id) ||
        (s.level > 0 && alsoLists.some((l) => s.classes.includes(l))),
    )
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  return {
    cantrips: mine.filter((s) => s.level === 0),
    leveled: mine.filter((s) => s.level >= 1 && s.level <= max),
  };
}

/** The class whose spell list a caster uses: its own, or the one its subclass table names. */
export function spellListOf(cls: DndClass, sc: Spellcasting): string {
  return cls.spellcasting ? cls.id : (sc.spellList ?? cls.id);
}

/** Progression column that says how many options of a group the class knows. */
const OPTION_COUNT_COLUMN: Record<string, RegExp> = {
  'eldritch-invocation': /invocation/i,
  'blood-curse': /blood curse/i,
  'artificer-infusion': /infusion/i,
  'magic-item-plan': /plans known/i,
};

/**
 * Groups whose count is only in the feature's text, not in a table column: class level → options
 * known from that level on ("two Metamagic options… two more at Sorcerer level 10 and 17").
 */
const OPTION_COUNT_BY_LEVEL: Record<string, Record<number, number>> = {
  metamagic: { 2: 2, 10: 4, 17: 6 },
  maneuver: { 3: 3, 7: 5, 10: 7, 15: 9 },
  mutagen: { 3: 4, 7: 5, 11: 6, 15: 7, 18: 8 },
  // "two Arcane Shot options... an additional one when you reach Fighter levels 7, 10, 15, and 18"
  'arcane-shot': { 3: 2, 7: 3, 10: 4, 15: 5, 18: 6 },
  // Rune Knight's Runes Known table
  rune: { 3: 2, 7: 3, 10: 4, 15: 5 },
  // "one rite ... an additional crimson rite at 7th level, and again at 14th level"
  'crimson-rite': { 2: 1, 7: 2, 14: 3 },
};

export interface OptionGroup {
  group: string;
  options: ClassOption[];
  /** How many the class knows at this level, or null when nothing says (no limit shown). */
  count: number | null;
}

function optionCount(cls: DndClass, level: number, group: string): number | null {
  const col = cls.progression.columns.find((c) => OPTION_COUNT_COLUMN[group]?.test(c));
  if (col) {
    const value = parseInt(cls.progression.rows[level - 1]?.values[col] ?? '', 10);
    return Number.isNaN(value) ? null : value;
  }
  const byLevel = OPTION_COUNT_BY_LEVEL[group];
  if (!byLevel) return null;
  return Object.entries(byLevel).reduce((n, [from, count]) => (level >= +from ? count : n), 0);
}

/** Option lists (invocations, blood curses, maneuvers...) of the class and its subclass. */
export function optionGroupsFor(
  cls: DndClass,
  level: number,
  subclassId: string | null,
  options: ClassOption[],
  /** The subclass, for what it adds to a group (Armorer: one more Armor plan). */
  sub?: Subclass | null,
): OptionGroup[] {
  const mine = options.filter(
    (o) => o.classId === cls.id && (!o.subclassId || o.subclassId === subclassId),
  );
  const groups = new Map<string, ClassOption[]>();
  // every option is returned (sorted); the screens hide the locked ones with visibleOptions()
  for (const o of mine) groups.set(o.group, [...(groups.get(o.group) ?? []), o]);
  return (
    [...groups.entries()]
      .map(([group, opts]) => ({
        group,
        // by the level they require (none = 1), as the wizard and level-up list them
        options: opts.sort(
          (a, b) =>
            (a.prerequisites?.level ?? 1) - (b.prerequisites?.level ?? 1) ||
            a.name.localeCompare(b.name),
        ),
        count: plusExtra(
          optionCount(cls, level, group),
          group === PLAN_GROUP && !!extraPlanOf(sub, level),
        ),
      }))
      // nothing to show before the level that gives the first one (plans: "-"; Metamagic: level 2)
      .filter((g) => (g.group !== PLAN_GROUP || g.count !== null) && g.count !== 0)
  );
}

const plusExtra = (n: number | null, extra: boolean) => (n !== null && extra ? n + 1 : n);

/** Whether one more option of the group can be picked (a full group only lets you untick). */
export function optionGroupFull(group: OptionGroup, chosen: number): boolean {
  return group.count !== null && chosen >= group.count;
}

/** Ids of the options of the same group that this one requires (e.g. "Pact of the Blade Invocation"). */
export function requiredOptions(o: ClassOption, all: ClassOption[]): ClassOption[] {
  const out: ClassOption[] = [];
  for (const part of (o.prerequisites?.raw ?? '').split(',')) {
    const m = part.trim().match(/^(.+?) Invocation$/i);
    const name = m?.[1].toLowerCase();
    const found =
      name &&
      all.find(
        (x) => x.group === o.group && x.classId === o.classId && x.name.toLowerCase() === name,
      );
    if (found && found.id !== o.id) out.push(found);
  }
  return out;
}

/** The part of a prerequisite text that the data does not let us check (cantrip, subclass...). */
export function optionUncheckedNote(o: ClassOption, all: ClassOption[]): string {
  const raw = o.prerequisites?.raw;
  if (!raw) return '';
  const known = new Set(requiredOptions(o, all).map((x) => `${x.name} invocation`.toLowerCase()));
  return raw
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p && !/^level \d+\+/i.test(p) && !/^\d+(st|nd|rd|th) level$/i.test(p))
    .filter((p) => !known.has(p.toLowerCase()))
    .join(', ');
}

export interface OptionLocks {
  /** Required class level above the character's (0 = none). */
  level: number;
  /** Required options (same group) not chosen yet. */
  requires: ClassOption[];
}

/** What keeps the character from taking an option now, from the structured prerequisites. */
export function optionLocks(
  o: ClassOption,
  level: number,
  all: ClassOption[],
  chosen: readonly string[],
): OptionLocks {
  const need = o.prerequisites?.level ?? 0;
  return {
    level: need > level ? need : 0,
    requires: requiredOptions(o, all).filter((r) => !chosen.includes(r.id)),
  };
}

export interface VisibleOptions {
  /** Takeable options, plus already-chosen ones that no longer qualify (flagged by the screen). */
  shown: ClassOption[];
  /** Hidden for the class level: they unlock when the class levels up. */
  hiddenByLevel: number;
  /** Hidden until the option they require is chosen. */
  hiddenByRequirement: number;
}

/**
 * What a class option list shows: the options whose class level and required options are met,
 * and any option already chosen (so a saved choice can always be seen and unchecked).
 */
export function visibleOptions(
  options: ClassOption[],
  level: number,
  chosen: readonly string[],
): VisibleOptions {
  const out: VisibleOptions = { shown: [], hiddenByLevel: 0, hiddenByRequirement: 0 };
  for (const o of options) {
    const locks = optionLocks(o, level, options, chosen);
    if (chosen.includes(o.id) || (!locks.level && !locks.requires.length)) out.shown.push(o);
    else if (locks.level) out.hiddenByLevel++;
    else out.hiddenByRequirement++;
  }
  return out;
}

export type Step =
  | 'class'
  | 'background'
  | 'species'
  | 'abilities'
  | 'hp'
  | 'choices'
  | 'spells'
  | 'equipment'
  | 'details';
/**
 * The wizard's steps, in the order decisions are made when levelling up: species, background,
 * ability scores (just before the classes), classes and their choices, hit points (Constitution
 * counts), equipment and details; 'spells' only for casters (screens.ts).
 */
export const STEPS: Step[] = [
  'species',
  'background',
  'abilities',
  'class',
  'choices',
  'spells',
  'hp',
  'equipment',
  'details',
];

// -- languages, size, tools ----------------------------------------------------------------

/** 2024 Player's Handbook language tables. Characters know Common plus two standard languages. */
export const STANDARD_LANGUAGES = [
  'Common Sign Language',
  'Draconic',
  'Dwarvish',
  'Elvish',
  'Giant',
  'Gnomish',
  'Goblin',
  'Halfling',
  'Orc',
];
export const RARE_LANGUAGES = [
  'Abyssal',
  'Celestial',
  'Deep Speech',
  'Druidic',
  'Infernal',
  'Primordial',
  'Sylvan',
  "Thieves' Cant",
  'Undercommon',
];

/** Tool kinds a background or class may let you choose from. */
export const TOOL_GROUPS: Record<string, string[]> = {
  "Artisan's Tools": [
    "Alchemist's Supplies",
    "Brewer's Supplies",
    "Calligrapher's Supplies",
    "Carpenter's Tools",
    "Cartographer's Tools",
    "Cobbler's Tools",
    "Cook's Utensils",
    "Glassblower's Tools",
    "Jeweler's Tools",
    "Leatherworker's Tools",
    "Mason's Tools",
    "Painter's Supplies",
    "Potter's Tools",
    "Smith's Tools",
    "Tinker's Tools",
    "Weaver's Tools",
    "Woodcarver's Tools",
  ],
  'Gaming Set': ['Dice', 'Dragonchess', 'Playing Cards', 'Three-Dragon Ante'],
  'Musical Instrument': [
    'Bagpipes',
    'Drum',
    'Dulcimer',
    'Flute',
    'Horn',
    'Lute',
    'Lyre',
    'Pan Flute',
    'Shawm',
    'Viol',
  ],
};

/** Tools besides the artisan's tools, gaming sets and instruments (Skilled, species picks). */
export const OTHER_TOOLS = [
  'Disguise Kit',
  'Forgery Kit',
  'Herbalism Kit',
  "Navigator's Tools",
  "Poisoner's Kit",
  "Thieves' Tools",
];

/** Every tool a "tool of your choice" can be. */
export const ALL_TOOLS = [...Object.values(TOOL_GROUPS).flat(), ...OTHER_TOOLS];

export interface ToolChoice {
  slot: string;
  /** The text it comes from, e.g. "Choose 3 Musical Instruments". */
  text: string;
  /** Tool kinds offered (keys of TOOL_GROUPS), for labels. */
  groups: string[];
  count: number;
  options: string[];
}

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 };

function parseToolChoice(slot: string, text: string): ToolChoice | null {
  if (!TOOL_CHOICE.test(text)) return null;
  const groups = [
    /artisan/i.test(text) && "Artisan's Tools",
    /gaming/i.test(text) && 'Gaming Set',
    /instrument/i.test(text) && 'Musical Instrument',
  ].filter((g): g is string => !!g);
  if (!groups.length) return null;
  const m =
    text.match(/choose (\d|one|two|three|four)/i) ??
    text.match(/\b(\d|one|two|three|four) (?:kind|type)/i);
  const count = m ? (NUMBER_WORDS[m[1].toLowerCase()] ?? parseInt(m[1], 10)) : 1;
  return { slot, text, groups, count, options: groups.flatMap((g) => TOOL_GROUPS[g]) };
}

/** Every "choose one kind of ..." tool choice from the background, starting class and later classes. */
export function toolChoices(classes: DndClass[], background: Background | undefined): ToolChoice[] {
  const out: ToolChoice[] = [];
  const bg = background?.tools ? parseToolChoice('background', background.tools) : null;
  if (bg) out.push(bg);
  const [first, ...rest] = classes;
  for (const t of first?.proficiencies.tools ?? []) {
    const c = parseToolChoice(`class:${first.id}`, t);
    if (c) out.push(c);
  }
  for (const cls of rest) {
    if (multiclassGains(cls).instrument)
      out.push({
        slot: `multiclass:${cls.id}`,
        text: 'Musical Instrument',
        groups: ['Musical Instrument'],
        count: 1,
        options: TOOL_GROUPS['Musical Instrument'],
      });
  }
  return out;
}

// -- skills across classes ----------------------------------------------------------------

/** How many class skills to choose and from which: all of the starting class, plus one per later
 * class that grants a skill when multiclassing (Bard, Ranger, Rogue, Artificer...). */
export function skillPicks(classes: DndClass[]): { count: number; from: string[] } {
  const [first, ...rest] = classes;
  if (!first) return { count: 0, from: [] };
  let count = first.proficiencies.skills.choose;
  const from = new Set(first.proficiencies.skills.from);
  for (const cls of rest) {
    const g = multiclassGains(cls);
    if (!g.skill) continue;
    count++;
    for (const sk of g.skill === 'any' ? Object.keys(SKILL_ABILITY) : cls.proficiencies.skills.from)
      from.add(sk);
  }
  return { count, from: [...from] };
}

// -- requirements -----------------------------------------------------------------------------

export interface Note {
  key: string;
  params?: Record<string, string | number>;
  /** missing: not chosen yet; issue: chosen but doesn't meet a requirement. */
  kind: 'missing' | 'issue';
}

/** Why a feat can't normally be taken by this character (empty = it can). */
export function featIssues(feat: Feat, sheet: Sheet, species: SpeciesRef | null): Note[] {
  const pre = feat.prerequisites;
  if (!pre) return [];
  const out: Note[] = [];
  if (pre.level && sheet.totalLevel < pre.level)
    out.push({ key: 'create.issue.featLevel', params: { level: pre.level }, kind: 'issue' });
  if (pre.abilities?.length) {
    const ok = pre.abilities.map((a) => sheet.abilities[a.ability].score >= a.min);
    const met = pre.abilitiesMode === 'any' ? ok.some(Boolean) : ok.every(Boolean);
    if (!met) {
      const what = pre.abilities
        .map((a) => `${a.ability} ${a.min}`)
        .join(pre.abilitiesMode === 'any' ? ' / ' : ', ');
      out.push({ key: 'create.issue.featAbility', params: { what }, kind: 'issue' });
    }
  }
  if (!speciesFits(feat, species))
    out.push({
      key: 'create.issue.featSpecies',
      params: { what: [...(pre.species ?? []), ...(pre.size ?? [])].join(', ') },
      kind: 'issue',
    });
  if (pre.spellcasting && !sheet.spellcasting.classes.length)
    out.push({ key: 'create.issue.featSpellcasting', kind: 'issue' });
  for (const p of pre.proficiency ?? []) {
    const known = [...sheet.proficiencies.armor, ...sheet.proficiencies.weapons].map((x) =>
      x.toLowerCase(),
    );
    const word = p.replace(/ (armor|weapons?)$/, '').trim();
    if (!known.some((k) => k.includes(word) || k.startsWith('all')))
      out.push({ key: 'create.issue.featProficiency', params: { what: p }, kind: 'issue' });
  }
  return out;
}

/** Multiclassing needs 13 in the primary ability of every class (old and new). */
export function multiclassIssues(classes: DndClass[], sheet: Sheet): Note[] {
  if (classes.length < 2) return [];
  return classes.flatMap((cls) =>
    cls.multiclass.prerequisites
      .filter((g) => !g.anyOf.some((a) => sheet.abilities[a].score >= g.min))
      .map((g) => ({
        key: 'create.issue.multiclass',
        params: { cls: cls.name, what: `${g.anyOf.join(' / ')} ${g.min}` },
        kind: 'issue' as const,
      })),
  );
}

export type StepNotes = Record<Step, Note[]>;

export interface ReviewContext {
  /** In the same order as ch.classes (undefined when an id isn't in the compendium). */
  classes: (DndClass | undefined)[];
  /** The chosen subclass of each of those classes. */
  subclasses?: (Subclass | undefined)[];
  background?: Background;
  species?: Species;
  sheet: Sheet | null;
  feats: Map<string, Feat>;
  spells: Map<string, Spell>;
}

/** Everything still missing or not meeting a requirement, step by step. */
export function review(ch: Character, ctx: ReviewContext): StepNotes {
  const out: StepNotes = {
    class: [],
    background: [],
    species: [],
    abilities: [],
    hp: [],
    choices: [],
    spells: [],
    equipment: [],
    details: [],
  };
  const miss = (step: Step, key: string, params?: Note['params']) =>
    out[step].push({ key, params, kind: 'missing' });
  const classes = ctx.classes.filter((c): c is DndClass => !!c);

  // class
  if (!ch.classes.length || !classes.length) miss('class', 'create.missing.class');
  ch.classes.forEach((c, i) => {
    const cls = ctx.classes[i];
    if (cls && c.level >= cls.subclassLevel && !c.subclassId)
      miss('class', 'create.missing.subclass', { title: cls.subclassTitle });
  });
  const total = ch.classes.reduce((n, c) => n + c.level, 0);
  if (total > 20)
    out.class.push({ key: 'create.issue.levelCap', params: { total }, kind: 'issue' });
  if (ctx.sheet) out.class.push(...multiclassIssues(classes, ctx.sheet));
  for (const cls of classes.slice(1)) {
    const g = multiclassGains(cls);
    if (!g.known || g.estimated)
      out.class.push({
        key: g.known ? 'create.issue.multiclassEstimated' : 'create.issue.multiclassUnknown',
        params: { cls: cls.name },
        kind: 'issue',
      });
  }

  // background
  if (!ctx.background) miss('background', 'create.missing.background');
  else if (!backgroundIncreasesValid(ctx.background, ch.background?.abilityIncreases ?? {}))
    miss('background', 'create.missing.backgroundIncreases');

  // species, size, languages
  if (!ch.species) miss('species', 'create.missing.species');
  else if (ctx.species?.variants.some((v) => !v.reprint) && !ch.species.variant)
    miss('species', 'create.missing.variant');
  if (
    speciesFeatKind(ctx.species) &&
    !ch.choices.featSlots.some((f) => f.slot === SPECIES_SLOT && f.featId)
  )
    miss('species', 'create.missing.speciesFeat');
  // what the feats ask: spellcasting ability, spell list and spells, skills, tools...
  for (const m of ctx.sheet?.featMissing ?? [])
    miss(
      m.key === 'background' ? 'background' : m.key === SPECIES_SLOT ? 'species' : 'choices',
      `create.missing.feat.${m.what}`,
      { feat: m.feat },
    );
  // a species/variant trait whose text embeds its own choice (a lineage, a reprint's internal
  // tribe/creed...) and nothing picked for it yet (core/rules/trait-choices.ts).
  // Class and subclass features (Divine Order, Primal Lore...) are chosen in the Choices step.
  for (const w of ctx.sheet?.warnings ?? []) {
    const step: Step = w.params?.['from'] === 'class' ? 'choices' : 'species';
    if (w.key === 'sheet.warn.traitChoiceMissing')
      miss(step, 'create.missing.traitChoice', { trait: w.params!['trait'] });
    else if (w.key === 'sheet.warn.traitPickMissing')
      miss(step, 'create.missing.traitPick', { trait: w.params!['trait'] });
    else if (w.key === 'sheet.warn.speciesAbilityMissing')
      miss('species', 'create.missing.speciesAbility', { trait: w.params!['trait'] });
  }
  if (ctx.species && ctx.species.size.length > 1 && !ch.size)
    miss('species', 'create.missing.size');
  const chosen = ch.choices.languages;
  const langs = chosenLanguageLimit(ch.classes, ctx.classes);
  if (chosen.length < langs)
    miss('species', 'create.missing.languages', { count: langs - chosen.length });
  if (chosen.length > langs)
    out.species.push({ key: 'create.issue.tooManyLanguages', params: { n: langs }, kind: 'issue' });
  for (const l of chosen.filter((l) => RARE_LANGUAGES.includes(l)))
    out.species.push({ key: 'create.issue.rareLanguage', params: { what: l }, kind: 'issue' });

  // ability scores
  if (!ch.abilityScores || ABILITIES.some((a) => !ch.abilityScores!.base[a]))
    miss('abilities', 'create.missing.abilities');
  else if (
    ch.abilityScores.method === 'point-buy' &&
    pointBuyCost(ch.abilityScores.base) > POINT_BUY_BUDGET
  )
    out.abilities.push({ key: 'create.missing.pointBuy', kind: 'issue' });

  // hit points: a level to be rolled that wasn't rolled yet (it counts as the average meanwhile)
  ch.classes.forEach((c, ci) => {
    const cls = ctx.classes[ci];
    if (!cls) return;
    for (let i = 0; i < c.level; i++)
      if (hpMethodAt(c, i) === 'roll' && c.hp[i] == null)
        miss('hp', 'create.missing.hpRoll', { cls: cls.name, level: i + 1 });
  });

  // class choices
  if (classes.length) {
    const picks = skillPicks(classes);
    const bgSkills = new Set(ctx.background?.skills ?? []);
    const taken = ch.choices.skills.filter((s) => !bgSkills.has(s)).length;
    // Weapon Mastery (Barbarian, Fighter, Paladin, Ranger, Rogue): choose up to masterySlots
    // kinds of weapon of your choice with which you have proficiency.
    const slots = ctx.sheet?.combat.masterySlots ?? 0;
    const masteries = ch.choices.weaponMasteries ?? [];
    if (slots > 0 && masteries.length < slots)
      miss('choices', 'create.missing.weaponMasteries', { count: slots - masteries.length });
    if (masteries.length > slots)
      out.choices.push({
        key: 'create.issue.tooManyWeaponMasteries',
        params: { count: slots },
        kind: 'issue',
      });

    if (taken < picks.count)
      miss('choices', 'create.missing.skills', { count: picks.count - taken });
    if (taken > picks.count)
      out.choices.push({
        key: 'create.issue.tooManySkills',
        params: { count: picks.count },
        kind: 'issue',
      });

    const casters = spellCasters(
      ch,
      new Map(classes.map((k) => [k.id, k])),
      new Map((ctx.subclasses ?? []).filter((k): k is Subclass => !!k).map((k) => [k.id, k])),
    );
    const pickedBy = spellsByClassOf(ch.choices, casters, ctx.spells);
    let emptySlots = 0;
    ch.classes.forEach((c, i) => {
      const cls = ctx.classes[i];
      if (!cls) return;
      for (const slot of featSlots(cls, c.level)) {
        const featId = ch.choices.featSlots.find((f) => f.slot === slot.slot)?.featId;
        const feat = featId ? ctx.feats.get(featId) : undefined;
        if (!feat) emptySlots++;
        else if (ctx.sheet)
          for (const n of featIssues(feat, ctx.sheet, ctx.species ?? null))
            out.choices.push({ ...n, params: { ...n.params, feat: feat.name } });
      }
      // spell picks per caster (the class, or a subclass that casts on its own): each class has
      // its own allowance, a spell picked for another class doesn't count here
      const caster = casters.find((k) => k.classId === c.id);
      const sc = castingOf(cls, ctx.subclasses?.[i]);
      if (sc && caster) {
        const { cantrips, leveled } = countsFor(pickedBy, caster, ctx.spells);
        const maxC = sc.cantripsByLevel?.[c.level - 1];
        const maxP = sc.preparedByLevel?.[c.level - 1];
        // fewer than the class table gives: still to pick (the spells step)
        if (maxC != null && cantrips < maxC)
          miss('spells', 'create.missing.cantrips', { cls: cls.name, count: maxC - cantrips });
        if (maxP != null && leveled < maxP)
          miss('spells', 'create.missing.spells', { cls: cls.name, count: maxP - leveled });
        if (maxC != null && cantrips > maxC)
          out.spells.push({
            key: 'create.issue.tooManyCantrips',
            params: { cls: cls.name, count: maxC },
            kind: 'issue',
          });
        if (maxP != null && leveled > maxP)
          out.spells.push({
            key: 'create.issue.tooManySpells',
            params: { cls: cls.name, count: maxP },
            kind: 'issue',
          });
      }
    });
    if (emptySlots) miss('choices', 'create.missing.feats', { count: emptySlots });

    for (const tc of toolChoices(classes, ctx.background)) {
      const got = ch.choices.toolChoices.find((t) => t.slot === tc.slot)?.tools.length ?? 0;
      const step: Step = tc.slot === 'background' ? 'background' : 'choices';
      if (got < tc.count)
        miss(step, 'create.missing.tools', { group: tc.groups.join(' / '), count: tc.count - got });
      if (got > tc.count)
        out[step].push({
          key: 'create.issue.tooManyTools',
          params: { group: tc.groups.join(' / '), count: tc.count },
          kind: 'issue',
        });
    }
  }

  if (!ch.name.trim()) miss('details', 'create.missing.name');
  return out;
}

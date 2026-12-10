import { Step } from './creation-rules';

/**
 * The creation wizard as a sequence of screens, ONE decision per screen, in the order the
 * decisions are made when levelling up: species (and lineage, each its own screen), background,
 * ability scores, how many levels in each class, what those levels give, then every choice of each
 * class one by one (subclass, skills, feats, spells...), and last hit points, equipment and
 * identity. Each block (species, background, classes) ends with a summary of all it gave.
 *
 * The list is rebuilt from the character as it changes: a decision appears once what it depends on
 * is chosen (the variant after the species, the subclass once the class reaches its level...).
 * Pure: the wizard and its tests share it. See docs/creador-estandares.md for how each screen looks.
 */

export type ScreenKind =
  // species
  | 'species'
  | 'variant'
  | 'trait-choice'
  | 'trait-pick'
  | 'species-ability'
  | 'size'
  | 'species-feat'
  | 'feat-choices'
  | 'languages'
  | 'species-summary'
  // background
  | 'background'
  | 'bg-increases'
  | 'tools'
  | 'background-summary'
  // classes
  | 'classes'
  | 'features'
  // each class's choices
  | 'subclass'
  | 'key-ability'
  | 'sub-spell-ability'
  | 'skills'
  | 'class-feature'
  | 'expertise'
  | 'masteries'
  | 'feat-slot'
  | 'slot-ability'
  | 'options'
  | 'cantrips'
  | 'spells'
  | 'class-summary'
  // the rest
  | 'ability-method'
  | 'ability-scores'
  | 'hp'
  | 'equipment'
  | 'shop'
  | 'armor'
  | 'shield'
  | 'name'
  | 'folder'
  | 'portrait'
  | 'notes'
  | 'review';

export interface Screen {
  /** Unique and stable while the character keeps the same choices ("feat-slot:wizard-4"...). */
  id: string;
  kind: ScreenKind;
  /** The step of the old wizard it belongs to: its notes (missing, issues) and its progress. */
  step: Step;
  /** The class (row index in `character.classes`) the screen is for. */
  classIndex?: number;
  /** What it is about: a trait-choice key, a feat slot, a tool slot, an option group... */
  key?: string;
}

export interface ClassScreenInput {
  /** Class id (empty: row without class yet). */
  id: string;
  /** The class level reaches its subclass. */
  subclass: boolean;
  /** The class lets choose its key/spellcasting ability (Fighter's...). */
  keyAbility: boolean;
  /** The chosen subclass lets choose its spellcasting ability. */
  subSpellAbility: boolean;
  /** Keys of the class/subclass features that ask to choose (sheet.featureChoices). */
  featureChoices: string[];
  /** Feat slots: slot id, the key of its feat's own choices (null: none) and ability picks. */
  slots: { slot: string; featChoices: string | null; abilityPicks: boolean }[];
  /** Option groups (invocations, maneuvers, metamagic...). */
  optionGroups: string[];
  /** Tool slots of this class (tools to choose). */
  toolSlots: string[];
  cantrips: boolean;
  spells: boolean;
}

export interface ScreenInput {
  species: boolean;
  variants: boolean;
  traitChoices: string[];
  traitPicks: string[];
  speciesAbility: boolean;
  size: boolean;
  speciesFeat: boolean;
  /** Key of the species feat's own choices (null: none or no feat yet). */
  speciesFeatChoices: string | null;
  background: boolean;
  backgroundFeatChoices: string | null;
  backgroundTools: boolean;
  classes: ClassScreenInput[];
  /** Skills to choose (from the starting class). */
  skills: boolean;
  expertise: boolean;
  masteries: boolean;
  /** Ability scores already have a method. */
  abilityMethod: boolean;
  /** There are classes (hit points, equipment). */
  hasClass: boolean;
  /** A shield is carried: whether to wear it is its own decision. */
  shield?: boolean;
}

export function buildScreens(i: ScreenInput): Screen[] {
  const out: Screen[] = [];
  const add = (kind: ScreenKind, step: Step, extra: Partial<Screen> = {}) =>
    out.push({
      id: [kind, extra.classIndex, extra.key].filter((x) => x !== undefined).join(':'),
      kind,
      step,
      ...extra,
    });

  // 1. species
  add('species', 'species');
  if (i.species) {
    if (i.variants) add('variant', 'species');
    for (const key of i.traitChoices) add('trait-choice', 'species', { key });
    for (const key of i.traitPicks) add('trait-pick', 'species', { key });
    if (i.speciesAbility) add('species-ability', 'species');
    if (i.size) add('size', 'species');
  }
  if (i.speciesFeat) {
    add('species-feat', 'species');
    if (i.speciesFeatChoices) add('feat-choices', 'species', { key: i.speciesFeatChoices });
  }
  add('languages', 'species');
  if (i.species) add('species-summary', 'species');

  // 2. background
  add('background', 'background');
  if (i.background) {
    if (i.backgroundFeatChoices)
      add('feat-choices', 'background', { key: i.backgroundFeatChoices });
    add('bg-increases', 'background');
    if (i.backgroundTools) add('tools', 'background', { key: 'background' });
    add('background-summary', 'background');
  }

  // 3. ability scores, just before the classes
  add('ability-method', 'abilities');
  if (i.abilityMethod) add('ability-scores', 'abilities');

  // 4. classes and levels, then what those levels give
  add('classes', 'class');
  const classes = i.classes.map((c, index) => ({ c, index })).filter((x) => x.c.id);
  if (classes.length) add('features', 'class');

  // 5. each class's choices, one by one
  if (i.skills && classes.length) add('skills', 'choices', { classIndex: classes[0].index });
  for (const { c, index } of classes) {
    const at = { classIndex: index };
    if (c.subclass) add('subclass', 'class', at);
    if (c.keyAbility) add('key-ability', 'class', at);
    if (c.subSpellAbility) add('sub-spell-ability', 'class', at);
    for (const key of c.featureChoices) add('class-feature', 'choices', { ...at, key });
    for (const key of c.toolSlots) add('tools', 'choices', { ...at, key });
    for (const s of c.slots) {
      add('feat-slot', 'choices', { ...at, key: s.slot });
      if (s.featChoices) add('feat-choices', 'choices', { ...at, key: s.featChoices });
      if (s.abilityPicks) add('slot-ability', 'choices', { ...at, key: s.slot });
    }
    for (const g of c.optionGroups) add('options', 'choices', { ...at, key: g });
    if (c.cantrips) add('cantrips', 'spells', at);
    if (c.spells) add('spells', 'spells', at);
  }
  const first = classes.length ? { classIndex: classes[0].index } : {};
  if (i.expertise) add('expertise', 'choices', first);
  if (i.masteries) add('masteries', 'choices', first);
  // the hit points close the class block, just before its summary
  if (i.hasClass) add('hp', 'hp');
  if (classes.length) add('class-summary', 'choices', first);

  // 6. equipment, identity
  add('equipment', 'equipment');
  add('shop', 'equipment');
  add('armor', 'equipment');
  if (i.shield) add('shield', 'equipment');
  add('name', 'details');
  add('folder', 'details');
  add('portrait', 'details');
  add('notes', 'details');
  add('review', 'details');
  return out;
}

/**
 * Where to stand after the list changed: the same screen if it is still there, else the one now at
 * the same position (the decision that took its place), within bounds.
 */
export function screenIndex(
  screens: readonly Screen[],
  id: string | null,
  fallback: number,
): number {
  if (id) {
    const i = screens.findIndex((s) => s.id === id);
    if (i >= 0) return i;
  }
  return Math.min(Math.max(fallback, 0), screens.length - 1);
}

/** The first screen of a step (a note tapped in the summary or the review). */
export function firstOfStep(screens: readonly Screen[], step: Step): number {
  return screens.findIndex((s) => s.step === step);
}

/** The kinds of screen that solve a note, by the note's anchor (wizard-steps.ts noteTarget). */
const ANCHOR_KINDS: Record<string, ScreenKind[]> = {
  class: ['classes'],
  subclass: ['subclass'],
  background: ['background'],
  'bg-increases': ['bg-increases'],
  'bg-feat': ['feat-choices'],
  'bg-tools': ['tools'],
  tools: ['tools'],
  species: ['species'],
  variant: ['variant'],
  'species-traits': ['trait-choice', 'trait-pick'],
  'species-ability': ['species-ability'],
  size: ['size'],
  languages: ['languages'],
  'species-feat': ['species-feat', 'feat-choices'],
  abilities: ['ability-method', 'ability-scores'],
  hp: ['hp'],
  skills: ['skills'],
  masteries: ['masteries'],
  expertise: ['expertise'],
  feats: ['feat-slot', 'feat-choices', 'slot-ability'],
  spells: ['cantrips', 'spells'],
  equipment: ['equipment'],
  name: ['name'],
};

/** The screen that solves a note: the first of its step with a kind matching the anchor. */
export function screenForTarget(
  screens: readonly Screen[],
  target: { step: Step; anchor: string },
): number {
  const kinds = ANCHOR_KINDS[target.anchor];
  if (kinds) {
    const inStep = screens.findIndex((s) => s.step === target.step && kinds.includes(s.kind));
    if (inStep >= 0) return inStep;
    const any = screens.findIndex((s) => kinds.includes(s.kind));
    if (any >= 0) return any;
  }
  return firstOfStep(screens, target.step);
}

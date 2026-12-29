import type { FeatureNote } from './feature-stats';
import type { SheetFeature } from './sheet';
import {
  ACTIVE_STATES,
  ActiveStateDef,
  ActiveStateId,
  EffectContext,
  Lasts,
  StateChange,
  StateEffect,
} from './state-defs';

export { ACTIVE_STATES, RAGE_RESISTANCES } from './state-defs';
export type { ActiveStateDef, ActiveStateId, StateChange } from './state-defs';

/**
 * States the player switches on and off during play (Rage, Wild Shape, a Hex on a target...):
 * which ones a character has, which are on, and what each one changes with its numbers
 * (state-defs.ts has the closed list, each entry backed by a text of the compendium). The
 * character keeps the ids that are on in `state.active`, and what was chosen in them as
 * "<state>:<option>" ("rage:bear", "sacredWeapon:<inventory entry>"); Wild Shape apart:
 * `state.wildShape` says which form.
 */

/** Something to choose while the state is on. */
export interface SheetStateOptions {
  /** English name of the feature that offers them. */
  feature: string;
  multi: boolean;
  /** The names are damage types. */
  damage: boolean;
  ids: string[];
  chosen: string[];
}

/** A state the character can switch, as the sheet shows it. */
export interface SheetActiveState {
  id: ActiveStateId;
  /** English name of the feature or spell it comes from. */
  source: string;
  /** Switched on by the player (state.active / state.wildShape). */
  on: boolean;
  /**
   * Switched on, but the text says it has ended: Rage with Heavy armor donned or with the
   * Incapacitated condition (Unconscious only, from Persistent Rage). Its effects don't apply.
   */
  ended: 'heavyArmor' | 'armor' | 'incapacitated' | 'unconscious' | 'zeroHp' | 'parent' | null;
  /** The counter it spends when switched on, and how many of its uses. */
  spends?: string;
  cost?: number;
  /** The class it belongs to, or 'species'. */
  owner: string;
  /** What it changes, with the options chosen, whether it's on or not. */
  changes: StateChange[];
  options?: SheetStateOptions[];
  /** One of the weapons held is picked: its inventory entry ('' until then). */
  weapon?: string;
  lasts?: Lasts;
  /** It has to be switched on while this other one is on. */
  during?: ActiveStateId;
  /** On by itself: no switch. */
  auto?: boolean;
}

/** Conditions that include Incapacitated (2024 rules glossary). */
const INCAPACITATING = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

export interface ActiveStatesInput {
  features: Pick<SheetFeature, 'name' | 'source' | 'level' | 'description'>[];
  classes: { id: string; level: number }[];
  /** Total level, Proficiency Bonus, modifiers and class table columns (for the numbers). */
  totalLevel: number;
  pb: number;
  mod: EffectContext['mod'];
  column: (classId: string, name: string) => string | undefined;
  /** Spell ids the character has. */
  spells: ReadonlySet<string>;
  /** state.active, state.wildShape and the conditions of the character. */
  active: readonly string[] | undefined;
  wildShape: unknown;
  conditions: readonly string[];
  heavyArmor: boolean;
  /** Wearing any armor / a Shield (Bladesong). */
  armor?: boolean;
  shield?: boolean;
  /** At 0 Hit Points. */
  down?: boolean;
  concentrating?: boolean;
}

const hasFeature = (input: ActiveStatesInput, cls: string, name: string, sub?: string) =>
  input.features.some((f) =>
    sub
      ? f.name === name && f.source.type === 'subclass' && f.source.id === sub
      : f.name === name && f.source.type === 'class' && f.source.id === cls,
  );

/** The numbers the effects of a state may depend on, for this character. */
export function effectContext(
  def: ActiveStateDef,
  c: Pick<ActiveStatesInput, 'classes' | 'totalLevel' | 'pb' | 'mod' | 'column'>,
): EffectContext {
  const cls = def.feature?.cls;
  return {
    level: cls ? (c.classes.find((x) => x.id === cls)?.level ?? 0) : c.totalLevel,
    pb: c.pb,
    mod: c.mod,
    column: (name) => (cls ? c.column(cls, name) : undefined),
  };
}

const flat = (text: string) => text.replace(/\*+/g, '').replace(/\s+/g, ' ');

/** The states this character can switch on, which of them are on, and what they change. */
export function activeStatesOf(input: ActiveStatesInput): SheetActiveState[] {
  const entries = input.active ?? [];
  const on = new Set(entries);
  const incapacitated = input.conditions.some((c) => INCAPACITATING.includes(c));
  const out: SheetActiveState[] = [];
  for (const def of ACTIVE_STATES) {
    let source: string | null = null;
    if (def.feature && hasFeature(input, def.feature.cls, def.feature.name, def.feature.sub))
      source = def.feature.name;
    const sp = def.species;
    if (
      sp &&
      input.features.some(
        (f) => f.name === sp.name && f.source.type === 'species' && f.source.id === sp.id,
      )
    )
      source = sp.name;
    // Hunter's Mark is always prepared with the Ranger's Favored Enemy
    if (def.id === 'huntersMark' && hasFeature(input, 'ranger', 'Favored Enemy'))
      source = "Hunter's Mark";
    if (def.spell && input.spells.has(def.spell))
      source = def.id === 'hex' ? 'Hex' : "Hunter's Mark";
    if (!source) continue;
    const isOn =
      def.id === 'wildShape'
        ? !!input.wildShape
        : def.auto
          ? !!input.concentrating
          : on.has(def.id);
    let ended: SheetActiveState['ended'] = null;
    if (isOn && def.ends === 'incapacitated' && incapacitated) ended = 'incapacitated';
    if (isOn && def.ends === 'unconscious' && input.conditions.includes('unconscious'))
      ended = 'unconscious';
    if (isOn && def.ends === 'zeroHp' && input.down) ended = 'zeroHp';
    // Bladesong: "ends early if ... you don armor or a Shield"
    if (isOn && def.id === 'bladesong' && (input.heavyArmor || input.armor || input.shield))
      ended = 'armor';
    if (isOn && def.id === 'rage') {
      // "it ends early if you don Heavy armor or have the Incapacitated condition"; Persistent
      // Rage (Barbarian 15): "ends early if you have the Unconscious condition ... or don Heavy armor"
      const persistent = hasFeature(input, 'barbarian', 'Persistent Rage');
      if (input.heavyArmor) ended = 'heavyArmor';
      else if (persistent && input.conditions.includes('unconscious')) ended = 'unconscious';
      else if (!persistent && incapacitated) ended = 'incapacitated';
    }

    // -- what it changes: only what the character's own features say
    const owner = def.feature?.cls ?? (sp ? 'species' : def.id === 'hex' ? 'warlock' : 'ranger');
    // (Rage is changed by the features of the Barbarian's subclasses too)
    const { cls, sub } = def.feature ?? {};
    const says = (id: string) =>
      sp ? id === sp.id : id === cls || (sub ? id === sub : id.startsWith(`${cls}/`));
    const textOf = (from: string | undefined): string => {
      const name = from ?? source;
      const f = input.features.find((x) => x.name === name && says(x.source.id));
      return flat(f?.description ?? '');
    };
    const ctx = effectContext(def, input);
    const changes: StateChange[] = [];
    const add = (effects: readonly StateEffect[] | undefined) => {
      for (const e of effects ?? []) {
        if (!e.anchor.test(textOf(e.from))) continue;
        if (e.without === 'armor' && input.armor) continue;
        if (e.without && input.heavyArmor) continue;
        changes.push(typeof e.change === 'function' ? e.change(ctx) : e.change);
      }
    };
    add(def.effects);
    const options: SheetStateOptions[] = [];
    for (const o of def.options ?? []) {
      const list = o.list.filter((x) => x.anchor.test(textOf(o.from)));
      if (!list.length) continue;
      const chosen = list.filter((x) => on.has(`${def.id}:${x.id}`));
      for (const x of chosen) add(x.effects);
      options.push({
        feature: o.from ?? source,
        multi: !!o.multi,
        damage: !!o.damage,
        ids: list.map((x) => x.id),
        chosen: chosen.map((x) => x.id),
      });
    }
    const weapon = entries.find((x) => x.startsWith(`${def.id}:`))?.slice(def.id.length + 1);
    out.push({
      id: def.id,
      source,
      on: isOn,
      ended,
      owner,
      changes,
      ...(def.spends ? { spends: def.spends } : {}),
      ...(def.cost ? { cost: def.cost } : {}),
      ...(options.length ? { options } : {}),
      ...(def.weapon ? { weapon: weapon ?? '' } : {}),
      ...(def.lasts ? { lasts: def.lasts } : {}),
      ...(def.during ? { during: def.during } : {}),
      ...(def.auto ? { auto: true } : {}),
    });
  }
  // the ones that only last while another is on (Umbral Form during Innate Sorcery) end with it
  for (const s of out) {
    const def = ACTIVE_STATES.find((d) => d.id === s.id)!;
    if (s.on && !s.ended && def.bound && !stateOn(out, def.during!)) s.ended = 'parent';
  }
  return out;
}

/** The states that are on and apply. */
export const activeOnes = (states: readonly SheetActiveState[] | undefined): SheetActiveState[] =>
  (states ?? []).filter((s) => s.on && !s.ended);

/** The state is on and its effects apply. */
export const stateOn = (states: readonly SheetActiveState[] | undefined, id: ActiveStateId) =>
  !!states?.some((s) => s.id === id && s.on && !s.ended);

/**
 * Notes and stats of the features that only hold while a state is on (the text says "while your
 * Rage is active", "Until the spell ends"...): the id of the note → the state.
 */
export const NOTE_WHILE: Record<string, ActiveStateId> = {
  rage: 'rage',
  frenzy: 'rage',
  divineFury: 'rage',
  fanaticalFocus: 'rage',
  relentlessRage: 'rage',
  hex: 'hex',
  huntersMark: 'huntersMark',
  innateSorcery: 'innateSorcery',
  lunarForm: 'wildShape',
};

/** Marks each note with the state it depends on (FeatureNote.while). */
export function tagNotes(notes: FeatureNote[]): void {
  for (const n of notes) {
    const w = NOTE_WHILE[n.id];
    if (w) n.while = w;
  }
}

import type { Ability } from '../models/compendium';
import { SheetActiveState, activeOnes } from './active-states';
import type { Sheet } from './sheet';

/** Advantage on a d20 Test given by a state that is on. */
export interface StateAdvantage {
  on: 'check' | 'save' | 'skill';
  /** The ability, or the skill id. */
  id: string;
  /** English name of the state's feature. */
  source: string;
}

/** The parts of a sheet a state may change (the engine's own, not yet returned). */
export interface StateTargets {
  armorClass: Sheet['armorClass'];
  speed: Record<string, number>;
  resistances: string[];
  conditionImmunities: string[];
  savingThrows: Sheet['savingThrows'];
  skills: Sheet['skills'];
  senses: Sheet['senses'];
  casters: { classId: string; saveDc: number }[];
  mod: (a: Ability) => number;
}

/**
 * Applies the states that are on to the numbers of the sheet. The changes to attacks are in
 * attacks.ts (they go on each line, with where they come from).
 */
export function applyStates(
  states: readonly SheetActiveState[] | undefined,
  t: StateTargets,
): StateAdvantage[] {
  const advantages: StateAdvantage[] = [];
  const all = activeOnes(states).flatMap((state) =>
    state.changes.map((change) => ({ state, change })),
  );
  // the walking Speed first: some speeds equal it
  for (const { change } of all) if (change.speed) t.speed['walk'] += change.speed;
  let cap = Infinity;
  for (const { state, change } of all) {
    for (const r of change.resist ?? []) if (!t.resistances.includes(r)) t.resistances.push(r);
    t.conditionImmunities.push(...(change.conditions ?? []));
    for (const x of change.speeds ?? []) {
      const feet =
        x.value === 'speed'
          ? t.speed['walk']
          : x.value === 'double'
            ? 2 * t.speed['walk']
            : x.value;
      t.speed[x.kind] = Math.max(t.speed[x.kind] ?? 0, feet);
    }
    if (change.speedCap) cap = Math.min(cap, change.speedCap);
    if (change.ac) {
      t.armorClass.value += change.ac;
      t.armorClass.formula += ` + ${change.acLabel ?? change.ac}`;
    }
    if (change.saves) for (const s of Object.values(t.savingThrows)) s.modifier += change.saves;
    if (change.saveDc)
      for (const c of t.casters) if (c.classId === state.owner) c.saveDc += change.saveDc;
    if (change.truesight) {
      const have = t.senses.find((x) => x.kind === 'truesight');
      if (have) have.range = Math.max(have.range, change.truesight);
      else t.senses.push({ kind: 'truesight', range: change.truesight, source: state.source });
    }
    const adv = change.advantage;
    for (const id of adv?.checks ?? []) advantages.push({ on: 'check', id, source: state.source });
    for (const id of adv?.saves ?? []) advantages.push({ on: 'save', id, source: state.source });
    for (const id of adv?.skills ?? []) advantages.push({ on: 'skill', id, source: state.source });
  }
  if (cap < Infinity) for (const k of Object.keys(t.speed)) t.speed[k] = Math.min(t.speed[k], cap);
  // Arms of the Astral Self: Wisdom in place of Strength (once, whichever states give it)
  const gain = t.mod('WIS') - t.mod('STR');
  if (gain > 0 && all.some((x) => x.change.wisForStr)) {
    t.savingThrows.STR.modifier += gain;
    for (const s of t.skills) if (s.ability === 'STR') s.modifier += gain;
  }
  return advantages;
}

/** Where the Advantage of a check, a save or a skill comes from (null: none by a state). */
export function advantageFrom(
  list: readonly StateAdvantage[] | undefined,
  on: 'check' | 'save',
  ability: string,
  skill?: string,
): string | null {
  const hit = list?.find(
    (a) => (a.on === on && a.id === ability) || (a.on === 'skill' && !!skill && a.id === skill),
  );
  return hit?.source ?? null;
}

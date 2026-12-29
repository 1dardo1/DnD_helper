import { effectContext } from '../rules/active-states';
import { ACTIVE_STATES, ActiveStateDef, ActiveStateId, stateDef } from '../rules/state-defs';
import { Sheet } from '../rules/sheet';
import { WildShapeRules } from '../rules/wild-shape';
import { dropConcentration } from './concentration';
import { PlayResource, PlayState, leaveForm, setResourceUsed } from './play-state';
import { restKey } from './rest-rules';

/**
 * Switching the states of core/rules/active-states.ts on and off, and taking or leaving a Wild
 * Shape form. Pure: each function returns the new play state (the same one when nothing changes).
 */

/**
 * The counter a state spends when switched on (Rages, Innate Sorcery, Wild Shape). A use read
 * from the feature's own text (Bladesong, Form of Dread) counts as well; one of a feat doesn't.
 */
export function counterOf(
  id: ActiveStateId,
  resources: readonly PlayResource[],
): PlayResource | null {
  const def = stateDef(id);
  const spends = def?.spends;
  if (!spends) return null;
  const same = resources.filter((r) => !r.feat && restKey(r.name) === restKey(spends));
  return (
    // Channel Divinity of a Cleric / Paladin: the one of the class of the mode
    same.find((r) => r.classId === def.feature?.cls) ??
    same[0] ??
    resources.find((r) => /^trait:/.test(r.key) && [r.name, r.feat].includes(spends)) ??
    null
  );
}

/** How many times a state can still be switched on (Infinity when it spends nothing). */
export function usesLeftFor(
  state: PlayState,
  id: ActiveStateId,
  resources: readonly PlayResource[],
): number {
  const r = counterOf(id, resources);
  if (!r) return Infinity;
  const left = r.max - Math.min(state.resources[r.key] ?? 0, r.max);
  return Math.floor(left / (stateDef(id)?.cost ?? 1));
}

/** Null when there aren't enough uses left. */
function spendUses(state: PlayState, r: PlayResource | null, n = 1): PlayState | null {
  if (!r) return state;
  const used = Math.min(state.resources[r.key] ?? 0, r.max);
  return used + n > r.max ? null : setResourceUsed(state, r.key, used + n, r.max);
}

/** Temporary Hit Points don't add up: the higher of the two amounts stays. */
const withTemp = (state: PlayState, thp: number): PlayState =>
  thp > state.hpTemp ? { ...state, hpTemp: thp } : state;

export { leaveForm };

const withActive = (state: PlayState, active: string[]): PlayState => {
  const next: PlayState = { ...state, active };
  if (!active.length) delete next.active;
  return next;
};

/**
 * Switches a state on (spending the uses of its counter; nothing happens when there aren't enough,
 * or when it needs another state that is off) or off, with what was chosen in it and the states
 * that only last while it does. Entering a Rage ends the Concentration ("You can't maintain
 * Concentration"), and some states give Temporary Hit Points when switched on. Wild Shape is
 * switched with assumeForm / leaveForm.
 */
export function switchState(
  state: PlayState,
  sheet: Sheet,
  resources: readonly PlayResource[],
  id: ActiveStateId,
  on: boolean,
): PlayState {
  if (id === 'wildShape') return on ? state : leaveForm(state);
  const def = stateDef(id);
  const list = state.active ?? [];
  if (on === list.includes(id)) return state;
  if (!on) {
    const gone = new Set([
      id,
      ...ACTIVE_STATES.filter((d) => d.bound && d.during === id).map((d) => d.id),
    ]);
    return withActive(
      state,
      list.filter((x) => !gone.has(x.split(':')[0])),
    );
  }
  if (def?.during && !list.includes(def.during)) return state;
  const paid = spendUses(state, counterOf(id, resources), def?.cost);
  if (!paid) return state;
  let next: PlayState = { ...paid, active: [...list, id] };
  if (id === 'rage') {
    next = dropConcentration(next);
    // Vitality Surge (World Tree): "When you activate your Rage, you gain a number of Temporary
    // Hit Points equal to your Barbarian level"
    const vitality = sheet.combat.stats?.find((n) => n.id === 'vitalityOfTheTree');
    next = withTemp(next, Number(vitality?.params?.['n'] ?? 0));
  }
  if (def?.tempHp) next = withTemp(next, def.tempHp.n(contextOf(def, sheet)));
  return next;
}

const contextOf = (def: ActiveStateDef, sheet: Sheet) =>
  effectContext(def, {
    classes: sheet.classes,
    totalLevel: sheet.totalLevel,
    pb: sheet.proficiencyBonus,
    mod: (a) => sheet.abilities[a].modifier,
    column: () => undefined,
  });

/**
 * Picks (or lets go of) something inside a state that is on: an option ("bear") or a weapon. Of a
 * set with one to choose, it replaces the one before; when several fit (Revelation in Flesh: one
 * benefit per point spent), each one after the first spends another use.
 */
export function chooseInState(
  state: PlayState,
  resources: readonly PlayResource[],
  id: ActiveStateId,
  choice: string,
  set: { ids: readonly string[]; multi?: boolean },
): PlayState {
  const list = state.active ?? [];
  if (!list.includes(id)) return state;
  const entry = `${id}:${choice}`;
  const mine = set.ids.map((x) => `${id}:${x}`);
  if (list.includes(entry))
    return withActive(
      state,
      list.filter((x) => x !== entry),
    );
  if (!set.multi) return withActive(state, [...list.filter((x) => !mine.includes(x)), entry]);
  const paid = list.some((x) => mine.includes(x))
    ? spendUses(state, counterOf(id, resources))
    : state;
  return paid ? withActive(paid, [...list, entry]) : state;
}

/**
 * Takes a known form: spends a use of Wild Shape (also when already in a form: "until you use
 * Wild Shape again"), gains the Temporary Hit Points of the feature, and remembers how long it
 * lasts. Nothing happens when no use is left.
 */
export function assumeForm(
  state: PlayState,
  resources: readonly PlayResource[],
  formId: string,
  rules: WildShapeRules,
  now = new Date(),
): PlayState {
  const paid = spendUses(state, counterOf('wildShape', resources));
  if (!paid) return state;
  return withTemp(
    { ...paid, wildShape: { formId, since: now.toISOString(), hours: rules.hours } },
    rules.tempHp,
  );
}

/**
 * Hex and Hunter's Mark last while you concentrate on them ("Until the spell ends"): starting to
 * concentrate on one switches its state on, and losing that concentration switches it off. A
 * state switched on by hand, without concentration, is left alone.
 */
export function followConcentration(prev: PlayState, next: PlayState): PlayState {
  const was = prev.concentration?.spellId;
  const is = next.concentration?.spellId;
  if (was === is) return next;
  const list = next.active ?? [];
  const stateOf = (spell: string | undefined) =>
    ACTIVE_STATES.find((d) => d.spell === spell && !!spell)?.id;
  const off = stateOf(was);
  const on = stateOf(is);
  const active = [...list.filter((x) => x !== off && x !== on), ...(on ? [on] : [])];
  if (active.length === list.length && active.every((x) => list.includes(x))) return next;
  const out: PlayState = { ...next, active };
  if (!active.length) delete out.active;
  return out;
}

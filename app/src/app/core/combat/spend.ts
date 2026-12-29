import { availableTempSlots, setTempSlotSpent } from '../artificer/tinker';
import { PlayState, setPactSpent, setResourceUsed, setSpentSlots } from '../play/play-state';
import { Sheet } from '../rules/sheet';
import type { Cost } from './combat-actions';

/** Uses left of a counter (state.resources keeps the uses spent). */
export function usesLeft(state: PlayState, key: string, max: number): number {
  return max - Math.min(state.resources[key] ?? 0, max);
}

/** Spell slots (shared, Pact Magic and the extra ones of Drain) of a level or higher unspent. */
export function slotsLeft(sheet: Sheet, state: PlayState, level: number): number {
  let n = 0;
  sheet.spellcasting.slots.forEach((max, i) => {
    if (i + 1 >= level) n += Math.max(0, max - (state.spentSlots[i] ?? 0));
  });
  const pact = sheet.spellcasting.pact;
  if (pact && pact.level >= level) n += Math.max(0, pact.slots - state.pactSlotsSpent);
  return n + availableTempSlots(state).filter((t) => t.level >= level).length;
}

/**
 * Where casting a spell of this level goes: a Pact Magic slot first for a Warlock spell (they are
 * all of the pact's level), otherwise the lowest shared slot of that level or higher, then a pact
 * slot. null: nothing left.
 */
export function slotFor(
  sheet: Sheet,
  state: PlayState,
  level: number,
  preferPact: boolean,
): { pact: true; level: number } | { pact: false; level: number } | null {
  const pact = sheet.spellcasting.pact;
  const pactOk = !!pact && pact.level >= level && state.pactSlotsSpent < pact.slots;
  if (preferPact && pactOk) return { pact: true, level: pact!.level };
  const slots = sheet.spellcasting.slots;
  for (let l = level; l <= slots.length; l++)
    if ((slots[l - 1] ?? 0) > (state.spentSlots[l - 1] ?? 0)) return { pact: false, level: l };
  return pactOk ? { pact: true, level: pact!.level } : null;
}

/** One way to pay for a spell: a shared slot, a Pact Magic slot or an extra one (Drain). */
export interface CastOption {
  source: 'slot' | 'pact' | 'temp';
  /** Level the spell is cast at. */
  level: number;
  left: number;
}

/**
 * Every slot a spell of this level can be cast with now, the default one (slotFor) first and the
 * rest from the lowest level up. An extra slot only leads when there is no other.
 */
export function castOptions(
  sheet: Sheet,
  state: PlayState,
  level: number,
  preferPact: boolean,
): CastOption[] {
  const out: CastOption[] = [];
  sheet.spellcasting.slots.forEach((max, i) => {
    const left = max - (state.spentSlots[i] ?? 0);
    if (i + 1 >= level && left > 0) out.push({ source: 'slot', level: i + 1, left });
  });
  const pact = sheet.spellcasting.pact;
  if (pact && pact.level >= level && pact.slots > state.pactSlotsSpent)
    out.push({ source: 'pact', level: pact.level, left: pact.slots - state.pactSlotsSpent });
  for (const t of availableTempSlots(state)) {
    const same = out.find((o) => o.source === 'temp' && o.level === t.level);
    if (same) same.left++;
    else if (t.level >= level) out.push({ source: 'temp', level: t.level, left: 1 });
  }
  const first = slotFor(sheet, state, level, preferPact);
  const lead = (o: CastOption) =>
    !!first && o.level === first.level && o.source === (first.pact ? 'pact' : 'slot');
  return out.sort((a, b) => Number(lead(b)) - Number(lead(a)) || a.level - b.level);
}

/** The state after casting with that slot (unchanged when it is not there any more). */
export function castWith(
  sheet: Sheet,
  state: PlayState,
  option: Pick<CastOption, 'source' | 'level'>,
): PlayState {
  const { source, level } = option;
  if (source === 'temp') {
    const t = availableTempSlots(state).find((x) => x.level === level);
    return t ? setTempSlotSpent(state, t.index, true) : state;
  }
  if (source === 'pact') {
    const pact = sheet.spellcasting.pact;
    if (!pact || state.pactSlotsSpent >= pact.slots) return state;
    return setPactSpent(state, state.pactSlotsSpent + 1, pact.slots);
  }
  const max = sheet.spellcasting.slots[level - 1] ?? 0;
  const spent = state.spentSlots[level - 1] ?? 0;
  return spent >= max ? state : setSpentSlots(state, level, spent + 1, max);
}

/** How many uses a cost has left now (slots of that level or higher). */
export function leftOf(sheet: Sheet, state: PlayState, cost: Cost): number {
  return cost.k === 'resource'
    ? usesLeft(state, cost.key, cost.max)
    : slotsLeft(sheet, state, cost.level);
}

/** The state after paying a cost once (unchanged when nothing is left). */
export function spend(sheet: Sheet, state: PlayState, cost: Cost): PlayState {
  if (cost.k === 'resource') {
    const used = Math.min(state.resources[cost.key] ?? 0, cost.max);
    return used >= cost.max ? state : setResourceUsed(state, cost.key, used + 1, cost.max);
  }
  const [first] = castOptions(sheet, state, cost.level, cost.pact);
  return first ? castWith(sheet, state, first) : state;
}

/** Gives one use of a counter back (an undo of the spend button). */
export function refund(state: PlayState, cost: Cost): PlayState {
  if (cost.k !== 'resource') return state;
  const used = Math.min(state.resources[cost.key] ?? 0, cost.max);
  return used <= 0 ? state : setResourceUsed(state, cost.key, used - 1, cost.max);
}

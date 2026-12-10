import { STANDARD_ARRAY } from './creation-rules';

/**
 * The standard array as a placing game: each value of the array goes to one ability (0 = empty).
 * Pure functions on the `base` record so the screen and its tests share them.
 */
export type Base<A extends string> = Record<A, number>;

/** The values not placed yet, in array order (the pile). */
export function pile<A extends string>(
  base: Base<A>,
  values: readonly number[] = STANDARD_ARRAY,
): number[] {
  const used = Object.values<number>(base);
  return values.filter((v) => !used.includes(v));
}

/** The ability holding a value (undefined: it is in the pile). */
export function holder<A extends string>(base: Base<A>, value: number): A | undefined {
  return (Object.keys(base) as A[]).find((a) => base[a] === value);
}

/**
 * Puts `value` on `target`. From the pile: whatever the target had goes back to the pile. From
 * another ability: the two swap (the other gets what the target had, maybe nothing).
 */
export function place<A extends string>(base: Base<A>, target: NoInfer<A>, value: number): Base<A> {
  if (value <= 0 || base[target] === value) return base;
  const out = { ...base };
  const from = holder(base, value);
  if (from) out[from] = base[target];
  out[target] = value;
  return out;
}

/** Moves what an ability holds onto another one (drag from slot to slot): they swap. */
export function moveSlot<A extends string>(
  base: Base<A>,
  from: NoInfer<A>,
  to: NoInfer<A>,
): Base<A> {
  if (from === to || !base[from]) return base;
  return place(base, to, base[from]);
}

/** Takes the value off an ability (back to the pile). */
export function clear<A extends string>(base: Base<A>, a: NoInfer<A>): Base<A> {
  return base[a] ? { ...base, [a]: 0 } : base;
}

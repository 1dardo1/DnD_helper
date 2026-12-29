import { PlayState, currentHp } from './play-state';

/** One thing that changed between two play states: what the "undo" line says. */
export type Change =
  | { k: 'hp'; n: number }
  | { k: 'temp'; n: number }
  /** Slots spent (n > 0) or given back (n < 0). */
  | { k: 'slot'; source: 'slot' | 'pact' | 'temp'; level: number; n: number }
  /** Uses spent (n > 0) or given back (n < 0) of a counter of state.resources. */
  | { k: 'resource'; key: string; n: number }
  | { k: 'hitDie'; die: string; n: number }
  | { k: 'condition'; id: string; on: boolean }
  | { k: 'exhaustion'; level: number }
  | { k: 'inspiration'; on: boolean }
  | { k: 'concentration'; spellId: string; on: boolean }
  | { k: 'death'; kind: 'successes' | 'failures'; n: number }
  | { k: 'active'; id: string; on: boolean };

/**
 * What a tap on the sheet changed, the most important first (hit points, what was spent, what
 * was switched on or off). Empty for changes that need no notice (a favorite, a note). Pure.
 */
export function changesBetween(
  prev: PlayState,
  next: PlayState,
  maxHp: number,
  pactLevel = 0,
): Change[] {
  const out: Change[] = [];
  const hp = currentHp(next, maxHp) - currentHp(prev, maxHp);
  if (hp) out.push({ k: 'hp', n: hp });
  if (next.hpTemp !== prev.hpTemp) out.push({ k: 'temp', n: next.hpTemp - prev.hpTemp });
  for (let i = 0; i < 9; i++) {
    const n = (next.spentSlots[i] ?? 0) - (prev.spentSlots[i] ?? 0);
    if (n) out.push({ k: 'slot', source: 'slot', level: i + 1, n });
  }
  const pact = next.pactSlotsSpent - prev.pactSlotsSpent;
  if (pact) out.push({ k: 'slot', source: 'pact', level: pactLevel, n: pact });
  (next.tempSlots ?? []).forEach((t, i) => {
    const before = prev.tempSlots?.[i];
    if (before && before.spent !== t.spent)
      out.push({ k: 'slot', source: 'temp', level: t.level, n: t.spent ? 1 : -1 });
  });
  const numbers = (a: Record<string, number>, b: Record<string, number>) =>
    [...new Set([...Object.keys(a), ...Object.keys(b)])]
      .map((key) => ({ key, n: (b[key] ?? 0) - (a[key] ?? 0) }))
      .filter((x) => x.n !== 0);
  for (const { key, n } of numbers(prev.resources, next.resources))
    out.push({ k: 'resource', key, n });
  for (const { key, n } of numbers(prev.hitDiceSpent, next.hitDiceSpent))
    out.push({ k: 'hitDie', die: key, n });
  const lists = (a: readonly string[], b: readonly string[]) => [
    ...b.filter((x) => !a.includes(x)).map((id) => ({ id, on: true })),
    ...a.filter((x) => !b.includes(x)).map((id) => ({ id, on: false })),
  ];
  for (const s of lists(prev.active ?? [], next.active ?? [])) out.push({ k: 'active', ...s });
  if (!!prev.wildShape !== !!next.wildShape || prev.wildShape?.formId !== next.wildShape?.formId)
    out.push({ k: 'active', id: 'wildShape', on: !!next.wildShape });
  const was = prev.concentration?.spellId;
  const is = next.concentration?.spellId;
  if (was !== is) {
    if (is) out.push({ k: 'concentration', spellId: is, on: true });
    else if (was) out.push({ k: 'concentration', spellId: was, on: false });
  }
  for (const c of lists(prev.conditions, next.conditions)) out.push({ k: 'condition', ...c });
  if (prev.exhaustion !== next.exhaustion) out.push({ k: 'exhaustion', level: next.exhaustion });
  if (prev.heroicInspiration !== next.heroicInspiration)
    out.push({ k: 'inspiration', on: next.heroicInspiration });
  // healing at 0 hit points clears the death saves: only a tap on them is worth telling
  if (!hp)
    for (const kind of ['successes', 'failures'] as const) {
      const n = next.deathSaves[kind] - prev.deathSaves[kind];
      if (n) out.push({ k: 'death', kind, n });
    }
  return out;
}

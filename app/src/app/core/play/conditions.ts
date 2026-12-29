import { PlayState } from './play-state';

/**
 * The conditions of the 2024 rules (Exhaustion goes apart: it has levels). Their names and
 * explanations are UI texts: cond.<id> and cond.<id>.text.
 */
export const CONDITIONS = [
  'blinded',
  'charmed',
  'deafened',
  'frightened',
  'grappled',
  'incapacitated',
  'invisible',
  'paralyzed',
  'petrified',
  'poisoned',
  'prone',
  'restrained',
  'stunned',
  'unconscious',
] as const;
export type Condition = (typeof CONDITIONS)[number];

export const MAX_EXHAUSTION = 6;

export function toggleCondition(state: PlayState, id: Condition): PlayState {
  const on = state.conditions.includes(id);
  return {
    ...state,
    conditions: on ? state.conditions.filter((c) => c !== id) : [...state.conditions, id],
  };
}

export function setExhaustion(state: PlayState, level: number): PlayState {
  return { ...state, exhaustion: Math.min(MAX_EXHAUSTION, Math.max(0, Math.floor(level) || 0)) };
}

/** Exhaustion (2024): −2 per level to d20 Tests, −5 ft of Speed per level; level 6 is death. */
export function exhaustionEffects(level: number): { d20: number; speed: number; dead: boolean } {
  return { d20: -2 * level, speed: -5 * level, dead: level >= MAX_EXHAUSTION };
}

/**
 * Conditions whose text says "your Speed is 0" (cond.<id>.text): Unconscious, Paralyzed... each
 * say it themselves; Incapacitated and Stunned (2024) don't.
 */
export const SPEED_ZERO: readonly Condition[] = [
  'grappled',
  'paralyzed',
  'petrified',
  'restrained',
  'unconscious',
];

/** The Speeds that apply right now: 0 with those conditions, less with Exhaustion; never below 0. */
export function effectiveSpeeds(
  speed: Readonly<Record<string, unknown>>,
  state: Pick<PlayState, 'conditions' | 'exhaustion'>,
): { kind: string; value: number; reduced: boolean }[] {
  const zero = SPEED_ZERO.some((c) => state.conditions.includes(c));
  const less = exhaustionEffects(state.exhaustion).speed;
  return Object.entries(speed)
    .filter((e): e is [string, number] => typeof e[1] === 'number')
    .map(([kind, base]) => {
      const value = zero ? 0 : Math.max(0, base + less);
      return { kind, value, reduced: value !== base };
    });
}

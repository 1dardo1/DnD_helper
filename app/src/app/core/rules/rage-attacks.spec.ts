import { switchState } from '../play/active-play';
import { playResources } from '../play/play-state';
import { attacksFor } from './attacks';
import { computeSheet } from './engine';
import { REAL, hero } from './real-data.testing';

const sword = { id: 'longsword', equipped: true, item: REAL.items.get('longsword')! };
const bow = { id: 'longbow', equipped: true, item: REAL.items.get('longbow')! };

/** The Barbarian after the switch of the attacks table (same switchState as the combat tab). */
function barbarian(level: number, rage: boolean) {
  const ch = hero('barbarian', level, null);
  const before = computeSheet(ch, REAL);
  const state = rage
    ? switchState(ch.state, before, playResources(before), 'rage', true)
    : ch.state;
  expect(state.active?.includes('rage') ?? false).toBe(rage);
  return computeSheet({ ...ch, state }, REAL);
}

const attackOf = (level: number, rage: boolean, w: typeof sword) =>
  attacksFor(barbarian(level, rage), [w]).find((a) => a.entryId === w.id)!;

describe('Rage switch in the attacks table adds Rage Damage', () => {
  it('level 1: +2 to Strength weapon attacks and Unarmed Strikes, not to ranged (Dexterity)', () => {
    expect(barbarian(1, true).combat.rageDamage).toBe(2);
    const off = attackOf(1, false, sword);
    const on = attackOf(1, true, sword);
    expect(off.notes.some((n) => n.id === 'rageOn')).toBe(false);
    expect(on.damage).toBe(off.damage.replace(/\d+$/, (n) => String(Number(n) + 2)));
    expect(on.notes.find((n) => n.id === 'rageOn')?.params).toEqual({ n: 2 });
    const unarmed = attacksFor(barbarian(1, true), []).find(
      (a) => a.nameKey === 'sheet.unarmedStrike',
    )!;
    expect(unarmed.notes.some((n) => n.id === 'rageOn')).toBe(true);
    expect(attackOf(1, true, bow).notes.some((n) => n.id === 'rageOn')).toBe(false);
  });

  it('level 9: Rage Damage is +3', () => {
    expect(barbarian(9, true).combat.rageDamage).toBe(3);
    const off = attackOf(9, false, sword);
    const on = attackOf(9, true, sword);
    expect(on.damage).toBe(off.damage.replace(/\d+$/, (n) => String(Number(n) + 3)));
    expect(on.notes.find((n) => n.id === 'rageOn')?.params).toEqual({ n: 3 });
  });

  it('switching off again removes it', () => {
    const ch = hero('barbarian', 9, null);
    const s0 = computeSheet(ch, REAL);
    const on = switchState(ch.state, s0, playResources(s0), 'rage', true);
    const off = switchState(on, s0, playResources(s0), 'rage', false);
    const s1 = computeSheet({ ...ch, state: off }, REAL);
    expect(attacksFor(s1, [sword])[0].notes.some((n) => n.id === 'rageOn')).toBe(false);
  });
});

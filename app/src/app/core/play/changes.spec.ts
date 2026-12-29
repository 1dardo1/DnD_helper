import { newCharacter } from '../models/character';
import { changesBetween } from './changes';
import { effectiveSpeeds } from './conditions';
import { followConcentration } from './active-play';
import { PlayState, applyDamage } from './play-state';

const fresh = (over: Partial<PlayState> = {}): PlayState => ({
  ...newCharacter('Test', 'test').state,
  ...over,
});

describe('changesBetween: what the undo line says', () => {
  it('nothing for the same state, damage split between temporary and real hit points', () => {
    const s = fresh({ hpTemp: 5 });
    expect(changesBetween(s, s, 30)).toEqual([]);
    expect(changesBetween(s, applyDamage(s, 12, 30), 30)).toEqual([
      { k: 'hp', n: -7 },
      { k: 'temp', n: -5 },
    ]);
  });

  it('a spell: its slot, then the concentration; the old spell is not told apart', () => {
    const a = fresh({ concentration: { spellId: 'bless' } as never });
    const b = fresh({
      spentSlots: [0, 1, 0, 0, 0, 0, 0, 0, 0],
      concentration: { spellId: 'web' } as never,
    });
    expect(changesBetween(a, b, 30)).toEqual([
      { k: 'slot', source: 'slot', level: 2, n: 1 },
      { k: 'concentration', spellId: 'web', on: true },
    ]);
  });

  it('pact slots with their level, counters, conditions and states', () => {
    const a = fresh({ conditions: ['prone'] });
    const b = fresh({ pactSlotsSpent: 1, resources: { x: 2 }, active: ['rage'] });
    expect(changesBetween(a, b, 30, 3)).toEqual([
      { k: 'slot', source: 'pact', level: 3, n: 1 },
      { k: 'resource', key: 'x', n: 2 },
      { k: 'active', id: 'rage', on: true },
      { k: 'condition', id: 'prone', on: false },
    ]);
  });
});

describe('effectiveSpeeds', () => {
  const speed = { walk: 30, fly: 60, note: 'hover' };

  it('Exhaustion takes 5 feet per level off, never below 0', () => {
    expect(effectiveSpeeds(speed, { conditions: [], exhaustion: 0 })).toEqual([
      { kind: 'walk', value: 30, reduced: false },
      { kind: 'fly', value: 60, reduced: false },
    ]);
    expect(effectiveSpeeds(speed, { conditions: [], exhaustion: 2 })[0]).toEqual({
      kind: 'walk',
      value: 20,
      reduced: true,
    });
    expect(effectiveSpeeds({ walk: 20 }, { conditions: [], exhaustion: 5 })[0].value).toBe(0);
  });

  it('Grappled or Restrained: 0; Poisoned leaves it alone', () => {
    for (const c of ['grappled', 'restrained'])
      expect(
        effectiveSpeeds(speed, { conditions: [c], exhaustion: 0 }).map((s) => s.value),
      ).toEqual([0, 0]);
    expect(effectiveSpeeds(speed, { conditions: ['poisoned'], exhaustion: 0 })[0].value).toBe(30);
  });
});

describe('followConcentration: Hex and Hunter’s Mark last while you concentrate', () => {
  const on = (spellId: string) => ({ concentration: { spellId } as never });

  it('goes on with the spell and off with the concentration', () => {
    const cast = followConcentration(fresh(), fresh(on('hex')));
    expect(cast.active).toEqual(['hex']);
    const lost = followConcentration(cast, { ...cast, concentration: fresh().concentration });
    expect(lost.active ?? []).toEqual([]);
  });

  it('changing to another spell ends it; one switched on by hand is left alone', () => {
    const hex = fresh({ ...on('hex'), active: ['hex', 'rage'] });
    expect(followConcentration(hex, { ...hex, ...on('bless') }).active).toEqual(['rage']);
    const byHand = fresh({ active: ['hex'] });
    expect(followConcentration(byHand, { ...byHand, hpTemp: 3 }).active).toEqual(['hex']);
  });
});

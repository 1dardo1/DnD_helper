import { clear, holder, moveSlot, pile, place } from './score-array';

type A = 'STR' | 'DEX' | 'CON';
const empty = (): Record<A, number> => ({ STR: 0, DEX: 0, CON: 0 });

describe('score array model', () => {
  it('starts with every value in the pile', () => {
    expect(pile(empty())).toEqual([15, 14, 13, 12, 10, 8]);
  });

  it('places a value from the pile and takes it out of it', () => {
    const b = place(empty(), 'STR', 15);
    expect(b.STR).toBe(15);
    expect(pile(b)).toEqual([14, 13, 12, 10, 8]);
  });

  it('placing on an occupied slot sends the old value back to the pile', () => {
    const b = place(place(empty(), 'STR', 15), 'STR', 8);
    expect(b.STR).toBe(8);
    expect(pile(b)).toContain(15);
  });

  it('placing a value that sits elsewhere swaps the two', () => {
    const start = place(place(empty(), 'STR', 15), 'DEX', 14);
    expect(place(start, 'DEX', 15)).toEqual({ STR: 14, DEX: 15, CON: 0 });
  });

  it('placing a value that sits elsewhere on an empty slot moves it', () => {
    const b = place(place(empty(), 'STR', 15), 'CON', 15);
    expect(b).toEqual({ STR: 0, DEX: 0, CON: 15 });
    expect(holder(b, 15)).toBe('CON');
  });

  it('moveSlot swaps two slots and moves onto an empty one', () => {
    const start = place(place(empty(), 'STR', 15), 'DEX', 14);
    expect(moveSlot(start, 'STR', 'DEX')).toEqual({ STR: 14, DEX: 15, CON: 0 });
    expect(moveSlot(start, 'STR', 'CON')).toEqual({ STR: 0, DEX: 14, CON: 15 });
    expect(moveSlot(start, 'CON', 'STR')).toBe(start);
  });

  it('clear puts the value back in the pile', () => {
    const b = clear(place(empty(), 'STR', 15), 'STR');
    expect(b.STR).toBe(0);
    expect(pile(b)).toHaveLength(6);
  });
});

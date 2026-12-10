import { attacksFor } from './attacks';
import { computeSheet } from './engine';
import { REAL, hero } from './real-data.testing';

describe('Path of the Beast: Form of the Beast natural weapons', () => {
  const raging = (level: number, on: boolean, sub = 'barbarian/path-of-the-beast') => {
    const ch = hero('barbarian', level, sub);
    return computeSheet({ ...ch, state: { ...ch.state, active: on ? ['rage'] : [] } }, REAL);
  };
  const names = (s: ReturnType<typeof raging>) => attacksFor(s, []).map((a) => a.name);

  it('reads Bite, Claws and Tail from the real text', () => {
    const forms = raging(3, false).combat.beastWeapons!;
    expect(forms.map((f) => [f.name, f.dice, f.type, f.reach])).toEqual([
      ['Bite', '1d8', 'piercing', false],
      ['Claws', '1d6', 'slashing', false],
      ['Tail', '1d8', 'piercing', true],
    ]);
  });

  it('shows them only while Rage is on, with Strength and proficiency', () => {
    expect(names(raging(3, false))).not.toContain('Bite');
    const rows = attacksFor(raging(3, true), []);
    // STR 16 (+3), proficiency +2, Rage damage +2
    expect(rows.find((a) => a.name === 'Bite')).toMatchObject({
      bonus: 5,
      damage: '1d8+5',
      damageType: 'piercing',
      proficient: true,
    });
    expect(rows.find((a) => a.name === 'Claws')).toMatchObject({ damage: '1d6+5' });
    const tail = rows.find((a) => a.name === 'Tail')!;
    expect(tail).toMatchObject({ reach: 10, properties: ['Reach'] });
    expect(tail.notes.some((n) => n.id === 'beastTail')).toBe(true);
  });

  it('level 6 adds the magical note; other subclasses get nothing', () => {
    const bite = attacksFor(raging(6, true), []).find((a) => a.name === 'Bite')!;
    expect(bite.notes.some((n) => n.id === 'beastMagical')).toBe(true);
    expect(names(raging(3, true, 'barbarian/path-of-the-berserker'))).not.toContain('Bite');
  });
});

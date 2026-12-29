import { ownGroups } from '../../features/characters/class-panel';
import { Character, normalizeCharacter } from '../models/character';
import { chooseInState, counterOf, switchState, usesLeftFor } from '../play/active-play';
import { endStatesOnRest, playResources } from '../play/play-state';
import { ACTIVE_STATES, activeOnes, stateOn } from './active-states';
import { attacksFor } from './attacks';
import { computeSheet } from './engine';
import { REAL, hero } from './real-data.testing';
import { advantageFrom } from './state-effects';

const flat = (t: string) => t.replace(/\*+/g, '').replace(/\s+/g, ' ');
const weapon = (id: string, equipped = true) => ({ id, equipped, item: REAL.items.get(id)! });

/** The character after switching a state on or off (the same function the buttons call). */
function press(ch: Character, id: string, on = true): Character {
  const sheet = computeSheet(ch, REAL);
  return { ...ch, state: switchState(ch.state, sheet, playResources(sheet), id, on) };
}
function choose(ch: Character, id: string, choice: string, ids: string[], multi = false) {
  const resources = playResources(computeSheet(ch, REAL));
  return { ...ch, state: chooseInState(ch.state, resources, id, choice, { ids, multi }) };
}
const sheetFor = (ch: Character) => computeSheet(ch, REAL);
const line = (ch: Character, id: string, held = [weapon(id)]) =>
  attacksFor(sheetFor(ch), held).find((a) => a.entryId === id)!;
const fist = (ch: Character) =>
  attacksFor(sheetFor(ch), []).find((a) => a.nameKey === 'sheet.unarmedStrike')!;
const multi = (...classes: [string, number, string | null][]): Character => {
  const ch = hero(classes[0][0], classes[0][1], classes[0][2]);
  return {
    ...ch,
    classes: classes.map(([id, level, subclassId]) => ({ id, level, subclassId, hp: [] })),
  };
};
/** A character of the highest level that has the state. */
const owner = (d: (typeof ACTIVE_STATES)[number]) =>
  d.species
    ? hero('fighter', 20, null, { speciesId: d.species.id })
    : hero(d.feature!.cls, 20, d.feature!.sub ?? null, { scores: { CHA: 16, INT: 16, WIS: 16 } });

describe('the states are backed by the compendium', () => {
  it('each sentence of each state, effect and option is in the text it says', () => {
    const missing: string[] = [];
    for (const d of ACTIVE_STATES) {
      const sources = d.species
        ? REAL.species.get(d.species.id)!.traits
        : d.feature
          ? [
              ...REAL.classes.get(d.feature.cls)!.features,
              ...[...REAL.subclasses.values()]
                .filter((x) =>
                  d.feature!.sub ? x.id === d.feature!.sub : x.id.startsWith(`${d.feature!.cls}/`),
                )
                .flatMap((x) => x.features),
            ]
          : null;
      if (!sources) continue; // Hex and Hunter's Mark: wild-shape.spec.ts
      const own = d.species?.name ?? d.feature!.name;
      const check = (from: string | undefined, anchor: RegExp) => {
        const f = sources.find((x) => x.name === (from ?? own));
        if (!f || !anchor.test(flat(f.description)))
          missing.push(`${d.id}: ${from ?? own} ${anchor}`);
      };
      check(undefined, d.anchor);
      if (d.tempHp) check(undefined, d.tempHp.anchor);
      for (const e of d.effects ?? []) check(e.from, e.anchor);
      for (const o of d.options ?? [])
        for (const x of o.list) {
          check(o.from, x.anchor);
          for (const e of x.effects ?? []) check(e.from, e.anchor);
        }
    }
    expect(missing).toEqual([]);
  });

  it('each one is offered to who has it, spends its counter and goes off again', () => {
    for (const d of ACTIVE_STATES.filter((x) => !x.spell && !x.auto && x.id !== 'wildShape')) {
      let ch = owner(d);
      if (d.during) ch = press(ch, d.during);
      const sheet = sheetFor(ch);
      const resources = playResources(sheet);
      expect(
        sheet.combat.states!.some((s) => s.id === d.id),
        d.id,
      ).toBe(true);
      const counter = counterOf(d.id, resources);
      // Hybrid Transformation Mastery (18): "an unlimited number of times"
      if (d.spends && d.id !== 'hybridTransformation') expect(counter, d.id).not.toBeNull();
      const before = usesLeftFor(ch.state, d.id, resources);
      const on = press(ch, d.id);
      expect(stateOn(sheetFor(on).combat.states, d.id), d.id).toBe(true);
      if (counter) expect(usesLeftFor(on.state, d.id, resources), d.id).toBeLessThan(before);
      const off = press(on, d.id, false);
      // (the Temporary Hit Points it gave stay)
      off.state = { ...off.state, hpTemp: ch.state.hpTemp };
      expect(off.state.active ?? [], d.id).toEqual(ch.state.active ?? []);
      // everything it changed comes back
      expect({ ...sheetFor(off), combat: null }, d.id).toEqual({ ...sheet, combat: null });
    }
  });

  it('a character without modes has none, and one saved before them loads the same', () => {
    const plain = hero('fighter', 1);
    expect(sheetFor(plain).combat.states).toEqual([]);
    expect(sheetFor(plain).combat.advantages).toBeUndefined();
    const old = normalizeCharacter(JSON.parse(JSON.stringify(plain)))!;
    expect(old.state.active).toBeUndefined();
    expect(sheetFor(old)).toEqual(sheetFor(plain));
    // an id this version doesn't know (or a choice of a mode that is off) changes nothing
    const odd = { ...plain, state: { ...plain.state, active: ['somethingNew', 'rage:bear'] } };
    expect(sheetFor(odd).resistances).toEqual(sheetFor(plain).resistances);
  });
});

describe('Rage', () => {
  const barbarian = (sub: string | null = null, level = 9) =>
    hero('barbarian', level, sub, { scores: { STR: 14, DEX: 18 } });

  it('adds to Strength attacks only: not with a bow, nor with Dexterity and a Finesse weapon', () => {
    const off = barbarian();
    const on = press(off, 'rage');
    // melee with Strength
    expect(line(off, 'greataxe').damage).toBe('1d12+2');
    expect(line(on, 'greataxe').damage).toBe('1d12+5');
    expect(line(on, 'greataxe').notes).toContainEqual({ id: 'rageOn', params: { n: 3 } });
    // ranged (Dexterity) and Finesse with Dexterity
    for (const id of ['longbow', 'rapier']) {
      expect(line(on, id).ability).toBe('DEX');
      expect(line(on, id)).toEqual(line(off, id));
    }
    expect(line(press(on, 'rage', false), 'greataxe')).toEqual(line(off, 'greataxe'));
  });

  it('gives its Resistances and Advantage on Strength checks and saves, and takes them away', () => {
    const on = sheetFor(press(barbarian(), 'rage'));
    expect(on.resistances).toEqual(expect.arrayContaining(['bludgeoning', 'piercing', 'slashing']));
    expect(advantageFrom(on.combat.advantages, 'save', 'STR')).toBe('Rage');
    expect(advantageFrom(on.combat.advantages, 'check', 'STR', 'athletics')).toBe('Rage');
    expect(advantageFrom(on.combat.advantages, 'save', 'DEX')).toBeNull();
    const off = sheetFor(barbarian());
    expect(off.resistances).not.toContain('slashing');
    expect(off.combat.advantages).toBeUndefined();
  });

  it('ends the Concentration, and Heavy armor or being Incapacitated ends it', () => {
    const ch = barbarian();
    ch.state = { ...ch.state, concentration: { spellId: 'bless' } };
    expect(press(ch, 'rage').state.concentration).toBeUndefined();
    const on = press(barbarian(), 'rage');
    const stunned = { ...on, state: { ...on.state, conditions: ['stunned'] } };
    expect(sheetFor(stunned).resistances).not.toContain('slashing');
    expect(line(stunned, 'greataxe').damage).toBe('1d12+2');
  });

  it('Wild Heart: the animal chosen, one at a time; Falcon only without armor', () => {
    const on = press(barbarian('barbarian/path-of-the-wild-heart', 14), 'rage');
    const animals = ['bear', 'eagle', 'wolf'];
    const bear = choose(on, 'rage', 'bear', animals);
    expect(sheetFor(bear).resistances).toEqual(expect.arrayContaining(['fire', 'poison', 'cold']));
    for (const t of ['force', 'necrotic', 'psychic', 'radiant'])
      expect(sheetFor(bear).resistances).not.toContain(t);
    const wolf = choose(bear, 'rage', 'wolf', animals);
    expect(wolf.state.active).toEqual(['rage', 'rage:wolf']);
    expect(sheetFor(wolf).resistances).not.toContain('fire');
    const falcon = choose(wolf, 'rage', 'falcon', ['falcon', 'lion', 'ram']);
    expect(sheetFor(falcon).speed['fly']).toBe(sheetFor(falcon).speed['walk']);
    const leather = structuredClone(falcon);
    leather.inventory = [{ id: 'a', itemId: 'leather-armor', name: '', qty: 1, equipped: true }];
    expect(sheetFor(leather).speed['fly']).toBeUndefined();
    // leaving the Rage forgets the choice; so does a rest
    expect(press(falcon, 'rage', false).state.active).toBeUndefined();
    expect(endStatesOnRest(falcon.state, 'short').active).toBeUndefined();
  });

  it('Giant: more reach, and Elemental Cleaver on the weapon picked', () => {
    const at = (level: number) => press(barbarian('barbarian/path-of-the-giant', level), 'rage');
    expect(line(at(3), 'greataxe').reach).toBe(10);
    expect(line(at(14), 'greataxe').reach).toBe(15);
    const held = [weapon('greataxe'), weapon('longsword')];
    const cleaver = press(at(6), 'elementalCleaver');
    // two weapons held: none until one is picked
    const has = (ch: Character, id: string) =>
      line(ch, id, held).notes.some((n) => n.id === 'stateWeaponExtra');
    expect(has(cleaver, 'greataxe') || has(cleaver, 'longsword')).toBe(false);
    const picked = choose(cleaver, 'elementalCleaver', 'longsword', ['greataxe', 'longsword']);
    expect(has(picked, 'longsword')).toBe(true);
    expect(has(picked, 'greataxe')).toBe(false);
    expect(line(picked, 'longsword', held).range).toBe('20/60');
    // it goes with the Rage
    expect(press(picked, 'rage', false).state.active).toBeUndefined();
  });

  it('Zealot: Rage of the Gods only while raging, and its own use', () => {
    const ch = barbarian('barbarian/path-of-the-zealot', 14);
    expect(press(ch, 'rageOfTheGods').state).toBe(ch.state);
    const on = press(press(ch, 'rage'), 'rageOfTheGods');
    const s = sheetFor(on);
    expect(s.speed['fly']).toBe(s.speed['walk']);
    expect(s.resistances).toEqual(expect.arrayContaining(['necrotic', 'psychic', 'radiant']));
    const down = { ...on, state: { ...on.state, hpCurrent: 0 } };
    expect(sheetFor(down).combat.states!.find((x) => x.id === 'rageOfTheGods')!.ended).toBe(
      'zeroHp',
    );
  });
});

describe('other modes that change the numbers', () => {
  it('Sacred Weapon: Charisma to hit with the weapon imbued, for a Channel Divinity', () => {
    const ch = hero('paladin', 6, 'paladin/oath-of-devotion', { scores: { CHA: 16 } });
    const on = press(ch, 'sacredWeapon');
    expect(line(on, 'longsword').bonus).toBe(line(ch, 'longsword').bonus + 3);
    expect(line(on, 'longsword').damage).toBe(line(ch, 'longsword').damage);
    expect(Object.values(on.state.resources)).toEqual([1]);
  });

  it('Radiant Rage and Swarm Defense: a Resistance only while the mode is on', () => {
    const irradiant = hero('barbarian', 3, 'barbarian/path-of-irradiance-ua');
    expect(sheetFor(irradiant).resistances).not.toContain('radiant');
    expect(sheetFor(press(irradiant, 'rage')).resistances).toContain('radiant');
    const swarm = (level: number) =>
      press(hero('druid', level, 'druid/circle-of-vermin'), 'verminProtectors');
    expect(sheetFor(swarm(10)).resistances).not.toContain('slashing');
    expect(sheetFor(swarm(14)).resistances).toContain('slashing');
  });

  it('Superior Defense costs 3 Focus Points and leaves out Force', () => {
    const ch = hero('monk', 18);
    const on = press(ch, 'superiorDefense');
    expect(Object.values(on.state.resources)).toEqual([3]);
    expect(sheetFor(on).resistances).toHaveLength(12);
    expect(sheetFor(on).resistances).not.toContain('force');
    const spent = { ...ch, state: { ...ch.state, resources: { 'monk:focus points': 16 } } };
    expect(press(spent, 'superiorDefense').state).toBe(spent.state);
  });

  it('Arms of the Astral Self: Wisdom, Force damage and reach for the Unarmed Strike', () => {
    const ch = hero('monk', 3, 'monk/way-of-the-astral-self', {
      scores: { STR: 10, DEX: 14, WIS: 18 },
    });
    const on = press(ch, 'astralArms');
    expect(fist(on)).toMatchObject({ ability: 'WIS', damageType: 'force', reach: 10 });
    expect(fist(on).bonus).toBe(fist(ch).bonus + 2);
    const saves = (c: Character) => sheetFor(c).savingThrows;
    expect(saves(on).STR.modifier).toBe(saves(ch).STR.modifier + 4);
    expect(saves(on).DEX).toEqual(saves(ch).DEX);
  });

  it('Hybrid Transformation: one counter, twice at 11, and its bonuses by level', () => {
    const lycan = (level: number) => hero('blood-hunter', level, 'blood-hunter/order-of-the-lycan');
    const counters = (level: number) =>
      playResources(sheetFor(lycan(level))).filter((r) => /Transformation/.test(r.name));
    expect(counters(3).map((r) => r.max)).toEqual([1]);
    expect(counters(11).map((r) => r.max)).toEqual([2]);
    expect(counters(18)).toEqual([]);
    const off = lycan(11);
    const on = press(off, 'hybridTransformation');
    expect(sheetFor(on).armorClass.value).toBe(sheetFor(off).armorClass.value + 1);
    expect(line(off, 'longsword').damage).toBe('1d8+3');
    expect(line(on, 'longsword').damage).toBe('1d8+5');
    expect(fist(on)).toMatchObject({ damage: '1d8+5', bonus: fist(off).bonus + 2 });
    // only against nonmagical attacks: said in the mode, not added to the Resistances
    expect(sheetFor(on).resistances).toEqual(sheetFor(off).resistances);
  });

  it('Durable Magic follows the Concentration by itself', () => {
    const ch = hero('wizard', 10, 'wizard/war-magic');
    const on = { ...ch, state: { ...ch.state, concentration: { spellId: 'haste' } } };
    expect(sheetFor(on).armorClass.value).toBe(sheetFor(ch).armorClass.value + 2);
    expect(sheetFor(on).savingThrows.CON.modifier).toBe(sheetFor(ch).savingThrows.CON.modifier + 2);
  });

  it('Bladesong and Form of Dread spend their own use', () => {
    for (const [cls, sub, id] of [
      ['wizard', 'wizard/bladesinger', 'bladesong'],
      ['warlock', 'warlock/undead-patron', 'formOfDread'],
    ]) {
      const ch = hero(cls, 6, sub);
      expect(Object.values(press(ch, id).state.resources), id).toEqual([1]);
    }
  });

  it('Revelation in Flesh: a Sorcery Point per benefit', () => {
    const ch = press(hero('sorcerer', 14, 'sorcerer/aberrant-sorcery'), 'revelationInFlesh');
    const ids = ['aquatic', 'flight', 'seeInvisible', 'wormlike'];
    const two = choose(
      choose(ch, 'revelationInFlesh', 'aquatic', ids, true),
      'revelationInFlesh',
      'flight',
      ids,
      true,
    );
    expect(two.state.resources['sorcerer:sorcery points']).toBe(2);
    const { walk, swim, fly } = sheetFor(two).speed;
    expect([swim, fly]).toEqual([2 * walk, walk]);
  });

  it('a mode without numbers is on and changes none', () => {
    const ch = hero('sorcerer', 14, 'sorcerer/clockwork-sorcery');
    const on = press(ch, 'tranceOfOrder');
    expect(activeOnes(sheetFor(on).combat.states).map((s) => s.id)).toEqual(['tranceOfOrder']);
    expect({ ...sheetFor(on), combat: null }).toEqual({ ...sheetFor(ch), combat: null });
  });
});

describe('multiclass: modes and counters by where they come from', () => {
  it('Barbarian / Wizard: the numbers of each class, and Rage only touches its own', () => {
    const ch = multi(['barbarian', 5, null], ['wizard', 5, 'wizard/bladesinger']);
    const groups = ownGroups(sheetFor(ch), ch.state);
    expect(groups.map((g) => g.id)).toEqual(['barbarian', 'wizard']);
    expect(groups[0].casting).toBeNull();
    expect(groups[0].resources.map((r) => r.resource.name)).toEqual(['Rages']);
    expect(groups[1].resources.map((r) => r.resource.name)).toContain('Bladesong');
    const states = sheetFor(ch).combat.states!;
    expect(states.map((s) => [s.owner, s.id])).toEqual([
      ['barbarian', 'rage'],
      ['barbarian', 'recklessAttack'],
      ['wizard', 'bladesong'],
    ]);
    // both at once: each adds its own
    const both = press(press(ch, 'rage'), 'bladesong');
    expect(sheetFor(both).armorClass.value).toBe(sheetFor(ch).armorClass.value + 1);
    expect(line(both, 'greataxe').damage).toBe('1d12+5');
  });

  it('Paladin / Warlock: Pact slots apart, a DC per class, no counter twice', () => {
    const ch = multi(['paladin', 6, 'paladin/oath-of-devotion'], ['warlock', 5, null]);
    ch.state = { ...ch.state, pactSlotsSpent: 1, spentSlots: [2, 0, 0, 0, 0, 0, 0, 0, 0] };
    const sheet = sheetFor(ch);
    const [paladin, warlock] = ownGroups(sheet, ch.state);
    // Paladin 6 alone has slots 4/2: the Warlock levels don't add to them
    expect(sheet.spellcasting.slots.slice(0, 3)).toEqual([4, 2, 0]);
    expect(paladin.pact).toBeNull();
    expect(warlock.pact).toEqual({ left: 1, max: 2, level: 3 });
    expect(paladin.casting && warlock.casting).toBeTruthy();
    const keys = playResources(sheet).map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(paladin.resources.length + warlock.resources.length).toBe(keys.length);
  });

  it('Cleric / Paladin: each class keeps its own Channel Divinity, and the mode spends its own', () => {
    const ch = multi(['cleric', 3, null], ['paladin', 3, 'paladin/oath-of-devotion']);
    const on = press(ch, 'sacredWeapon');
    expect(Object.keys(on.state.resources)).toEqual(['paladin:channel divinity']);
  });

  it('the traits of the species and the feats have their own group, only when there are any', () => {
    const dragon = hero('fighter', 5, null, { speciesId: 'dragonborn' });
    const last = ownGroups(sheetFor(dragon), dragon.state).at(-1)!;
    expect(last.id).toBe('species');
    const human = hero('fighter', 5);
    expect(ownGroups(sheetFor(human), human.state).map((g) => g.id)).toEqual(['fighter']);
  });
});

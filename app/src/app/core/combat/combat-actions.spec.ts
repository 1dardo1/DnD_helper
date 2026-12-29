import kassRaw from '../../../../../characters/kassasdin-1793879600138.json';
import kriugRaw from '../../../../../characters/kriug-1793958485566.json';
// an invented Artificer 3 (Artillerist) / Warlock 1: real characters can be saved protected
import casterRaw from '../../../testing/artificer-warlock.json';
import esSubclasses from '../../../../../data/es/subclasses.json';
import monstersRaw from '../../../../../data/monsters.json';
import rulesRaw from '../../../../../data/rules.json';
import { weaponEntriesOf } from '../characters/weapons';
import { combatEn } from '../i18n/combat.en';
import { en } from '../i18n/en';
import { sheetEn } from '../i18n/sheet.en';
import { Character, normalizeCharacter } from '../models/character';
import { Monster, Rule } from '../models/compendium';
import { playResources } from '../play/play-state';
import { attacksFor } from '../rules/attacks';
import { computeSheet } from '../rules/engine';
import {
  REAL,
  REAL_CLASSES,
  REAL_SPELLS,
  REAL_SUBCLASSES,
  hero,
  sheetOf,
} from '../rules/real-data.testing';
import { SummonedCreature } from '../summons/summon-state';
import { blocksOf, translatedSentence, usesOf } from './action-text';
import {
  CombatRow,
  SECTIONS,
  cantripDice,
  combatRows,
  definitions,
  favoriteRows,
  featureDcs,
  groupsOf,
  orderRows,
  resourceFor,
  sectionsOf,
  summonedBlocks,
} from './combat-actions';
import { normalizeFavorites, toggleFavorite } from './favorites';
import { castOptions, castWith, leftOf, refund, slotFor, spend } from './spend';

const SPELLS = new Map(REAL_SPELLS.map((s) => [s.id, s]));
const RULES = (rulesRaw as unknown as Rule[]).filter((r) => r.category === 'actions');

function rowsOf(ch: Character) {
  const sheet = computeSheet(ch, REAL);
  const rows = combatRows({
    sheet,
    character: ch,
    data: REAL,
    attacks: attacksFor(sheet, weaponEntriesOf(ch.inventory, REAL.items)),
    spells: SPELLS,
    rules: RULES,
    resources: playResources(sheet),
  });
  return { sheet, rows };
}
const feature = (cls: string, name: string, sub = false) =>
  (
    (sub ? REAL_SUBCLASSES : REAL_CLASSES) as {
      id: string;
      features: { name: string; description: string }[];
    }[]
  )
    .find((c) => c.id === cls)!
    .features.find((f) => f.name === name)!.description;
const timings = (text: string) => usesOf(text).map((u) => u.timing);
const find = (rows: CombatRow[], id: string) => rows.find((r) => r.id === id);

describe('usesOf: how a text says it is used (real texts)', () => {
  it('Bonus Action, Reaction and Magic action', () => {
    expect(timings(feature('rogue', 'Cunning Action'))).toEqual(['bonus']);
    expect(timings(feature('rogue', 'Uncanny Dodge'))).toEqual(['reaction']);
    expect(timings(feature('fighter', 'Second Wind'))).toContain('bonus');
    expect(timings(feature('rogue/soulknife', 'Psychic Veil', true))).toEqual(['action']);
  });

  it('a rider of an attack, and no action at all', () => {
    expect(timings(feature('rogue', 'Sneak Attack'))).toEqual(['attack']);
    // "If you fail an ability check ..., you can roll one Psionic Energy Die"
    const knack = blocksOf(feature('rogue/soulknife', 'Psionic Power', true)).find(
      (b) => b.label === 'Psi-Bolstered Knack',
    )!;
    expect(timings(knack.text)).toEqual(['free']);
  });

  it('a restriction is not a use', () => {
    expect(timings("While raging, you can't take Reactions.")).toEqual([]);
  });

  it('labelled parts of a feature are their own blocks; a bold title is not', () => {
    const blocks = blocksOf(feature('rogue/soulknife', 'Psionic Power', true));
    expect(blocks.map((b) => b.label)).toEqual([null, 'Psi-Bolstered Knack', 'Psychic Whispers']);
    const swarm = blocksOf(feature('ranger/swarmkeeper', 'Gathered Swarm', true));
    expect(swarm.map((b) => b.label)).not.toContain('Swarm Appearance');
  });
});

describe('combatRows of real characters', () => {
  it('Kriug (Soulknife): blades, Cunning Action, Psionic Power with its counter, generic actions', () => {
    const { rows } = rowsOf(normalizeCharacter(kriugRaw)!);
    expect(find(rows, 'attack:sheet.psychicBlade')).toMatchObject({
      kind: 'action',
      section: 'natural',
    });
    expect(find(rows, 'attack:sheet.psychicBladeBonus')).toMatchObject({ kind: 'bonus' });
    expect(rows.find((r) => r.name === 'Cunning Action')).toMatchObject({
      kind: 'bonus',
      section: 'featuresFree',
    });
    const whispers = rows.find((r) => r.part === 'Psychic Whispers')!;
    expect(whispers).toMatchObject({ kind: 'action', section: 'featuresResource' });
    expect(whispers.cost).toMatchObject({ k: 'resource', name: 'Psionic Energy Dice', max: 4 });
    expect(rows.find((r) => r.name === 'Sneak Attack')).toMatchObject({
      section: 'featuresAttack',
    });
    // the generic actions of the SRD, every one
    for (const a of [
      'attack',
      'dash',
      'disengage',
      'dodge',
      'help',
      'hide',
      'influence',
      'magic',
      'ready',
      'search',
      'study',
      'utilize',
    ])
      expect(find(rows, `generic:actions/${a}@action`)).toBeTruthy();
    expect(find(rows, 'generic:actions/opportunity-attacks@reaction')?.kind).toBe('reaction');
    expect(find(rows, 'generic:actions/ready@reaction')?.kind).toBe('reaction');
    expect(find(rows, 'generic:actions/light-property@bonus')?.kind).toBe('bonus');
    // Grapple and Shove: DC 8 + STR + PB (the Unarmed Strike's own text)
    const grapple = find(rows, 'generic:actions/unarmed-strike/grapple@attack')!;
    expect(grapple.line[0]).toEqual({ k: 'dc', n: 8 + 2 + 2, ability: null });
    expect(find(rows, 'generic:actions/unarmed-strike/shove@attack')).toBeTruthy();
  });

  it('Artificer 3 / Warlock 1: spells by casting time, slots, cannon among the creatures', () => {
    const { rows } = rowsOf(normalizeCharacter(casterRaw)!);
    expect(find(rows, 'spell:shield')).toMatchObject({ kind: 'reaction', section: 'spellsSlot' });
    expect(find(rows, 'spell:mind-sliver')).toMatchObject({
      kind: 'action',
      section: 'spellsFree',
    });
    expect(find(rows, 'spell:mind-sliver')!.line).toContainEqual({
      k: 'dc',
      n: 11,
      ability: 'INT',
    });
    // a Warlock spell is paid with Pact Magic first
    expect(find(rows, 'spell:unseen-servant')?.cost).toMatchObject({ k: 'slot', pact: true });
    // minutes or hours: out of combat (Find Familiar, 1 hour)
    expect(find(rows, 'spell:find-familiar')?.section).toBe('outOfCombat');
    const cannon = rows.filter((r) => r.name === 'Eldritch Cannon');
    expect(cannon.map((r) => r.kind).sort()).toEqual(['action', 'bonus']);
    expect(cannon.every((r) => r.section === 'creatures' && r.tab === 'invocaciones')).toBe(true);
  });

  it('Kassasdin (Ranger): equipped weapons first, Hunter’s Mark as a bonus action, Favored Enemy from the engine', () => {
    const { rows } = rowsOf(normalizeCharacter(kassRaw)!);
    const weapons = rows.filter((r) => r.section === 'weapons');
    expect(weapons.length).toBeGreaterThan(2);
    expect(find(rows, 'spell:hunters-mark')).toMatchObject({
      kind: 'bonus',
      section: 'spellsSlot',
    });
    // FeatureNote.action of the feature numbers wins over the text
    const fe = rows.find((r) => r.name === 'Favored Enemy')!;
    expect(fe.section).toBe('featuresAttack');
    expect(fe.line[0]).toMatchObject({ k: 'ui', key: 'combat.note.huntersMark' });
  });

  it('every column keeps the order of the sections; cantrips before leveled spells', () => {
    const { rows } = rowsOf(normalizeCharacter(casterRaw)!);
    for (const kind of ['action', 'bonus', 'reaction'] as const) {
      const secs = sectionsOf(rows, kind).map((s) => SECTIONS.indexOf(s.section));
      expect(secs).toEqual([...secs].sort((a, b) => a - b));
    }
    const magic = rows.filter((r) => r.id.startsWith('spell:') && r.kind === 'action');
    const free = magic.findIndex((r) => r.section === 'spellsFree');
    const slot = magic.findIndex((r) => r.section === 'spellsSlot');
    expect(free).toBeLessThan(slot);
  });

  it('ids are unique and stable', () => {
    const a = rowsOf(normalizeCharacter(kriugRaw)!).rows.map((r) => r.id);
    const b = rowsOf(normalizeCharacter(kriugRaw)!).rows.map((r) => r.id);
    expect(new Set(a).size).toBe(a.length);
    expect(a).toEqual(b);
  });

  it('every name, section and line text has its UI text', () => {
    const keys = new Set([...Object.keys(en), ...Object.keys(combatEn), ...Object.keys(sheetEn)]);
    for (const raw of [kriugRaw, casterRaw, kassRaw]) {
      for (const r of rowsOf(normalizeCharacter(raw)!).rows) {
        if (r.nameKey) expect(keys.has(r.nameKey), r.nameKey).toBe(true);
        expect(keys.has(`combat.sec.${r.section}`)).toBe(true);
        for (const p of r.line) if (p.k === 'ui') expect(keys.has(p.key), p.key).toBe(true);
      }
    }
  });

  it('the definition of each kind of action comes from the SRD entries', () => {
    const d = definitions(RULES);
    expect(d.action?.name).toBe('Action');
    expect(d.bonus?.name).toBe('Bonus Action');
    expect(d.reaction?.name).toBe('Reaction');
  });
});

describe('translatedSentence', () => {
  it('finds the Spanish sentence of a use even when the translation splits differently', () => {
    const en = feature('artificer/artillerist-ua', 'Eldritch Cannon', true);
    const es = (esSubclasses as { id: string; features: { name: string; description: string }[] }[])
      .find((x) => x.id === 'artificer/artillerist-ua')!
      .features.find(
        (f) => f.description !== en && f.name.length > 0 && /ca[ñn][oó]n/i.test(f.name),
      )!;
    const use = usesOf(en).find((u) => u.timing === 'bonus')!;
    const p = { text: use.sentence, of: en, block: 0, index: use.index };
    const got = translatedSentence(p, es.description, 'bonus');
    expect(got).toMatch(/acci[oó]n adicional/i);
    expect(translatedSentence(p, en, 'bonus')).toBe(use.sentence);
  });
});

describe('numbers', () => {
  it('cantrip damage follows the character level (Cantrip Upgrade text)', () => {
    const fb = SPELLS.get('fire-bolt')!;
    expect(cantripDice('1d10', fb.higherLevels, 4)).toBe('1d10');
    expect(cantripDice('1d10', fb.higherLevels, 5)).toBe('2d10');
    expect(cantripDice('1d10', fb.higherLevels, 17)).toBe('4d10');
  });

  it('save DCs of species traits (the Howl of the Lupin: 8 + CON + PB)', () => {
    const ch = hero('fighter', 1, null, { speciesId: 'lupin', scores: { CON: 14 } });
    const sheet = computeSheet(ch, REAL);
    const dc = featureDcs(sheet).find((d) => d.source === 'Howl');
    expect(dc?.n).toBe(8 + sheet.abilities.CON.modifier + sheet.proficiencyBonus);
  });

  it('a feature spends the counter with its name or the one its text spends', () => {
    const sheet = computeSheet(hero('barbarian', 3), REAL);
    const res = playResources(sheet);
    const rage = sheet.features.find((f) => f.name === 'Rage')!;
    expect(resourceFor(rage, null, rage.description, res)?.name).toBe('Rages');
  });
});

describe('spending', () => {
  const ch = normalizeCharacter(casterRaw)!;
  const sheet = computeSheet(ch, REAL);
  const clean = {
    ...ch.state,
    spentSlots: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    pactSlotsSpent: 0,
    resources: {},
  };

  it('a Warlock spell uses Pact Magic first, others the lowest shared slot', () => {
    expect(slotFor(sheet, clean, 1, true)).toEqual({ pact: true, level: 1 });
    expect(slotFor(sheet, clean, 1, false)).toEqual({ pact: false, level: 1 });
    const once = spend(sheet, clean, { k: 'slot', level: 1, pact: true });
    expect(once.pactSlotsSpent).toBe(1);
    expect(leftOf(sheet, once, { k: 'slot', level: 1, pact: true })).toBe(
      leftOf(sheet, clean, { k: 'slot', level: 1, pact: true }) - 1,
    );
  });

  it('uses of a counter: spend down to 0, give one back', () => {
    const cost = { k: 'resource' as const, key: 'x:y', max: 2, name: 'Y', labelKey: null };
    const a = spend(sheet, clean, cost);
    const b = spend(sheet, a, cost);
    expect(spend(sheet, b, cost)).toBe(b);
    expect(leftOf(sheet, b, cost)).toBe(0);
    expect(leftOf(sheet, refund(b, cost), cost)).toBe(1);
  });
});

describe('castOptions: every slot a spell can be cast with', () => {
  // Paladin 6 (2 slots of 2nd level) / Warlock 5 (pact slots of 3rd)
  const ch: Character = {
    ...hero('paladin', 6),
    classes: [
      { id: 'paladin', level: 6, subclassId: null, hp: [] },
      { id: 'warlock', level: 5, subclassId: null, hp: [] },
    ],
  };
  const sheet = computeSheet(ch, REAL);

  it('a Warlock spell leads with the pact; the others from the lowest slot up', () => {
    expect(castOptions(sheet, ch.state, 1, true)).toEqual([
      { source: 'pact', level: 3, left: 2 },
      { source: 'slot', level: 1, left: 4 },
      { source: 'slot', level: 2, left: 2 },
    ]);
    expect(castOptions(sheet, ch.state, 2, false).map((o) => [o.source, o.level])).toEqual([
      ['slot', 2],
      ['pact', 3],
    ]);
    expect(castOptions(sheet, ch.state, 4, true)).toEqual([]);
  });

  it('casting with a higher slot spends that one, and nothing when it is gone', () => {
    const once = castWith(sheet, ch.state, { source: 'slot', level: 2 });
    expect(once.spentSlots.slice(0, 2)).toEqual([0, 1]);
    const twice = castWith(sheet, once, { source: 'slot', level: 2 });
    expect(castWith(sheet, twice, { source: 'slot', level: 2 })).toBe(twice);
    expect(castOptions(sheet, twice, 2, false)).toEqual([{ source: 'pact', level: 3, left: 2 }]);
  });
});

describe('rows of the states (Rage...)', () => {
  const { rows } = rowsOf(hero('barbarian', 5));
  const rage = rows.filter((r) => r.name === 'Rage');

  it('entering the Rage switches it on (that spends the use)', () => {
    expect(rage.find((r) => !r.part)).toMatchObject({
      kind: 'bonus',
      activates: 'rage',
      cost: { k: 'resource', name: 'Rages' },
    });
  });

  it('extending it ("Take a Bonus Action to extend your Rage") spends no use', () => {
    const extend = rage.find((r) => r.part === 'Duration')!;
    expect(extend).toMatchObject({ kind: 'bonus', cost: null, while: 'rage' });
    expect(extend.activates).toBeUndefined();
  });
});

describe('weapon cantrips and Versatile weapons', () => {
  const ch: Character = {
    ...hero('warlock', 5, null, {
      scores: { CHA: 18 },
      spells: ['booming-blade'],
      spellsByClass: { warlock: ['booming-blade'] },
    }),
    inventory: [{ id: 'e1', itemId: 'quarterstaff', quantity: 1, equipped: true }] as never,
  };
  const { rows } = rowsOf(ch);

  it('the cantrip carries the numbers of the weapon it is made with', () => {
    const staff = rows.find((r) => r.section === 'weapons')!;
    const hit = staff.line.find((p) => p.k === 'hit');
    const blade = find(rows, 'spell:booming-blade')!;
    expect(hit).toBeTruthy();
    expect(blade.line).toContainEqual(hit);
    expect(blade.line).toContainEqual({ k: 'weapon', name: 'Quarterstaff' });
  });

  it('a Versatile weapon also says its two-handed damage', () => {
    const staff = rows.find((r) => r.section === 'weapons')!;
    expect(staff.line).toContainEqual({ k: 'versatile', dice: '1d8+3' });
  });
});

describe('groupsOf', () => {
  it('splits the spells with slots by level and gathers what is not a turn action in "other"', () => {
    const { rows } = rowsOf(normalizeCharacter(casterRaw)!);
    const slots = groupsOf(rows, 'action').filter((g) => g.section === 'spellsSlot');
    expect(slots.length).toBeGreaterThan(0);
    for (const g of slots) expect(g.rows.every((r) => r.spellLevel === g.level)).toBe(true);
    const all = (['action', 'bonus', 'reaction', 'other'] as const).flatMap((c) =>
      groupsOf(rows, c).flatMap((g) => g.rows.map((r) => r.id)),
    );
    // every row is in one column, and only in one
    expect([...all].sort()).toEqual(rows.map((r) => r.id).sort());
  });
});

describe('favorites', () => {
  it('toggle adds at the end and removes; normalize keeps unique strings or nothing', () => {
    expect(toggleFavorite(undefined, 'a')).toEqual(['a']);
    expect(toggleFavorite(['a', 'b'], 'a')).toEqual(['b']);
    expect(normalizeFavorites(['a', 'a', '', 3, 'b'])).toEqual(['a', 'b']);
    expect(normalizeFavorites([])).toBeUndefined();
    expect(normalizeFavorites('x')).toBeUndefined();
  });

  it('kept on the character file (normalizeCharacter) and grouped by kind in column order', () => {
    const raw = {
      ...kriugRaw,
      state: {
        ...kriugRaw.state,
        combatFavorites: [
          'spell:x',
          'generic:actions/dodge@action',
          'attack:sheet.psychicBladeBonus',
          'attack:sheet.psychicBlade',
        ],
      },
    };
    const ch = normalizeCharacter(raw)!;
    expect(ch.state.combatFavorites).toHaveLength(4);
    const { rows } = rowsOf(ch);
    const groups = favoriteRows(rows, ch.state.combatFavorites);
    expect(groups.map((g) => g.kind)).toEqual(['action', 'bonus']);
    // the blade (an attack) before Dodge (a generic action): the column's order, not the list's
    expect(groups[0].rows.map((r) => r.id)).toEqual([
      'attack:sheet.psychicBlade',
      'generic:actions/dodge@action',
    ]);
    expect(normalizeCharacter({ ...kriugRaw })!.state.combatFavorites).toBeUndefined();
  });

  it('orderRows is stable inside a section', () => {
    const r = (id: string, rank: number): CombatRow => ({
      id,
      kind: 'action',
      section: 'generic',
      timing: 'action',
      name: id,
      line: [],
      cost: null,
      more: null,
      rank,
    });
    expect(orderRows([r('b', 1), r('a', 0), r('c', 1)]).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('summonedBlocks: the creatures out, with their numbers (real monsters)', () => {
  const MONSTERS = monstersRaw as unknown as Monster[];
  const monster = (id: string) => MONSTERS.find((m) => m.id === id)!;
  const out = (damage = 0): SummonedCreature => ({ on: true, damage, temp: 0, used: {} });
  const off: SummonedCreature = { on: false, damage: 0, temp: 0, used: {} };

  it('a creature out: its name, its AC and a real action', () => {
    const bat = monster('bat');
    const [block] = summonedBlocks([
      { key: 'spell:x|bat', label: 'Bat', monster: bat, state: out() },
    ]);
    expect(block.label).toBe('Bat');
    expect(block.instance.ac).toBe(bat.ac);
    expect(block.instance.ac).toBe(12);
    expect(block.monster.actions.map((a) => a.name)).toContain('Bite');
    expect(block.instance.hp).toBe(block.instance.hpMax);
  });

  it('the hit points lost are kept in the block; the ones marked off are left out', () => {
    const giantOwl = monster('giant-owl');
    const items = [
      { key: 'a', label: 'Giant Owl', monster: giantOwl, state: out(5) },
      { key: 'b', label: 'Owl', monster: monster('owl'), state: off },
    ];
    const blocks = summonedBlocks(items);
    expect(blocks.map((b) => b.key)).toEqual(['a']);
    expect(blocks[0].instance.hp).toBe(giantOwl.hp - 5);
    expect(blocks[0].instance.hpMax).toBe(giantOwl.hp);
  });

  it('open with one or two creatures out, closed from three', () => {
    const one = { key: 'a', label: 'Bat', monster: monster('bat'), state: out() };
    const two = { key: 'b', label: 'Owl', monster: monster('owl'), state: out() };
    const three = { key: 'c', label: 'Wolf', monster: monster('wolf'), state: out() };
    expect(summonedBlocks([one]).every((b) => b.open)).toBe(true);
    expect(summonedBlocks([one, two]).every((b) => b.open)).toBe(true);
    expect(summonedBlocks([one, two, three]).every((b) => !b.open)).toBe(true);
    expect(summonedBlocks([])).toEqual([]);
  });
});

describe('2014 Monk subclasses: "ki points" are paid with Focus Points', () => {
  it('Searing Arc Strike (Way of the Sun Soul) spends Focus Points', () => {
    const sheet = sheetOf('monk', 6, 'monk/way-of-the-sun-soul');
    const f = sheet.features.find((x) => x.name === 'Searing Arc Strike')!;
    const r = resourceFor(f, null, f.description, playResources(sheet));
    expect(r?.name).toBe('Focus Points');
  });
});

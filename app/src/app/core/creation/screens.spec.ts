import { describe, expect, it } from 'vitest';

import {
  ClassScreenInput,
  ScreenInput,
  buildScreens,
  screenForTarget,
  screenIndex,
} from './screens';

const none: ScreenInput = {
  species: false,
  variants: false,
  traitChoices: [],
  traitPicks: [],
  speciesAbility: false,
  size: false,
  speciesFeat: false,
  speciesFeatChoices: null,
  background: false,
  backgroundFeatChoices: null,
  backgroundTools: false,
  classes: [],
  skills: false,
  expertise: false,
  masteries: false,
  abilityMethod: false,
  hasClass: false,
};

const wizard: ClassScreenInput = {
  id: 'wizard',
  subclass: true,
  keyAbility: false,
  subSpellAbility: false,
  featureChoices: [],
  slots: [{ slot: 'wizard:4', featChoices: null, abilityPicks: true }],
  optionGroups: [],
  toolSlots: [],
  cantrips: true,
  spells: true,
};

describe('buildScreens', () => {
  it('starts with species, then background, the scores, then classes', () => {
    const kinds = buildScreens(none).map((s) => s.kind);
    expect(kinds.slice(0, 5)).toEqual([
      'species',
      'languages',
      'background',
      'ability-method',
      'classes',
    ]);
  });

  it('asks one decision per screen, in the level-up order', () => {
    const list = buildScreens({
      ...none,
      species: true,
      background: true,
      classes: [wizard],
      skills: true,
      abilityMethod: true,
      hasClass: true,
    });
    expect(list.map((s) => s.id)).toEqual([
      'species',
      'languages',
      'species-summary',
      'background',
      'bg-increases',
      'background-summary',
      'ability-method',
      'ability-scores',
      'classes',
      'features',
      'skills:0',
      'subclass:0',
      'feat-slot:0:wizard:4',
      'slot-ability:0:wizard:4',
      'cantrips:0',
      'spells:0',
      'class-summary:0',
      'hp',
      'equipment',
      'shop',
      'armor',
      'name',
      'folder',
      'portrait',
      'notes',
      'review',
    ]);
  });

  it('never asks for the subclass on the classes screen, only later when the level reaches it', () => {
    const low = buildScreens({ ...none, classes: [{ ...wizard, subclass: false }] });
    expect(low.some((s) => s.kind === 'subclass')).toBe(false);
  });

  it('keeps the open screen while others appear before it', () => {
    const before = buildScreens({ ...none, classes: [wizard] });
    const after = buildScreens({ ...none, species: true, variants: true, classes: [wizard] });
    const at = before.findIndex((s) => s.id === 'subclass:0');
    expect(after[screenIndex(after, 'subclass:0', at)].id).toBe('subclass:0');
  });

  it('goes to the screen that solves a note', () => {
    const list = buildScreens({ ...none, classes: [wizard], hasClass: true });
    expect(list[screenForTarget(list, { step: 'class', anchor: 'subclass' })].kind).toBe(
      'subclass',
    );
  });
});

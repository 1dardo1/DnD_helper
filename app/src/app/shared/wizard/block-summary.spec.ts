import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { CompendiumService } from '../../core/compendium/compendium.service';
import { fakeCompendium } from '../../core/compendium/compendium.testing';
import { Character } from '../../core/models/character';
import { computeSheet } from '../../core/rules/engine';
import { REAL, hero } from '../../core/rules/real-data.testing';
import { SettingsService } from '../../core/settings/settings.service';
import { traitChoiceKey, pickKey } from '../../core/rules/trait-choices';
import { BlockChoice, BlockSummary } from './block-summary';

// Real data: the Human of data/species.json (Resourceful, Skillful, Versatile) with the origin
// feat Lucky, before any class is chosen (the species summary comes first in the wizard).
function human(): Character {
  const base = hero('fighter', 1, null, {
    featSlots: [{ slot: 'species', featId: 'lucky' }],
    traitPicks: { [pickKey(traitChoiceKey('human', null, 'Skillful'), 'skill')]: ['survival'] },
  });
  return { ...base, classes: [] };
}

const CHOICES: BlockChoice[] = [
  {
    label: 'Dote de tu especie',
    chosen: ['Afortunado'],
    notChosen: [],
    feature: 'Versatile',
    feat: 'Lucky',
  },
];

@Component({
  imports: [BlockSummary],
  template: `<app-block-summary
    block="species"
    [sheet]="sheet"
    [character]="character()"
    [choices]="choices"
  />`,
})
class Host {
  readonly character = signal(human());
  readonly choices = CHOICES;
  readonly sheet = computeSheet(human(), REAL);
}

describe('BlockSummary: species block with Human and Lucky', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [Host],
      providers: [{ provide: CompendiumService, useValue: fakeCompendium() }],
    });
    // the texts are read in English, whatever language the machine running the tests has
    TestBed.inject(SettingsService).update({ language: 'en' });
  });

  it('lists the three Human traits and Lucky once, with the picks inside', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';
    for (const name of ['Resourceful', 'Skillful', 'Versatile']) expect(text).toContain(name);
    // Lucky appears once (inside Versatile), not in a choices list nor as a feature of its own
    expect(text.match(/Lucky/g)?.length).toBe(1);
    expect(el.querySelectorAll('ul.choices').length).toBe(0);
    // the skill picked inside Skillful
    const skillful = [...el.querySelectorAll('.features > li')].find((li) =>
      li.textContent?.includes('Skillful'),
    )!;
    expect(skillful.textContent).toContain('Survival');
    // Lucky's text is shown inside Versatile
    const versatile = [...el.querySelectorAll('.features > li')].find((li) =>
      li.textContent?.includes('Versatile'),
    )!;
    expect(versatile.querySelector('.granted')?.textContent).toContain('Lucky');
  });
});

@Component({
  imports: [BlockSummary],
  template: `<app-block-summary block="background" [sheet]="sheet" [character]="character" />`,
})
class BgHost {
  character: Character = {
    ...hero('fighter', 1, null, {}),
    classes: [],
    background: { id: 'acolyte', abilityIncreases: {} },
  };
  sheet = computeSheet(this.character, REAL);
}

describe('BlockSummary: background feat with its own choices', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [BgHost],
      providers: [{ provide: CompendiumService, useValue: fakeCompendium() }],
    });
    // the texts are read in English, whatever language the machine running the tests has
    TestBed.inject(SettingsService).update({ language: 'en' });
  });

  it('says what is still pending inside Magic Initiate and in the increases', () => {
    const fixture = TestBed.createComponent(BgHost);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Magic Initiate');
    expect(text).toContain('Cantrips');
    expect(text).toContain('Spellcasting ability');
    expect(text).toContain('not chosen yet');
    expect(text).not.toContain('—');
  });
});

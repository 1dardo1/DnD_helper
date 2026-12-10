import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { FeatChoice } from '../core/models/character';
import { Spell } from '../core/models/compendium';
import { FeatSource, siberysSpellIds } from '../core/rules/feat-effects';
import { REAL, REAL_SPELLS } from '../core/rules/real-data.testing';
import { FeatChoices } from './feat-choices';
import { Picker } from './picker/picker';
import { Choice } from './wizard/choice';

// Real texts: data/feats.json. The selector only shows what the feat's text asks for.

@Component({
  imports: [FeatChoices],
  template: `
    <app-feat-choices
      [source]="source()"
      [choice]="choice()"
      [spells]="spells()"
      [casterLists]="casterLists()"
      (changed)="onChanged($event)"
    />
  `,
})
class Host {
  readonly source = signal<FeatSource>({
    key: 'feat:boon-of-energy-resistance',
    feat: REAL.feats.get('boon-of-energy-resistance')!,
  });
  readonly choice = signal<FeatChoice | undefined>(undefined);
  readonly spells = signal<readonly Spell[]>([]);
  readonly casterLists = signal<readonly string[]>([]);
  readonly emitted: FeatChoice[] = [];

  onChanged(c: FeatChoice): void {
    this.emitted.push(c);
    this.choice.set(c);
  }
}

function mount(featId: string): ComponentFixture<Host> {
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.source.set({ key: `feat:${featId}`, feat: REAL.feats.get(featId)! });
  fixture.componentInstance.spells.set(REAL_SPELLS);
  fixture.detectChanges();
  return fixture;
}

/** The app-choice of a question (by its data-testid). */
function choiceOf(fixture: ComponentFixture<Host>, testId: string): Choice {
  return fixture.debugElement.query(By.css(`[data-testid="${testId}"] app-choice`))
    .componentInstance as Choice;
}

/** Taps a card of an app-choice, as the player does, and lets the component react. */
function tap(fixture: ComponentFixture<Host>, testId: string, id: string): void {
  const choice = choiceOf(fixture, testId);
  const index = choice.items().findIndex((i) => i.id === id);
  const cards = fixture.debugElement
    .query(By.css(`[data-testid="${testId}"]`))
    .nativeElement.querySelectorAll('button.pick-main') as NodeListOf<HTMLButtonElement>;
  cards[index].click();
  fixture.detectChanges();
}

/** The items the picker of a spell pick shows (the component passes them as its items). */
function pickerItems(fixture: ComponentFixture<Host>, testId: string): Spell[] {
  const el = fixture.debugElement.query(By.css(`[data-testid="${testId}"] app-picker`));
  return el ? [...(el.componentInstance as Picker<Spell>).items()] : [];
}

describe('FeatChoices: Boon of Energy Resistance (two damage types)', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [Host] }));

  it('shows one two-pick control with the damage types and stops at two', () => {
    const fixture = mount('boon-of-energy-resistance');
    const choice = choiceOf(fixture, 'feat-resistance');
    expect(choice.multiple()).toBe(true);
    expect(choice.max()).toBe(2);

    tap(fixture, 'feat-resistance', 'Acid');
    tap(fixture, 'feat-resistance', 'Cold');
    const emitted = fixture.componentInstance.emitted.length;
    tap(fixture, 'feat-resistance', 'Necrotic');
    expect(fixture.componentInstance.emitted.length).toBe(emitted);
    expect(choice.selected()).toEqual(['Acid', 'Cold']);
  });

  it('stores the picks in resistances (never more than two)', () => {
    const fixture = mount('boon-of-energy-resistance');
    const host = fixture.componentInstance;
    tap(fixture, 'feat-resistance', 'Acid');
    expect(host.emitted.at(-1)).toEqual({ resistances: ['Acid'] });

    tap(fixture, 'feat-resistance', 'Necrotic');
    expect(host.emitted.at(-1)).toEqual({ resistances: ['Acid', 'Necrotic'] });
    expect(host.choice()!.resistances).toHaveLength(2);
    expect(host.choice()!.resistance).toBeUndefined();
  });

  it('an untick removes that damage type', () => {
    const fixture = mount('boon-of-energy-resistance');
    tap(fixture, 'feat-resistance', 'Acid');
    tap(fixture, 'feat-resistance', 'Acid');
    // an empty list is dropped from the choice, as every other pick of the component
    expect(fixture.componentInstance.emitted.at(-1)).toEqual({});
  });
});

describe('FeatChoices: Planar Wanderer (one of acid, cold or fire)', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [Host] }));

  it('shows one single choice with exactly acid, cold and fire', () => {
    const fixture = mount('planar-wanderer');
    const choice = choiceOf(fixture, 'feat-resistance');
    expect(choice.multiple()).toBe(false);
    expect(choice.items().map((i) => i.id)).toEqual(['Acid', 'Cold', 'Fire']);
  });

  it('stores the single pick in resistance', () => {
    const fixture = mount('planar-wanderer');
    tap(fixture, 'feat-resistance', 'Fire');
    expect(fixture.componentInstance.emitted.at(-1)).toEqual({ resistance: 'Fire' });
  });
});

describe('FeatChoices: Boon of Magic School Mastery (school, then spells of that school)', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [Host] }));

  it('after the school, offers the level 1 spells of that school on the casting class lists', () => {
    const fixture = mount('boon-of-magic-school-mastery');
    fixture.componentInstance.casterLists.set(['wizard']);
    tap(fixture, 'feat-school', 'evocation');

    const expected = REAL_SPELLS.filter(
      (s) => s.level === 1 && s.school === 'evocation' && s.classes.includes('wizard'),
    )
      .map((s) => s.id)
      .sort();
    expect(expected.length).toBeGreaterThan(0);
    const shown = pickerItems(fixture, 'feat-spell');
    expect(shown.map((s) => s.id).sort()).toEqual(expected);
    expect(shown.every((s) => s.level === 1)).toBe(true);
  });

  it('without the casting lists shows a notice instead of an empty spell selector', () => {
    const fixture = mount('boon-of-magic-school-mastery');
    tap(fixture, 'feat-school', 'evocation');

    const spellPick = fixture.debugElement.query(By.css('[data-testid="feat-spell"]'));
    expect(spellPick.query(By.directive(Picker))).toBeNull();
    expect(spellPick.query(By.css('.hint'))).not.toBeNull();
  });
});

describe('FeatChoices: Boon of Siberys (one unified spell list)', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [Host] }));

  it('the unified list contains the twelve spells of the text table', () => {
    const table = siberysSpellIds(REAL.feats.get('boon-of-siberys')!);
    expect(table).toHaveLength(12);

    const fixture = mount('boon-of-siberys');
    const ids = pickerItems(fixture, 'feat-spell').map((s) => s.id);
    for (const id of table) expect(ids).toContain(id);
  });
});

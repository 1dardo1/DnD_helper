import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { SettingsService } from '../../core/settings/settings.service';
import { SKILL_ABILITY } from '../../core/rules/tables';
import { Choice, ChoiceItem, groupChoices } from './choice';

const skills = (): ChoiceItem[] =>
  Object.entries(SKILL_ABILITY).map(([id, group]) => ({ id, name: id, group }));

describe('groupChoices', () => {
  it('orders the groups STR, DEX, CON, INT, WIS, CHA with the real skills', () => {
    // the list arrives alphabetically (acrobatics first): the groups still come in ability order
    const groups = groupChoices(skills());
    expect(groups.map((g) => g.group)).toEqual(['STR', 'DEX', 'INT', 'WIS', 'CHA']);
    expect(groups.find((g) => g.group === 'STR')!.items.map((i) => i.id)).toEqual(['athletics']);
    expect(
      groups
        .find((g) => g.group === 'DEX')!
        .items.map((i) => i.id)
        .sort(),
    ).toEqual(['acrobatics', 'sleight-of-hand', 'stealth']);
    expect(groups.find((g) => g.group === 'INT')!.items).toHaveLength(5);
    expect(groups.find((g) => g.group === 'WIS')!.items).toHaveLength(5);
    expect(groups.find((g) => g.group === 'CHA')!.items).toHaveLength(4);
  });

  it('puts other headings after the abilities and ungrouped items last', () => {
    const groups = groupChoices<{ id: string; group?: string }>([
      { id: 'tool' },
      { id: 'x', group: 'Otros' },
      { id: 'cha', group: 'CHA' },
    ]);
    expect(groups.map((g) => g.group)).toEqual(['CHA', 'Otros', null]);
  });
});

@Component({
  imports: [Choice],
  template: `<app-choice
    multiple
    [max]="2"
    [items]="items()"
    [selected]="selected()"
    label="Habilidades"
    (picked)="events.push($event.id)"
  />`,
})
class Host {
  readonly items = signal<ChoiceItem[]>(skills());
  readonly selected = signal<string[]>([]);
  readonly events: string[] = [];
}

describe('Choice with groups', () => {
  function mount() {
    TestBed.inject(SettingsService).update({ language: 'es' });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return fixture;
  }
  const el = (f: { nativeElement: unknown }) => f.nativeElement as HTMLElement;

  it('paints a heading per ability, in order, and keeps the counter', () => {
    const fixture = mount();
    const titles = [...el(fixture).querySelectorAll('.group-title')].map((h) => h.textContent);
    expect(titles).toEqual(['Fuerza', 'Destreza', 'Inteligencia', 'Sabiduría', 'Carisma']);
    expect(el(fixture).querySelectorAll('.pick-main')).toHaveLength(18);
    expect(el(fixture).querySelector('.count')?.textContent).toContain('0');
  });

  it('searches across the groups and taps report the id', () => {
    const fixture = mount();
    const input = el(fixture).querySelector('input') as HTMLInputElement;
    input.value = 'stealth';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el(fixture).querySelectorAll('.pick-main')).toHaveLength(1);
    expect(el(fixture).querySelectorAll('.group-title')).toHaveLength(1);
    (el(fixture).querySelector('.pick-main') as HTMLButtonElement).click();
    expect(fixture.componentInstance.events).toEqual(['stealth']);
  });
});

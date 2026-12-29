import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { PlayState } from '../../core/play/play-state';
import { computeSheet } from '../../core/rules/engine';
import { REAL, hero } from '../../core/rules/real-data.testing';
import { VitalsBar } from './vitals-bar';

const ch = hero('fighter', 4, null, { scores: { CON: 16, DEX: 14 } });
const sheet = computeSheet(ch, REAL);

@Component({
  imports: [VitalsBar],
  template: `<app-vitals-bar [sheet]="sheet" [state]="state()" (changed)="state.set($event)" />`,
})
class Host {
  readonly sheet = sheet;
  readonly state = signal<PlayState>(ch.state);
}

describe('VitalsBar (hit points, AC and conditions, in sight on every tab)', () => {
  let fixture: ComponentFixture<Host>;
  const el = (id: string) =>
    fixture.nativeElement.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const update = (patch: Partial<PlayState>) => {
    fixture.componentInstance.state.update((s) => ({ ...s, ...patch }));
    fixture.detectChanges();
  };

  beforeEach(() => {
    // jsdom has no native dialogs
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
    TestBed.configureTestingModule({ imports: [Host] });
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
  });

  it('shows the figures of the sheet; the death saves only at 0 hit points', () => {
    expect(el('bar-hp')!.textContent).toContain(String(sheet.hitPoints.max));
    expect(el('bar-trio')!.textContent).toContain(String(sheet.armorClass.value));
    expect(el('death')).toBeNull();
    update({ hpCurrent: 0 });
    expect(el('death')).not.toBeNull();
  });

  it('writes the conditions and brings the Speed down to 0 when Grappled', () => {
    expect(el('bar-trio')!.textContent).toContain('30');
    update({ conditions: ['grappled'] });
    expect(el('bar-tags')).not.toBeNull();
    expect(el('bar-trio')!.textContent).not.toContain('30');
  });

  it('the keypad takes the damage written', () => {
    el('bar-hp')!.click();
    fixture.detectChanges();
    const key = (n: string) =>
      [...fixture.nativeElement.querySelectorAll('.keys button')].find(
        (b) => (b as HTMLElement).textContent!.trim() === n,
      ) as HTMLElement;
    key('1').click();
    key('2').click();
    fixture.detectChanges();
    el('hp-hurt')!.click();
    expect(fixture.componentInstance.state().hpCurrent).toBe(sheet.hitPoints.max - 12);
  });
});

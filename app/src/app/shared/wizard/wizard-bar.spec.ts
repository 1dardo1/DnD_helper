import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SettingsService } from '../../core/settings/settings.service';
import { StepState } from '../../core/creation/wizard-steps';
import { FooterNote, ProgressStep, WizardBar } from './wizard-bar';
import { WizardDialog } from './wizard-dialog';
import { WizardStepHead } from './wizard-step-head';

const STEPS: ProgressStep[] = [
  { id: 'species', label: 'Especie', state: 'todo', missing: 2 },
  { id: 'background', label: 'Trasfondo', state: 'done' },
  { id: 'equipment', label: 'Equipo', state: 'optional' },
];

@Component({
  imports: [WizardBar, WizardStepHead, WizardDialog],
  template: `
    <app-wizard-step-head title="Elige tu especie" why="Porque sí">
      <button wzActions type="button" class="act">Ver resumen</button>
    </app-wizard-step-head>
    <app-wizard-dialog class="sum" title="Resumen" [(open)]="dialogOpen"
      ><p class="inside">hola</p></app-wizard-dialog
    >
    <app-wizard-bar
      [steps]="steps"
      current="species"
      [at]="3"
      [total]="12"
      [state]="state()"
      [notes]="notes()"
      [nextStep]="'Trasfondo'"
      [canBack]="false"
      (back)="events.push('back')"
      (next)="events.push('next')"
      (go)="events.push('go:' + $event)"
      (note)="events.push('note')"
    />
  `,
})
class Host {
  readonly steps = STEPS;
  readonly state = signal<StepState>('todo');
  readonly notes = signal<FooterNote[]>([{ text: 'Elige una especie.', issue: false }]);
  readonly dialogOpen = signal(false);
  readonly events: string[] = [];
}

function mount(): ComponentFixture<Host> {
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  return fixture;
}

const q = (f: ComponentFixture<Host>, sel: string) =>
  f.nativeElement.querySelector(sel) as HTMLElement | null;

describe('WizardBar: one bar with the steps and the navigation', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [Host] });
    TestBed.inject(SettingsService).update({ language: 'es' });
  });

  it('shows the short name of the step, n/N decisions and what is missing', () => {
    const f = mount();
    const btn = q(f, '.step-btn')!;
    expect(btn.textContent).toContain('Especie');
    expect(btn.textContent).toContain('3/12');
    expect(btn.textContent).toContain('1 por elegir');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    // the list is not in the page until it is opened
    expect(q(f, '.sheet')).toBeNull();
  });

  it('opens the list of steps with their states and a tap on one goes to it', () => {
    const f = mount();
    q(f, '.step-btn')!.click();
    f.detectChanges();
    expect(q(f, '.step-btn')!.getAttribute('aria-expanded')).toBe('true');
    const items = Array.from(f.nativeElement.querySelectorAll('.steps button')) as HTMLElement[];
    expect(items.length).toBe(3);
    expect(items[0].textContent).toContain('2 por elegir');
    expect(items[1].textContent).toContain('Completo');
    expect(items[2].textContent).toContain('Opcional');
    expect(items[0].getAttribute('aria-current')).toBe('step');
    items[1].click();
    f.detectChanges();
    expect(f.componentInstance.events).toEqual(['go:background']);
    expect(q(f, '.sheet')).toBeNull();
  });

  it('lists what the step still needs on top, and a tap on it emits the note', () => {
    const f = mount();
    q(f, '.step-btn')!.click();
    f.detectChanges();
    const item = q(f, '.pending .item')!;
    expect(item.textContent).toContain('Elige una especie.');
    item.click();
    f.detectChanges();
    expect(f.componentInstance.events).toEqual(['note']);
    expect(q(f, '.sheet')).toBeNull();
  });

  it('closes with Escape or a tap outside, and does not push the content (it is a sheet)', () => {
    const f = mount();
    q(f, '.step-btn')!.click();
    f.detectChanges();
    expect(q(f, '.sheet')).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    f.detectChanges();
    expect(q(f, '.sheet')).toBeNull();
    q(f, '.step-btn')!.click();
    f.detectChanges();
    q(f, '.scrim')!.click();
    f.detectChanges();
    expect(q(f, '.sheet')).toBeNull();
  });

  it('has Back (disabled on the first decision) and Next with the name of the next step', () => {
    const f = mount();
    expect((q(f, '.back') as HTMLButtonElement).disabled).toBe(true);
    const go = q(f, '.go')!;
    expect(go.textContent).toContain('Siguiente');
    expect(go.getAttribute('aria-label')).toContain('Trasfondo');
    go.click();
    expect(f.componentInstance.events).toEqual(['next']);
  });

  it('is ready when nothing is missing', () => {
    const f = mount();
    f.componentInstance.notes.set([]);
    f.componentInstance.state.set('done');
    f.detectChanges();
    expect(q(f, '.step-btn')!.textContent).toContain('Paso listo');
    expect(q(f, '.step-btn')!.getAttribute('data-look')).toBe('done');
  });
});

describe('WizardStepHead: the "?" explains in a pop-up, not in a folded block', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [Host] });
    TestBed.inject(SettingsService).update({ language: 'es' });
  });

  it('has a ? button, no <details>, and projects the small action buttons', () => {
    const f = mount();
    expect(q(f, 'app-wizard-step-head .help')).not.toBeNull();
    expect(q(f, 'app-wizard-step-head details')).toBeNull();
    expect(q(f, 'app-wizard-step-head .actions .act')?.textContent).toContain('Ver resumen');
    expect(q(f, 'app-wizard-step-head h2')?.textContent).toContain('Elige tu especie');
  });

  it('opens the explanation in a dialog from the ?', () => {
    const f = mount();
    const dlg = q(f, 'app-wizard-step-head dialog') as HTMLDialogElement;
    expect(dlg.hasAttribute('open')).toBe(false);
    q(f, 'app-wizard-step-head .help')!.click();
    f.detectChanges();
    expect(dlg.hasAttribute('open')).toBe(true);
    expect(dlg.textContent).toContain('Porque sí');
    expect(dlg.getAttribute('aria-modal')).toBe('true');
    expect(dlg.getAttribute('aria-labelledby')).toBeTruthy();
  });
});

describe('WizardDialog', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [Host] });
    TestBed.inject(SettingsService).update({ language: 'es' });
  });

  it('opens with `open`, closes with ✕ and by a tap on the backdrop', () => {
    const f = mount();
    const dlg = q(f, 'app-wizard-dialog.sum dialog') as HTMLDialogElement;
    expect(dlg.hasAttribute('open')).toBe(false);
    f.componentInstance.dialogOpen.set(true);
    f.detectChanges();
    expect(dlg.hasAttribute('open')).toBe(true);
    expect(dlg.textContent).toContain('hola');
    (q(f, 'app-wizard-dialog.sum .x') as HTMLElement).click();
    f.detectChanges();
    expect(f.componentInstance.dialogOpen()).toBe(false);
    expect(dlg.hasAttribute('open')).toBe(false);

    f.componentInstance.dialogOpen.set(true);
    f.detectChanges();
    // a tap on the dialog itself (outside its panel) is a tap on the backdrop
    dlg.click();
    f.detectChanges();
    expect(f.componentInstance.dialogOpen()).toBe(false);
  });
});

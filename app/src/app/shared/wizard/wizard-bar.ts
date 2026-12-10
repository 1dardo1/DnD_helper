import { Component, ElementRef, computed, input, output, signal, viewChild } from '@angular/core';

import { StepState } from '../../core/creation/wizard-steps';
import { TranslatePipe } from '../../core/i18n/i18n.service';
import { useWizardTexts } from './wizard-texts';

/** A step as the bar lists it: its label, its state and how many things it still needs. */
export interface ProgressStep {
  id: string;
  label: string;
  state: StepState;
  /** Things still to choose in it (shown as "2 por elegir"). */
  missing?: number;
}

/** Something still to do in the step, as the bar lists it (a tap goes to solve it). */
export interface FooterNote {
  text: string;
  issue: boolean;
  /** Anything the page needs to find what to show (a step and an anchor). */
  target?: unknown;
}

let nextId = 0;

/**
 * The one bar at the bottom of a step-by-step flow (creation, level up), always within reach of
 * the thumb: Back | where you are (the step's short name and "3/12" decisions; a tap opens the
 * list of steps with their state and what is still missing, each one goes to it) | Next (with
 * the name of the next step on wide screens; "Saltar" on an optional step left empty) or the
 * final action on the last step. A thin strip along its top edge shows how many steps are done.
 * The list opens as a sheet over the page, above the bar: it never pushes the content. Next is
 * never locked: the flow lets you go on and come back (a character can be saved unfinished), so
 * instead of a disabled button it says what is missing. `nextDisabled` exists for flows that
 * can't go on at all (level up without a class), with its reason.
 */
@Component({
  selector: 'app-wizard-bar',
  imports: [TranslatePipe],
  templateUrl: './wizard-bar.html',
  styleUrl: './wizard-bar.scss',
  host: { '(document:keydown.escape)': 'onEscape()' },
})
export class WizardBar {
  readonly steps = input.required<readonly ProgressStep[]>();
  /** The id of the current step. */
  readonly current = input.required<string>();
  /** Where the flow is among its decisions ("3" of "12"). */
  readonly at = input.required<number>();
  readonly total = input.required<number>();
  /** Accessible name of the list of steps. */
  readonly label = input('');
  readonly canBack = input(true);
  /** The state of the current decision. */
  readonly state = input<StepState>('done');
  /** What this decision still needs, listed at the top of the sheet. */
  readonly notes = input<readonly FooterNote[]>([]);
  /** Label of the next decision (none on the last one). */
  readonly nextStep = input<string | null>(null);
  /** Last step: the main action ("Crear personaje", "Guardar cambios"...). */
  readonly finalLabel = input<string | null>(null);
  readonly busy = input(false);
  readonly nextDisabled = input(false);
  /** Why Next can't be pressed (shown above the bar). */
  readonly blockedReason = input('');
  readonly back = output<void>();
  readonly next = output<void>();
  readonly finish = output<void>();
  readonly go = output<string>();
  readonly note = output<FooterNote>();

  private readonly i18n = useWizardTexts();
  protected readonly uid = `wz-bar-${nextId++}`;
  protected readonly open = signal(false);
  private readonly toggleBtn = viewChild<ElementRef<HTMLButtonElement>>('stepBtn');
  private readonly sheet = viewChild<ElementRef<HTMLElement>>('sheet');

  protected readonly index = computed(() =>
    Math.max(
      0,
      this.steps().findIndex((s) => s.id === this.current()),
    ),
  );
  protected readonly currentLabel = computed(() => this.steps()[this.index()]?.label ?? '');
  protected readonly doneCount = computed(
    () => this.steps().filter((s) => s.state === 'done' || s.state === 'warn').length,
  );
  protected readonly missing = computed(() => this.notes().filter((n) => !n.issue).length);
  protected readonly issues = computed(() => this.notes().filter((n) => n.issue).length);
  /** The look of the state: to do, warnings, optional or done. */
  protected readonly look = computed(() =>
    this.missing() ? 'todo' : this.issues() ? 'warn' : this.state(),
  );

  protected readonly status = computed(() => {
    if (this.missing()) return this.i18n.t('wizard.toChoose' as never, { n: this.missing() });
    if (this.issues()) return this.i18n.t('wizard.warnings' as never, { n: this.issues() });
    const key = { optional: 'wizard.state.optional', todo: 'wizard.state.todo' }[
      this.state() as string
    ];
    return this.i18n.t((key ?? 'wizard.ready') as never);
  });

  protected readonly toggleLabel = computed(
    () =>
      `${this.currentLabel()}. ${this.i18n.t('wizard.stepOf' as never, {
        n: this.index() + 1,
        total: this.steps().length,
      })}. ${this.status()}`,
  );

  protected stateText(s: ProgressStep): string {
    if (s.state === 'todo' && s.missing)
      return this.i18n.t('wizard.state.todoN' as never, { n: s.missing });
    return this.i18n.t(`wizard.state.${s.state}` as never);
  }

  protected toggle(): void {
    if (this.open()) return this.close();
    this.open.set(true);
    // the keyboard goes into the sheet, to the step you are in
    queueMicrotask(() =>
      this.sheet()
        ?.nativeElement.querySelector<HTMLElement>('[aria-current="step"]')
        ?.focus({ preventScroll: true }),
    );
  }

  protected close(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.toggleBtn()?.nativeElement.focus({ preventScroll: true });
  }

  protected onEscape(): void {
    this.close();
  }

  protected pickStep(id: string): void {
    this.open.set(false);
    this.go.emit(id);
  }

  protected pickNote(n: FooterNote): void {
    this.open.set(false);
    this.note.emit(n);
  }
}

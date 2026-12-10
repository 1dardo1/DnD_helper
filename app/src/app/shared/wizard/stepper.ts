import { Component, input, output } from '@angular/core';

import { TranslatePipe } from '../../core/i18n/i18n.service';
import { useWizardTexts } from './wizard-texts';

/**
 * THE standard control for a number in the creation wizard (class levels, ability scores): − n +
 * with big buttons, never a bare number field or a <select> of numbers. See
 * docs/creador-estandares.md.
 */
@Component({
  selector: 'app-stepper',
  imports: [TranslatePipe],
  template: `
    <span class="stepper" role="group" [attr.aria-label]="label()">
      <button
        type="button"
        [disabled]="value() <= min()"
        [attr.aria-label]="'wizard.stepper.down' | t: { what: label() }"
        (click)="valueChange.emit(value() - 1)"
      >
        −
      </button>
      <output aria-live="polite">{{ value() }}</output>
      <button
        type="button"
        [disabled]="value() >= max()"
        [attr.aria-label]="'wizard.stepper.up' | t: { what: label() }"
        (click)="valueChange.emit(value() + 1)"
      >
        +
      </button>
    </span>
  `,
  styles: `
    .stepper {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
    }
    button {
      min-width: var(--tap);
      min-height: var(--tap);
      font-size: var(--fs-lg);
    }
    output {
      min-width: 2.5ch;
      text-align: center;
      font-size: var(--fs-xl);
      font-weight: 600;
    }
  `,
})
export class Stepper {
  protected readonly i18n = useWizardTexts();
  readonly value = input.required<number>();
  readonly min = input(1);
  readonly max = input(20);
  /** What the number is (accessible name): "Nivel de Mago", "Fuerza". */
  readonly label = input('');
  readonly valueChange = output<number>();
}

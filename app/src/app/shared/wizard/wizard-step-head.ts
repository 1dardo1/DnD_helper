import { Component, input, signal } from '@angular/core';

import { TranslatePipe } from '../../core/i18n/i18n.service';
import { WizardDialog } from './wizard-dialog';
import { useWizardTexts } from './wizard-texts';

/**
 * The header of a step, one slim row: the decision's title, a small "?" that opens (in a pop-up,
 * not folded in the page) why it goes here and how it works, and on the right whatever the page
 * projects with the `wzActions` attribute (small buttons: "Ver resumen", "Empezar de cero"). Under
 * it, what is decided here (lead) and anything else projected (a hint that depends on the
 * character, a jump list...). Where you are in the flow is in the bar at the bottom.
 */
@Component({
  selector: 'app-wizard-step-head',
  imports: [TranslatePipe, WizardDialog],
  template: `
    <header class="wz-head">
      @if (kicker()) {
        <p class="kicker">{{ kicker() }}</p>
      }
      <div class="row">
        <div class="ttl">
          <h2 [attr.id]="headingId() || null">{{ title() }}</h2>
          @if (why()) {
            <button
              type="button"
              class="help"
              aria-haspopup="dialog"
              [attr.aria-label]="'wizard.why' | t"
              (click)="helpOpen.set(true)"
            >
              <span aria-hidden="true">?</span>
            </button>
          }
        </div>
        <div class="actions"><ng-content select="[wzActions]" /></div>
      </div>
      @if (lead()) {
        <p class="lead">{{ lead() }}</p>
      }
      <ng-content />
    </header>
    @if (why()) {
      <app-wizard-dialog [compact]="true" [title]="'wizard.why' | t" [(open)]="helpOpen">
        <h3 class="what">{{ title() }}</h3>
        <p>{{ why() }}</p>
      </app-wizard-dialog>
    }
  `,
  styles: `
    :host {
      display: block;
    }

    .wz-head {
      display: grid;
      gap: var(--space-1);
      padding-bottom: var(--space-2);
      border-bottom: 1px dashed var(--line-strong);
    }

    .kicker {
      margin: 0;
      font-family: var(--font-note);
      font-size: var(--fs-sm);
      color: var(--ink-soft);
    }

    .row {
      display: flex;
      flex-wrap: nowrap;
      align-items: center;
      justify-content: space-between;
      gap: 0 var(--space-3);
    }

    .ttl {
      display: flex;
      flex: 0 1 auto;
      align-items: center;
      gap: var(--space-1);
      min-width: 0;
    }

    h2 {
      margin: 0;
      font-size: var(--fs-md);
      line-height: 1.1;

      @media (min-width: 45rem) {
        font-size: var(--fs-lg);
      }
    }

    .help {
      flex: none;
      display: grid;
      place-items: center;
      // the tap target is 44 px tall (the coin you see is smaller)
      min-width: 2.25rem;
      min-height: var(--tap);
      padding: 0;
      background: none;
      border: 0;
      box-shadow: none;

      span {
        display: grid;
        place-items: center;
        width: 1.55rem;
        height: 1.55rem;
        font-family: var(--font-title);
        font-size: var(--fs-sm);
        font-weight: 700;
        line-height: 1;
        color: var(--ink-blue);
        border: 1.5px solid var(--ink-blue);
        border-radius: 50%;
      }

      &:hover:not(:disabled) {
        background: none;

        span {
          background: var(--highlight);
        }
      }
    }

    .actions {
      display: flex;
      flex: none;
      flex-wrap: nowrap;
      align-items: center;
      gap: var(--space-1);
      margin-left: auto;
    }

    // the small buttons the page projects
    .actions ::ng-deep button {
      min-height: 2.25rem;
      padding: 0.1rem 0.5rem;
      font-size: var(--fs-sm);
    }

    .lead {
      margin: 0;
      max-width: var(--measure);
      font-size: var(--fs-md);
    }

    .what {
      margin: 0 0 var(--space-2);
      font-size: var(--fs-md);
      color: var(--accent);
    }
  `,
})
export class WizardStepHead {
  readonly title = input.required<string>();
  /** A small line above the title (level up: whose level and which). */
  readonly kicker = input('');
  readonly lead = input('');
  /** Why it goes here and how it works (in the "?" pop-up). */
  readonly why = input('');
  readonly headingId = input('');
  protected readonly helpOpen = signal(false);

  constructor() {
    useWizardTexts();
  }
}

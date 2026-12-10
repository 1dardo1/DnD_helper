import { Component, input, model } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslatePipe } from '../core/i18n/i18n.service';
import { WizardDialog } from './wizard/wizard-dialog';

/**
 * The "Ver más" pop-up: the full text of an option over the page, which stays where it was behind
 * a grey veil and cannot be clicked. Closes with the ✕, with Escape or by tapping outside. The
 * only way to the compendium from an option is the button at its foot (`link`, a router path).
 * The content is projected: it is only built while the pop-up is open.
 */
@Component({
  selector: 'app-info-dialog',
  imports: [WizardDialog, RouterLink, TranslatePipe],
  template: `
    <app-wizard-dialog [open]="open()" (openChange)="open.set($event)" [title]="title()">
      @if (open()) {
        <div class="info"><ng-content /></div>
        @if (link(); as l) {
          <p class="foot">
            <a class="btn" [routerLink]="l" (click)="open.set(false)">{{ 'picker.open' | t }}</a>
          </p>
        }
      }
    </app-wizard-dialog>
  `,
  styles: `
    :host {
      display: contents;
    }
    .info {
      font-size: var(--fs-sm);
      overflow-wrap: anywhere;
    }
    .foot {
      margin: var(--space-3) 0 0;
      text-align: end;
    }
  `,
})
export class InfoDialog {
  readonly open = model(false);
  readonly title = input.required<string>();
  /** Router path of the compendium entry (null: no button). */
  readonly link = input<readonly string[] | null>(null);
}

import { Component, input, output } from '@angular/core';

import { withMethodEverywhere } from '../../core/creation/hp-actions';
import { ClassEntry } from '../../core/creation/hp-levels';
import { DataNamePipe } from '../../core/i18n/data-text.service';
import { TranslatePipe } from '../../core/i18n/i18n.service';
import { Sheet } from '../../core/rules/sheet';
import { HpLevels } from '../hp-levels';
import { useWizardTexts } from './wizard-texts';

/**
 * The hit points step of the wizard: the maximum always in view with where it comes from (dice,
 * Constitution, feats and traits), actions for every level at once (roll them all, the average on
 * all, or write the total by hand and spread it over the levels), and each class with its levels
 * (roll / average / fixed value each; level 1 of the first class is the die's maximum by the rule,
 * another method there is marked as a house rule).
 */
@Component({
  selector: 'app-wizard-hp',
  imports: [TranslatePipe, DataNamePipe, HpLevels],
  template: `
    <fieldset class="hp-all">
      <legend>{{ 'wizard.hp.all' | t }}</legend>
      <button type="button" (click)="everywhere('roll')">{{ 'wizard.hp.rollAll' | t }}</button>
      <button type="button" (click)="everywhere('average')">
        {{ 'wizard.hp.averageAll' | t }}
      </button>
    </fieldset>
    <p class="hint rule">{{ 'wizard.hp.firstRule' | t }}</p>
    @for (k of classes(); track $index; let i = $index) {
      @if (dieOf(k.id); as die) {
        <fieldset class="hp-class">
          <legend>
            {{ 'wizard.hp.ofClass' | t: { cls: (nameOf(k.id) | dataName: true), die } }}
          </legend>
          <app-hp-levels
            [entry]="k"
            [die]="die"
            [first]="i === 0"
            [con]="sheet().abilities.CON.modifier"
            (entryChange)="setEntry(i, $event)"
          />
        </fieldset>
      }
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--space-4);
    }

    fieldset {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) var(--space-3);
      margin: 0;

      > app-hp-levels {
        flex: 1 1 100%;
      }
    }

    /* three buttons of the same size, one under the other (on a wide screen, in one row) */
    .hp-all {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--space-2);

      @media (min-width: 45rem) {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }

    .hp-all > button {
      width: 100%;
      min-height: calc(var(--tap) * 1.25);
      font-size: var(--fs-lg);
    }

    .hint {
      margin: 0;
      font-size: var(--fs-sm);
      color: var(--ink-soft);
    }

    .rule {
      font-style: italic;
    }
  `,
})
export class WizardHp {
  /** The character's classes (the first one is the starting class). */
  readonly classes = input.required<readonly ClassEntry[]>();
  /** Hit die and name of each class, by id. */
  readonly info = input.required<Readonly<Record<string, { die: number; name: string }>>>();
  /** The sheet as it stands (Constitution, and the maximum with feats and traits). */
  readonly sheet = input.required<Sheet>();
  readonly classesChange = output<ClassEntry[]>();

  constructor() {
    useWizardTexts();
  }

  protected readonly dieOf = (id: string) => this.info()[id]?.die;
  protected readonly nameOf = (id: string) => this.info()[id]?.name ?? id;

  protected everywhere(method: 'roll' | 'average'): void {
    this.classesChange.emit(withMethodEverywhere(this.classes(), this.dieOf, method));
  }

  protected setEntry(i: number, entry: ClassEntry): void {
    const out = [...this.classes()];
    out[i] = { ...out[i], hp: entry.hp, hpMethod: entry.hpMethod };
    this.classesChange.emit(out);
  }
}

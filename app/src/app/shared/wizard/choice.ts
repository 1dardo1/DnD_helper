import { Component, booleanAttribute, computed, input, output } from '@angular/core';

import { TranslatePipe } from '../../core/i18n/i18n.service';
import { Picker } from '../picker/picker';
import { useWizardTexts } from './wizard-texts';

/** One option of a short list: an ability, a size, a language, a skill, a method... */
export interface ChoiceItem {
  id: string;
  /** Text shown (already translated). */
  name: string;
  /** A short line under it (already translated): "DES", "+2 al elegido", "raro"... */
  detail?: string;
  /** Can't be chosen or unticked (given by the background, the other pick...); shown greyed. */
  locked?: boolean;
  /** A note on the card ("del trasfondo", "★ principal"). */
  mark?: string;
}

/**
 * THE standard control for every short choice of the creation wizard (see
 * docs/creador-estandares.md): the same cards as the compendium pickers (app-picker), never a
 * <select>, a checkbox list or radio buttons.
 *
 * - Single choice (default): a tap picks it; every option stays in sight (no "Cambiar").
 * - `multiple` with `max`: a tap toggles; once `max` are chosen, the rest can't be added; a
 *   counter "2 / 3" heads the list.
 *
 * It only reports what was tapped (`picked`); the screen changes the character.
 */
@Component({
  selector: 'app-choice',
  imports: [Picker, TranslatePipe],
  template: `
    @if (multiple() && max() !== null) {
      <p
        class="count"
        [class.full]="selected().length >= max()!"
        [class.over]="selected().length > max()!"
      >
        {{ 'wizard.choice.count' | t: { n: selected().length, max: max()! } }}
      </p>
    }
    @if (compact()) {
      <div class="chips" role="group" [attr.aria-label]="label()">
        @for (item of items(); track item.id) {
          @let on = selected().includes(item.id);
          <button
            type="button"
            class="chip"
            [class.on]="on"
            [attr.aria-pressed]="on"
            [disabled]="item.locked"
            [title]="item.detail || ''"
            (click)="pick(item.id, multiple() ? !on : true)"
          >
            <span class="tick" aria-hidden="true">{{ on ? '✓' : '' }}</span>
            {{ item.name }}
          </button>
        }
      </div>
    } @else {
      <app-picker
        [items]="items()"
        [selected]="selected()"
        [multiple]="multiple()"
        [collapse]="false"
        [marks]="marks()"
        [label]="label()"
        [pageSize]="200"
        (picked)="pick($event.id, $event.on)"
      >
        <ng-template #card let-item>
          <span class="choice-card" [class.locked]="item.locked">
            <span class="name">{{ item.name }}</span>
            @if (item.detail) {
              <span class="detail">{{ item.detail }}</span>
            }
          </span>
        </ng-template>
        <ng-template #details let-item>
          <p>{{ item.detail || item.name }}</p>
        </ng-template>
      </app-picker>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .count {
      margin: 0 0 var(--space-2);
      font-family: var(--font-note);
      color: var(--ink-soft);
    }
    .count.full {
      color: var(--ink-green, var(--ink));
    }
    .count.over {
      color: var(--ink-red, crimson);
    }
    .choice-card {
      display: grid;
      gap: 0.15rem;
      text-align: start;
    }
    .choice-card .name {
      font-weight: 600;
    }
    .choice-card .detail {
      font-size: var(--fs-sm);
      color: var(--ink-soft);
    }
    .choice-card.locked {
      opacity: 0.6;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    .chip {
      min-height: var(--tap);
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      padding: 0 var(--space-3);
      border: 1px solid var(--line-strong);
      border-radius: 999px;
      background: transparent;
    }
    .chip.on {
      border-color: var(--accent);
      background: color-mix(in srgb, var(--accent) 14%, transparent);
      font-weight: 600;
    }
    .chip .tick {
      min-width: 1ch;
    }
    /* short options: no "Ver más" (their detail is already on the card) */
    :host ::ng-deep .pick-more {
      display: none;
    }
  `,
})
export class Choice {
  protected readonly i18n = useWizardTexts();
  readonly items = input.required<readonly ChoiceItem[]>();
  readonly selected = input<readonly string[]>([]);
  readonly multiple = input(false, { transform: booleanAttribute });
  /** Multiple choice: how many to choose (null: any number). */
  readonly max = input<number | null>(null);
  /** Accessible name of the list. */
  readonly label = input('');
  /**
   * A row of small chips instead of cards: for a choice repeated many times on one screen (the
   * method of each level's hit points). Same behaviour.
   */
  readonly compact = input(false, { transform: booleanAttribute });
  /** id + true (chosen) / false (unticked, multiple only). */
  readonly picked = output<{ id: string; on: boolean }>();

  protected readonly marks = computed(() =>
    Object.fromEntries(this.items().flatMap((i) => (i.mark ? [[i.id, i.mark]] : []))),
  );

  protected pick(id: string, on: boolean): void {
    const item = this.items().find((i) => i.id === id);
    if (!item || item.locked) return;
    const max = this.max();
    if (this.multiple() && on && max !== null && this.selected().length >= max) return;
    this.picked.emit({ id, on });
  }
}

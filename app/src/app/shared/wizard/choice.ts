import { NgTemplateOutlet } from '@angular/common';
import { Component, booleanAttribute, computed, input, output, signal } from '@angular/core';

import { TranslatePipe } from '../../core/i18n/i18n.service';
import { ABILITIES } from '../../core/rules/tables';
import { normalise } from '../../features/compendium/compendium-search';
import { FilterBar } from '../picker/filter-bar';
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
  /**
   * Heading to list it under. An ability code ("STR"...) shows that ability's name and sorts the
   * groups STR, DEX, CON, INT, WIS, CHA (skills go under the ability they use); any other text is
   * shown as is, after those. Items without it go last (under `otherLabel`, if given).
   */
  group?: string;
}

/** Lists with this many items or more get a search box when they are grouped. */
const GROUP_SEARCH_FROM = 8;
/** Up to this many options they are drawn as big cards that fill the screen. */
const FEW_OPTIONS = 4;

/** The groups of a list, in display order: abilities first (STR..CHA), the rest as they come. */
export function groupChoices<T extends { group?: string }>(
  items: readonly T[],
): { group: string | null; items: T[] }[] {
  const byGroup = new Map<string | null, T[]>();
  for (const i of items) {
    const key = i.group ?? null;
    byGroup.set(key, [...(byGroup.get(key) ?? []), i]);
  }
  const rank = (g: string | null): number =>
    g === null ? 2e6 : ABILITIES.includes(g as never) ? ABILITIES.indexOf(g as never) : 1e6;
  return [...byGroup.entries()]
    .map(([group, list], at) => ({ group, items: list, at }))
    .sort((a, b) => rank(a.group) - rank(b.group) || a.at - b.at)
    .map(({ group, items: list }) => ({ group, items: list }));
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
  imports: [Picker, FilterBar, NgTemplateOutlet, TranslatePipe],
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
      <ng-template #cards let-list>
        <app-picker
          [items]="list"
          [selected]="selected()"
          [multiple]="multiple()"
          [collapse]="false"
          [marks]="marks()"
          [label]="label()"
          [search]="noSearch() ? false : null"
          [search]="noSearch() ? false : null"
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
      </ng-template>
      @if (sections(); as list) {
        @if (!noSearch() && items().length >= searchFrom) {
          <app-filter-bar
            [query]="query()"
            [facets]="[]"
            [shown]="shown()"
            [total]="items().length"
            (queryChange)="query.set($event)"
            (clear)="query.set('')"
          />
        }
        @for (sec of list; track sec.group) {
          @if (sec.items.length) {
            <section class="group">
              @if (groupLabel(sec.group); as title) {
                <h3 class="group-title">{{ title }}</h3>
              }
              <ng-container *ngTemplateOutlet="cards; context: { $implicit: sec.items }" />
            </section>
          }
        }
        @if (!shown()) {
          <p class="empty">{{ 'common.noResults' | t }}</p>
        }
      } @else {
        <div
          class="plain"
          [class.few]="few()"
          [class.side]="side()"
          [class.slim]="slim()"
          [attr.data-n]="items().length"
        >
          <ng-container *ngTemplateOutlet="cards; context: { $implicit: items() }" />
        </div>
      }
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
    .group + .group {
      margin-top: var(--space-3);
    }
    .group-title {
      margin: 0 0 var(--space-2);
      font-size: var(--fs-md);
      color: var(--ink-soft);
    }
    .empty {
      color: var(--ink-soft);
    }
    /* options: the ring in a fixed column on the left, the text left-aligned beside it */
    :host ::ng-deep .pick-main {
      justify-content: flex-start;
      text-align: start;
    }
    :host ::ng-deep .pick-main > .choice-card {
      justify-self: start;
      align-self: stretch;
    }
    /* long lists on a wide screen: three columns */
    @media (min-width: 45rem) {
      .plain:not(.few) ::ng-deep .cards {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }
    /* a few options: big cards that fill the width (and some height), with their detail */
    .few ::ng-deep .cards {
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
      gap: var(--space-3);
    }
    /* 2 or 3 options: all in one row, equal columns (phones: see below, one under the other) */
    .few[data-n='2'] ::ng-deep .cards {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .few[data-n='3'] ::ng-deep .cards {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    /* 4 options: 4 in a row when they fit, else 2 x 2 */
    .few[data-n='4'] ::ng-deep .cards {
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr));
    }
    @media (max-width: 44.99rem) {
      .few[data-n='4'] ::ng-deep .cards {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      /* on phones 2 or 3 options go one under the other, each as tall as the room allows */
      .few[data-n='2'] ::ng-deep .cards,
      .few[data-n='3'] ::ng-deep .cards {
        grid-template-columns: minmax(0, 1fr);
        min-height: min(30rem, 62dvh);
      }
      /* the ring stays at the left; the text is centred in the card */
      .few[data-n='2'] ::ng-deep .pick-main,
      .few[data-n='3'] ::ng-deep .pick-main {
        position: relative;
        align-items: center;
        justify-content: center;
      }
      .few[data-n='2'] ::ng-deep .check,
      .few[data-n='3'] ::ng-deep .check {
        position: absolute;
        inset-inline-start: var(--space-3);
        top: 50%;
        translate: 0 -50%;
      }
      .few[data-n='2'] .choice-card,
      .few[data-n='3'] .choice-card {
        align-content: center;
        align-items: center;
        text-align: center;
        padding-inline: 2.5rem;
      }
    }
    /* "side": two to four small buttons side by side, also on phones (+2 / +1, three abilities) */
    .few.side ::ng-deep .cards {
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
      grid-template-columns: none;
      min-height: 0;
    }
    /* "slim": small buttons one under the other (a narrow column of a few options) */
    .few.slim ::ng-deep .cards {
      grid-template-columns: minmax(0, 1fr);
      grid-auto-rows: auto;
      min-height: 0;
    }
    .few.side ::ng-deep .pick,
    .few.slim ::ng-deep .pick {
      min-height: var(--tap);
    }
    .few.side ::ng-deep .pick-main,
    .few.slim ::ng-deep .pick-main {
      position: static;
      align-items: center;
      justify-content: flex-start;
      padding: var(--space-2) var(--space-3);
    }
    .few.side ::ng-deep .check,
    .few.slim ::ng-deep .check {
      position: static;
      translate: none;
      width: 1.6rem;
      height: 1.6rem;
    }
    .few.side .choice-card,
    .few.slim .choice-card {
      align-content: center;
      align-items: flex-start;
      text-align: start;
      padding-inline: 0;
    }
    @media (max-width: 44.99rem) {
      .plain:not(.few) ::ng-deep .cards {
        gap: var(--space-1);
      }
      .plain:not(.few) ::ng-deep .pick-main {
        min-height: 2.6rem;
        padding-top: var(--space-1);
      }
      .plain:not(.few) ::ng-deep .pick {
        min-height: 2.6rem;
      }
    }
    /* all the cards the same height, no taller than their text (phones: see above) */
    .few ::ng-deep .cards {
      grid-auto-rows: 1fr;
    }
    .few ::ng-deep .pick {
      min-height: 4rem;
    }
    .few ::ng-deep .pick-main {
      align-items: flex-start;
      padding: var(--space-4, 1.25rem) var(--space-4, 1.25rem);
      gap: var(--space-3);
    }
    .few ::ng-deep .check {
      width: 2rem;
      height: 2rem;
      margin-top: 0;
      font-size: 1.1rem;
    }
    .few .choice-card {
      align-content: start;
      gap: 0.35rem;
    }
    .few .choice-card .name {
      font-size: var(--fs-lg);
    }
    .few .choice-card .detail {
      font-size: var(--fs-md);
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
  /** No search box (a list short enough to read whole: the languages). */
  readonly noSearch = input(false, { transform: booleanAttribute });
  /** A few options as small buttons one under the other (for a narrow column). */
  readonly slim = input(false, { transform: booleanAttribute });
  /** Two options as small buttons side by side, also on phones. */
  readonly side = input(false, { transform: booleanAttribute });
  /** Heading of the items without `group`, when others have one ("Herramientas"). */
  readonly otherLabel = input('');
  /** id + true (chosen) / false (unticked, multiple only). */
  readonly picked = output<{ id: string; on: boolean }>();

  protected readonly searchFrom = GROUP_SEARCH_FROM;
  protected readonly query = signal('');

  /** Few options (2 to 4) in a plain list: drawn as big cards. */
  protected readonly few = computed(
    () => this.items().length >= 2 && this.items().length <= FEW_OPTIONS,
  );

  /** The items by group, filtered by the search box; null when no item has a group. */
  protected readonly sections = computed(() => {
    if (!this.items().some((i) => i.group)) return null;
    const q = this.query();
    const list = q
      ? this.items().filter((i) => normalise(`${i.name} ${i.detail ?? ''}`).includes(normalise(q)))
      : this.items();
    return groupChoices(list);
  });
  protected readonly shown = computed(
    () => this.sections()?.reduce((n, s) => n + s.items.length, 0) ?? 0,
  );

  protected groupLabel(group: string | null): string {
    if (group === null) return this.otherLabel();
    return ABILITIES.includes(group as never) ? this.i18n.t(`ability.${group}` as never) : group;
  }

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

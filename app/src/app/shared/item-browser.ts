import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  ElementRef,
  TemplateRef,
  booleanAttribute,
  computed,
  contentChild,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

import { CategoryNode, NodeLabel, nodeAt } from '../core/compendium/item-tree';
import { term } from '../core/i18n/glossary';
import { TranslatePipe } from '../core/i18n/i18n.service';
import { Entry } from '../core/models/compendium';
import { EntryCard } from './picker/entry-card';
import { FacetKey } from './picker/entry-facets';
import { Picker } from './picker/picker';
import { Choice, ChoiceItem } from './wizard/choice';
import { useWizardTexts } from './wizard/wizard-texts';

/** Path step that shows every entry of a node, without choosing a branch. */
const ALL = '*';
/** Levels with up to this many options show "Ver todo" as one more card. */
const ALL_AS_CARD_UP_TO = 3;

/**
 * A list browsed by categories, one decision per level (Weapons → Melee → Martial → the list),
 * with the way back always at hand: "← Volver" goes up a level (at the top it reports `exit`),
 * and the breadcrumbs jump to any level above. The categories are a tree computed by a pure
 * function (core/compendium/item-tree.ts); the levels are app-choice cards with the count of
 * entries under each, and the last one is the standard app-picker (search, filters, "Ver más").
 * Every level offers "Ver todo" too, to the list of all its entries.
 *
 * Cards in the list: `<ng-template #card let-item>` if given, else the entry summary.
 */
@Component({
  selector: 'app-item-browser',
  imports: [NgTemplateOutlet, TranslatePipe, Picker, Choice, EntryCard],
  template: `
    <nav class="trail" [attr.aria-label]="'itemBrowser.trail' | t">
      @if (!atTop()) {
        <button type="button" class="back" (click)="up()">← {{ 'itemBrowser.back' | t }}</button>
      }
      @if (trail().length > 1) {
        <ol>
          @for (n of trail(); track $index; let last = $last) {
            <li>
              @if (last) {
                <span aria-current="location">{{ n.name }}</span>
              } @else {
                <button type="button" class="crumb" (click)="goTo($index)">{{ n.name }}</button>
              }
            </li>
          }
        </ol>
      }
    </nav>
    @if (options(); as opts) {
      <app-choice [items]="opts" [label]="question()" (picked)="go($event.id)" />
    } @else {
      <app-picker
        [items]="list()"
        [selected]="selected()"
        [multiple]="multiple()"
        [facets]="facets()"
        [pageSize]="pageSize()"
        [label]="label()"
        [chosenOnlyLabel]="chosenOnlyLabel()"
        (picked)="picked.emit($event)"
      >
        <ng-template #card let-item>
          @if (cardTpl(); as tpl) {
            <ng-container *ngTemplateOutlet="tpl; context: { $implicit: item }" />
          } @else {
            <app-entry-card [entry]="item" />
          }
        </ng-template>
      </app-picker>
    }
    @if (atTop()) {
      <button
        type="button"
        class="exit"
        (click)="exit.emit()"
        [attr.aria-label]="exitLabel()"
        [attr.title]="exitLabel()"
      >
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path
            d="M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M16 8l4 4-4 4M20 12H9"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--space-3);
      scroll-margin-top: var(--space-4);
    }
    .trail {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) var(--space-3);
    }
    /* leaving the shop: a small icon at the bottom right */
    .exit {
      position: fixed;
      right: var(--space-4);
      bottom: 4.6rem;
      z-index: 5;
      display: inline-grid;
      place-items: center;
      width: var(--tap);
      min-height: var(--tap);
      padding: 0;
      border-radius: 50%;
      background: var(--card);
      box-shadow: var(--shadow, 0 2px 6px #0004);

      @media (max-width: 44.99rem) {
        bottom: calc(8.8rem + env(safe-area-inset-bottom));
      }
    }
    .back {
      min-height: var(--tap);
      font-family: var(--font-note);
    }
    ol {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      margin: 0;
      padding: 0;
      list-style: none;
      font-family: var(--font-note);
      color: var(--ink-soft);
    }
    li + li::before {
      content: '›';
      margin-inline: var(--space-1);
      color: var(--ink-soft);
    }
    .crumb {
      min-height: auto;
      padding: 0 0.1rem;
      border: 0;
      background: none;
      color: var(--accent);
      font: inherit;
      text-decoration: underline dotted;
      text-underline-offset: 0.2em;
      cursor: pointer;
    }
    [aria-current] {
      color: var(--ink);
      font-weight: 600;
    }
    /* the levels: compact cards that end where their text ends, never a screen-high card */
    :host app-choice ::ng-deep .few[data-n] .cards {
      min-height: 0;
      grid-auto-rows: auto;
    }
    :host app-choice ::ng-deep .few[data-n] .pick {
      min-height: 0;
    }
    :host app-choice ::ng-deep .few[data-n] .pick-main {
      padding: var(--space-3);
    }
    :host app-choice ::ng-deep .few[data-n] .choice-card .name {
      font-size: var(--fs-md);
    }
    :host app-choice ::ng-deep .few[data-n] .choice-card .detail {
      font-size: var(--fs-sm);
    }
    /* more than 4: two columns on phones too, so a level fits without scrolling */
    :host app-choice ::ng-deep .plain:not(.few) .cards {
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 10rem), 1fr));
      /* big cards that use the room: on phones four rows share what the screen leaves */
      grid-auto-rows: minmax(clamp(5rem, calc((100dvh - 28rem) / 4), 8rem), auto);
    }
    :host app-choice ::ng-deep .plain:not(.few) .pick {
      height: 100%;
    }
    :host app-choice ::ng-deep .plain:not(.few) .choice-card .name {
      font-size: var(--fs-lg);
    }
    @media (min-width: 45rem) {
      :host app-choice ::ng-deep .plain:not(.few) .cards {
        grid-auto-rows: minmax(7.5rem, auto);
      }
    }
  `,
})
export class ItemBrowser<T extends Entry = Entry> {
  private readonly i18n = useWizardTexts();
  private readonly host = inject(ElementRef<HTMLElement>);

  /** The categories of `entries` (core/compendium/item-tree.ts). */
  readonly tree = input.required<CategoryNode>();
  /** The entries the tree's ids point to. */
  readonly entries = input.required<readonly T[]>();
  /** "← …" at the top level, where going back leaves the browser (`exit`). */
  readonly exitLabel = input.required<string>();
  // passed on to the final list (app-picker)
  readonly selected = input<readonly string[]>([]);
  readonly multiple = input(false, { transform: booleanAttribute });
  readonly facets = input<readonly FacetKey[]>([]);
  readonly pageSize = input(24);
  readonly label = input('');
  readonly chosenOnlyLabel = input('');

  readonly picked = output<{ id: string; on: boolean }>();
  /** "← back" at the top level. */
  readonly exit = output<void>();

  protected readonly cardTpl = contentChild<TemplateRef<{ $implicit: T }>>('card');

  /** Ids chosen from the top, maybe ending in ALL. */
  private readonly path = signal<string[]>([]);

  private readonly here = computed(() => {
    const path = this.path();
    const all = path[path.length - 1] === ALL;
    const { node, trail } = nodeAt(this.tree(), all ? path.slice(0, -1) : path);
    // "see all" only counts if the path up to it still exists
    return { node, trail, all: all && trail.length === path.length };
  });

  protected readonly atTop = computed(() => this.here().trail.length === 1 && !this.here().all);

  protected readonly trail = computed(() => {
    const { trail, all } = this.here();
    const names = trail.map((n) => ({ name: this.name(n.label) }));
    return all ? [...names, { name: this.allName(trail[trail.length - 1]) }] : names;
  });

  protected readonly question = computed(() => {
    const q = this.here().node.question;
    return q ? this.i18n.t(q as never) : '';
  });

  /** The choices of this level; null at a list. */
  protected readonly options = computed<ChoiceItem[] | null>(() => {
    const { node, all } = this.here();
    if (all || !node.children) return null;
    const count = (n: number) => this.i18n.t('itemBrowser.count' as never, { n });
    const children = node.children.map((c) => ({
      id: c.id,
      name: this.name(c.label),
      detail: count(c.ids.length),
    }));
    return this.allAside()
      ? children
      : [...children, { id: ALL, name: this.allName(node), detail: count(node.ids.length) }];
  });

  /**
   * With many options there is no "Ver todo" card (the level stays a short grid); with 2 or 3 it
   * is one more card ("Ambas").
   */
  protected readonly allAside = computed(() => {
    const { node, all } = this.here();
    if (all || !node.children || node.children.length <= ALL_AS_CARD_UP_TO) return null;
    return { name: this.allName(node), n: node.ids.length };
  });

  protected readonly list = computed(() => {
    const byId = new Map(this.entries().map((e) => [e.id, e]));
    return this.here().node.ids.flatMap((id) => byId.get(id) ?? []);
  });

  protected go(id: string): void {
    const { trail, all } = this.here();
    if (all) return;
    this.path.set([...trail.slice(1).map((n) => n.id), id]);
    this.reveal();
  }

  /** Back to the level of the breadcrumb `index` (0: the top). */
  protected goTo(index: number): void {
    this.path.set(
      this.here()
        .trail.slice(1, index + 1)
        .map((n) => n.id),
    );
    this.reveal();
  }

  protected up(): void {
    if (this.atTop()) return this.exit.emit();
    const { trail, all } = this.here();
    this.goTo(all ? trail.length - 1 : trail.length - 2);
  }

  private name(label: NodeLabel): string {
    const text =
      'key' in label
        ? this.i18n.t(label.key as never, label.params)
        : term(this.i18n.language(), label.term, label.value);
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  private allName(node: CategoryNode): string {
    return this.i18n.t(
      (node.children?.length === 2 ? 'itemBrowser.both' : 'itemBrowser.all') as never,
    );
  }

  /** After a step, the start of the browser in sight if it scrolled away. */
  private reveal(): void {
    const el = this.host.nativeElement as HTMLElement;
    if (typeof el.scrollIntoView === 'function' && el.getBoundingClientRect().top < 0)
      el.scrollIntoView({ block: 'start' });
  }
}

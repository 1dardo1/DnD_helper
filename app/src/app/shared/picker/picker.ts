import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  booleanAttribute,
  Component,
  computed,
  contentChild,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  output,
  signal,
  TemplateRef,
} from '@angular/core';

import { normalise } from '../../features/compendium/compendium-search';
import { DataTextService } from '../../core/i18n/data-text.service';
import { I18nService, TranslatePipe } from '../../core/i18n/i18n.service';
import { Entry, EntryType } from '../../core/models/compendium';
import { EntryCard } from './entry-card';
import { EntryDetails } from './entry-details';
import { FacetKey, facetValues } from './entry-facets';
import { EntryLabels } from './entry-labels.service';
import { defaultOrder } from './entry-order';
import { FilterBar } from './filter-bar';
import { FacetSelection, activeFacets, applyFacets } from './picker-filters';
import { requiredSpecies, sectionsBySpecies } from './racial-feats';
import { SwipeDirective } from '../swipe.directive';

/** What a picker can list: compendium entries, or anything with an id and an English name. */
export interface PickItem {
  id: string;
  name: string;
}

/** Below this many items there's no search box or filters. */
const SEARCH_FROM = 8;

/**
 * Choosing from a list of cards (classes, backgrounds, species, spells...), with a search by name
 * in both languages, filters and "Ver más" to read the whole entry without leaving the page.
 *
 * - Single choice: once something is chosen only its card is shown, with "Cambiar" to browse again.
 * - Multiple choice (`multiple`): every card toggles; "Solo los elegidos" narrows to the chosen.
 * - Cards are entry summaries (EntryCard) unless an `<ng-template #card let-item>` is given;
 *   likewise `<ng-template #details let-item>` replaces the expanded text.
 * - Long lists render `pageSize` cards at a time ("Mostrar más").
 *
 * It only reports clicks (`picked`); the caller changes the character as before.
 */
@Component({
  selector: 'app-picker',
  imports: [NgTemplateOutlet, TranslatePipe, EntryCard, EntryDetails, FilterBar, SwipeDirective],
  templateUrl: './picker.html',
  styleUrl: './picker.scss',
})
export class Picker<T extends PickItem> {
  readonly items = input.required<readonly T[]>();
  /** Ids chosen. */
  readonly selected = input<readonly string[]>([]);
  readonly multiple = input(false, { transform: booleanAttribute });
  /** Facets to filter by (for compendium entries). */
  readonly facets = input<readonly FacetKey[]>([]);
  readonly pageSize = input(24);
  /** Accessible name of the list. */
  readonly label = input('');
  /** Text of the "only the chosen" checkbox (multiple choice); default "Solo los elegidos". */
  readonly chosenOnlyLabel = input('');
  /** A short note on the card of some items, by id (e.g. "already chosen as Warlock"). */
  readonly marks = input<Readonly<Record<string, string>>>({});
  /**
   * A facet whose values are groups to go through by swiping the list sideways (or with the
   * arrows above it): "level" for spells, from all levels to cantrips, level 1, level 2...
   */
  readonly swipeFacet = input<FacetKey | null>(null);
  /**
   * Single choice: once chosen, show only the chosen card with "Cambiar" (default). Off for short
   * lists, where every option stays in sight (app-choice).
   */
  readonly collapse = input(true, { transform: booleanAttribute });
  /** id + true (chosen) / false (unticked, multiple only). */
  readonly picked = output<{ id: string; on: boolean }>();

  protected readonly cardTpl = contentChild<TemplateRef<{ $implicit: T }>>('card');
  protected readonly detailsTpl = contentChild<TemplateRef<{ $implicit: T }>>('details');

  private readonly dataText = inject(DataTextService);
  private readonly i18n = inject(I18nService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly labels = inject(EntryLabels);

  protected readonly query = signal('');
  protected readonly selection = signal<FacetSelection>({});
  protected readonly chosenOnly = signal(false);
  /** Browsing the list although something is chosen (single choice). */
  protected readonly browsing = signal(false);
  protected readonly open = signal<ReadonlySet<string>>(new Set());

  private readonly chosenSet = computed(() => new Set(this.selected()));
  private readonly type = computed(() => (this.items()[0] as Partial<Entry> | undefined)?.type);
  /**
   * Compendium entries in the default order of their type (by the name shown; spells by level,
   * feats by ability, options by level required, items mundane first...). Other items (species
   * lineages) keep the caller's order.
   */
  private readonly ordered = computed(() =>
    this.type()
      ? racialFirst(
          defaultOrder(
            this.items(),
            (i) => this.dataText.shortName(i.name),
            (id) => this.labels.speciesName(id),
            (id) => this.labels.className(id),
          ),
        )
      : this.items(),
  );

  /** Single choice with something chosen and not browsing: only the chosen card. */
  protected readonly collapsed = computed(
    () => this.collapse() && !this.multiple() && !this.browsing() && this.chosenItems().length > 0,
  );
  protected readonly chosenItems = computed(() =>
    this.items().filter((i) => this.chosenSet().has(i.id)),
  );
  protected readonly searchable = computed(() => this.items().length >= SEARCH_FROM);

  /** Normalised names (shown and English) of every item, recomputed when the language changes. */
  private readonly texts = computed(() =>
    this.ordered().map((i) => normalise(this.dataText.searchText(i.name))),
  );
  private readonly values = computed(() => {
    const keys = this.facets();
    return this.ordered().map(
      (i) => new Map(keys.map((k) => [k, facetValues(i as unknown as Entry, k)])),
    );
  });

  protected readonly facetViews = computed(() => {
    const type = this.type();
    if (!type || !this.searchable()) return [];
    return this.labels.facetViews(
      type as EntryType,
      this.items() as unknown as Entry[],
      this.facets(),
      this.selection(),
    );
  });

  protected readonly filtered = computed(() => {
    const values = this.values();
    const list = applyFacets(
      this.ordered(),
      this.texts(),
      (i, k) => values[i].get(k as FacetKey) ?? [],
      this.selection(),
      this.query(),
    );
    return this.chosenOnly() ? list.filter((i) => this.chosenSet().has(i.id)) : list;
  });

  /** How many cards are rendered; back to one page whenever the filters change. */
  private readonly filterKey = computed(() =>
    JSON.stringify([this.query(), this.selection(), this.chosenOnly(), this.items().length]),
  );
  protected readonly limit = linkedSignal({
    source: this.filterKey,
    computation: () => this.pageSize(),
  });
  protected readonly visible = computed(() => this.filtered().slice(0, this.limit()));

  /**
   * Racial feats shown by the species they require, before the rest (in a feat slot they are the
   * character's own; behind ~190 general feats they would be out of sight). Null: a plain list.
   */
  protected readonly sections = computed(() => {
    const list = sectionsBySpecies(
      this.visible(),
      (id) => this.labels.speciesName(id),
      (i) => this.dataText.shortName(i.name),
    );
    if (!list) return null;
    const rest = list.filter((sec) => !sec.species);
    const racial = list.filter((sec) => sec.species);
    return [...racial, ...rest.map((sec) => ({ ...sec, label: this.i18n.t('picker.otherFeats') }))];
  });

  /** The groups of the swipe facet ("" = all) and the one shown, when there are two or more. */
  protected readonly swipeGroups = computed(() => {
    const key = this.swipeFacet();
    const facet = key ? this.facetViews().find((f) => f.key === key) : undefined;
    if (!facet || facet.options.length < 2) return null;
    const values = ['', ...facet.options.map((o) => o.value)];
    const at = values.indexOf(this.selection()[facet.key] ?? '');
    const index = at < 0 ? -1 : at;
    const label =
      index < 0
        ? facet.label
        : index === 0
          ? this.i18n.t('picker.swipeAll')
          : facet.options[index - 1].label;
    return { key: facet.key, values, index, label };
  });

  /** The next (left) or previous (right) group of the swipe facet. */
  protected swipeTo(dir: 'left' | 'right'): void {
    const g = this.swipeGroups();
    if (!g) return;
    const from = g.index < 0 ? 0 : g.index;
    const next = dir === 'left' ? Math.min(g.values.length - 1, from + 1) : Math.max(0, from - 1);
    if (next !== from || g.index < 0) this.setFacet(g.key, g.values[next]);
  }

  protected readonly anyFilter = computed(
    () => !!this.query() || activeFacets(this.selection()) > 0 || this.chosenOnly(),
  );

  protected isChosen(item: T): boolean {
    return this.chosenSet().has(item.id);
  }

  protected isOpen(item: T): boolean {
    return this.open().has(item.id);
  }

  protected choose(item: T): void {
    if (this.multiple()) {
      this.picked.emit({ id: item.id, on: !this.isChosen(item) });
      return;
    }
    if (!this.isChosen(item)) this.picked.emit({ id: item.id, on: true });
    this.browsing.set(false);
    // the list folds to the chosen card: bring it back into view if it went above the screen
    afterNextRender(
      () => {
        const el = this.host.nativeElement;
        if (el.getBoundingClientRect().top < 0)
          el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      },
      { injector: this.injector },
    );
  }

  protected toggleOpen(item: T, event?: Event): void {
    const opening = !this.isOpen(item);
    this.open.update((s) => {
      const next = new Set(s);
      if (!next.delete(item.id)) next.add(item.id);
      return next;
    });
    // An opened card takes the whole row (it may jump below its neighbour) and a closed one
    // shrinks: keep its top on screen so the reader doesn't lose it.
    const card = (event?.target as HTMLElement | undefined)?.closest<HTMLElement>('.pick');
    if (!card) return;
    afterNextRender(
      () => {
        const top = card.getBoundingClientRect().top;
        if (opening || top < 0 || top > window.innerHeight * 0.6)
          card.scrollIntoView({ block: 'start', behavior: 'smooth' });
      },
      { injector: this.injector },
    );
  }

  protected setFacet(key: string, value: string): void {
    this.selection.update((s) => ({ ...s, [key]: value }));
  }

  protected clear(): void {
    this.query.set('');
    this.selection.set({});
    this.chosenOnly.set(false);
  }

  protected showMore(): void {
    this.limit.update((n) => n + this.pageSize());
  }

  protected asEntry(item: T): Entry {
    return item as unknown as Entry;
  }
}

/** Racial feats (those that require a species) before the rest, each part keeping its order. */
function racialFirst<T>(items: T[]): T[] {
  const racial = (i: T) => requiredSpecies(i as Partial<Entry>).length > 0;
  return [...items.filter(racial), ...items.filter((i) => !racial(i))];
}

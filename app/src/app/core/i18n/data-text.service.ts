import { Injectable, Pipe, PipeTransform, computed, effect, inject, signal } from '@angular/core';

import { CompendiumService } from '../compendium/compendium.service';
import { OfflineCopyService } from '../compendium/offline-copy.service';
import { ENTRY_TYPES, Entry, EntryType } from '../models/compendium';
import { I18nService } from './i18n.service';

/** Fields that hold a name: shown as "Bola de fuego (Fireball)". */
const NAME_KEYS = new Set(['name', 'shortName']);
/** Entries that are shown with names of another type: a background's feat, a feat's spells. */
const RELATED: Partial<Record<EntryType, EntryType>> = { background: 'feat', feat: 'spell' };

export interface Translations {
  /** English name → translated name. */
  names: Map<string, string>;
  /** Any other English text → translated text. */
  texts: Map<string, string>;
  /** type → id → translated entry. */
  entries: Map<EntryType, Map<string, Entry>>;
}

/** Longest a page with all its data waits for the translations before being drawn. */
const DRAW_WAIT_MS = 1500;

/**
 * Game content in the selected language. The rules always work with the English data; what's shown
 * goes through here. data/es/*.json has the same structure as data/*.json, so walking both side by
 * side pairs every English text with its translation, wherever it ends up (a feature name on the
 * sheet, a trait in the wizard...). Texts without a translation are shown in English.
 *
 * Only the types the pages have asked for are translated (CompendiumService.inUse): a text on
 * screen comes from an entry that some page loaded. A page that shows a name of another type (kept
 * in the character, written in another entry's text...) says so with `need()`.
 */
@Injectable({ providedIn: 'root' })
export class DataTextService {
  private readonly compendium = inject(CompendiumService);
  private readonly i18n = inject(I18nService);

  private readonly loaded = signal<Translations | null>(null);
  /** What is loaded or on its way, for one language. */
  private state = newState('en');
  /** Asked for by the pages only for their names. */
  private readonly named = signal<ReadonlySet<EntryType>>(new Set());
  private readonly wanted = computed(() => {
    const types = new Set([...this.compendium.inUse(), ...this.named()]);
    for (const t of types) if (RELATED[t]) types.add(RELATED[t]); // a Set also visits what's added
    return types;
  });

  constructor() {
    inject(OfflineCopyService); // whoever shows game content gets the copy to work offline
    effect(() => {
      const language = this.i18n.language();
      if (language === 'en') return;
      if (this.state.language !== language) {
        this.state = newState(language);
        this.loaded.set(null);
      }
      for (const type of this.state.failed) this.state.asked.delete(type);
      this.state.failed.clear();
      for (const type of this.wanted()) this.load(type);
    });
  }

  /** Translates these types too, although the page doesn't load their entries itself. */
  need(...types: EntryType[]): void {
    this.named.update((s) => (types.every((t) => s.has(t)) ? s : new Set([...s, ...types])));
  }

  /** Starts loading what a page is about to ask for (see `loadsData` in app.routes.ts). */
  preload(types: readonly EntryType[]): void {
    for (const type of types) {
      // only the known ones (the type may come from a URL); the page itself reports what fails
      if (ENTRY_TYPES.includes(type)) this.compendium.all(type).catch(() => undefined);
    }
  }

  /**
   * Resolves once the texts of every type asked for are here (at once in English), or after
   * `maxMs`: to read translations outside a template, or to draw a page once instead of twice.
   */
  async settled(maxMs = 10_000): Promise<void> {
    const limit = Date.now() + maxMs;
    // the types just asked for reach the effect a moment later
    for (;;) {
      if (this.i18n.language() === 'en') return;
      const missing = [...this.wanted()].some((t) => !this.state.asked.has(t));
      const left = limit - Date.now();
      if ((!missing && !this.state.pending.size) || left <= 0) return;
      await Promise.race([
        missing ? new Promise((r) => setTimeout(r)) : Promise.all(this.state.pending),
        new Promise((r) => setTimeout(r, left)),
      ]);
    }
  }

  /**
   * To wait for before drawing a page that has all its data: its texts are about to arrive too,
   * and it is drawn (and its lists sorted) once in the user's language, not first in English.
   * Only for a moment: with a slow connection the page is shown in English meanwhile.
   */
  drawOnce(): Promise<void> {
    return this.settled(DRAW_WAIT_MS);
  }

  /** Changes when the texts shown change (language switched, translations loaded). */
  readonly shownLanguage = computed(() => (this.active() ? this.i18n.language() : 'en'));

  /**
   * A computed() and not a function: read thousands of times when a list is sorted, one signal
   * costs nothing, but two in turns make Angular go through the list of readers every time.
   */
  private readonly active = computed(() => (this.i18n.language() === 'en' ? null : this.loaded()));

  /** "Bola de fuego (Fireball)" in Spanish, "Fireball" in English. */
  name(english: string | null | undefined): string {
    if (!english) return '';
    const translated = this.active()?.names.get(english);
    return translated && translated !== english ? `${translated} (${english})` : english;
  }

  /** Only the translated name ("Bola de fuego"), for tight spots. */
  shortName(english: string | null | undefined): string {
    if (!english) return '';
    return this.active()?.names.get(english) ?? english;
  }

  text(english: string | null | undefined): string {
    if (!english) return '';
    return this.active()?.texts.get(english) ?? english;
  }

  /** The translated entry (same id and structure), or the English one. */
  entry<T extends Entry>(type: EntryType, e: T): T {
    return (this.active()?.entries.get(type)?.get(e.id) as T | undefined) ?? e;
  }

  /** The translated name and the English one, to search by either. */
  searchText(english: string): string {
    return `${english} ${this.active()?.names.get(english) ?? ''}`;
  }

  private load(type: EntryType): void {
    const state = this.state;
    if (state.asked.has(type)) return;
    state.asked.add(type);
    const p = Promise.all([
      this.compendium.all(type) as Promise<Entry[]>,
      this.compendium.translated(type, state.language) as Promise<Entry[]>,
    ])
      .then(([en, tr]) => {
        const byId = new Map(tr.map((e) => [e.id, e]));
        state.texts.entries.set(type, byId);
        for (const e of en) {
          const other = byId.get(e.id);
          if (other) pair(e, other, '', state.texts);
        }
        state.changed = true;
      })
      // in English for now; asked for again with the next change of types or language
      .catch(() => void state.failed.add(type))
      .then(() => {
        state.pending.delete(p);
        // all at once: every change of the texts draws the page again
        if (state.pending.size || !state.changed || this.state !== state) return;
        state.changed = false;
        this.loaded.set({ ...state.texts });
      });
    state.pending.add(p);
  }
}

interface LoadState {
  language: string;
  asked: Set<EntryType>;
  failed: Set<EntryType>;
  pending: Set<Promise<void>>;
  /** Filled as the types arrive; `loaded` gets it (as a new object) when none is pending. */
  texts: Translations;
  changed: boolean;
}

function newState(language: string): LoadState {
  return {
    language,
    asked: new Set(),
    failed: new Set(),
    pending: new Set(),
    texts: { names: new Map(), texts: new Map(), entries: new Map() },
    changed: false,
  };
}

/**
 * Pairs every text of an entry with its translation. The types share the two dictionaries, in
 * whatever order they arrive: no text has different translations in two of them (tested).
 */
export function pair(en: unknown, tr: unknown, key: string, t: Translations): void {
  if (typeof en === 'string') {
    if (typeof tr === 'string' && tr !== en) (NAME_KEYS.has(key) ? t.names : t.texts).set(en, tr);
  } else if (Array.isArray(en)) {
    if (Array.isArray(tr)) en.forEach((v, i) => pair(v, tr[i], key, t));
  } else if (en && typeof en === 'object' && tr && typeof tr === 'object') {
    for (const [k, v] of Object.entries(en)) pair(v, (tr as Record<string, unknown>)[k], k, t);
  }
}

/** {{ feature.name | dataName }} → "Ataque extra (Extra Attack)". Impure: follows the language. */
@Pipe({ name: 'dataName', pure: false })
export class DataNamePipe implements PipeTransform {
  private readonly data = inject(DataTextService);

  transform(english: string | null | undefined, short = false): string {
    return short ? this.data.shortName(english) : this.data.name(english);
  }
}

/** {{ feature.description | dataText | markdown }}. Impure: follows the language. */
@Pipe({ name: 'dataText', pure: false })
export class DataTextPipe implements PipeTransform {
  private readonly data = inject(DataTextService);

  transform(english: string | null | undefined): string {
    return this.data.text(english);
  }
}

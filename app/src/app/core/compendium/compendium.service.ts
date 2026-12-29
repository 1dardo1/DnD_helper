import { Injectable, computed, inject, signal } from '@angular/core';

import { DATA_FILES, DataMeta, EntryByType, EntryType } from '../models/compendium';
import { RepositoryService } from '../data/repository.service';
import { HomebrewStore } from '../homebrew/homebrew-store.service';
import { LocalDb } from '../storage/local-db';

interface CachedFile<T> {
  generatedAt: string;
  entries: T[];
}

/**
 * The compendium (data/*.json). Files are cached on the device and downloaded again only when
 * data/meta.json says there's a new extraction, so it keeps working without a connection. Each
 * file is loaded the first time a page asks for its type; the rest are copied to the device later
 * (OfflineCopyService).
 */
@Injectable({ providedIn: 'root' })
export class CompendiumService {
  private readonly repo = inject(RepositoryService);
  private readonly db = inject(LocalDb);
  private readonly homebrew = inject(HomebrewStore);

  private meta?: Promise<DataMeta>;
  private readonly files = new Map<string, Promise<unknown[]>>();
  /** Downloads under way, by file: a page and the offline copy asking at once share one. */
  private readonly downloads = new Map<string, Promise<unknown[]>>();
  private readonly english = new Set<Promise<unknown[]>>();
  /** Loads of the pages not finished yet (see OfflineCopyService, which waits for none). */
  private readonly loading = signal(0);
  readonly busy = computed(() => this.loading() > 0);

  /**
   * The types the pages opened so far have asked for: the ones whose texts are worth translating
   * (DataTextService). Updated a moment after the request, which may come from a template.
   */
  readonly inUse = signal<ReadonlySet<EntryType>>(new Set());

  /** True when the data shown comes from the device cache because the repo couldn't be reached. */
  readonly offline = signal(false);

  getMeta(): Promise<DataMeta> {
    this.meta ??= this.loadMeta().catch((e) => {
      this.meta = undefined;
      throw e;
    });
    return this.meta;
  }

  /**
   * The entries in English: what the rules use. `shown: false` for a page that only works out
   * numbers with them, so their texts are not translated (nor downloaded) for it.
   */
  all<T extends EntryType>(type: T, { shown = true } = {}): Promise<EntryByType[T][]> {
    if (shown) this.use(type);
    if (type === 'background') return this.withCustomBackgrounds() as Promise<EntryByType[T][]>;
    if (type === 'item') return this.withCustomItems() as Promise<EntryByType[T][]>;
    return this.file(type, '') as Promise<EntryByType[T][]>;
  }

  private use(type: EntryType): void {
    if (this.inUse().has(type)) return;
    queueMicrotask(() => this.inUse.update((s) => (s.has(type) ? s : new Set(s).add(type))));
  }

  /** The official backgrounds plus the user's own (HomebrewStore), flagged `custom`. */
  private async withCustomBackgrounds(): Promise<EntryByType['background'][]> {
    const [official] = await Promise.all([
      this.file('background', '') as Promise<EntryByType['background'][]>,
      this.homebrew.load(),
    ]);
    return withOwn(official, this.homebrew.backgrounds());
  }

  /** The official items plus the user's own, flagged `custom`. */
  private async withCustomItems(): Promise<EntryByType['item'][]> {
    const [official] = await Promise.all([
      this.file('item', '') as Promise<EntryByType['item'][]>,
      this.homebrew.load(),
    ]);
    return withOwn(official, this.homebrew.items.list());
  }

  /**
   * The same entries translated (data/es/*.json): same ids and structure, only the texts people
   * read change. Only for showing them; see DataTextService.
   */
  translated<T extends EntryType>(type: T, language: string): Promise<EntryByType[T][]> {
    return this.file(type, `${language}/`) as Promise<EntryByType[T][]>;
  }

  private file(type: EntryType, folder: string): Promise<unknown[]> {
    const key = folder + type;
    if (!this.files.has(key)) {
      const p = this.loadFile(type, folder).catch((e) => {
        this.files.delete(key);
        throw e;
      });
      this.files.set(key, p);
      queueMicrotask(() => this.loading.update((n) => n + 1));
      const done = () => this.loading.update((n) => n - 1);
      p.then(done, done);
    }
    return this.files.get(key)!;
  }

  async get<T extends EntryType>(type: T, id: string): Promise<EntryByType[T] | undefined> {
    return (await this.all(type)).find((e) => e.id === id);
  }

  /** Re-check the data source on next use (e.g. after changing Settings); the device cache stays. */
  reset(): void {
    this.meta = undefined;
    this.files.clear();
    // the same types, as a new set: the translations that failed are asked for again
    this.inUse.update((s) => new Set(s));
  }

  /** Try the data source again after a failed load (keeps the device copy, if any). */
  retry(): Promise<DataMeta> {
    this.reset();
    return this.getMeta();
  }

  /** Forget everything cached (memory and device) and download again on next use. */
  async refresh(): Promise<void> {
    this.reset();
    await this.db.clear('compendium');
  }

  /**
   * With data already on the device, how long the network gets to answer data/meta.json before
   * the device's copy is used: a weak connection (one bar, a crowded Wi-Fi) shouldn't keep every
   * page waiting. A later answer is still saved, for the next start.
   */
  metaTimeoutMs = 4000;

  private async loadMeta(): Promise<DataMeta> {
    const source = this.repo.source();
    if (source) {
      const network = source.readJson<DataMeta>('data/meta.json');
      network.catch(() => undefined); // handled below; not an "uncaught" error meanwhile
      const cached = await this.db.get<DataMeta>('compendium', 'meta');
      try {
        const meta = cached ? await withTimeout(network, this.metaTimeoutMs) : await network;
        await this.db.put('compendium', 'meta', meta);
        this.offline.set(false);
        return meta;
      } catch (e) {
        if (cached) {
          network.then((m) => this.db.put('compendium', 'meta', m)).catch(() => undefined);
          this.offline.set(true);
          return cached;
        }
        throw e;
      }
    }
    const cached = await this.db.get<DataMeta>('compendium', 'meta');
    if (cached) return cached;
    throw new Error('no data source configured');
  }

  private async loadFile(type: EntryType, folder: string): Promise<unknown[]> {
    // the device's copy is read while the network says which version is current
    const reading = this.db.get<CachedFile<unknown>>('compendium', fileKey(type, folder));
    reading.catch(() => undefined); // handled below; not an "uncaught" error meanwhile
    const version = versionOf(await this.getMeta());
    const cached = await reading;
    if (cached && cached.generatedAt === version) return cached.entries;
    if (!this.repo.source()) {
      if (cached) return cached.entries;
      throw new Error('no data source configured');
    }
    try {
      return await this.download(type, folder, version);
    } catch (e) {
      if (cached) {
        this.offline.set(true);
        return cached.entries;
      }
      throw e;
    }
  }

  /** Downloads a file and keeps it on the device; asked for twice at once, downloaded once. */
  private download(type: EntryType, folder: string, version: string): Promise<unknown[]> {
    const key = fileKey(type, folder);
    let p = this.downloads.get(key);
    if (!p) {
      p = (async () => {
        // the English data first: the rules and the pages wait for it, not for the translation
        if (folder) await Promise.allSettled([...this.english]);
        const entries = await this.repo
          .source()!
          .readJson<unknown[]>(`data/${folder}${DATA_FILES[type]}.json`);
        await this.db.put('compendium', key, { generatedAt: version, entries });
        return entries;
      })();
      this.downloads.set(key, p);
      if (!folder) this.english.add(p);
      const done = () => {
        this.downloads.delete(key);
        this.english.delete(p!);
      };
      p.then(done, done);
    }
    return p;
  }

  /** How many files are coming from the network (not from the device). */
  downloading(): number {
    return this.downloads.size;
  }

  // -- the copy to work offline (OfflineCopyService) ------------------------------------------

  /**
   * Makes sure the device has the current version of a file, without keeping it in memory: for
   * the ones no page has asked for. Rejects if it can't be downloaded.
   */
  async keepOnDevice(type: EntryType, language: string | null): Promise<void> {
    const folder = language ? `${language}/` : '';
    await this.files.get(folder + type); // a page may be getting it
    const version = versionOf(await this.getMeta());
    const cached = await this.db.get<CachedFile<unknown>>('compendium', fileKey(type, folder));
    if (cached?.generatedAt === version || !this.repo.source()) return;
    await this.download(type, folder, version);
  }

  /** The device has every file of the current version, in English and in `language`. */
  async isCopied(language: string | null): Promise<boolean> {
    const version = versionOf(await this.getMeta());
    return (await this.db.get<string>('compendium', copyKey(language))) === version;
  }

  /** Notes it, so the next start doesn't look at the files one by one. */
  async markCopied(language: string | null): Promise<void> {
    await this.db.put('compendium', copyKey(language), versionOf(await this.getMeta()));
  }
}

/** The same list while the user has none of their own, so what is worked out from it is kept. */
const withOwn = <T>(official: T[], own: T[]): T[] =>
  own.length ? [...official, ...own] : official;

const fileKey = (type: EntryType, folder: string) => `file:${folder}${type}`;
const copyKey = (language: string | null) => `copied:${language ?? 'en'}`;
/** A new extraction or a new translation run downloads the files again. */
const versionOf = (meta: DataMeta) => `${meta.generatedAt}|${meta.translatedAt ?? ''}`;

/** The promise's value, or a rejection once `ms` have passed without one. */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no answer in ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

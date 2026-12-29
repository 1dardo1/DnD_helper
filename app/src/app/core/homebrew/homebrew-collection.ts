import { computed, signal } from '@angular/core';

import { ConflictError, DataSource, DataSourceError } from '../data/data-source';
import { LocalDb } from '../storage/local-db';
import {
  HomebrewEntry,
  HomebrewImportPlan,
  HomebrewRecord,
  HomebrewSyncResult,
  decideMissingRemote,
  decideRemoteChange,
  emptySyncResult,
  idOf,
  needsRead,
  pathOf,
  planHomebrewImport,
  toPush,
} from './homebrew-sync';

/** What tells one kind of own content from another. */
export interface HomebrewKind<T extends HomebrewEntry> {
  /** Field of the device record that holds the entry; it also says which kind the record is. */
  field: 'background' | 'item';
  /** Key of the device record (kinds share the "homebrew" store). */
  key: (id: string) => string;
  /** Folder of the repo: <dir>/<id>.json. */
  dir: string;
  /** First word of the commit messages ("Trasfondo", "Objeto"). */
  label: string;
  /** What to do with a synced entry whose file is gone from the repo (decideMissingRemote). */
  deletedElsewhere: 'upload' | 'forget';
  /** A parsed file as an entry, or null when it isn't one. */
  normalize: (raw: unknown) => T | null;
}

/**
 * One kind of the user's own content (backgrounds, items): on this device (IndexedDB, store
 * "homebrew") and, when GitHub is set up, as one file per entry in the repo. Last writer wins
 * (updatedAt); no authentication, the "DM approved" tick is an honour system.
 */
export class HomebrewCollection<T extends HomebrewEntry> {
  private readonly records = signal<HomebrewRecord<T>[]>([]);
  private loaded?: Promise<void>;

  /** Changes with every write: lists and details reload when it does. */
  readonly revision = signal(0);
  /** Not marked for deletion, by name. */
  readonly list = computed(() =>
    this.records()
      .filter((r) => r.status !== 'pending-delete')
      .map((r) => r.entry)
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  /** Changes not uploaded yet. */
  readonly pending = computed(() => this.records().filter((r) => r.status !== 'synced').length);

  constructor(
    private readonly kind: HomebrewKind<T>,
    private readonly db: LocalDb,
    private readonly device: () => string,
  ) {}

  load(): Promise<void> {
    this.loaded ??= this.db.getAll<Record<string, unknown>>('homebrew').then((rs) => {
      const valid: HomebrewRecord<T>[] = [];
      for (const r of rs) {
        const entry = this.kind.normalize(r?.[this.kind.field]);
        if (entry)
          valid.push({
            entry,
            status: r['status'] as HomebrewRecord['status'],
            baseSha: (r['baseSha'] as string | null) ?? null,
          });
      }
      this.records.set(valid);
      this.revision.update((n) => n + 1);
    });
    return this.loaded;
  }

  async get(id: string): Promise<T | undefined> {
    await this.load();
    return this.list().find((b) => b.id === id);
  }

  /** Saves on the device (the sync uploads it). */
  async save(entry: T): Promise<T> {
    await this.load();
    const previous = this.find(entry.id);
    await this.write({ entry, status: 'local', baseSha: previous?.baseSha ?? null });
    return entry;
  }

  /** The "the DM approved it" tick. Counts as an edit (so it syncs). */
  async setApproved(id: string, approved: boolean): Promise<void> {
    const r = this.find(id);
    if (!r || r.entry.dmApproved === approved) return;
    await this.save({
      ...r.entry,
      dmApproved: approved,
      updatedAt: new Date().toISOString(),
      updatedBy: this.device(),
    });
  }

  /** Marks for deletion; one never uploaded is simply removed. */
  async remove(id: string): Promise<void> {
    await this.load();
    const r = this.find(id);
    if (!r) return;
    if (!r.baseSha) await this.forget(id);
    else await this.write({ ...r, status: 'pending-delete' });
  }

  /** From a backup file: new ones and those edited later than here (see planHomebrewImport). */
  async importAll(incoming: T[]): Promise<HomebrewImportPlan<T>> {
    await this.load();
    const plan = planHomebrewImport(incoming, this.list());
    for (const entry of plan.toWrite) {
      const previous = this.find(entry.id);
      await this.write({ entry, status: 'local', baseSha: previous?.baseSha ?? null });
    }
    return plan;
  }

  // -- sync -------------------------------------------------------------------------------------

  /** Pull then push. Network problems throw a DataSourceError (the caller reports them). */
  async sync(source: DataSource): Promise<HomebrewSyncResult> {
    await this.load();
    const result = emptySyncResult();
    const files = await source.listJson(this.kind.dir);
    const inRepo = new Map(files.map((f) => [idOf(f.path), f.sha]));

    for (const file of files) {
      const id = idOf(file.path);
      const local = this.find(id);
      if (!needsRead(local, file.sha)) continue;
      const remote = await this.readRemote(source, id);
      if (!remote) continue;
      inRepo.set(id, remote.sha);
      const action = decideRemoteChange(local, remote.entry);
      if (action === 'keep-local') {
        await this.write({ ...local!, baseSha: remote.sha });
      } else {
        await this.write({ entry: remote.entry, status: 'synced', baseSha: remote.sha });
        if (action === 'add') result.added++;
        else result.updated++;
      }
    }

    if (!source.canWrite) return result;
    for (const r of toPush(this.records(), inRepo)) {
      const id = r.entry.id;
      try {
        if (decideMissingRemote(r, this.kind.deletedElsewhere) === 'forget') {
          const sha = inRepo.get(id);
          if (sha) {
            await source.deleteFile(
              this.path(id),
              sha,
              `${this.kind.label}: borrar "${r.entry.name}"`,
            );
            result.deleted++;
          }
          await this.forget(id);
        } else if (await this.upload(source, r, inRepo.get(id) ?? null)) {
          result.uploaded++;
        }
      } catch (e) {
        if (!(e instanceof DataSourceError)) throw e;
        // offline, GitHub down, or the file changed meanwhile: the next sync tries again
      }
    }
    return result;
  }

  // -- internals ----------------------------------------------------------------------------------

  /** Uploads one entry; if the repo changed under it, the later of the two wins. */
  private async upload(
    source: DataSource,
    r: HomebrewRecord<T>,
    sha: string | null,
  ): Promise<boolean> {
    const message = `${this.kind.label}: guardar "${r.entry.name}" desde ${r.entry.updatedBy}`;
    const path = this.path(r.entry.id);
    let written;
    try {
      written = await source.writeJson(path, r.entry, sha, message);
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e;
      const remote = await this.readRemote(source, r.entry.id);
      if (!remote) return false;
      if (decideRemoteChange(r, remote.entry) === 'take-remote') {
        await this.write({ entry: remote.entry, status: 'synced', baseSha: remote.sha });
        return false;
      }
      written = await source.writeJson(path, r.entry, remote.sha, message);
    }
    const current = this.find(r.entry.id);
    // edited again while the commit was on its way: that edit goes in the next one
    const edited = current && current.entry !== r.entry;
    await this.write({
      entry: edited ? current.entry : r.entry,
      status: edited ? 'local' : 'synced',
      baseSha: written.sha,
    });
    return true;
  }

  private async readRemote(
    source: DataSource,
    id: string,
  ): Promise<{ entry: T; sha: string } | null> {
    const file = await source.readJsonWithSha<unknown>(this.path(id));
    const entry = this.kind.normalize(file?.content);
    return file && entry && entry.id === id ? { entry, sha: file.sha } : null;
  }

  private path(id: string): string {
    return pathOf(this.kind.dir, id);
  }

  private find(id: string): HomebrewRecord<T> | undefined {
    return this.records().find((r) => r.entry.id === id);
  }

  private async forget(id: string): Promise<void> {
    await this.db.delete('homebrew', this.kind.key(id));
    this.records.update((rs) => rs.filter((r) => r.entry.id !== id));
    this.revision.update((n) => n + 1);
  }

  private async write(record: HomebrewRecord<T>): Promise<void> {
    const { entry, status, baseSha } = record;
    await this.db.put('homebrew', this.kind.key(entry.id), {
      [this.kind.field]: entry,
      status,
      baseSha,
    });
    this.records.update((rs) => [...rs.filter((r) => r.entry.id !== entry.id), record]);
    this.revision.update((n) => n + 1);
  }
}

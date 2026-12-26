import { Injectable, computed, inject, signal } from '@angular/core';

import {
  ConflictError,
  DataSource,
  DataSourceError,
  RateLimitError,
  RepoFile,
  toJsonText,
} from '../data/data-source';
import { gitBlobSha } from '../data/git-sha';
import { Character, CharacterRecord, normalizeCharacter } from '../models/character';
import { isSealedCharacterFile } from '../organize/folder-lock';
import { FolderLockService } from '../organize/folder-lock.service';
import { SettingsService } from '../settings/settings.service';
import { LocalDb } from '../storage/local-db';

const READS_AT_ONCE = 8;
const UNREADABLE_KEY = 'dnd-helper.unreadableCharacters';

export interface SyncResult {
  added: number;
  updated: number;
  uploaded: number;
  deleted: number;
  conflicts: number;
}

/**
 * Characters stored on this device, and their synchronisation with the repo ("the cloud").
 *
 * Every save goes to the device first (works offline) as 'local'. pull() brings repo changes here,
 * push() sends local changes to the repo, one commit per character:
 *   local → (commit accepted by GitHub) → synced
 * If the repo changed meanwhile, the commit is refused and the character becomes 'conflict',
 * keeping both versions until the user picks one. Nothing is ever overwritten silently.
 *
 * Characters in a folder with a password are written to the repo encrypted (FolderLockService):
 * they are only read from the repo, and uploaded, while that folder is open on this device; the
 * rest of the time they stay as they are, waiting.
 */
@Injectable({ providedIn: 'root' })
export class CharacterStore {
  private readonly db = inject(LocalDb);
  private readonly settings = inject(SettingsService);
  private readonly locks = inject(FolderLockService);

  private readonly records = signal<CharacterRecord[]>([]);
  private loaded?: Promise<void>;

  readonly all = computed(() =>
    this.records()
      .filter((r) => r.status !== 'pending-delete')
      .sort((a, b) => a.character.name.localeCompare(b.character.name)),
  );
  /** The characters that can be shown now: not in a folder whose password wasn't entered. */
  readonly visible = computed(() => this.all().filter((r) => this.locks.canSee(r.character)));
  readonly conflicts = computed(() => this.all().filter((r) => r.status === 'conflict'));
  /** Characters with changes not confirmed in the repo yet. */
  readonly pending = computed(
    () => this.records().filter((r) => r.status !== 'synced' && r.status !== 'conflict').length,
  );

  load(): Promise<void> {
    // Records saved by an older version of the app get the fields added since.
    this.loaded ??= this.db.getAll<CharacterRecord>('characters').then((rs) =>
      this.records.set(
        rs.map((r) => ({
          ...r,
          character: normalizeCharacter(r.character) ?? r.character,
          remote: r.remote ? (normalizeCharacter(r.remote) ?? r.remote) : r.remote,
        })),
      ),
    );
    return this.loaded;
  }

  async get(id: string): Promise<CharacterRecord | undefined> {
    await this.load();
    return this.records().find((r) => r.character.id === id);
  }

  /** Saves on the device and marks the character as pending upload. */
  async save(character: Character): Promise<CharacterRecord> {
    await this.load();
    const previous = this.records().find((r) => r.character.id === character.id);
    const record: CharacterRecord = {
      character: {
        ...character,
        updatedAt: new Date().toISOString(),
        updatedBy: this.deviceName(),
      },
      // a conflict stays a conflict until the user resolves it
      status: previous?.status === 'conflict' ? 'conflict' : 'local',
      baseSha: previous?.baseSha ?? null,
      // a commit whose answer never came may still be found in the repo
      sentSha: previous?.sentSha ?? null,
      remote: previous?.remote ?? null,
    };
    await this.write(record);
    return record;
  }

  /**
   * Adds or replaces characters from a backup file, as they are (keeping their updatedAt), marked
   * as pending upload. A replaced character keeps its repo base, so the next push updates the
   * repo file (or shows both versions if the repo changed meanwhile); one marked for deletion
   * comes back.
   */
  async importCharacters(characters: Character[]): Promise<void> {
    await this.load();
    for (const character of characters) {
      const previous = this.records().find((r) => r.character.id === character.id);
      await this.write({
        character,
        status: previous?.status === 'conflict' ? 'conflict' : 'local',
        baseSha: previous?.baseSha ?? null,
        sentSha: null,
        remote: previous?.status === 'conflict' ? previous.remote : null,
      });
    }
  }

  /** Marks for deletion; a never-uploaded character is simply removed. */
  async remove(id: string): Promise<void> {
    const record = await this.get(id);
    if (!record) return;
    if (!record.baseSha) {
      await this.forget(id);
      return;
    }
    await this.write({ ...record, status: 'pending-delete' });
  }

  // -- conflicts --------------------------------------------------------------------

  /** Keep this device's version: it will replace the repo's on the next push. */
  async keepLocal(id: string): Promise<void> {
    const r = await this.get(id);
    if (r?.status !== 'conflict') return;
    // baseSha already points at the repo version, so the commit will be accepted
    await this.write({ ...r, status: 'local', remote: null, sentSha: null });
  }

  /** Keep the repo's version, discarding this device's changes. */
  async keepRemote(id: string): Promise<void> {
    const r = await this.get(id);
    if (r?.status !== 'conflict' || !r.remote) return;
    await this.write({ ...r, character: r.remote, status: 'synced', remote: null, sentSha: null });
  }

  /** Keep both: the repo's version stays as is, this device's becomes a new character "(copy)". */
  async keepBoth(id: string, copySuffix: string): Promise<Character | undefined> {
    const r = await this.get(id);
    if (r?.status !== 'conflict' || !r.remote) return undefined;
    const copy: Character = {
      ...r.character,
      id: `${id}-${Date.now()}`,
      name: `${r.character.name} (${copySuffix})`,
    };
    await this.write({ ...r, character: r.remote, status: 'synced', remote: null, sentSha: null });
    await this.write({
      character: copy,
      status: 'local',
      baseSha: null,
      sentSha: null,
      remote: null,
    });
    return copy;
  }

  // -- sync -------------------------------------------------------------------------

  /**
   * Download: new and changed repo characters, confirmations, and conflicts. Never deletes.
   * Several files at a time; one that can't be read doesn't stop the others (the first error is
   * thrown at the end).
   */
  async pull(source: DataSource): Promise<SyncResult> {
    await this.load();
    await this.locks.ready();
    const result = emptyResult();
    const files = await source.listJson('characters');
    const unreadable = loadUnreadable();
    const toRead: RepoFile[] = [];
    for (const file of files) {
      const id = idOf(file.path);
      const local = this.find(id);
      if (!needsRead(local, file.sha)) continue;
      if (local?.sentSha === file.sha) {
        await this.confirm(id, file.sha);
        continue;
      }
      // encrypted with a key this device doesn't have: read it again only if that changes
      const seen = unreadable.get(id);
      if (seen?.sha === file.sha && !this.locks.hasKey(seen.lock)) continue;
      toRead.push(file);
    }

    let failed: unknown;
    await inParallel(toRead, READS_AT_ONCE, async (file) => {
      if (failed instanceof RateLimitError) return;
      const id = idOf(file.path);
      try {
        const remoteFile = await source.readJsonWithSha<unknown>(file.path);
        const remote = remoteFile ? await this.decode(remoteFile.content) : null;
        if (remoteFile && remote === 'locked' && isSealedCharacterFile(remoteFile.content))
          unreadable.set(id, { sha: remoteFile.sha, lock: remoteFile.content.lock });
        else unreadable.delete(id);
        if (!remoteFile || !remote || remote === 'locked') return;
        await this.merge(id, remote, remoteFile.sha, result);
      } catch (e) {
        // SyntaxError: a file that isn't JSON; the rest must still arrive
        if (!(e instanceof SyntaxError)) failed ??= e;
      }
    });
    const inRepo = new Set(files.map((f) => idOf(f.path)));
    for (const id of unreadable.keys()) if (!inRepo.has(id)) unreadable.delete(id);
    if (toRead.length) saveUnreadable(unreadable);
    if (failed) throw failed;
    return result;
  }

  /** A repo version just read, against what is here now (it may have changed while reading). */
  private async merge(
    id: string,
    remote: Character,
    sha: string,
    result: SyncResult,
  ): Promise<void> {
    const local = this.find(id);
    if (!needsRead(local, sha)) return;
    if (!local) {
      result.added++;
    } else if (local.status === 'synced') {
      result.updated++;
    } else {
      result.conflicts++;
      await this.write({ ...local, status: 'conflict', remote, baseSha: sha, sentSha: null });
      return;
    }
    await this.write({
      character: remote,
      status: 'synced',
      baseSha: sha,
      sentSha: null,
      remote: null,
    });
  }

  /**
   * Upload: one commit per character with local changes. GitHub's answer to the commit confirms it.
   * Problems leave the character as it was, to retry on the next sync: the rest are still sent and
   * the first error is thrown at the end.
   */
  async push(source: DataSource): Promise<SyncResult> {
    await this.load();
    const result = emptyResult();
    if (!source.canWrite) return result;
    const changed = this.records().filter((r) => r.status !== 'synced' && r.status !== 'conflict');
    if (!changed.length) return result;
    const inRepo = new Map((await source.listJson('characters')).map((f) => [idOf(f.path), f]));
    let failed: unknown;
    for (const { character } of changed) {
      const id = character.id;
      const repoSha = inRepo.get(id)?.sha ?? null;
      try {
        await this.pushOne(source, id, repoSha, result);
      } catch (e) {
        if (!(e instanceof DataSourceError)) throw e;
        failed ??= e;
        if (e instanceof RateLimitError) break;
      }
    }
    if (failed) throw failed;
    return result;
  }

  private async pushOne(
    source: DataSource,
    id: string,
    repoSha: string | null,
    result: SyncResult,
  ): Promise<void> {
    const r = this.find(id);
    if (!r) return;
    const path = pathOf(id);
    if (r.status === 'pending-delete') {
      if (!repoSha) {
        await this.forget(id);
      } else if (repoSha !== r.baseSha) {
        // Changed elsewhere after this device deleted it: keep the other version, don't lose it.
        await this.restoreFromRepo(source, r);
      } else {
        const message = this.locks.isProtected(r.character.folder)
          ? 'Personaje: borrar personaje protegido'
          : `Personaje: borrar "${r.character.name}"`;
        try {
          await source.deleteFile(path, repoSha, message);
          await this.forget(id);
          result.deleted++;
        } catch (e) {
          if (!(e instanceof ConflictError)) throw e;
          await this.restoreFromRepo(source, r);
        }
      }
      return;
    }
    if (r.status !== 'local' && r.status !== 'sent') return;
    if (repoSha && repoSha === r.sentSha) {
      // it did arrive, although this device never got the answer
      await this.confirm(id, repoSha);
      if (this.find(id)?.status !== 'local') return;
    }
    const content = await this.locks.encode(r.character);
    // in a protected folder that isn't open now: it waits until it is
    if (content === null) return;
    const message = this.locks.isProtected(r.character.folder)
      ? `Personaje: guardar personaje protegido desde ${r.character.updatedBy}`
      : `Personaje: guardar "${r.character.name}" desde ${r.character.updatedBy}`;
    // Noted before sending: if the answer gets lost, the repo's version is recognised as this one.
    const sentSha = await gitBlobSha(toJsonText(content));
    const current = this.find(id);
    // changed while it was being encrypted: that change asks for its own sync
    if (!current || current.character !== r.character || current.status === 'pending-delete')
      return;
    const { baseSha } = current;
    await this.write({ ...current, sentSha });
    try {
      const written = await source.writeJson(path, content, baseSha, message);
      result.uploaded++;
      const after = this.find(id);
      if (!after) return;
      // saved again (or deleted) while the commit was on its way: that goes in the next commit
      const edited = after.character !== r.character || after.status === 'pending-delete';
      await this.write({
        ...after,
        status: edited ? after.status : 'synced',
        baseSha: written.sha,
        sentSha: null,
        remote: null,
      });
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e;
      result.conflicts += await this.markConflict(source, id);
    }
  }

  // -- internals ----------------------------------------------------------------------

  private find(id: string): CharacterRecord | undefined {
    return this.records().find((r) => r.character.id === id);
  }

  /** The repo has what this device sent: it's synced, unless it was edited again since then. */
  private async confirm(id: string, sha: string): Promise<void> {
    const sent = this.find(id);
    if (!sent) return;
    const same = sent.status === 'sent' || (await gitBlobSha(toJsonText(sent.character))) === sha;
    const r = this.find(id);
    if (!r || r.status === 'conflict') return;
    const synced = same && r.character === sent.character && r.status !== 'pending-delete';
    const status = synced ? 'synced' : r.status === 'pending-delete' ? r.status : 'local';
    await this.write({ ...r, status, baseSha: sha, sentSha: null });
  }

  private async markConflict(source: DataSource, id: string): Promise<number> {
    const file = await source.readJsonWithSha<unknown>(pathOf(id));
    const remote = file ? await this.decode(file.content) : null;
    // the repo copy can't be opened here (its folder's password): leave it for later
    if (remote === 'locked') return 0;
    const r = this.find(id);
    if (!r || r.status === 'pending-delete') return 0;
    if (!file || !remote) {
      // the repo copy is gone: what's here is the only version, upload it as new
      await this.write({ ...r, status: 'local', baseSha: null, sentSha: null });
      return 0;
    }
    // the same version this one starts from: there's nothing to choose, the next sync sends it
    if (file.sha === r.baseSha) return 0;
    await this.write({ ...r, status: 'conflict', remote, baseSha: file.sha, sentSha: null });
    return 1;
  }

  private async restoreFromRepo(source: DataSource, r: CharacterRecord): Promise<void> {
    const file = await source.readJsonWithSha<unknown>(pathOf(r.character.id));
    const remote = file ? await this.decode(file.content) : null;
    if (remote === 'locked') return;
    if (!file || !remote) {
      await this.forget(r.character.id);
      return;
    }
    await this.write({
      character: remote,
      status: 'synced',
      baseSha: file.sha,
      sentSha: null,
      remote: null,
    });
  }

  private async forget(id: string): Promise<void> {
    await this.db.delete('characters', id);
    this.records.update((rs) => rs.filter((r) => r.character.id !== id));
  }

  /** A character file from the repo: plain JSON, or encrypted for a protected folder. */
  private async decode(content: unknown): Promise<Character | 'locked' | null> {
    return (await this.locks.decode(content)) ?? normalizeCharacter(content);
  }

  /**
   * Marks every character of the folder for upload: after its password is set, changed or
   * removed, so the repo copy is encrypted with the new key (or written in clear again).
   */
  async reupload(folder: string): Promise<number> {
    await this.load();
    let n = 0;
    for (const r of this.records()) {
      if ((r.character.folder ?? '').trim() !== folder.trim()) continue;
      if (r.status === 'conflict' || r.status === 'pending-delete') continue;
      await this.write({ ...r, status: 'local', sentSha: null });
      n++;
    }
    return n;
  }

  private deviceName(): string {
    return this.settings.settings().deviceName || navigator.platform || 'device';
  }

  private async write(record: CharacterRecord): Promise<void> {
    await this.db.put('characters', record.character.id, record);
    this.records.update((rs) => [
      ...rs.filter((r) => r.character.id !== record.character.id),
      record,
    ]);
  }
}

/** The repo version isn't the one known here, and it matters. */
function needsRead(local: CharacterRecord | undefined, sha: string): boolean {
  if (!local) return true;
  return local.baseSha !== sha && local.status !== 'conflict' && local.status !== 'pending-delete';
}

async function inParallel<T>(
  items: readonly T[],
  atOnce: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await work(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker));
}

/** Encrypted characters of folders that aren't open here, by id: their version and their lock. */
type Unreadable = Map<string, { sha: string; lock: string }>;

function loadUnreadable(): Unreadable {
  try {
    return new Map(JSON.parse(localStorage.getItem(UNREADABLE_KEY) ?? '[]'));
  } catch {
    return new Map();
  }
}

function saveUnreadable(u: Unreadable): void {
  try {
    localStorage.setItem(UNREADABLE_KEY, JSON.stringify([...u]));
  } catch {
    // private mode or full: they'll be read again next time
  }
}

function emptyResult(): SyncResult {
  return { added: 0, updated: 0, uploaded: 0, deleted: 0, conflicts: 0 };
}

function pathOf(id: string): string {
  return `characters/${id}.json`;
}

function idOf(path: string): string {
  return path.replace(/^characters\//, '').replace(/\.json$/, '');
}

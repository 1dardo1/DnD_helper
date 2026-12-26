import { DestroyRef, Injectable, inject, signal } from '@angular/core';

import { DataSourceError, RateLimitError } from '../data/data-source';
import { RepositoryService } from '../data/repository.service';
import { EncounterStore } from '../dm/encounter-store.service';
import { HomebrewStore } from '../homebrew/homebrew-store.service';
import { Character, CharacterRecord } from '../models/character';
import { FolderLockService } from '../organize/folder-lock.service';
import { CharacterStore, SyncResult } from './character-store.service';

const EVERY_MS = 5 * 60 * 1000;
/** Quiet period after in-game changes before uploading them (one commit per burst of taps). */
const SOON_MS = 5 * 1000;
/** After a passing problem (GitHub busy, a dropped connection), try again by itself. */
const RETRY_MS = 20 * 1000;

export type SyncState = 'idle' | 'syncing' | 'offline' | 'limited' | 'error';

/**
 * Decides when characters are synchronised with the repo: when the app opens, when the
 * connection comes back, every few minutes while it's open, and right after a save. The DM's
 * encounters (encrypted) are synchronised in the same round, after the characters, when the repo
 * is GitHub, and so are the user's own backgrounds (homebrew/backgrounds/).
 */
@Injectable({ providedIn: 'root' })
export class SyncService {
  private readonly store = inject(CharacterStore);
  private readonly repo = inject(RepositoryService);
  private readonly encounters = inject(EncounterStore);
  private readonly homebrew = inject(HomebrewStore);
  private readonly folderLocks = inject(FolderLockService);

  readonly state = signal<SyncState>('idle');
  readonly lastSync = signal<string | null>(null);
  readonly lastError = signal<string | null>(null);
  readonly lastResult = signal<SyncResult | null>(null);

  private running: Promise<void> | null = null;
  private again = false;
  private started = false;
  private soon: ReturnType<typeof setTimeout> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;

  /** Call once (the app shell does). */
  start(destroyRef: DestroyRef): void {
    if (this.started) return;
    this.started = true;
    const onOnline = () => void this.sync();
    window.addEventListener('online', onOnline);
    const timer = setInterval(() => void this.sync(), EVERY_MS);
    destroyRef.onDestroy(() => {
      window.removeEventListener('online', onOnline);
      clearInterval(timer);
      if (this.soon) clearTimeout(this.soon);
      this.soon = null;
      this.clearRetry();
      this.started = false;
    });
    void this.sync();
  }

  /** Saves on the device, then tries to upload it straight away. */
  async save(character: Character): Promise<CharacterRecord> {
    const record = await this.store.save(character);
    void this.sync();
    return record;
  }

  /**
   * Saves on the device and uploads once no other change has come for a few seconds: for the
   * in-game state, which changes with every tap.
   */
  async saveSoon(character: Character): Promise<CharacterRecord> {
    const record = await this.store.save(character);
    if (this.soon) clearTimeout(this.soon);
    this.soon = setTimeout(() => {
      this.soon = null;
      void this.sync();
    }, SOON_MS);
    return record;
  }

  /** Syncs once no other request has come for a few seconds (e.g. while editing an encounter). */
  syncSoon(): void {
    if (this.soon) clearTimeout(this.soon);
    this.soon = setTimeout(() => {
      this.soon = null;
      void this.sync();
    }, SOON_MS);
  }

  /** Marks for deletion on the device, then tries to remove it from the repo. */
  async remove(id: string): Promise<void> {
    await this.store.remove(id);
    void this.sync();
  }

  /** Pull then push. Calls made while a sync is running queue one more round. */
  sync(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.run().finally(() => {
      this.running = null;
      if (this.again) {
        this.again = false;
        void this.sync();
      }
    });
    return this.running;
  }

  private async run(): Promise<void> {
    this.clearRetry();
    const source = this.repo.source();
    if (!source) return;
    if (!navigator.onLine) {
      this.state.set('offline');
      return;
    }
    this.state.set('syncing');
    try {
      // which folders have a password, before reading their (encrypted) characters
      await this.folderLocks.sync(source);
      // a file that couldn't be downloaded doesn't keep this device's changes from being sent
      let pullError: unknown;
      const pulled = await this.store.pull(source).catch((e: unknown) => {
        if (!(e instanceof DataSourceError) || e instanceof RateLimitError) throw e;
        pullError = e;
        return null;
      });
      const pushed = await this.store.push(source);
      if (!pulled) throw pullError;
      this.lastResult.set({
        added: pulled.added,
        updated: pulled.updated,
        uploaded: pushed.uploaded,
        deleted: pushed.deleted,
        conflicts: pulled.conflicts + pushed.conflicts,
      });
      this.lastSync.set(new Date().toISOString());
      this.lastError.set(null);
      this.state.set('idle');
    } catch (e) {
      this.lastError.set((e as Error).message);
      if (!navigator.onLine) this.state.set('offline');
      else this.state.set(e instanceof RateLimitError ? 'limited' : 'error');
      this.retryLater(e);
      // GitHub asked to wait: the rest would fail too
      if (e instanceof RateLimitError) return;
    }
    // Only to GitHub: the files served in development can't be written. Problems stay in
    // EncounterStore.syncError and don't change the characters' state.
    if (source.kind === 'github' && navigator.onLine) {
      try {
        await this.encounters.sync(source);
      } catch {
        // already in encounters.syncError
      }
      try {
        await this.homebrew.sync(source);
      } catch {
        // custom backgrounds stay on the device and are sent on the next round
      }
    }
  }

  /** At the time GitHub gives, or shortly (not all devices at once). A bad token won't fix itself. */
  private retryLater(e: unknown): void {
    if (!this.started || !(e instanceof DataSourceError)) return;
    let ms = RETRY_MS;
    if (e instanceof RateLimitError) ms = Math.max(0, e.retryAt - Date.now());
    else if (e.status && [401, 403, 404].includes(e.status)) return;
    this.retry = setTimeout(() => void this.sync(), ms + Math.random() * RETRY_MS);
  }

  private clearRetry(): void {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
  }
}

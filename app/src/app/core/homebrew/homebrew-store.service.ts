import { Injectable, computed, inject } from '@angular/core';

import { DataSource } from '../data/data-source';
import { SettingsService } from '../settings/settings.service';
import { LocalDb } from '../storage/local-db';
import { CustomBackground, HOMEBREW_DIR, normalizeCustomBackground } from './custom-background';
import { CustomItem, ITEMS_DIR, normalizeCustomItem } from './custom-item';
import { HomebrewCollection } from './homebrew-collection';
import { HomebrewImportPlan, HomebrewSyncResult } from './homebrew-sync';

/**
 * The user's own content: backgrounds (homebrew/backgrounds/<id>.json) and items
 * (homebrew/items/<id>.json), kept and synced by HomebrewCollection. Not part of the extracted
 * compendium (data/), which the extractor regenerates; CompendiumService merges them into its
 * lists. The backgrounds are also offered straight from here; the items, through `items`.
 */
@Injectable({ providedIn: 'root' })
export class HomebrewStore {
  private readonly db = inject(LocalDb);
  private readonly settings = inject(SettingsService);
  private readonly device = () =>
    this.settings.settings().deviceName || navigator.platform || 'device';

  private readonly bgs = new HomebrewCollection<CustomBackground>(
    {
      field: 'background',
      key: (id) => id,
      dir: HOMEBREW_DIR,
      label: 'Trasfondo',
      deletedElsewhere: 'upload',
      normalize: normalizeCustomBackground,
    },
    this.db,
    this.device,
  );
  readonly items = new HomebrewCollection<CustomItem>(
    {
      field: 'item',
      key: (id) => `item:${id}`,
      dir: ITEMS_DIR,
      label: 'Objeto',
      deletedElsewhere: 'forget',
      normalize: normalizeCustomItem,
    },
    this.db,
    this.device,
  );

  /** Changes with every write of any kind: lists and details reload when it does. */
  readonly revision = computed(() => this.bgs.revision() + this.items.revision());
  readonly backgrounds = this.bgs.list;
  /** Changes not uploaded yet. */
  readonly pending = computed(() => this.bgs.pending() + this.items.pending());

  async load(): Promise<void> {
    await Promise.all([this.bgs.load(), this.items.load()]);
  }

  get(id: string): Promise<CustomBackground | undefined> {
    return this.bgs.get(id);
  }

  save(background: CustomBackground): Promise<CustomBackground> {
    return this.bgs.save(background);
  }

  setApproved(id: string, approved: boolean): Promise<void> {
    return this.bgs.setApproved(id, approved);
  }

  remove(id: string): Promise<void> {
    return this.bgs.remove(id);
  }

  importBackgrounds(incoming: CustomBackground[]): Promise<HomebrewImportPlan<CustomBackground>> {
    return this.bgs.importAll(incoming);
  }

  /** Pull then push, one kind after the other. */
  async sync(source: DataSource): Promise<HomebrewSyncResult> {
    const a = await this.bgs.sync(source);
    const b = await this.items.sync(source);
    return {
      added: a.added + b.added,
      updated: a.updated + b.updated,
      uploaded: a.uploaded + b.uploaded,
      deleted: a.deleted + b.deleted,
    };
  }
}

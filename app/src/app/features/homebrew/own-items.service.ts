import {
  ApplicationRef,
  EnvironmentInjector,
  Injectable,
  createComponent,
  inject,
} from '@angular/core';

import { NavigationStart, Router } from '@angular/router';

import { CharacterStore } from '../../core/characters/character-store.service';
import { SyncService } from '../../core/characters/sync.service';
import { CustomItem } from '../../core/homebrew/custom-item';
import { HomebrewStore } from '../../core/homebrew/homebrew-store.service';
import { HOMEBREW_ITEM_TEXTS } from '../../core/i18n/homebrew-items.es';
import { I18nService } from '../../core/i18n/i18n.service';
import { Item } from '../../core/models/compendium';

/** What the form starts with: an item to edit, one to copy, or just a name. */
export interface ItemEditorStart {
  item?: CustomItem;
  from?: Item;
  name?: string;
}

/**
 * Opens the form of the user's own items from any page (compendium, character, shop), and deletes
 * them. The form is its own chunk: it is loaded the first time it opens.
 */
@Injectable({ providedIn: 'root' })
export class OwnItems {
  private readonly app = inject(ApplicationRef);
  private readonly injector = inject(EnvironmentInjector);
  private readonly store = inject(HomebrewStore);
  private readonly characters = inject(CharacterStore);
  private readonly sync = inject(SyncService);
  private readonly i18n = inject(I18nService);

  private readonly router = inject(Router);

  private opening = false;

  constructor() {
    this.i18n.extend(HOMEBREW_ITEM_TEXTS);
  }

  /** The item saved, or null if the form was closed without saving. */
  async open(start: ItemEditorStart = {}): Promise<CustomItem | null> {
    if (this.opening) return null; // a second tap while the form loads
    this.opening = true;
    try {
      const { ItemEditor } = await import('./item-editor');
      const ref = createComponent(ItemEditor, { environmentInjector: this.injector });
      ref.setInput('item', start.item ?? null);
      ref.setInput('from', start.from ?? null);
      ref.setInput('name', start.name ?? '');
      document.body.appendChild(ref.location.nativeElement);
      let saved: CustomItem | null = null;
      ref.instance.saved.subscribe((i) => (saved = i));
      // closed by its own buttons, or because the page under it is left (the phone's back button)
      const closed = new Promise<void>((done) => {
        ref.instance.closed.subscribe(() => done());
        const leaving = this.router.events.subscribe((e) => {
          if (e instanceof NavigationStart) done();
        });
        ref.onDestroy(() => leaving.unsubscribe());
      });
      this.app.attachView(ref.hostView);
      await closed;
      ref.destroy();
      return saved;
    } finally {
      this.opening = false;
    }
  }

  /** Asks, saying who carries it, and deletes it. False: it stays. */
  async remove(item: CustomItem): Promise<boolean> {
    await this.characters.load();
    const who = this.characters
      .visible()
      .filter((r) => r.character.inventory.some((e) => e.itemId === item.id))
      .map((r) => r.character.name);
    const key = who.length ? 'hbitem.confirmDeleteUsed' : 'hbitem.confirmDelete';
    const list = new Intl.ListFormat(this.i18n.language()).format(who);
    if (!confirm(this.i18n.t(key as never, { name: item.name, who: list }))) return false;
    await this.store.items.remove(item.id);
    void this.sync.sync();
    return true;
  }

  async approve(item: CustomItem, on: boolean): Promise<void> {
    await this.store.items.setApproved(item.id, on);
    void this.sync.sync();
  }
}

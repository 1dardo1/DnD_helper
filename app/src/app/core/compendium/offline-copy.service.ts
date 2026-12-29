import { Injectable, effect, inject } from '@angular/core';

import { I18nService } from '../i18n/i18n.service';
import { ENTRY_TYPES } from '../models/compendium';
import { PRELOAD_DELAY_MS, connectionOf, worthPreloading } from '../navigation/idle-preloading';
import { CompendiumService } from './compendium.service';

/**
 * The whole compendium on the device, so that any page works without a connection even if it was
 * never opened: once the page on screen has its data, the rest of the files are downloaded one by
 * one in idle moments (in English, which the rules use, and in the language shown). It stops as
 * soon as a page needs something and goes on later. Not with the data saver on or a 2G connection.
 */
@Injectable({ providedIn: 'root' })
export class OfflineCopyService {
  private readonly compendium = inject(CompendiumService);
  private readonly i18n = inject(I18nService);

  constructor() {
    effect((onCleanup) => {
      const language = this.i18n.language();
      if (this.compendium.busy() || !this.compendium.inUse().size) return;
      let stopped = false;
      const timer = setTimeout(
        () => void this.copy(language === 'en' ? null : language, () => stopped),
        PRELOAD_DELAY_MS,
      );
      onCleanup(() => {
        stopped = true;
        clearTimeout(timer);
      });
    });
  }

  private async copy(language: string | null, stopped: () => boolean): Promise<void> {
    if (!worthPreloading(connectionOf(navigator))) return;
    try {
      if (await this.compendium.isCopied(language)) return;
      for (const folder of language ? [null, language] : [null]) {
        for (const type of ENTRY_TYPES) {
          await idle();
          if (stopped()) return;
          await this.compendium.keepOnDevice(type, folder);
        }
      }
      await this.compendium.markCopied(language);
    } catch {
      // no connection: it goes on with the next page that loads something
    }
  }
}

/** The browser has nothing better to do (Safari doesn't say: a short wait). */
function idle(): Promise<void> {
  return new Promise((done) => {
    if (typeof requestIdleCallback === 'function')
      requestIdleCallback(() => done(), { timeout: 5000 });
    else setTimeout(done, 200);
  });
}

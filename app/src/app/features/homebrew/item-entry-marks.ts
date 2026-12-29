import { Component, computed, inject, input, output } from '@angular/core';

import { baseSummary } from '../../core/characters/base-label';
import { isCustomId } from '../../core/homebrew/custom-background';
import { TermPipe } from '../../core/i18n/glossary';
import { HOMEBREW_ITEM_TEXTS } from '../../core/i18n/homebrew-items.es';
import { I18nService, TranslatePipe } from '../../core/i18n/i18n.service';
import { InventoryEntry } from '../../core/models/character';
import { Item } from '../../core/models/compendium';

/**
 * Under the name of an item in the character's equipment: that it is one of the user's own, with
 * its numbers; that it isn't on this device; and, when it requires Attunement, whether the
 * character is attuned to it.
 */
@Component({
  selector: 'app-item-entry-marks',
  imports: [TranslatePipe, TermPipe],
  template: `
    @if (item(); as i) {
      @if (i.custom) {
        <small class="own">
          {{ 'homebrew.mark' | t }}
          @if (summary(); as s) {
            · {{ s }}
          }
          @if (i.weapon?.mastery; as m) {
            · {{ 'sheet.mastery' | t }}: {{ m | term: 'mastery' }}
          }
        </small>
      }
      @if (i.magic?.attunement) {
        <button
          type="button"
          class="attune"
          [class.on]="entry().attuned"
          [attr.aria-pressed]="!!entry().attuned"
          (click)="attuned.emit(!entry().attuned)"
          data-testid="attune"
        >
          <span aria-hidden="true">{{ entry().attuned ? '◆' : '◇' }}</span>
          {{ (entry().attuned ? 'hbitem.attuned' : 'hbitem.attune') | t }}
        </button>
      }
    } @else if (missing()) {
      <small class="missing" data-testid="item-missing">{{ 'hbitem.missing' | t }}</small>
    }
  `,
  styles: `
    /* on phones the row is a grid and the name column is gone: take its whole width */
    :host {
      display: block;
      grid-column: 1 / -1;
    }
    :host:empty {
      display: none;
    }
    small {
      display: block;
      font-weight: 400;
      color: var(--ink-soft);
    }
    .missing {
      color: var(--danger);
    }
    .attune {
      min-height: var(--tap);
      margin-top: 0.15rem;
      padding: 0 0.7rem;
      font-size: var(--fs-sm);
      border-radius: 1.4rem;
      touch-action: manipulation;
    }
    .attune.on {
      color: var(--accent);
      border-color: var(--accent);
      font-weight: 700;
    }
  `,
})
export class ItemEntryMarks {
  readonly entry = input.required<InventoryEntry>();
  readonly item = input<Item | undefined>();
  readonly attuned = output<boolean>();

  private readonly i18n = inject(I18nService);

  constructor() {
    this.i18n.extend(HOMEBREW_ITEM_TEXTS);
  }

  protected readonly missing = computed(() => {
    const { itemId } = this.entry();
    return !!itemId && isCustomId(itemId);
  });

  /** "1d10 cortante · +2 · usa Fue": the numbers that are only in the item. */
  protected readonly summary = computed(() => {
    const i = this.item();
    if (!i) return '';
    const bonus = i.effects?.bonus;
    return [bonus ? `+${bonus}` : '', baseSummary(i, this.i18n)].filter(Boolean).join(' · ');
  });
}

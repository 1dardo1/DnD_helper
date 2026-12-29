import { Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { CustomItem, effectLines } from '../../core/homebrew/custom-item';
import { HomebrewStore } from '../../core/homebrew/homebrew-store.service';
import { DataNamePipe } from '../../core/i18n/data-text.service';
import { TranslatePipe } from '../../core/i18n/i18n.service';
import { Item } from '../../core/models/compendium';
import { HomebrewBadge } from './homebrew-badge';
import { OwnItems } from './own-items.service';

/**
 * On the page of an item of the compendium: "Use as a base" on the official ones; on the user's
 * own, whether the DM approved it, what the sheet works out of it, and Edit / Duplicate / Delete.
 */
@Component({
  selector: 'app-custom-item-panel',
  imports: [TranslatePipe, DataNamePipe, RouterLink, HomebrewBadge],
  template: `
    @if (own(); as i) {
      <aside class="panel" [class.approved]="i.dmApproved" role="note">
        <p><app-homebrew-badge [approved]="i.dmApproved" /></p>
        <p>{{ (i.dmApproved ? 'hbitem.approvedNote' : 'hbitem.pendingNote') | t }}</p>
        <label class="tick">
          <input
            type="checkbox"
            [checked]="i.dmApproved"
            (change)="items.approve(i, $any($event.target).checked)"
            data-testid="item-approved"
          />
          {{ 'homebrew.approve.label' | t }}
        </label>
        @if (i.basedOn; as b) {
          <p>
            {{ 'hbitem.basedOn' | t }}
            <a [routerLink]="['/compendium', 'item', b.id]">{{ b.name | dataName }}</a>
          </p>
        }
        <strong>{{ 'hbitem.outcome' | t }}</strong>
        <ul>
          @for (l of does(); track l.key) {
            <li>{{ 'hbitem.does.' + l.key | t: { n: l.n ?? 0 } }}</li>
          }
        </ul>
        <p class="buttons">
          <button type="button" class="btn" (click)="edit(i)" data-testid="item-edit">
            {{ 'homebrew.edit' | t }}
          </button>
          <button type="button" class="btn" (click)="copy(i)" data-testid="item-duplicate">
            {{ 'hbitem.duplicate' | t }}
          </button>
          <button type="button" class="btn" (click)="remove(i)" data-testid="item-delete">
            {{ 'homebrew.delete' | t }}
          </button>
        </p>
      </aside>
    } @else {
      <p class="use">
        <button type="button" class="btn" (click)="copy(item())" data-testid="item-as-base">
          {{ 'hbitem.useAsBase' | t }}
        </button>
        <small>{{ 'hbitem.useAsBaseHint' | t }}</small>
      </p>
    }
  `,
  styles: `
    .panel {
      display: grid;
      gap: var(--space-2);
      margin: var(--space-3) 0;
      padding: var(--space-3) var(--space-4);
      border: 1px solid var(--warn);
      border-radius: var(--radius-sm);
      background: color-mix(in srgb, var(--warn) 9%, var(--card));

      &.approved {
        border-color: var(--ok);
        background: color-mix(in srgb, var(--ok) 8%, var(--card));
      }

      p,
      ul {
        margin: 0;
      }

      ul {
        padding-left: 1.2rem;
      }
    }

    .tick {
      display: inline-flex;
      gap: 0.5rem;
      align-items: center;
      min-height: var(--tap);
      font-family: var(--font-title);
      font-size: var(--fs-md);
    }

    .buttons,
    .use {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2) var(--space-3);
      align-items: center;
    }

    .btn {
      min-height: var(--tap);
    }

    .use small {
      flex: 1 1 14rem;
      color: var(--ink-soft);
    }
  `,
})
export class CustomItemPanel {
  readonly item = input.required<Item>();

  protected readonly items = inject(OwnItems);
  private readonly store = inject(HomebrewStore);
  private readonly router = inject(Router);

  protected readonly own = computed(() =>
    this.item().custom ? (this.item() as CustomItem) : null,
  );
  protected readonly does = computed(() => effectLines(this.item()));

  protected async edit(item: CustomItem): Promise<void> {
    // the latest one: a sync can have brought changes while the page was open
    await this.items.open({ item: (await this.store.items.get(item.id)) ?? item });
  }

  /** A new item from this one; once saved, its page. */
  protected async copy(from: Item): Promise<void> {
    const saved = await this.items.open({ from });
    if (saved) await this.router.navigate(['/compendium', 'item', saved.id]);
  }

  protected async remove(item: CustomItem): Promise<void> {
    if (await this.items.remove(item)) await this.router.navigate(['/compendium', 'item']);
  }
}

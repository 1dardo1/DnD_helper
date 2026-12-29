import { Component, input, output, signal } from '@angular/core';

import { TranslatePipe } from '../../core/i18n/i18n.service';

/**
 * "Unpack" on a pack line of the inventory: first what will come out of it, then confirm or
 * cancel. The panel does the change and offers to undo it.
 */
@Component({
  selector: 'app-unpack-pack',
  imports: [TranslatePipe],
  template: `
    @if (!asking()) {
      <button type="button" class="open" (click)="asking.set(true)">
        {{ 'sheetx.pack.unpack' | t }}
      </button>
    } @else {
      <div class="ask" role="group" [attr.aria-label]="'sheetx.pack.unpack' | t">
        <p>{{ 'sheetx.pack.preview' | t: { n: qty(), items: contents() } }}</p>
        @for (n of notes(); track $index) {
          <p class="issue">{{ 'sheetx.pack.note' | t: { note: n } }}</p>
        }
        <button type="button" (click)="confirm()">{{ 'sheetx.pack.unpack' | t }}</button>
        <button type="button" class="btn-ghost" (click)="asking.set(false)">
          {{ 'gear.cancel' | t }}
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      grid-column: 1 / -1; /* the whole line on phones, where the name column is display: contents */
    }
    button {
      min-height: var(--tap);
      margin-right: var(--space-2);
    }
    p {
      margin: var(--space-1) 0;
      font-size: var(--fs-sm);
    }
  `,
})
export class UnpackPack {
  readonly qty = input.required<number>();
  /** What all the packs of the line hold, as text. */
  readonly contents = input.required<string>();
  /** The player's own texts on the line, which will go with the pack. */
  readonly notes = input<string[]>([]);
  readonly unpack = output<void>();

  protected readonly asking = signal(false);

  protected confirm(): void {
    this.asking.set(false);
    this.unpack.emit();
  }
}

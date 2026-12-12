import { Component, input, output, signal } from '@angular/core';

import { DataNamePipe } from '../../core/i18n/data-text.service';
import { TermPipe } from '../../core/i18n/glossary';
import { TranslatePipe } from '../../core/i18n/i18n.service';
import { Spell } from '../../core/models/compendium';
import { InfoDialog } from '../info-dialog';
import { EntryDetails } from '../picker/entry-details';

/**
 * A spell over the page, opened from its name in a text or a list (SpellLinksService): level and
 * school, casting time, range, components, duration, its text and "at higher levels", and the
 * button to its compendium page. Created on demand and destroyed when closed (`closed`).
 */
@Component({
  selector: 'app-spell-popup',
  imports: [InfoDialog, EntryDetails, DataNamePipe, TermPipe, TranslatePipe],
  template: `
    @let s = spell();
    <app-info-dialog
      [open]="open()"
      (openChange)="$event || close()"
      [title]="s.name | dataName"
      [link]="['/compendium', 'spell', s.id]"
    >
      <p class="kind">
        {{ s.level === 0 ? ('spell.cantrip' | t) : ('spell.levelShort' | t: { level: s.level }) }}
        · {{ s.school | term: 'school' }}
        @if (s.concentration) {
          · {{ 'picker.facet.concentration' | t }}
        }
        @if (s.ritual) {
          · {{ 'spell.ritual' | t }}
        }
      </p>
      <app-entry-details [entry]="s" />
    </app-info-dialog>
  `,
  styles: `
    .kind {
      margin: 0 0 var(--space-2);
      color: var(--ink-soft);
      font-style: italic;
    }
  `,
})
export class SpellPopup {
  readonly spell = input.required<Spell>();
  readonly closed = output<void>();
  protected readonly open = signal(true);

  protected close(): void {
    this.open.set(false);
    this.closed.emit();
  }
}

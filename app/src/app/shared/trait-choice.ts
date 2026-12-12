import { Component, computed, input, output, signal } from '@angular/core';

import { InfoDialog } from './info-dialog';
import { MarkdownPipe } from './markdown.pipe';
import { SpellLinksPipe } from './spell-links/spell-links.pipe';
import { Choice, ChoiceItem } from './wizard/choice';
import { TranslatePipe } from '../core/i18n/i18n.service';

/**
 * One of a trait's named options, as shown to the player (core/rules/trait-choices.ts). `value`
 * is what gets stored (the option's English name); `label`/`text` are what's shown for it.
 */
export interface TraitChoiceItem {
  value: string;
  label: string;
  text: string;
}

/** Longest summary shown on a card; a longer text is cut and its full version goes below. */
export const BRIEF_MAX = 160;

/** Markdown of a rules text as plain text on one line (no **, links or headings). */
export function plainText(md: string | null | undefined): string {
  return (md ?? '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#+\s*/gm, '')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * A short summary of a rules text for a card (`detail`): the whole text when it is short,
 * otherwise cut at a word and marked with "…". `cut` says whether the full text must be shown too.
 */
export function briefText(md: string | null | undefined): { short: string; cut: boolean } {
  const plain = plainText(md);
  if (plain.length <= BRIEF_MAX) return { short: plain, cut: false };
  const head = plain.slice(0, BRIEF_MAX);
  const at = head.lastIndexOf(' ');
  return { short: `${head.slice(0, at > 80 ? at : BRIEF_MAX).trimEnd()}…`, cut: true };
}

/**
 * A trait whose text embeds its own choice (a species lineage, a reprint's internal tribe/
 * creed...): one option per card, shown with a short summary (the full text, if cut, below in a
 * <details>). Generic — any trait with 2+ named options can use it, not only species ones.
 */
@Component({
  selector: 'app-trait-choice',
  imports: [Choice, InfoDialog, MarkdownPipe, SpellLinksPipe, TranslatePipe],
  template: `
    <div class="trait-choice" [attr.data-testid]="'trait-choice-' + key()">
      <app-choice
        [items]="items()"
        [selected]="chosen()"
        [label]="legend()"
        (picked)="onPick($event.id, $event.on)"
      />
      @if (full().length) {
        <button type="button" class="btn-ghost more" (click)="moreOpen.set(true)">
          {{ 'picker.more' | t }}
        </button>
        <app-info-dialog [(open)]="moreOpen" [title]="legend()">
          @for (o of full(); track o.value) {
            <h4>{{ o.label }}</h4>
            <div class="md" [innerHTML]="o.text | markdown | spellLinks"></div>
          }
        </app-info-dialog>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .trait-choice {
      display: grid;
      gap: 0.5rem;
    }
    .full h4 {
      margin: 0.5rem 0 0.2rem;
    }
  `,
})
export class TraitChoice {
  protected readonly moreOpen = signal(false);
  readonly key = input.required<string>();
  readonly legend = input.required<string>();
  readonly options = input.required<TraitChoiceItem[]>();
  readonly selected = input<string | null>(null);
  readonly changed = output<string>();

  protected readonly items = computed<ChoiceItem[]>(() =>
    this.options().map((o) => ({ id: o.value, name: o.label, detail: briefText(o.text).short })),
  );
  protected readonly chosen = computed(() => {
    const s = this.selected();
    return s ? [s] : [];
  });
  /** Options whose text was cut on the card: their full text is shown below. */
  protected readonly full = computed(() => this.options().filter((o) => briefText(o.text).cut));

  protected onPick(id: string, on: boolean): void {
    if (on) this.changed.emit(id);
  }
}

import { Component, Pipe, PipeTransform, computed, inject, input } from '@angular/core';

import { DataNamePipe } from '../../core/i18n/data-text.service';
import { spellHref } from './spell-linker';
import { SpellLinksService } from './spell-links.service';

/**
 * `[innerHTML]="t.description | dataText | markdown | spellLinks"`: the spells named in the text
 * become links that open them in a pop-up. `'text'` for plain text (it is escaped first, and a
 * text that is only names, "Luces danzantes, Luz", is taken as a list of spells);
 * `except` is a spell id not to link (a spell's own text). Impure: the links appear once the spells
 * are loaded and follow the language; each text is worked out once (SpellLinker caches it).
 */
@Pipe({ name: 'spellLinks', pure: false })
export class SpellLinksPipe implements PipeTransform {
  private readonly links = inject(SpellLinksService);
  /** The last answer: the same text on the next check costs nothing. */
  private last?: { args: unknown[]; out: string };

  transform(value: string | null | undefined, mode: 'html' | 'text' = 'html', except?: string) {
    const linker = this.links.linker();
    const args = [value, mode, except, linker];
    if (this.last && this.last.args.every((a, i) => a === args[i])) return this.last.out;
    const html = mode === 'text' ? escapeHtml(value ?? '') : (value ?? '');
    const out = linker?.link(html, except, mode === 'text') ?? html;
    this.last = { args, out };
    return out;
  }
}

/**
 * The name of one spell (English, from the data or the computed sheet) as a link that opens it in
 * the pop-up: `<app-spell-ref name="Faerie Fire" />`, with `[spellId]` when the id is known. Shown
 * as the translated name (`short`, the default: without the English one). Plain text while the
 * spells load and if it isn't one.
 */
@Component({
  selector: 'app-spell-ref',
  imports: [DataNamePipe],
  template: `
    @if (id(); as sid) {
      <a class="spell-link" [attr.href]="href(sid)">{{ name() | dataName: short() }}</a>
    } @else {
      {{ name() | dataName: short() }}
    }
  `,
  styles: `
    :host {
      display: contents;
    }
  `,
})
export class SpellRef {
  private readonly links = inject(SpellLinksService);
  readonly name = input.required<string>();
  readonly spellId = input<string | null>(null);
  readonly short = input(true);

  protected readonly id = computed(() => {
    const linker = this.links.linker();
    if (!linker) return null;
    const id = this.spellId();
    return (id && linker.has(id) ? id : linker.idOf(this.name())) ?? null;
  });
  protected readonly href = spellHref;

  constructor() {
    this.links.ensure();
  }
}

function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

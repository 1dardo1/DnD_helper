import { Component, computed, inject, input, output, signal } from '@angular/core';

import { DataNamePipe, DataTextPipe, DataTextService } from '../core/i18n/data-text.service';
import { TranslatePipe } from '../core/i18n/i18n.service';
import { ClassOption } from '../core/models/compendium';
import { InfoDialog } from './info-dialog';
import { MarkdownPipe } from './markdown.pipe';
import { SpellLinksPipe } from './spell-links/spell-links.pipe';

/** First sentence of a markdown text, without the markup, cut to `max` characters. */
export function optionSummary(markdown: string, max = 110): string {
  const plain = markdown
    .replace(/^#+\s.*$/gm, ' ')
    .replace(/\|/g, ' ')
    .replace(/[*_`>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const first = /^.*?[.!?](?=\s|$)/.exec(plain)?.[0] ?? plain;
  return first.length <= max ? first : first.slice(0, max - 1).trimEnd() + '…';
}

/**
 * A class option (invocation, maneuver, plan...) as a row: a button that picks it (ring/seal mark),
 * name, a one-line summary and
 * a "Ver más" toggle that unfolds the whole description. Shared by the wizard and the level-up.
 */
@Component({
  selector: 'app-option-row',
  imports: [DataNamePipe, DataTextPipe, InfoDialog, MarkdownPipe, SpellLinksPipe, TranslatePipe],
  template: `
    <div class="row" [class.chosen]="checked()" [class.issue]="issue()" [class.open]="open()">
      <button
        type="button"
        class="pick"
        [attr.aria-pressed]="checked()"
        [disabled]="disabled()"
        (click)="toggled.emit(!checked())"
      >
        <span class="check" aria-hidden="true">{{ checked() ? '✓' : '' }}</span>
        <span class="txt">
          <span class="nm">
            {{ option().name | dataName }}
            @for (b of badges(); track b) {
              <em class="badge">{{ b }}</em>
            }
          </span>
          @if (warning()) {
            <small class="warn">⚠ {{ warning() | dataText }}</small>
          } @else if (note()) {
            <small class="note">{{ note() | dataText }}</small>
          }
          @if (summary(); as s) {
            <small class="sum">{{ s }}</small>
          }
        </span>
      </button>
      <button type="button" class="more" aria-haspopup="dialog" (click)="open.set(true)">
        {{ 'optdesc.more' | t }}
      </button>
    </div>
    <app-info-dialog [(open)]="open" [title]="option().name | dataName" [link]="link()">
      <div
        class="md full"
        [innerHTML]="option().description | dataText | markdown | spellLinks"
      ></div>
      <ng-content />
    </app-info-dialog>
  `,
  styles: `
    @use './picker/cards';

    :host {
      display: block;
      flex: 1 1 100%;
      min-width: 0;
    }
    /* a vellum card, as every other option of the app */
    .row {
      @include cards.frame;
      display: grid;
      grid-template-columns: 1fr auto;
      align-items: start;
      gap: 0 var(--space-2);
      margin-bottom: var(--space-2);
      padding: var(--space-1) var(--space-2);
    }
    /* the whole row (but "Ver más") picks: a plain block button */
    .pick {
      display: flex;
      flex: 1;
      gap: var(--space-2);
      align-items: flex-start;
      justify-content: flex-start;
      width: 100%;
      min-height: var(--tap, 44px);
      padding-block: 0.35rem;
      min-width: 0;
      font-family: var(--font-body);
      font-size: inherit;
      text-align: left;
      color: inherit;
      background: transparent;
      border: 0;
      border-radius: var(--radius-sm);
      box-shadow: none;
      cursor: pointer;
    }
    .pick:hover:not(:disabled) {
      background: var(--highlight);
    }
    /* an empty ring; a wax seal with a tick when picked (as the cards of app-picker) */
    .check {
      display: inline-grid;
      place-items: center;
      flex: none;
      width: 1.5rem;
      height: 1.5rem;
      margin-top: 0.1rem;
      font-size: 0.9rem;
      line-height: 1;
      color: #fff4dc;
      border: 2px solid var(--line-strong);
      border-radius: 48% 52% 45% 55% / 55% 45% 52% 48%;
    }
    .pick[aria-pressed='true'] .check {
      border-color: transparent;
      background: radial-gradient(
        circle at 35% 30%,
        color-mix(in srgb, var(--wax) 60%, white) 0,
        var(--wax) 40%,
        color-mix(in srgb, var(--wax) 70%, black) 100%
      );
      box-shadow:
        inset 0 0 0 2px color-mix(in srgb, var(--wax) 80%, black),
        0 1px 2px rgb(0 0 0 / 0.4);
    }
    /* the group is full: this one can't be picked until another is dropped */
    .pick:disabled {
      cursor: not-allowed;
      opacity: 0.5;
    }
    .txt {
      display: grid;
      gap: 0.1rem;
      min-width: 0;
    }
    .nm {
      font-weight: 700;
      font-family: var(--font-note);
    }
    .badge {
      margin-left: 0.4rem;
      padding: 0 0.4rem;
      border: 1px solid var(--line);
      border-radius: 0.6rem;
      font-size: var(--fs-sm);
      font-style: normal;
      font-weight: 400;
      color: var(--ink-soft);
    }
    small {
      font-size: var(--fs-sm);
      color: var(--ink-soft);
      overflow-wrap: anywhere;
    }
    .warn {
      color: var(--danger, #8a2a1d);
    }
    .sum {
      display: -webkit-box;
      -webkit-line-clamp: 2;
      line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .more {
      min-height: var(--tap, 44px);
      padding: 0 var(--space-2);
      background: none;
      border: 0;
      color: var(--accent);
      font: inherit;
      font-size: var(--fs-sm);
      text-decoration: underline;
      cursor: pointer;
      white-space: nowrap;
    }
  `,
})
export class OptionRow {
  readonly option = input.required<ClassOption>();
  readonly checked = input(false);
  readonly disabled = input(false);
  readonly issue = input(false);
  /** Prerequisite not met ("⚠ ..."), in English as in the data. */
  readonly warning = input('');
  /** Part of the prerequisite the data can't check. */
  readonly note = input('');
  readonly badges = input<string[]>([]);
  readonly toggled = output<boolean>();

  protected readonly open = signal(false);
  protected readonly link = computed(() => ['/compendium', 'option', this.option().id]);
  private readonly text = inject(DataTextService);

  protected readonly summary = computed(() =>
    optionSummary(this.text.text(this.option().description)),
  );
}

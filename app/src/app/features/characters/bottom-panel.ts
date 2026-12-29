import { Component, ElementRef, effect, input, model, viewChild } from '@angular/core';

import { TranslatePipe } from '../../core/i18n/i18n.service';

let nextId = 0;

/**
 * A panel of the sheet (hit points, conditions, reserves, rests): a modal dialog that comes up
 * from the bottom on a phone, where the thumb is, and sits in the middle of wider screens. The
 * browser keeps the focus inside and gives it back; Escape, ✕ or a tap outside close it. `open`
 * is two-way and what goes inside is projected: wrap it in an `@if` so it is built when needed.
 */
@Component({
  selector: 'app-bottom-panel',
  imports: [TranslatePipe],
  template: `
    <dialog
      #dlg
      [attr.aria-labelledby]="titleId"
      (click)="outside($event)"
      (close)="open.set(false)"
    >
      <div class="panel">
        <header>
          <h2 [id]="titleId">{{ title() }}</h2>
          <button
            type="button"
            class="x"
            [attr.aria-label]="'sheetx.conc.close' | t"
            (click)="open.set(false)"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </header>
        <div class="body"><ng-content /></div>
      </div>
    </dialog>
  `,
  styles: `
    :host {
      display: contents;
    }

    dialog {
      width: min(30rem, calc(100vw - 1.5rem));
      max-width: none;
      max-height: calc(100dvh - 2rem);
      padding: 0;
      color: var(--ink);
      background: var(--paper);
      border: 1px solid var(--line-strong);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-page);
      overflow: hidden;

      &::backdrop {
        background: rgb(0 0 0 / 0.55);
      }

      &[open] {
        display: flex;
        animation: panel-in 0.18s ease-out;
      }
    }

    @keyframes panel-in {
      from {
        opacity: 0;
        transform: translateY(1.5rem);
      }
    }

    .panel {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
      max-height: inherit;
    }

    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
      padding: 0.15rem 0.35rem 0.15rem var(--space-4);
      border-bottom: 1px solid var(--line);
    }

    h2 {
      margin: 0;
      font-size: var(--fs-lg);
      line-height: 1.15;
    }

    .x {
      flex: none;
      min-width: var(--tap);
      min-height: var(--tap);
      padding: 0;
      background: none;
      border: 0;
      box-shadow: none;
    }

    .body {
      flex: 1;
      min-height: 0;
      padding: var(--space-3) var(--space-4) var(--space-4);
      overflow-y: auto;
      overscroll-behavior: contain;
    }

    @media (max-width: 44.99rem) {
      dialog {
        width: 100vw;
        max-height: calc(100dvh - 3rem);
        margin: auto 0 0;
        border-width: 1px 0 0;
        border-radius: 0.9rem 0.9rem 0 0;
      }

      .body {
        padding-bottom: calc(var(--space-4) + env(safe-area-inset-bottom));
      }
    }

    @media (prefers-reduced-motion: reduce) {
      dialog[open] {
        animation: none;
      }
    }
  `,
})
export class BottomPanel {
  readonly open = model(false);
  readonly title = input.required<string>();

  protected readonly titleId = `sheet-panel-${nextId++}`;
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  constructor() {
    effect(() => {
      const open = this.open();
      const el = this.dlg().nativeElement;
      if (open && !el.open) {
        // jsdom (tests) has no modal dialogs
        if (typeof el.showModal === 'function') el.showModal();
        else el.setAttribute('open', '');
      } else if (!open && el.open) {
        if (typeof el.close === 'function') el.close();
        else el.removeAttribute('open');
      }
    });
  }

  /** A tap on the backdrop (the dialog itself, outside its panel) closes it. */
  protected outside(event: MouseEvent): void {
    if (event.target === this.dlg().nativeElement) this.open.set(false);
  }
}

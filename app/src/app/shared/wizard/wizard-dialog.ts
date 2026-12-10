import { Component, ElementRef, effect, input, model, viewChild } from '@angular/core';

import { TranslatePipe } from '../../core/i18n/i18n.service';
import { useWizardTexts } from './wizard-texts';

let nextId = 0;

/**
 * A pop-up of the step-by-step flows (the character summary, "why this step"): a modal dialog on
 * the parchment, with a title, a ✕, closing with Escape or a tap outside, and the focus managed by
 * the browser (it goes in, stays in and comes back to what opened it). `open` is two-way. What
 * goes inside is projected, so wrap it in an `@if (open)` when it is costly to build.
 */
@Component({
  selector: 'app-wizard-dialog',
  imports: [TranslatePipe],
  template: `
    <dialog
      #dlg
      class="wz-dialog"
      [class.compact]="compact()"
      [attr.aria-labelledby]="titleId"
      aria-modal="true"
      (click)="outside($event)"
      (close)="open.set(false)"
    >
      <div class="panel">
        <header>
          <h2 [id]="titleId">{{ title() }}</h2>
          <button
            type="button"
            class="x"
            autofocus
            [attr.aria-label]="'wizard.close' | t"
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

    .wz-dialog {
      width: min(44rem, calc(100vw - 1rem));
      max-width: none;
      max-height: calc(100dvh - 1.5rem);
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

      &.compact {
        width: min(30rem, calc(100vw - 1.5rem));
      }

      &[open] {
        display: flex;
      }
    }

    .panel {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
      max-height: calc(100dvh - 1.5rem);
    }

    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
      padding: 0.15rem 0.35rem 0.15rem var(--space-4);
      border-bottom: 1px dashed var(--line-strong);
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

    .compact .body p {
      margin: 0 0 var(--space-2);
    }
  `,
})
export class WizardDialog {
  readonly open = model(false);
  readonly title = input.required<string>();
  /** A narrow pop-up (a short explanation) instead of a wide one (the summary). */
  readonly compact = input(false);

  protected readonly titleId = `wz-dialog-${nextId++}`;
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  constructor() {
    useWizardTexts();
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

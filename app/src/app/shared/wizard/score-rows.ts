import { Component, computed, input, output, signal } from '@angular/core';

import { clear, moveSlot, pile, place } from '../../core/creation/score-array';
import { STANDARD_ARRAY } from '../../core/creation/creation-rules';
import { TranslatePipe } from '../../core/i18n/i18n.service';
import { Stepper } from './stepper';
import { useWizardTexts } from './wizard-texts';

/** One ability of the scores screen (all texts already translated). */
export interface ScoreRow {
  ability: string;
  /** "FUE". */
  abbr: string;
  /** "Fuerza". */
  name: string;
  /** Main ability of a class of the character. */
  star: boolean;
  /** A multiclass requirement that is not met. */
  issue: boolean;
  /** What the background and feats add ("+2"), empty: nothing. */
  bonus: string;
  total: number;
  /** "+3". */
  mod: string;
  /** Stepper limits (point buy and manual). */
  min: number;
  max: number;
}

type Src = { from: 'pile'; value: number } | { from: 'slot'; ability: string; value: number };

/**
 * The scores of the creation wizard in one compact grid, a row per ability with its bonus and total
 * (fits a phone without scrolling). Standard array: a small game, the six values on the right are
 * dragged (Pointer Events: finger or mouse) onto the slot of each ability; or tap a value and then a
 * slot (Enter/Space too). Dropping on an occupied slot swaps; dropping on the values takes it off.
 * Point buy and manual: a stepper per row.
 */
@Component({
  selector: 'app-score-rows',
  imports: [Stepper, TranslatePipe],
  template: `
    <div class="grid" [class.array]="method() === 'standard'">
      <ul class="rows">
        @for (r of rows(); track r.ability) {
          <li class="row" [class.star]="r.star">
            <span class="who">
              <b>{{ r.abbr }}</b>
              @if (r.star) {
                <span class="mark" [attr.aria-label]="'wizard.ab.mainMark' | t">★</span>
              }
              @if (r.issue) {
                <span class="mark issue" [attr.aria-label]="'wizard.ab.needMark' | t">!</span>
              }
            </span>
            @if (method() === 'standard') {
              @let v = base()[r.ability];
              <button
                type="button"
                class="slot"
                [class.full]="v > 0"
                [class.over]="drag()?.over === r.ability"
                [class.picked]="isSel('slot', r.ability)"
                [class.lifting]="lifted('slot', r.ability)"
                [attr.data-slot]="r.ability"
                [attr.aria-label]="
                  v > 0
                    ? ('wizard.ab.slotFull' | t: { ab: r.name, n: v })
                    : ('wizard.ab.slotEmpty' | t: { ab: r.name })
                "
                (pointerdown)="
                  down($event, v > 0 ? { from: 'slot', ability: r.ability, value: v } : null)
                "
                (pointermove)="move($event)"
                (pointerup)="up($event)"
                (pointercancel)="cancel()"
                (click)="tapSlot(r.ability)"
              >
                {{ v > 0 ? v : '' }}
              </button>
            } @else {
              <app-stepper
                [value]="base()[r.ability]"
                [min]="r.min"
                [max]="r.max"
                [label]="r.name"
                (valueChange)="step.emit({ ability: r.ability, value: $event })"
              />
            }
            <span class="sum">
              @if (r.bonus) {
                <small>{{ r.bonus }}</small>
              }
              @if (method() === 'standard' && !base()[r.ability]) {
                <strong>—</strong>
              } @else {
                <strong>{{ r.total }}</strong>
                <small>({{ r.mod }})</small>
              }
            </span>
          </li>
        }
      </ul>
      @if (method() === 'standard') {
        <ul
          class="pile"
          data-pile="1"
          [class.over]="drag()?.over === 'pile'"
          [class.armed]="sel()?.from === 'slot'"
          [attr.aria-label]="'wizard.ab.pileLabel' | t"
          (click)="tapPile()"
        >
          @for (n of values; track n) {
            @let placed = !free().includes(n);
            <li>
              <button
                type="button"
                class="card"
                [class.placed]="placed"
                [class.picked]="isSel('pile', n)"
                [class.lifting]="lifted('pile', n)"
                [disabled]="placed"
                [attr.aria-pressed]="isSel('pile', n)"
                [attr.aria-label]="
                  (placed ? 'wizard.ab.cardPlaced' : 'wizard.ab.card') | t: { n: n }
                "
                (pointerdown)="down($event, { from: 'pile', value: n })"
                (pointermove)="move($event)"
                (pointerup)="up($event)"
                (pointercancel)="cancel()"
                (click)="tapCard(n, $event)"
              >
                {{ n }}
              </button>
            </li>
          }
        </ul>
      }
    </div>
    @if (method() === 'standard') {
      <p class="hint">{{ 'wizard.ab.drag' | t }}</p>
    }
    @if (drag(); as d) {
      <span class="ghost" aria-hidden="true" [style.left.px]="d.x" [style.top.px]="d.y">
        {{ d.src.value }}
      </span>
    }
  `,
  styleUrl: './score-rows.scss',
})
export class ScoreRows {
  protected readonly i18n = useWizardTexts();
  readonly rows = input.required<ScoreRow[]>();
  /** Base score of each ability (0: empty, in the standard array). */
  readonly base = input.required<Record<string, number>>();
  readonly method = input<string>('standard');
  /** The new base after a placement (standard array). */
  readonly baseChange = output<Record<string, number>>();
  /** A stepper moved (point buy, manual). */
  readonly step = output<{ ability: string; value: number }>();

  protected readonly values = STANDARD_ARRAY;
  protected readonly free = computed(() => pile(this.base()));
  /** The value picked up by a tap (waiting for a slot). */
  protected readonly sel = signal<Src | null>(null);
  protected readonly drag = signal<{
    src: Src;
    x: number;
    y: number;
    over: string | null;
  } | null>(null);

  private press: { src: Src; id: number; x: number; y: number; moved: boolean } | null = null;
  private skipClick = false;

  protected isSel(from: 'pile' | 'slot', key: string | number): boolean {
    const s = this.sel();
    if (!s || s.from !== from) return false;
    return s.from === 'pile' ? s.value === key : s.ability === key;
  }

  protected lifted(from: 'pile' | 'slot', key: string | number): boolean {
    const s = this.drag()?.src;
    if (!s || s.from !== from) return false;
    return s.from === 'pile' ? s.value === key : s.ability === key;
  }

  // -- taps: pick up, then place -------------------------------------------------------
  protected tapCard(n: number, e: Event): void {
    if (this.consumeSkip()) return;
    const s = this.sel();
    if (s?.from === 'slot') return; // the click reaches the pile: takes the value off
    e.stopPropagation();
    this.sel.set(s?.from === 'pile' && s.value === n ? null : { from: 'pile', value: n });
  }

  protected tapSlot(ability: string): void {
    if (this.consumeSkip()) return;
    const s = this.sel();
    if (s) {
      this.drop(s, ability);
      this.sel.set(null);
      return;
    }
    const v = this.base()[ability];
    if (v > 0) this.sel.set({ from: 'slot', ability, value: v });
  }

  protected tapPile(): void {
    if (this.consumeSkip()) return;
    const s = this.sel();
    if (s?.from === 'slot') this.drop(s, 'pile');
    this.sel.set(null);
  }

  private consumeSkip(): boolean {
    const was = this.skipClick;
    this.skipClick = false;
    return was;
  }

  // -- drag (Pointer Events) --------------------------------------------------------------
  protected down(e: PointerEvent, src: Src | null): void {
    if (!src || e.button > 0) return;
    this.press = { src, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }

  protected move(e: PointerEvent): void {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6) return;
    p.moved = true;
    this.sel.set(null);
    this.drag.set({ src: p.src, x: e.clientX, y: e.clientY, over: this.under(e) });
  }

  protected up(e: PointerEvent): void {
    const p = this.press;
    this.press = null;
    if (!p || !p.moved) return;
    this.skipClick = true;
    setTimeout(() => (this.skipClick = false));
    const over = this.under(e);
    this.drag.set(null);
    if (over) this.drop(p.src, over);
  }

  protected cancel(): void {
    this.press = null;
    this.drag.set(null);
  }

  /** The slot ability or "pile" under the pointer (null: nothing to drop on). */
  private under(e: PointerEvent): string | null {
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-slot],[data-pile]');
    if (!el) return null;
    return el.getAttribute('data-pile') ? 'pile' : el.getAttribute('data-slot');
  }

  private drop(src: Src, target: string): void {
    const base = this.base();
    let next = base;
    if (target === 'pile') next = src.from === 'slot' ? clear(base, src.ability) : base;
    else if (src.from === 'pile') next = place(base, target, src.value);
    else next = moveSlot(base, src.ability, target);
    if (next !== base) this.baseChange.emit(next);
  }
}

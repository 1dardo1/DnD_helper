import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';

import { promptAfterLongRest } from '../../core/artificer/replicated-state';
import { setTempSlotSpent } from '../../core/artificer/tinker';
import { DataNamePipe } from '../../core/i18n/data-text.service';
import { TermPipe } from '../../core/i18n/glossary';
import { TranslatePipe } from '../../core/i18n/i18n.service';
import {
  PlayResource,
  PlayState,
  applyDamage,
  currentHp,
  heal,
  longRest,
  playResources,
  setDeathSaves,
  setHeroicInspiration,
  setHitDiceSpent,
  setHp,
  setPactSpent,
  setResourceUsed,
  setSpentSlots,
  setTempHp,
  restPerks,
  shortRest,
  spendHitDie,
  tapPip,
} from '../../core/play/play-state';
import {
  CONDITIONS,
  Condition,
  MAX_EXHAUSTION,
  exhaustionEffects,
  setExhaustion,
  toggleCondition,
} from '../../core/play/conditions';
import { endOnRest, settleConcentration } from '../../core/play/concentration';
import { promptRestChoices } from '../../core/play/rest-choices';
import { swapsAfterLongRest } from '../../core/play/spell-swap';
import { Sheet } from '../../core/rules/sheet';
import { ConcentrationNotices } from './concentration-notice';

/** Up to this many uses are shown as pips; more (Focus Points, Sorcery Points) as a counter. */
const MAX_PIPS = 10;

/** The pieces of the panel; each one is shown where it is needed (bar, panels, tabs). */
export type PlayPart =
  /** Amount + damage + heal in one line (the bar of wide screens). */
  | 'quick'
  /** The hit points keypad: damage, healing, temporary and set. */
  | 'hp'
  | 'death'
  /** Conditions, Exhaustion and Heroic Inspiration. */
  | 'conditions'
  | 'slots'
  | 'resources'
  | 'hitdice'
  /** Short Rest (spending Hit Dice) and Long Rest. */
  | 'rest';

/**
 * What changes during play: hit points, slots, resources, Hit Dice, death saves, conditions and
 * rests, a piece at a time. It only computes the new state; the sheet saves it.
 */
@Component({
  selector: 'app-play-panel',
  imports: [TranslatePipe, TermPipe, DataNamePipe],
  templateUrl: './play-panel.html',
  styleUrl: './play-panel.scss',
})
export class PlayPanel {
  readonly sheet = input.required<Sheet>();
  readonly state = input.required<PlayState>();
  readonly part = input.required<PlayPart>();
  readonly changed = output<PlayState>();
  /** A rest is about to be saved (what the "undo" line will say). */
  readonly rested = output<'short' | 'long'>();
  /** The task of the piece is finished: its panel can close. */
  readonly done = output<void>();
  private readonly concentration = inject(ConcentrationNotices);

  protected readonly maxPips = MAX_PIPS;
  protected readonly tapPip = tapPip;
  protected readonly conditions = CONDITIONS;
  protected readonly maxExhaustion = MAX_EXHAUSTION;
  protected readonly deathKinds = ['successes', 'failures'] as const;
  /** What's typed in the hit points box. */
  protected readonly amount = signal<number | null>(null);
  /** The same, usable: a number from 0 up, or null. */
  protected readonly typed = computed(() => {
    const n = this.amount();
    return n !== null && Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
  });
  private readonly amountBox = viewChild<ElementRef<HTMLInputElement>>('amountBox');
  /** On touch screens the panel has its own keys: the phone's keyboard stays down. */
  protected readonly touch = !!globalThis.matchMedia?.('(pointer: coarse)').matches;
  protected readonly digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];

  protected readonly maxHp = computed(() => this.sheet().hitPoints.max);
  protected readonly hp = computed(() => currentHp(this.state(), this.maxHp()));
  protected readonly resources = computed(() => playResources(this.sheet()));
  protected readonly exhaustion = computed(() => exhaustionEffects(this.state().exhaustion));
  protected readonly activeConditions = computed(() =>
    CONDITIONS.filter((c) => this.state().conditions.includes(c)),
  );
  protected readonly slots = computed(() =>
    this.sheet()
      .spellcasting.slots.map((max, i) => ({
        level: i + 1,
        max,
        spent: Math.min(this.state().spentSlots[i] ?? 0, max),
      }))
      .filter((s) => s.max > 0),
  );
  protected readonly tempSlots = computed(() => this.state().tempSlots ?? []);
  protected readonly conModifier = computed(() => this.sheet().abilities.CON.modifier);
  protected readonly hitDice = computed(() =>
    this.sheet().hitPoints.hitDice.map((d) => ({
      ...d,
      spent: Math.min(this.state().hitDiceSpent[`d${d.die}`] ?? 0, d.count),
    })),
  );

  protected range(n: number): number[] {
    return Array.from({ length: n }, (_, i) => i);
  }

  protected usedOf(r: PlayResource): number {
    return Math.min(this.state().resources[r.key] ?? 0, r.max);
  }

  protected className(id: string): string | null {
    if (id === 'feat') return null;
    const classes = this.sheet().classes;
    return classes.length > 1 ? (classes.find((c) => c.id === id)?.name ?? id) : null;
  }

  // -- hit points --

  /** A key of the pad: one more digit (three at most). */
  protected key(digit: number): void {
    const n = this.typed() ?? 0;
    if (n < 100) this.amount.set(n * 10 + digit);
  }

  protected erase(): void {
    const n = this.typed() ?? 0;
    this.amount.set(n >= 10 ? Math.floor(n / 10) : null);
  }

  /** The hit points it would leave, said on the button before pressing it. */
  protected after(what: 'damage' | 'heal'): number {
    const n = this.typed() ?? 0;
    const next =
      what === 'damage'
        ? applyDamage(this.state(), n, this.maxHp())
        : heal(this.state(), n, this.maxHp());
    return currentHp(next, this.maxHp());
  }

  protected damage(): void {
    const concentrating = this.state().concentration?.spellId;
    this.applyAmount((s, n) => {
      const next = applyDamage(s, n, this.maxHp());
      // still concentrating after the hit (0 HP or a condition already ended it): the save is due
      if (concentrating && !settleConcentration(next, this.maxHp()).lost) {
        this.concentration.show({ kind: 'check', spellId: concentrating, damage: n });
      }
      return next;
    });
  }

  protected heal(): void {
    this.applyAmount((s, n) => heal(s, n, this.maxHp()));
  }

  protected setHp(): void {
    this.applyAmount((s, n) => setHp(s, n, this.maxHp()), true);
  }

  protected setTemp(): void {
    this.applyAmount((s, n) => setTempHp(s, n), true);
  }

  private applyAmount(change: (s: PlayState, n: number) => PlayState, zeroOk = false): void {
    const n = this.typed();
    if (n === null || (n === 0 && !zeroOk)) {
      // nothing typed yet: the button takes you to the box instead of doing nothing
      this.amountBox()?.nativeElement.focus();
      return;
    }
    this.amount.set(null);
    this.emit(change(this.state(), n));
    this.done.emit();
  }

  // -- spending --

  protected tapSlot(level: number, max: number, spent: number, index: number): void {
    this.emit(setSpentSlots(this.state(), level, tapPip(spent, index), max));
  }

  protected setTempSpent(index: number, spent: boolean): void {
    this.emit(setTempSlotSpent(this.state(), index, spent));
  }

  protected tapPact(max: number, index: number): void {
    this.emit(setPactSpent(this.state(), tapPip(this.state().pactSlotsSpent, index), max));
  }

  protected toNumber(e: Event): number {
    return Number((e.target as HTMLInputElement).value) || 0;
  }

  protected setUsed(r: PlayResource, used: number): void {
    this.emit(setResourceUsed(this.state(), r.key, used, r.max));
  }

  protected setHitDiceSpent(d: { die: number; count: number }, spent: number): void {
    this.emit(setHitDiceSpent(this.state(), `d${d.die}`, spent, d.count));
  }

  protected tapDeathSave(kind: 'successes' | 'failures', index: number): void {
    const saves = { ...this.state().deathSaves };
    saves[kind] = tapPip(saves[kind], index);
    this.emit(setDeathSaves(this.state(), saves.successes, saves.failures));
  }

  protected toggleInspiration(on: boolean): void {
    this.emit(setHeroicInspiration(this.state(), on));
  }

  protected toggleCondition(id: Condition): void {
    this.emit(toggleCondition(this.state(), id));
  }

  protected setExhaustion(level: number): void {
    this.emit(setExhaustion(this.state(), level));
  }

  // -- rests --

  /** Spends a Hit Die with the number rolled at the table: heals it plus the CON modifier. */
  protected rollHitDie(d: { die: number; count: number }, box: HTMLInputElement): void {
    const roll = Math.min(d.die, Math.floor(box.valueAsNumber));
    if (!(roll >= 1)) {
      box.focus();
      return;
    }
    box.value = '';
    this.emit(spendHitDie(this.state(), d, roll, this.conModifier(), this.maxHp()));
  }

  protected shortRest(): void {
    this.rested.emit('short');
    this.emit(
      this.endConcentration(
        promptRestChoices(
          shortRest(this.state(), this.resources(), restPerks(this.sheet())),
          this.sheet(),
          'short',
        ),
      ),
    );
    this.done.emit();
  }

  protected longRest(): void {
    const artificer = this.sheet().classes.find((k) => k.id === 'artificer')?.level ?? 0;
    this.rested.emit('long');
    this.emit(
      this.endConcentration(
        promptAfterLongRest(
          promptRestChoices(
            {
              ...longRest(this.state(), restPerks(this.sheet())),
              spellSwap: swapsAfterLongRest(this.sheet()),
            },
            this.sheet(),
            'long',
          ),
          artificer,
        ),
      ),
    );
    this.done.emit();
  }

  /** A rest ends the concentration (and says so). */
  private endConcentration(next: PlayState): PlayState {
    const out = endOnRest(next);
    if (out.lost) this.concentration.show({ kind: 'lost', ...out.lost });
    return out.state;
  }

  /** Every change goes through here: at 0 HP or with an incapacitating condition, concentration ends. */
  private emit(next: PlayState): void {
    const settled = settleConcentration(next, this.maxHp());
    if (settled.lost) this.concentration.show({ kind: 'lost', ...settled.lost });
    if (settled.state !== this.state()) this.changed.emit(settled.state);
  }

  protected signed(n: number): string {
    return n >= 0 ? `+${n}` : `${n}`;
  }

  /** Reads a number input; empty → null. */
  protected num(event: Event): number | null {
    const value = (event.target as HTMLInputElement).valueAsNumber;
    return Number.isFinite(value) ? value : null;
  }
}

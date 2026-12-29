import { Component, computed, inject, input, output, signal } from '@angular/core';

import { DataNamePipe } from '../../core/i18n/data-text.service';
import { I18nService, TranslatePipe } from '../../core/i18n/i18n.service';
import { STATES_TEXTS } from '../../core/i18n/states.es';
import { CONDITIONS, effectiveSpeeds, exhaustionEffects } from '../../core/play/conditions';
import { PlayState, currentHp } from '../../core/play/play-state';
import { activeOnes } from '../../core/rules/active-states';
import { Sheet } from '../../core/rules/sheet';
import { FormView } from '../../core/rules/wild-shape';
import { BottomPanel } from './bottom-panel';
import { PlayPanel } from './play-panel';

/**
 * The line that stays on top of every tab: the hit points (a vial that empties; tapping it opens
 * the keypad), AC, Initiative and Speed as they are right now (Wild Shape form, Exhaustion,
 * conditions), and the buttons of the conditions and rests panels. Under it, only when there is
 * something to say, the death saves and the conditions the character has.
 */
@Component({
  selector: 'app-vitals-bar',
  imports: [TranslatePipe, DataNamePipe, PlayPanel, BottomPanel],
  templateUrl: './vitals-bar.html',
  styleUrl: './vitals-bar.scss',
})
export class VitalsBar {
  readonly sheet = input.required<Sheet>();
  readonly state = input.required<PlayState>();
  /** The Wild Shape form the Druid is in: its AC, Initiative and Speed apply. */
  readonly form = input<FormView | null>(null);
  readonly changed = output<PlayState>();
  readonly rested = output<'short' | 'long'>();
  /** Tapping an active mode: to the place where it is switched off. */
  readonly openModes = output<void>();

  constructor() {
    inject(I18nService).extend(STATES_TEXTS);
  }

  protected readonly hpOpen = signal(false);
  protected readonly conditionsOpen = signal(false);
  protected readonly restOpen = signal(false);

  protected readonly maxHp = computed(() => this.sheet().hitPoints.max);
  protected readonly hp = computed(() => currentHp(this.state(), this.maxHp()));
  /** How full the vial is, 0 to 1. */
  protected readonly level = computed(() => (this.maxHp() ? this.hp() / this.maxHp() : 0));
  protected readonly ac = computed(() => this.form()?.ac ?? this.sheet().armorClass.value);
  protected readonly initiative = computed(
    () => this.form()?.initiative ?? this.sheet().initiative,
  );
  /** The walking Speed (or the only one there is), with what the conditions take off. */
  protected readonly speed = computed(() => {
    const all = effectiveSpeeds(this.form()?.speed ?? this.sheet().speed, this.state());
    return all.find((s) => s.kind === 'walk') ?? all[0] ?? null;
  });
  protected readonly conditions = computed(() =>
    CONDITIONS.filter((c) => this.state().conditions.includes(c)),
  );
  /** The modes that are on and apply, with what was chosen in them. */
  protected readonly modes = computed(() =>
    activeOnes(this.sheet().combat.states).map((s) => ({
      id: s.id,
      source: s.source,
      options: (s.options ?? [])
        .filter((o) => !o.damage)
        .flatMap((o) => o.chosen)
        .map((id) => `state.opt.${id}`),
    })),
  );
  protected readonly exhaustion = computed(() => exhaustionEffects(this.state().exhaustion));
  protected readonly tags = computed(
    () =>
      this.conditions().length +
      (this.state().exhaustion ? 1 : 0) +
      +this.state().heroicInspiration,
  );

  protected signed(n: number): string {
    return n >= 0 ? `+${n}` : `${n}`;
  }
}

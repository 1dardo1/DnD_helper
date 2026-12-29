import { Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { blocksOf, translatedSentence } from '../../core/combat/action-text';
import { CombatRow, Cost, LinePart } from '../../core/combat/combat-actions';
import { CastOption, castOptions, leftOf } from '../../core/combat/spend';
import { DataNamePipe, DataTextService } from '../../core/i18n/data-text.service';
import { term } from '../../core/i18n/glossary';
import { noteParams } from '../../core/i18n/note-params';
import { I18nService, TranslatePipe } from '../../core/i18n/i18n.service';
import { PlayState } from '../../core/play/play-state';
import { Sheet } from '../../core/rules/sheet';
import { MarkdownPipe } from '../../shared/markdown.pipe';
import { SpellLinksPipe } from '../../shared/spell-links/spell-links.pipe';

/**
 * One thing the character can do in a fight: its name and what it needs, the numbers in big
 * figures and, when it spends something, the button that spends it. Tapping the name opens the
 * text, the favorite star and the rest. It only says what was pressed; the combat tab does it.
 */
@Component({
  selector: 'app-combat-row',
  imports: [RouterLink, TranslatePipe, DataNamePipe, MarkdownPipe, SpellLinksPipe],
  templateUrl: './combat-row.html',
  styleUrl: './combat-row.scss',
  host: {
    '[attr.data-id]': 'row().id',
    '[attr.data-kind]': 'row().kind',
    '[class.dim]': 'dim()',
    '[class.chip]': 'chip()',
    '[class.opened]': 'opened()',
  },
})
export class CombatRowItem {
  readonly row = input.required<CombatRow>();
  readonly sheet = input.required<Sheet>();
  readonly state = input.required<PlayState>();
  readonly characterId = input.required<string>();
  /** The spell needs concentration. */
  readonly concentration = input(false);
  readonly favorite = input(false);
  /** It only works with a state that is off. */
  readonly dim = input(false);
  /** A state forbids it, or it needs one that is off: its buttons don't work. */
  readonly blocked = input(false);
  /** The state it switches on is on already: nothing to press. */
  readonly active = input(false);
  /** Says which kind of action it is (the favorites mix them). */
  readonly showKind = input(false);
  /** Only its name until it is opened (the actions everybody has). */
  readonly chip = input(false);

  /** Spend: with the slot picked, or one use of the counter (undefined). */
  readonly spend = output<CastOption | undefined>();
  readonly refund = output<void>();
  readonly concentrate = output<void>();
  readonly release = output<void>();
  readonly star = output<void>();

  private readonly dataText = inject(DataTextService);
  private readonly i18n = inject(I18nService);

  protected readonly opened = signal(false);
  protected readonly picking = signal(false);

  protected readonly concentrating = computed(() => {
    const link = this.row().link;
    return !!link && this.state().concentration?.spellId === link.id;
  });

  /** Uses left of the counter it spends (null: it spends none). */
  protected readonly uses = computed(() => {
    const cost = this.row().cost;
    return cost?.k === 'resource'
      ? { left: leftOf(this.sheet(), this.state(), cost), max: cost.max }
      : null;
  });
  protected readonly casts = computed<CastOption[]>(() => {
    const r = this.row();
    const cost: Cost | null | undefined = r.cost?.k === 'slot' ? r.cost : r.also;
    return cost?.k === 'slot' ? castOptions(this.sheet(), this.state(), cost.level, cost.pact) : [];
  });

  protected toggle(): void {
    this.opened.update((o) => !o);
  }

  protected cast(option: CastOption): void {
    this.picking.set(false);
    this.spend.emit(option);
  }

  // -- texts ----------------------------------------------------------------------------------

  protected readonly name = computed(() => {
    const r = this.row();
    return r.nameKey ? this.i18n.t(r.nameKey as never) : this.dataText.shortName(r.name);
  });

  /** The label of the part of a feature, in the language of the data. */
  protected readonly part = computed(() => {
    const r = this.row();
    if (!r.part) return null;
    const block = r.more?.block;
    if (r.more && block !== null && block !== undefined) {
      const es = this.dataText.text(r.more.text);
      const tr = blocksOf(es);
      if (es !== r.more.text && tr.length === blocksOf(r.more.text).length && tr[block]?.label)
        return tr[block].label;
    }
    return r.part;
  });

  /** At most two big figures: what is rolled (or its DC) and the first damage or healing. */
  protected readonly figures = computed(() => {
    const line = this.row().line;
    const roll = line.find((p) => p.k === 'hit') ?? line.find((p) => p.k === 'dc');
    const effect = line.find((p) => p.k === 'damage' || p.k === 'heal');
    return {
      parts: [roll, effect].filter((p) => !!p),
      roll: roll?.k === 'hit' ? signed(roll.n) : roll?.k === 'dc' ? this.dc(roll) : '',
      effect: effect?.k === 'damage' || effect?.k === 'heal' ? effect.dice : '',
      heals: effect?.k === 'heal',
    };
  });

  /** The rest of the line, in words. */
  protected readonly words = computed(() => {
    const shown = new Set<LinePart>(this.figures().parts as LinePart[]);
    return this.row()
      .line.map((p) => (shown.has(p) ? this.typeOf(p) : this.piece(p)))
      .filter((x) => !!x)
      .join(' · ');
  });

  private typeOf(p: LinePart): string {
    if (p.k !== 'damage' || !p.type) return '';
    return term(this.i18n.language(), 'damage', p.type);
  }

  private dc(p: { n: number; ability: string | null }): string {
    const t = (key: string, params?: Record<string, string | number>) =>
      this.i18n.t(key as never, params);
    return t('combat.line.dc', { n: p.n }) + (p.ability ? ` ${t('abbr.' + p.ability)}` : '');
  }

  private piece(p: LinePart): string {
    const t = (key: string, params?: Record<string, string | number>) =>
      this.i18n.t(key as never, params);
    const lang = this.i18n.language();
    switch (p.k) {
      case 'hit':
        return t('combat.line.hit', { n: signed(p.n) });
      case 'damage':
        return `+${p.dice} ${p.type ? term(lang, 'damage', p.type) : ''}`.trim();
      case 'versatile':
        return t('sheet.twoHanded', { damage: p.dice });
      case 'weapon':
        return t('combat.line.with', { weapon: this.dataText.shortName(p.name) });
      case 'heal':
        return t('combat.line.heal', { dice: p.dice });
      case 'dc':
        return this.dc(p);
      case 'range':
        return /^\d+\/\d+$/.test(p.text)
          ? t('sheet.rangeFeet', { range: p.text })
          : this.dataText.text(p.text);
      case 'reach':
        return t('sheet.feet', { n: p.feet });
      case 'mastery':
        return term(lang, 'mastery', p.name);
      case 'concentration':
        return t('combat.line.concentration');
      case 'ritual':
        return t('combat.line.ritual');
      case 'ui':
        return t(p.key, noteParams(p.params, lang, this.dataText));
      case 'sentence':
        return translatedSentence(p, this.dataText.text(p.of), this.row().timing);
    }
  }

  /** The whole text (or its part) in the language of the data. */
  protected more(): string {
    const m = this.row().more;
    if (!m) return '';
    const es = this.dataText.text(m.text);
    if (m.block === null) return es;
    const tr = blocksOf(es);
    const en = blocksOf(m.text);
    const b = (tr.length === en.length ? tr : en)[m.block];
    if (!b) return es;
    return b.label ? `**${b.label}.** ${b.text}` : b.text;
  }

  protected costName(cost: Cost): string {
    if (cost.k !== 'resource') return '';
    return cost.labelKey
      ? this.i18n.t(cost.labelKey as never)
      : term(this.i18n.language(), 'column', cost.name);
  }
}

function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

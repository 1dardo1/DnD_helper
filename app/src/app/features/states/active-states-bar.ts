import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { damageList } from '../../core/i18n/damage-list';
import { DataNamePipe, DataTextPipe, DataTextService } from '../../core/i18n/data-text.service';
import { term } from '../../core/i18n/glossary';
import { I18nService, TranslatePipe } from '../../core/i18n/i18n.service';
import { STATES_TEXTS } from '../../core/i18n/states.es';
import { Character } from '../../core/models/character';
import { Monster } from '../../core/models/compendium';
import { assumeForm, chooseInState, switchState, usesLeftFor } from '../../core/play/active-play';
import { PlayState, playResources } from '../../core/play/play-state';
import {
  SheetActiveState,
  SheetStateOptions,
  StateChange,
  stateOn,
} from '../../core/rules/active-states';
import { stateDef } from '../../core/rules/state-defs';
import { Sheet } from '../../core/rules/sheet';
import { WildShapeRules } from '../../core/rules/wild-shape';
import { MarkdownPipe } from '../../shared/markdown.pipe';
import { crText } from '../../shared/picker/entry-facets';

/** The states told in words of their own (state.fx.<id>); the rest, from what they change. */
const WORDED = new Set([
  'rage',
  'hex',
  'huntersMark',
  'innateSorcery',
  'bladesong',
  'wrathOfTheSea',
  'formOfDread',
  'starryForm',
  'wildShape',
]);

/** A melee weapon held, to pick the one a state imbues. */
export interface HeldWeapon {
  id: string;
  name: string;
}

/**
 * The states the character can switch on (core/rules/active-states.ts): Rage, Wild Shape, Sacred
 * Weapon... A switch each, what it changes, what has to be chosen in it and, on demand, its text
 * and how long it lasts; switching on spends the use its text asks for. It only computes the new
 * play state; the host saves it.
 */
@Component({
  selector: 'app-active-states-bar',
  imports: [RouterLink, TranslatePipe, DataNamePipe, DataTextPipe, MarkdownPipe],
  templateUrl: './active-states-bar.html',
  styleUrl: './active-states-bar.scss',
})
export class ActiveStatesBar {
  readonly character = input.required<Character>();
  readonly sheet = input.required<Sheet>();
  /** Only the states of this class, or of the 'species' (absent: all). */
  readonly owner = input<string | null>(null);
  /** The melee weapons held (for the states that imbue one). */
  readonly weapons = input<readonly HeldWeapon[]>([]);
  /** The known Wild Shape forms the Druid may take now. */
  readonly forms = input<readonly Monster[]>([]);
  /** The form the Druid is in, if known. */
  readonly current = input<Monster | null>(null);
  readonly rules = input<WildShapeRules | null>(null);
  readonly changed = output<PlayState>();

  private readonly i18n = inject(I18nService);
  private readonly data = inject(DataTextService);

  constructor() {
    this.i18n.extend(STATES_TEXTS);
    // the form picked in the list follows the known forms
    effect(() => {
      const forms = this.forms();
      if (!forms.some((f) => f.id === this.picked())) this.picked.set(forms[0]?.id ?? '');
    });
  }

  /** Wild Shape follows the character itself (the host's sheet may be from before the change). */
  protected readonly states = computed(() => {
    const all = this.sheet().combat.states ?? [];
    const owner = this.owner();
    return (
      all
        .filter((s) => !owner || s.owner === owner)
        .map((s) => (s.id === 'wildShape' ? { ...s, on: !!this.character().state.wildShape } : s))
        // no line until they're on for those that go on by casting (Hex, Hunter's Mark) or by
        // concentrating, and until the state they need is on (Rage of the Gods: while raging)
        .filter(
          (s) =>
            s.on || (!stateDef(s.id)?.spell && !s.auto && (!s.during || stateOn(all, s.during))),
        )
    );
  });
  /** A switch each, in a line, on or off (Wild Shape needs a form: a card). */
  protected readonly switches = computed(() =>
    this.states().filter((s) => !s.auto && s.id !== 'wildShape'),
  );
  /** Under them, what the ones that are on do and what has to be chosen in them. */
  protected readonly lines = computed(() =>
    this.states().filter((s) => (s.on || s.auto) && s.id !== 'wildShape'),
  );
  protected readonly wild = computed(() => this.states().find((s) => s.id === 'wildShape'));
  private readonly resources = computed(() => playResources(this.sheet()));
  private readonly state = computed(() => this.character().state);
  protected readonly picked = signal('');
  /** The state whose explanation is open. */
  protected readonly shown = signal<string | null>(null);

  protected left(s: SheetActiveState): number {
    return usesLeftFor(this.state(), s.id, this.resources());
  }

  /** "quedan 3" ('' when it spends nothing). */
  protected leftText(s: SheetActiveState): string {
    const left = this.left(s);
    if (left === 0) return this.i18n.t('state.noUses' as never);
    return Number.isFinite(left) ? this.i18n.t('state.left' as never, { left }) : '';
  }

  /** The English text of the feature, for the whole explanation. */
  protected textOf(s: SheetActiveState): string {
    if (WORDED.has(s.id)) return '';
    return this.sheet().features.find((f) => f.name === s.source)?.description ?? '';
  }

  protected optionName(o: SheetStateOptions, id: string): string {
    return o.damage && id !== 'presence'
      ? term(this.i18n.language(), 'damage', id)
      : this.i18n.t(`state.opt.${id}` as never);
  }

  protected choose(s: SheetActiveState, o: SheetStateOptions, id: string): void {
    this.emit(chooseInState(this.state(), this.resources(), s.id, id, o));
  }

  /** The weapon it applies to: the one picked, or the only one held. */
  protected pickedWeapon(s: SheetActiveState): string {
    const held = this.weapons();
    return held.some((w) => w.id === s.weapon) ? s.weapon! : held.length === 1 ? held[0].id : '';
  }

  protected chooseWeapon(s: SheetActiveState, id: string): void {
    if (s.weapon === id) return;
    const ids = [...this.weapons().map((w) => w.id), s.weapon ?? ''];
    this.emit(chooseInState(this.state(), this.resources(), s.id, id, { ids }));
  }

  /** What a screen reader says of a switch: "Activar: Rabia, quedan 3". */
  protected pressLabel(s: SheetActiveState): string {
    const name = this.data.shortName(s.source);
    if (s.on) return `${this.i18n.t('state.end' as never)}: ${name}`;
    const left = this.leftText(s);
    return `${this.i18n.t('state.activate' as never)}: ${name}${left ? ', ' + left : ''}`;
  }

  protected set(s: SheetActiveState, on: boolean): void {
    this.emit(switchState(this.state(), this.sheet(), this.resources(), s.id, on));
  }

  protected transform(): void {
    const rules = this.rules();
    const id = this.picked();
    if (!rules || !id) return;
    this.emit(assumeForm(this.state(), this.resources(), id, rules));
  }

  protected pick(e: Event): void {
    this.picked.set((e.target as HTMLSelectElement).value);
  }

  private emit(next: PlayState): void {
    if (next !== this.state()) this.changed.emit(next);
  }

  /** What it does while on, with this character's numbers. */
  protected effects(s: SheetActiveState): string {
    const t = (key: string, p?: Record<string, string | number>) => this.i18n.t(key as never, p);
    const sheet = this.sheet();
    switch (s.id) {
      case 'rage':
        return this.withRest('state.fx.rage', { n: sheet.combat.rageDamage ?? 0 }, s, 2);
      case 'hex':
        return t('state.fx.hex');
      case 'huntersMark': {
        const note = sheet.combat.notes.find((n) => n.id === 'huntersMark');
        return t('state.fx.huntersMark', { die: String(note?.params?.['die'] ?? 'd6') });
      }
      case 'innateSorcery': {
        const dc = sheet.spellcasting.classes.find((c) => c.classId === 'sorcerer')?.saveDc ?? 0;
        return t('state.fx.innateSorcery', { dc: s.on && !s.ended ? dc : dc + 1 });
      }
      case 'bladesong':
        return t('state.fx.bladesong', { n: Math.max(1, sheet.abilities.INT.modifier) });
      case 'wrathOfTheSea':
        return t('state.fx.wrathOfTheSea');
      case 'formOfDread':
        return t('state.fx.formOfDread');
      case 'starryForm':
        return this.withRest('state.fx.starryForm', {}, s, 0);
      case 'wildShape': {
        const r = this.rules();
        if (!r) return '';
        return t('ws.rules', {
          known: r.known,
          cr: crText(r.maxCr),
          fly: t(r.fly ? 'ws.fly.yes' : 'ws.fly.no'),
          hours: r.hours,
          thp: r.tempHp,
        });
      }
      default:
        return this.changesText(s.changes);
    }
  }

  /** A text of its own, plus the changes past the first `told` (the ones it already tells). */
  private withRest(
    key: string,
    params: Record<string, string | number>,
    s: SheetActiveState,
    told: number,
  ): string {
    const rest = s.changes.slice(told);
    const text = this.i18n.t(key as never, params);
    return rest.length ? `${this.changesText(rest)} · ${text}` : text;
  }

  /** "Resistencia: todo menos fuerza · +2 CA · Vuelo 30 pies": what it changes, in words. */
  private changesText(changes: readonly StateChange[]): string {
    const lang = this.i18n.language();
    const t = (key: string, p?: Record<string, string | number>) =>
      this.i18n.t(`state.part.${key}` as never, p);
    const names = (ids: readonly string[], prefix: string) =>
      ids.map((x) => this.i18n.t(`${prefix}.${x}` as never)).join(', ');
    const sheet = this.sheet();
    const out: string[] = [];
    const resist = [...new Set(changes.flatMap((c) => c.resist ?? []))];
    if (resist.length) out.push(t('resist', { types: damageList(resist, this.i18n) }));
    let reach = 0;
    for (const c of changes) {
      if (c.resistNonmagical)
        out.push(t('resistNonmagical', { types: damageList(c.resistNonmagical, this.i18n) }));
      if (c.conditions)
        out.push(
          t('conditions', {
            names: c.conditions.map((x) => term(lang, 'condition', x)).join(', '),
          }),
        );
      if (c.ac) out.push(t('ac', { n: c.ac }));
      if (c.saves) out.push(t('saves', { n: c.saves }));
      if (c.speed) out.push(t('speed', { n: c.speed }));
      if (c.speedCap) out.push(t('speedCap', { n: c.speedCap }));
      for (const x of c.speeds ?? []) {
        const walk = sheet.speed['walk'];
        const n = x.value === 'speed' ? walk : x.value === 'double' ? 2 * walk : x.value;
        out.push(`${term(lang, 'speed', x.kind)} ${this.i18n.t('sheet.feet', { n })}`);
      }
      if (c.truesight) out.push(t('truesight', { n: c.truesight }));
      const adv = c.advantage;
      if (adv?.checks) out.push(t('adv.checks', { names: names(adv.checks, 'ability') }));
      if (adv?.saves) out.push(t('adv.saves', { names: names(adv.saves, 'ability') }));
      if (adv?.skills) out.push(t('adv.skills', { names: names(adv.skills, 'skill') }));
      if (adv?.attacks) out.push(t(`adv.attacks.${adv.attacks}`));
      if (c.wisForStr) out.push(t('wisForStr'));
      if (c.meleeDamage) out.push(t('meleeDamage', { n: c.meleeDamage }));
      reach = Math.max(reach, c.reach ?? 0);
      if (c.unarmedReach) out.push(t('unarmedReach', { n: c.unarmedReach }));
      if (c.unarmedHit) out.push(t('unarmedHit', { n: c.unarmedHit }));
      if (c.unarmed) out.push(t('unarmed'));
      if (c.meleeCrit) out.push(t('meleeCrit', { n: c.meleeCrit }));
      if (c.extra) out.push(t('extra', { dice: c.extra.dice }));
      if (c.weapon?.hit) out.push(t('weaponHit', { n: c.weapon.hit }));
      if (c.weapon?.extra) out.push(t('weaponExtra', { dice: c.weapon.extra }));
    }
    if (reach) out.push(t('reach', { n: reach }));
    return out.length ? out.join(' · ') : t('textOnly');
  }

  protected duration(s: SheetActiveState): string {
    const t = (key: string) => this.i18n.t(key as never);
    switch (s.id) {
      case 'rage':
        return t(
          this.sheet().features.some((f) => f.name === 'Persistent Rage')
            ? 'state.dur.ragePersistent'
            : 'state.dur.rage',
        );
      case 'hex':
      case 'huntersMark':
        return t('state.dur.concentration');
      case 'innateSorcery':
        return t('state.dur.innateSorcery');
      case 'bladesong':
        return t('state.dur.bladesong');
      case 'formOfDread':
        return t('state.dur.formOfDread');
      case 'wrathOfTheSea':
      case 'starryForm':
        return t('state.dur.tenMinutes');
      case 'wildShape':
        return '';
      default:
        return t(s.auto ? 'state.dur.auto' : `state.dur.${s.lasts}`);
    }
  }
}

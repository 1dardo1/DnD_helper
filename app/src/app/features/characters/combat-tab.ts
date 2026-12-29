import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';

import { weaponEntriesOf } from '../../core/characters/weapons';
import { damageList } from '../../core/i18n/damage-list';
import { translatedSentence } from '../../core/combat/action-text';
import {
  ACTION_COLUMNS,
  ActionColumn,
  CombatRow,
  RowGroup,
  Section,
  SummonedBlock,
  SummonedInput,
  advantagesOf,
  combatRows,
  definitions,
  favoriteRows,
  featureDcs,
  groupsOf,
  summonedBlocks,
} from '../../core/combat/combat-actions';
import { toggleFavorite } from '../../core/combat/favorites';
import { CastOption, castWith, refund, spend } from '../../core/combat/spend';
import { CompendiumService } from '../../core/compendium/compendium.service';
import { browserStorage } from '../../core/creation/edit-draft';
import { DataNamePipe, DataTextPipe, DataTextService } from '../../core/i18n/data-text.service';
import { term } from '../../core/i18n/glossary';
import { combatEn } from '../../core/i18n/combat.en';
import { combatEs } from '../../core/i18n/combat.es';
import { I18nService, TranslatePipe } from '../../core/i18n/i18n.service';
import { Character } from '../../core/models/character';
import { Monster, Rule } from '../../core/models/compendium';
import { dropConcentration, startConcentration } from '../../core/play/concentration';
import { switchState } from '../../core/play/active-play';
import { effectiveSpeeds } from '../../core/play/conditions';
import { PlayState, playResources, setHeroicInspiration } from '../../core/play/play-state';
import { STATES_TEXTS } from '../../core/i18n/states.es';
import { stateOn } from '../../core/rules/active-states';
import { advantageFrom } from '../../core/rules/state-effects';
import { attacksFor } from '../../core/rules/attacks';
import { RulesData } from '../../core/rules/engine';
import { Sheet } from '../../core/rules/sheet';
import { ABILITIES } from '../../core/rules/tables';
import { formView, knownForms, wildShapeRules } from '../../core/rules/wild-shape';
import {
  creaturesOfSource,
  optionLabel,
  SummonOption,
  summonSourcesOf,
} from '../../core/summons/catalog';
import { SummonCatalogService } from '../../core/summons/summon-catalog.service';
import { summonedCount, updateCreature } from '../../core/summons/summon-state';
import type { CombatMonster } from '../../core/dm/combat';
import { MonsterStatBlock } from '../compendium/monster-stat-block';
import { MonsterCard } from '../dm/combat/monster-card';
import { MarkdownPipe } from '../../shared/markdown.pipe';
import { SpellLinksPipe } from '../../shared/spell-links/spell-links.pipe';
import { SwipeDirective, stepOf } from '../../shared/swipe.directive';
import { HeldWeapon } from '../states/active-states-bar';
import { WildShapeForm } from '../states/wild-shape-form';
import { BottomPanel } from './bottom-panel';
import { ClassPanel, ownGroups } from './class-panel';
import { CombatRowItem } from './combat-row';
import { ConcentrationNotices } from './concentration-notice';
import { PlayPanel } from './play-panel';

/** A block of the summoned creatures: its card's changes go to the sheet's state. */
interface SummonBlockView extends SummonedBlock {
  mutate: (f: (m: CombatMonster) => CombatMonster) => void;
}

export type CombatColumn = ActionColumn | 'favorites';
export const COMBAT_COLUMNS: readonly CombatColumn[] = ['favorites', ...ACTION_COLUMNS];

/** The tab's own UI texts (core/i18n/combat.*.ts), loaded with it. */
const COMBAT_TEXTS = { en: combatEn, es: combatEs };

const COLUMN_PREFIX = 'dnd-helper.sheet.combat.col.';

/** The column shown on a phone, remembered per character (like the tab). */
export function readColumn(storage: Pick<Storage, 'getItem'> | null, id: string): CombatColumn {
  try {
    const v = storage?.getItem(COLUMN_PREFIX + id);
    return (COMBAT_COLUMNS as readonly string[]).includes(v ?? '') ? (v as CombatColumn) : 'action';
  } catch {
    return 'action';
  }
}

export function writeColumn(
  storage: Pick<Storage, 'setItem'> | null,
  id: string,
  col: CombatColumn,
) {
  try {
    storage?.setItem(COLUMN_PREFIX + id, col);
  } catch {
    // only a convenience
  }
}

/** A button that jumps to a group of the (long) list of actions. */
interface Jump {
  id: string;
  short: string;
  label: string;
}

/**
 * The Combat tab of the sheet, made to play a whole turn without leaving it: saving throws, the
 * switches of the states and the reserves on top, then everything the character can do
 * (core/combat/combat-actions.ts) by action economy: actions, bonus actions, reactions and the
 * rest, plus the favorites when there are any. Phones show one at a time (the strip, or a swipe);
 * wider screens, all of them. Hit points, AC, Initiative and Speed are in the sheet's own bar.
 * It only computes the new state; the sheet saves it.
 */
@Component({
  selector: 'app-combat-tab',
  imports: [
    NgTemplateOutlet,
    TranslatePipe,
    DataNamePipe,
    DataTextPipe,
    MarkdownPipe,
    SpellLinksPipe,
    SwipeDirective,
    ClassPanel,
    WildShapeForm,
    BottomPanel,
    PlayPanel,
    CombatRowItem,
    MonsterCard,
    MonsterStatBlock,
  ],
  templateUrl: './combat-tab.html',
  styleUrl: './combat-tab.scss',
})
export class CombatTab {
  readonly character = input.required<Character>();
  readonly sheet = input.required<Sheet>();
  readonly data = input.required<RulesData>();
  readonly changed = output<PlayState>();

  private readonly compendium = inject(CompendiumService);
  private readonly dataText = inject(DataTextService);
  private readonly i18n = inject(I18nService);
  private readonly notices = inject(ConcentrationNotices);

  private readonly lists = resource({
    loader: async () => {
      const [spells, rules] = await Promise.all([
        this.compendium.all('spell'),
        this.compendium.all('rule'),
      ]);
      return {
        spells: new Map(spells.map((s) => [s.id, s])),
        rules: (rules as Rule[]).filter((r) => r.category === 'actions'),
      };
    },
  });

  // -- Wild Shape (Druid): the known forms and the form taken ---------------------------------
  protected readonly wildRules = computed(() => wildShapeRules(this.sheet()));
  private readonly monsters = resource({
    params: () => (this.wildRules() ? true : undefined),
    loader: () => this.compendium.all('monster'),
  });
  private readonly monsterById = computed(
    () => new Map((this.monsters.value() ?? []).map((m) => [m.id, m])),
  );
  protected readonly knownForms = computed<Monster[]>(() => {
    const r = this.wildRules();
    if (!r) return [];
    return knownForms(this.character().choices.wildShapeForms, this.monsterById(), r)
      .filter((k) => k.allowed)
      .map((k) => k.monster);
  });
  protected readonly currentForm = computed(() => {
    const id = this.character().state.wildShape?.formId;
    return (id && this.monsterById().get(id)) || null;
  });
  /** The sheet in the form the Druid is in (null in their own form). */
  protected readonly form = computed(() => {
    const m = this.currentForm();
    const r = this.wildRules();
    return m && r ? formView(this.sheet(), m, r) : null;
  });

  // -- the creatures summoned now: one block each (the summons tab's card, reused) -----------

  private readonly catalogs = inject(SummonCatalogService);
  protected readonly summonedOut = computed(() => summonedCount(this.state().summons) > 0);
  /** The stat blocks of the summoning spells, read only while a creature is out. */
  private readonly summonCatalog = resource({
    params: () => (this.summonedOut() ? true : undefined),
    loader: () => this.catalogs.load(),
  });

  protected readonly summonBlocks = computed<SummonBlockView[]>(() => {
    const catalog = this.summonCatalog.value();
    const summons = this.state().summons;
    if (!catalog || !summons || !this.summonedOut()) return [];
    this.dataText.shownLanguage();
    const sheet = this.sheet();
    const items: SummonedInput[] = [];
    for (const source of summonSourcesOf(
      this.character(),
      sheet,
      this.data().subclasses,
      catalog,
    )) {
      for (const c of creaturesOfSource(source, sheet, catalog, summons).creatures) {
        if (!c.state.on) continue;
        items.push({
          key: c.key,
          label: this.summonLabel(c.option, c.monster),
          monster: c.monster,
          state: c.state,
        });
      }
    }
    return summonedBlocks(items).map((b) => ({
      ...b,
      mutate: (f) => this.mutateCreature(b.key, b.monster, f),
    }));
  });

  private summonLabel(option: SummonOption, monster: Monster): string {
    return optionLabel(
      option,
      monster,
      (key, fallback) => {
        const text = this.i18n.t(key as never);
        return text === key ? fallback : text;
      },
      (name) => this.dataText.shortName(name),
    );
  }

  /** A change on a creature's card (damage, healing, a use ticked) goes into the sheet's state. */
  private mutateCreature(
    key: string,
    monster: Monster,
    f: (m: CombatMonster) => CombatMonster,
  ): void {
    const st = this.state();
    this.emit({ ...st, summons: updateCreature(st.summons, key, monster, f) });
  }

  /** The full stat block of a creature, in a dialog (as in the summons tab). */
  private readonly statDialog = viewChild<ElementRef<HTMLDialogElement>>('statDialog');
  protected readonly shownBlock = signal<SummonBlockView | null>(null);

  protected openStatBlock(b: SummonBlockView): void {
    this.shownBlock.set(b);
    this.statDialog()?.nativeElement.showModal();
  }

  protected closeStatBlock(): void {
    this.statDialog()?.nativeElement.close();
  }

  protected readonly pages = ACTION_COLUMNS;
  /** Everything that is spent, in one panel. */
  protected readonly reservesOpen = signal(false);
  protected readonly reserveParts = ['slots', 'resources', 'hitdice'] as const;
  protected readonly state = computed(() => this.character().state);
  protected readonly resources = computed(() => playResources(this.sheet()));

  protected readonly attacks = computed(() =>
    attacksFor(this.sheet(), weaponEntriesOf(this.character().inventory, this.data().items)),
  );
  /** The melee weapons held, for the modes that imbue one of them. */
  protected readonly heldWeapons = computed<HeldWeapon[]>(() =>
    this.attacks()
      .filter((a) => a.entryId && a.equipped && a.reach !== null)
      .map((a) => ({ id: a.entryId, name: a.name })),
  );

  protected readonly rows = computed<CombatRow[]>(() => {
    const l = this.lists.value();
    if (!l) return [];
    const ch = this.character();
    const sheet = this.sheet();
    return combatRows({
      sheet,
      character: ch,
      data: this.data(),
      attacks: this.attacks(),
      spells: l.spells,
      rules: l.rules,
      resources: this.resources(),
      form: this.form(),
    });
  });
  protected readonly loading = computed(() => !this.lists.value() && !this.lists.error());

  protected readonly favorites = computed(() => new Set(this.state().combatFavorites ?? []));
  protected readonly favoriteGroups = computed(() =>
    favoriteRows(this.rows(), this.state().combatFavorites),
  );
  protected readonly pagesOf = computed(() => {
    const rows = this.rows();
    return Object.fromEntries(ACTION_COLUMNS.map((c) => [c, groupsOf(rows, c)])) as Record<
      ActionColumn,
      RowGroup[]
    >;
  });
  /** The strip of a phone: the favorites only when there are any. */
  protected readonly columns = computed(() =>
    this.favoriteGroups().length ? COMBAT_COLUMNS : ACTION_COLUMNS,
  );
  protected readonly definitions = computed(() => definitions(this.lists.value()?.rules ?? []));

  // -- the column on a phone ------------------------------------------------------------------

  private readonly chosen = signal<CombatColumn>('action');
  protected readonly current = computed<CombatColumn>(() =>
    (this.columns() as readonly string[]).includes(this.chosen()) ? this.chosen() : 'action',
  );
  /** Phones only: one column and the swipe; wider screens show them all. */
  protected readonly narrow = signal(true);

  constructor() {
    this.i18n.extend(COMBAT_TEXTS);
    this.i18n.extend(STATES_TEXTS);
    effect(() => this.chosen.set(readColumn(browserStorage(), this.character().id)));
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const mq = window.matchMedia?.('(max-width: 44.99rem)');
      if (!mq) return;
      const update = () => this.narrow.set(mq.matches);
      update();
      mq.addEventListener('change', update);
      destroyRef.onDestroy(() => mq.removeEventListener('change', update));
    });
  }

  /** A text of the tab (core/i18n/combat.*.ts). */
  private tc(key: keyof typeof combatEn, params?: Record<string, string | number>): string {
    return this.i18n.t(key as never, params);
  }

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected show(col: CombatColumn): void {
    this.chosen.set(col);
    writeColumn(browserStorage(), this.character().id, col);
    // reading far down a list: the new one starts at its top, right under the strip
    const cols = this.host.nativeElement.querySelector('.cols');
    if (cols && cols.getBoundingClientRect().top < 0) cols.scrollIntoView({ block: 'start' });
  }

  protected jump(id: string): void {
    this.host.nativeElement.querySelector(`#${id}`)?.scrollIntoView({ block: 'start' });
  }

  protected swipe(dir: 'left' | 'right'): void {
    const cols = this.columns();
    this.show(cols[stepOf(cols.indexOf(this.current()), cols.length, dir)]);
  }

  // -- header and facts -----------------------------------------------------------------------

  /** The six saving throws (the Beast's or yours, in a Wild Shape form). */
  protected readonly saves = computed(() => {
    const form = this.form();
    const own = this.sheet().savingThrows;
    return ABILITIES.map((ability) => ({
      ability,
      n: form ? form.saves[ability].modifier : own[ability].modifier,
      proficient: own[ability].proficient,
      advantage: advantageFrom(this.sheet().combat.advantages, 'save', ability),
    }));
  });

  /** Some class line to open the reserves from (a Rogue 1 has none). */
  protected readonly hasOwn = computed(() => ownGroups(this.sheet(), this.state()).length > 0);

  protected toggleInspiration(): void {
    this.emit(setHeroicInspiration(this.state(), !this.state().heroicInspiration));
  }

  /** What is looked up but not used: Speeds, senses, DCs, resistances, advantages. */
  protected readonly facts = computed(() => {
    this.dataText.shownLanguage();
    const t = (key: string, params?: Record<string, string | number>) =>
      this.i18n.t(key as never, params);
    const lang = this.i18n.language();
    const s = this.sheet();
    const form = this.form();
    const out: { label: string; text: string }[] = [];
    out.push({
      label: t('sheet.speed'),
      text: effectiveSpeeds(form?.speed ?? s.speed, this.state())
        .map((x) => `${x.value}${x.kind === 'walk' ? '' : ' ' + term(lang, 'speed', x.kind)}`)
        .join(' · '),
    });
    out.push({
      label: t('combat.head.passive'),
      text: `${form?.passivePerception ?? s.passivePerception}`,
    });
    out.push({ label: t('combat.head.pb'), text: signed(s.proficiencyBonus) });
    for (const sc of s.spellcasting.classes)
      out.push({
        label: this.className(sc.classId),
        text: `${t('combat.line.dc', { n: sc.saveDc })} · ${t('combat.line.hit', { n: signed(sc.attack) })}`,
      });
    for (const d of featureDcs(s))
      out.push({
        label: this.dataText.shortName(d.source),
        text: t('combat.line.dc', { n: d.n }) + (d.ability ? ` (${t('abbr.' + d.ability)})` : ''),
      });
    const terms = (values: readonly string[], domain: 'damage' | 'condition') =>
      values.map((v) => term(lang, domain, v)).join(', ');
    if (s.resistances.length)
      out.push({ label: t('sheet.resistances'), text: damageList(s.resistances, this.i18n) });
    if (s.immunities?.length)
      out.push({ label: t('sheet.immunities'), text: terms(s.immunities, 'damage') });
    if (s.conditionImmunities?.length)
      out.push({
        label: t('sheet.conditionImmunities'),
        text: terms(s.conditionImmunities, 'condition'),
      });
    for (const a of advantagesOf(s))
      out.push({
        label: this.dataText.shortName(a.source),
        text: translatedSentence({ ...a, block: null }, this.dataText.text(a.of), 'free'),
      });
    const senses = s.senses.map((x) => ({ kind: x.kind as string, range: x.range }));
    if (s.darkvision && !senses.some((x) => x.kind === 'darkvision'))
      senses.unshift({ kind: 'darkvision', range: s.darkvision });
    for (const x of senses)
      out.push({ label: t('sheet.sense.' + x.kind), text: t('sheet.feet', { n: x.range }) });
    return out;
  });

  protected className(id: string): string {
    return this.dataText.shortName(this.sheet().classes.find((c) => c.id === id)?.name ?? id);
  }

  /** "2/3 · pacto 1/2": the slots a level still has, on its title. */
  protected slotsAt(level: number): string {
    const s = this.sheet();
    const st = this.state();
    const out: string[] = [];
    const max = s.spellcasting.slots[level - 1] ?? 0;
    if (max)
      out.push(
        this.tc('combat.slots.left', {
          left: max - Math.min(st.spentSlots[level - 1] ?? 0, max),
          max,
        }),
      );
    const pact = s.spellcasting.pact;
    if (pact && pact.level >= level)
      out.push(
        this.tc('combat.slots.pact', {
          left: pact.slots - Math.min(st.pactSlotsSpent, pact.slots),
          max: pact.slots,
        }),
      );
    return out.join(' · ');
  }

  /** Buttons to the groups of the actions: weapons, cantrips, each spell level, features... */
  protected readonly jumps = computed<Jump[]>(() => {
    const out: Jump[] = [];
    const named: Partial<Record<Section, keyof typeof combatEn>> = {
      spellsFree: 'combat.jump.cantrips',
      featuresAttack: 'combat.jump.features',
      featuresResource: 'combat.jump.features',
      featuresFree: 'combat.jump.features',
      generic: 'combat.jump.generic',
    };
    for (const g of this.pagesOf().action) {
      const id = `sec-combat-action-${g.section}${g.level ?? ''}`;
      if (g.level) {
        const label = this.i18n.t('play.slotLevel' as never, { level: g.level });
        out.push({ id, short: `${g.level}`, label });
        continue;
      }
      const key = named[g.section];
      const short = key && this.tc(key);
      if (short && !out.some((j) => j.short === short)) out.push({ id, short, label: short });
    }
    return out;
  });

  // -- costs and favorites --------------------------------------------------------------------

  /**
   * Spends what the row costs: with the slot picked (or the one by default) or a use of its
   * counter. A spell that needs concentration starts it in the same tap.
   */
  protected use(r: CombatRow, option: CastOption | undefined): void {
    const st = this.state();
    if (this.blocked(r)) return;
    if (r.activates === 'wildShape') return this.showForms();
    if (r.activates) {
      const on = switchState(st, this.sheet(), this.resources(), r.activates, true);
      if (on !== st) this.emit(on);
      return;
    }
    let next = option
      ? castWith(this.sheet(), st, option)
      : r.cost
        ? spend(this.sheet(), st, r.cost)
        : st;
    if (next === st) return;
    if (this.concentrates(r)) next = this.concentrateOn(next, r);
    this.emit(next);
  }

  /** The state this row switches on is on now. */
  protected running(r: CombatRow): boolean {
    return (
      !!r.activates &&
      r.activates !== 'wildShape' &&
      stateOn(this.sheet().combat.states, r.activates)
    );
  }

  /** Wild Shape needs a form: its line at the top, where it is picked. */
  private showForms(): void {
    const line = this.host.nativeElement.querySelector<HTMLElement>('[data-state="wildShape"]');
    line?.scrollIntoView({ block: 'center' });
    line?.querySelector<HTMLElement>('select, [data-testid=ws-revert]')?.focus();
  }

  protected refund(r: CombatRow): void {
    if (r.cost) this.emit(refund(this.state(), r.cost));
  }

  /**
   * A row that doesn't apply now: a feature that needs a state that is off (Frenzy without Rage),
   * or a spell while raging ("you can't cast spells").
   */
  protected dimmed(r: CombatRow): boolean {
    const states = this.sheet().combat.states;
    return (!!r.while && !stateOn(states, r.while)) || this.blocked(r);
  }

  /**
   * Its buttons don't work: a spell while raging ("you can't cast spells"), or a mode that needs
   * another one that is off (Rage of the Gods out of the Rage).
   */
  protected blocked(r: CombatRow): boolean {
    const states = this.sheet().combat.states;
    if (r.id.startsWith('spell:') && stateOn(states, 'rage')) return true;
    const during = states?.find((x) => x.id === r.activates)?.during;
    return !!during && !stateOn(states, during);
  }

  /** A row of a spell that needs concentration (the spell's data says so). */
  protected concentrates(r: CombatRow): boolean {
    return r.link?.type === 'spell' && !!this.lists.value()?.spells.get(r.link.id)?.concentration;
  }

  /** Marks the spell as the one being concentrated on (replacing, and saying so, any other). */
  protected concentrate(r: CombatRow): void {
    this.emit(this.concentrateOn(this.state(), r));
  }

  private concentrateOn(st: PlayState, r: CombatRow): PlayState {
    if (r.link?.type !== 'spell') return st;
    const out = startConcentration(st, r.link.id);
    if (out.replaced)
      this.notices.show({ kind: 'replaced', oldId: out.replaced, newId: r.link.id });
    return out.state;
  }

  protected release(): void {
    this.emit(dropConcentration(this.state()));
  }

  protected toggleFavorite(id: string): void {
    const list = toggleFavorite(this.state().combatFavorites, id);
    const next: PlayState = { ...this.state(), combatFavorites: list };
    if (!list.length) delete next.combatFavorites;
    this.emit(next);
  }

  protected emit(next: PlayState): void {
    if (next !== this.state()) this.changed.emit(next);
  }

  protected signed = signed;
}

function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

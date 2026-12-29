import {
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  resource,
  signal,
  viewChild,
} from '@angular/core';

import { baseSummary } from '../../core/characters/base-label';
import { bonusOptions, gearKind } from '../../core/characters/magic-base';
import { SyncService } from '../../core/characters/sync.service';
import { CompendiumService } from '../../core/compendium/compendium.service';
import { normaliseName } from '../../core/homebrew/custom-background';
import {
  ARMOR_KINDS,
  ArmorDraft,
  BONUSES,
  COINS,
  CustomItem,
  DICE,
  GEAR_CATEGORIES,
  ITEM_KINDS,
  ItemDraft,
  ItemField,
  ItemKind,
  MAGIC_TYPES,
  MASTERIES,
  PROPERTIES,
  Property,
  RARITIES,
  WeaponDraft,
  armorDraftOf,
  baseChoices,
  buildItem,
  draftFrom,
  draftOfItem,
  effectLines,
  emptyItemDraft,
  flatStats,
  flatTable,
  hasRange,
  isMagical,
  newSpellHolder,
  newUpgrade,
  validateItem,
  weaponDraftOf,
} from '../../core/homebrew/custom-item';
import { HomebrewStore } from '../../core/homebrew/homebrew-store.service';
import { DataNamePipe, DataTextService } from '../../core/i18n/data-text.service';
import { TermDomain, TermPipe, term } from '../../core/i18n/glossary';
import { HOMEBREW_ITEM_TEXTS } from '../../core/i18n/homebrew-items.es';
import { I18nService, TranslatePipe } from '../../core/i18n/i18n.service';
import { Item, SpellHolder, WeaponUpgrade } from '../../core/models/compendium';
import { SettingsService } from '../../core/settings/settings.service';
import { EntryCard } from '../../shared/picker/entry-card';
import { DAMAGE_TYPES } from '../../shared/picker/entry-facets';
import { defaultOrder } from '../../shared/picker/entry-order';
import { normalise, rankName } from '../compendium/compendium-search';

/** Most search results shown while looking for the item to copy. */
const MAX_RESULTS = 8;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The form to make an item, in a dialog: from nothing, or from a copy of another one (official or
 * own), whose numbers and effects it brings as fields. It only shows what the chosen kind of item
 * needs, with the values of the real items, and says what the sheet will add up; the rest goes in
 * the description. Saves into HomebrewStore and reports `saved`. Opened by OwnItems.
 */
@Component({
  selector: 'app-item-editor',
  imports: [TranslatePipe, TermPipe, DataNamePipe, EntryCard],
  templateUrl: './item-editor.html',
  styleUrl: './item-editor.scss',
})
export class ItemEditor {
  /** The item being edited (none: a new one). */
  readonly item = input<CustomItem | null>(null);
  /** New: the item to start from. */
  readonly from = input<Item | null>(null);
  /** New: a name to start with (what was typed in the equipment search). */
  readonly name = input('');
  readonly saved = output<CustomItem>();
  readonly closed = output<void>();

  private readonly compendium = inject(CompendiumService);
  private readonly store = inject(HomebrewStore);
  private readonly sync = inject(SyncService);
  private readonly settings = inject(SettingsService);
  private readonly i18n = inject(I18nService);
  private readonly dataText = inject(DataTextService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly kinds = ITEM_KINDS;
  protected readonly categories = GEAR_CATEGORIES;
  protected readonly magicTypes = MAGIC_TYPES;
  protected readonly rarities = RARITIES;
  protected readonly coins = COINS;
  protected readonly damageTypes = DAMAGE_TYPES;
  protected readonly dice = DICE;
  protected readonly properties = PROPERTIES;
  protected readonly masteries = MASTERIES;
  protected readonly armorKinds = ARMOR_KINDS;
  protected readonly bonuses = BONUSES;
  protected readonly spellLevels = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  protected readonly hasRange = hasRange;

  protected readonly draft = signal<ItemDraft>(emptyItemDraft());
  /** The draft as it was opened or last filled in: something to lose if they differ. */
  private pristine = '';
  protected readonly submitted = signal(false);

  // -- what it is copied from
  protected readonly searching = signal(false);
  protected readonly query = signal('');
  /** The item copied in this form (its numbers may still depend on which weapon or armor it is). */
  protected readonly original = signal<Item | null>(null);
  /** The name was typed here: copying another item keeps it. */
  private named = false;

  constructor() {
    this.i18n.extend(HOMEBREW_ITEM_TEXTS);
    afterNextRender(() => {
      const existing = this.item();
      if (existing) this.draft.set(draftOfItem(existing));
      else if (this.name()) {
        this.draft.update((d) => ({ ...d, name: this.name() }));
        this.named = true;
      }
      this.pristine = JSON.stringify(this.draft());
      this.dialog().nativeElement.showModal();
    });
  }

  protected readonly data = resource({
    loader: async () => {
      const all = await this.compendium.all('item');
      const byId = new Map(all.map((i) => [i.id, i]));
      const editing = this.item()?.id;
      const taken = new Set(
        all
          .filter((i) => i.id !== editing)
          .flatMap((i) => [normaliseName(i.name), normaliseName(this.dataText.shortName(i.name))]),
      );
      const by = (a: Item, b: Item) => this.shown(a).localeCompare(this.shown(b));
      const plain = all.filter((i) => !i.magic && !i.custom && i.edition === '2024');
      const weapons = plain.filter((i) => i.weapon?.kind && i.weapon.damage.length).sort(by);
      const armors = plain.filter((i) => i.armor && i.armor.kind !== 'shield').sort(by);
      const from = this.from();
      if (from) {
        this.start(from, all, byId);
        // opened to copy it: closing without touching anything loses nothing
        this.pristine = JSON.stringify(this.draft());
      }
      return { all, byId, taken, weapons, armors };
    },
  });

  // -- starting from another item ---------------------------------------------------------------

  protected readonly results = computed(() => {
    const q = normalise(this.query()).trim();
    const all = this.data.value()?.all;
    if (!all || q.length < 2) return null;
    const rank = new Map<Item, number>();
    for (const i of all) {
      if (i.id === this.item()?.id || !normalise(this.dataText.searchText(i.name)).includes(q))
        continue;
      const names = [i.name, this.shown(i)].map((n) => rankName(normalise(n), q) ?? 9);
      rank.set(i, Math.min(...names));
    }
    return defaultOrder([...rank.keys()], (i) => this.shown(i))
      .sort((a, b) => rank.get(a)! - rank.get(b)!)
      .slice(0, MAX_RESULTS);
  });

  protected copy(item: Item): void {
    const d = this.data.value();
    if (!d) return;
    this.start(item, d.all, d.byId);
    this.searching.set(false);
    this.query.set('');
    this.submitted.set(false);
  }

  /** Fills the form with a copy of the item, in the language shown. */
  private start(item: Item, all: Item[], byId: Map<string, Item>): void {
    const name = this.named
      ? this.draft().name
      : this.i18n.t('hbitem.copyName' as never, { name: this.shown(item) });
    const description = item.custom
      ? item.description
      : this.dataText.entry('item', item).description;
    const draft = draftFrom(item, byId, { name, description });
    draft.attunementBy = this.dataText.text(draft.attunementBy);
    this.draft.set(draft);
    this.original.set(item);
  }

  /** Back to an empty form (keeping the name typed). */
  protected clearBase(): void {
    const name = this.named ? this.draft().name : '';
    this.draft.set({ ...emptyItemDraft(), name });
    this.original.set(null);
  }

  /** Weapons it can be: any, or those the magic item copied allows ("any sword"). */
  protected readonly weaponChoices = computed(() => {
    const d = this.data.value();
    if (!d) return [];
    const asked = this.asked('weapon');
    return asked.length ? asked : d.weapons;
  });
  /** The copied item can be several weapons and none has been chosen yet. */
  protected readonly weaponAsked = computed(
    () => this.asked('weapon').length > 0 && !this.draft().weapon.countsAs,
  );
  protected readonly armorChoices = computed(() => {
    const d = this.data.value();
    if (!d) return [];
    const asked = this.asked('armor');
    return asked.length ? asked : d.armors;
  });

  private asked(kind: 'weapon' | 'armor'): Item[] {
    const o = this.original();
    const all = this.data.value()?.all;
    if (!o || !all || gearKind(o) !== kind) return [];
    return baseChoices(o, all).sort((a, b) => this.shown(a).localeCompare(this.shown(b)));
  }

  /**
   * It is a kind of longsword: the proficiency, the mastery and the group come from it, and so do
   * the numbers while they haven't been changed by hand.
   */
  protected setCountsAs(id: string): void {
    const byId = this.data.value()?.byId;
    const base = id ? byId?.get(id) : undefined;
    this.draft.update((d) => {
      const w = d.weapon;
      if (!base) return { ...d, weapon: { ...w, countsAs: null } };
      const before = w.countsAs ? byId?.get(w.countsAs) : undefined;
      const { countsAs: _c, ...now } = w;
      const { countsAs: _b, ...old } = before ? weaponDraftOf(before) : emptyItemDraft().weapon;
      const numbers = same(now, old) ? weaponDraftOf(base) : w;
      const weight = d.weight ?? (d.basedOn ? base.weight : null);
      const { kind, ranged } = base.weapon!;
      return { ...d, weight, weapon: { ...numbers, countsAs: id, kind, ranged } };
    });
  }

  /** Fills in the numbers of an armor (without the penalties a mithral one doesn't have). */
  protected fillArmor(id: string): void {
    const base = this.data.value()?.byId.get(id);
    if (!base) return;
    this.draft.update((d) => ({
      ...d,
      weight: d.weight ?? (d.basedOn ? base.weight : null),
      armor: armorDraftOf(this.original() ?? base, base),
    }));
  }

  protected summaryOf(i: Item | undefined): string {
    return i ? baseSummary(i, this.i18n) : '';
  }

  protected weaponOf(id: string | null): Item | undefined {
    return id ? this.data.value()?.byId.get(id) : undefined;
  }

  // -- changing the fields ------------------------------------------------------------------------

  protected set(patch: Partial<ItemDraft>): void {
    this.draft.update((d) => ({ ...d, ...patch }));
  }

  protected setName(name: string): void {
    this.named = !!name.trim();
    this.set({ name });
  }

  protected setKind(kind: ItemKind): void {
    this.set({ kind });
  }

  protected setWeapon(patch: Partial<WeaponDraft>): void {
    this.draft.update((d) => ({ ...d, weapon: { ...d.weapon, ...patch } }));
  }

  protected setArmor(patch: Partial<ArmorDraft>): void {
    this.draft.update((d) => ({ ...d, armor: { ...d.armor, ...patch } }));
  }

  /** Light: all of the Dexterity; medium: at most 2; heavy: none, as the official ones. */
  protected setArmorKind(kind: ArmorDraft['kind']): void {
    this.setArmor({ kind, dexCap: { light: null, medium: 2, heavy: 0 }[kind] });
  }

  protected toggleProperty(p: Property): void {
    const { properties } = this.draft().weapon;
    this.setWeapon({
      properties: properties.includes(p) ? properties.filter((x) => x !== p) : [...properties, p],
    });
  }

  protected dropProperty(p: string): void {
    this.setWeapon({ other: this.draft().weapon.other.filter((x) => x !== p) });
  }

  /** "+1, +2 or +3": the rarity follows the bonus, unless another one was chosen. */
  protected setBonus(bonus: number): void {
    const options = bonusOptions(this.original() ?? undefined);
    const rarityOf = (n: number) => options.find((o) => o.bonus === n)?.rarity;
    this.draft.update((d) => {
      const follows = d.rarity === rarityOf(d.bonus);
      return { ...d, bonus, rarity: follows ? (rarityOf(bonus) ?? d.rarity) : d.rarity };
    });
  }

  protected setUpgradeOn(on: boolean): void {
    this.set({ upgrade: on ? newUpgrade() : null });
  }

  protected setUpgrade(patch: Partial<WeaponUpgrade>): void {
    this.draft.update((d) => ({ ...d, upgrade: { ...(d.upgrade ?? newUpgrade()), ...patch } }));
  }

  protected setSpellOn(on: boolean): void {
    this.set({ spell: on ? newSpellHolder() : null });
  }

  protected setSpell(patch: Partial<SpellHolder>): void {
    this.draft.update((d) => {
      const old = d.spell ?? newSpellHolder();
      const next = { ...old, ...patch };
      if (patch.table) return { ...d, spell: next };
      // the levels changed: a DC of its own covers all of them; a table by level, those it had
      const flat = flatStats(old);
      const table = flat
        ? flatTable(next, flat.dc, flat.attack)
        : old.table.filter((r) => r.level >= next.minLevel && r.level <= next.maxLevel);
      return { ...d, spell: { ...next, table } };
    });
  }

  /** Whether the item has its own DC: none, the same for every level, or one per level. */
  protected readonly spellStats = computed(() => {
    const s = this.draft().spell;
    if (!s?.table.length) return { mode: 'none' as const, dc: null, attack: null };
    const flat = flatStats(s);
    return flat
      ? { mode: 'flat' as const, ...flat }
      : { mode: 'byLevel' as const, dc: null, attack: null };
  });

  protected setSpellStats(patch: { dc?: number; attack?: number } | null): void {
    const s = this.draft().spell;
    if (!s) return;
    const now = flatStats(s) ?? { dc: 13, attack: 5 };
    const next = { ...now, ...patch };
    this.setSpell({ table: patch ? flatTable(s, next.dc, next.attack) : [] });
  }

  // -- saving -------------------------------------------------------------------------------------

  protected readonly magical = computed(() => isMagical(this.draft()));
  protected readonly errors = computed(() =>
    validateItem(this.draft(), this.data.value()?.taken ?? new Set()),
  );
  protected readonly errorTexts = computed(() =>
    this.errors().map((e) => ({ ...e, text: this.i18n.t(`hbitem.err.${e.key}` as never) })),
  );

  protected hasError(field: ItemField): boolean {
    return this.submitted() && this.errors().some((e) => e.field === field);
  }

  private readonly device = computed(
    () => this.settings.settings().deviceName || navigator.platform || 'device',
  );

  /** The item as it would be saved: its card, and what the sheet works out of it. */
  protected readonly preview = computed<Item>(() => {
    const d = this.draft();
    const name = d.name.trim() || this.i18n.t('hbitem.previewName' as never);
    return buildItem({ ...d, name }, { device: this.device() }, this.item() ?? undefined);
  });
  protected readonly does = computed(() => effectLines(this.preview()));

  protected async save(): Promise<void> {
    this.submitted.set(true);
    if (!this.data.value()) return;
    if (this.errors().length) {
      // what's wrong is listed over the buttons; the first field to fix comes into view
      setTimeout(() =>
        this.dialog()
          .nativeElement.querySelector('.bad')
          ?.scrollIntoView({ block: 'center', behavior: 'instant' }),
      );
      return;
    }
    const built = buildItem(this.draft(), { device: this.device() }, this.item() ?? undefined);
    await this.store.items.save(built);
    void this.sync.sync();
    this.pristine = JSON.stringify(this.draft());
    this.saved.emit(built);
    this.dialog().nativeElement.close();
  }

  /** Escape, "Cancel" and the Android back button: asks first if there is something to lose. */
  protected cancel(event?: Event): void {
    event?.preventDefault();
    const dirty = JSON.stringify(this.draft()) !== this.pristine;
    if (dirty && !confirm(this.i18n.t('hbitem.confirmClose' as never))) return;
    this.dialog().nativeElement.close();
  }

  // -- texts --------------------------------------------------------------------------------------

  protected shown(i: Item): string {
    return this.dataText.shortName(i.name);
  }

  /** The word of the glossary with a capital letter, for chips and lists. */
  protected cap(domain: TermDomain, value: string): string {
    const text = term(this.i18n.language(), domain, value);
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  protected value(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected checked(e: Event): boolean {
    return (e.target as HTMLInputElement).checked;
  }

  /** A number field: empty is "nothing". */
  protected number(e: Event): number | null {
    const v = this.value(e).trim().replace(',', '.');
    return v === '' || Number.isNaN(Number(v)) ? null : Number(v);
  }

  protected lower(p: string): string {
    return p.toLowerCase();
  }
}

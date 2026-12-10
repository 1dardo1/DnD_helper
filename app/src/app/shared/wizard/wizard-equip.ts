import { Component, computed, inject, input, output } from '@angular/core';

import { wearArmor } from '../../core/characters/inventory';
import {
  EquipOption,
  Proficiencies,
  equipOptions,
  holdWeapon,
  wearShieldEntry,
} from '../../core/creation/equip-slots';
import { DataTextService } from '../../core/i18n/data-text.service';
import { term } from '../../core/i18n/glossary';
import { TranslatePipe } from '../../core/i18n/i18n.service';
import { Character } from '../../core/models/character';
import { Item } from '../../core/models/compendium';
import { weaponProperties } from '../picker/entry-facets';
import { Choice, ChoiceItem } from './choice';
import { useWizardTexts } from './wizard-texts';

/**
 * The wizard's "Equip" screen: what the character wears and holds, out of what it carries (the
 * packages and the shop). One section each for the armor (or none), the shield (or none) and the
 * weapons in hand (any number), each with the standard choice cards; the ones the character is
 * not proficient with are marked "sin competencia", not hidden. The rules live in
 * core/creation/equip-slots.ts; this only shows them and reports each change (`patch`).
 */
@Component({
  selector: 'app-wizard-equip',
  imports: [TranslatePipe, Choice],
  template: `
    <section>
      <h3>{{ 'create.equip.armorSection' | t }}</h3>
      @if (options().armor.length) {
        <app-choice
          [label]="'create.equip.armorSection' | t"
          [items]="armorItems()"
          [selected]="[worn(options().armor)]"
          (picked)="patch.emit(withArmor($event.id))"
        />
      } @else {
        <p class="hint">{{ 'create.equip.noArmorCarried' | t }}</p>
      }
    </section>
    <section>
      <h3>{{ 'create.equip.shieldSection' | t }}</h3>
      @if (options().shields.length) {
        <app-choice
          [label]="'create.equip.shieldSection' | t"
          [items]="shieldItems()"
          [selected]="[worn(options().shields)]"
          (picked)="patch.emit(withShield($event.id))"
        />
      } @else {
        <p class="hint">{{ 'create.equip.noShieldCarried' | t }}</p>
      }
    </section>
    <section>
      <h3>{{ 'create.equip.weaponSection' | t }}</h3>
      @if (options().weapons.length) {
        <p class="hint">{{ 'create.equip.weaponHint' | t }}</p>
        <app-choice
          multiple
          [label]="'create.equip.weaponSection' | t"
          [items]="weaponItems()"
          [selected]="held()"
          (picked)="patch.emit(withWeapon($event.id, $event.on))"
        />
      } @else {
        <p class="hint">{{ 'create.equip.noWeaponsCarried' | t }}</p>
      }
    </section>
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--space-4);
    }
    section {
      display: grid;
      gap: var(--space-2);
    }
    h3 {
      margin: 0;
      font-size: var(--fs-lg);
    }
    .hint {
      margin: 0;
      color: var(--ink-soft);
    }
    /* three choices on one screen: compact cards, never a screen-high one */
    :host app-choice ::ng-deep .few[data-n] .cards {
      min-height: 0;
      grid-auto-rows: auto;
    }
    :host app-choice ::ng-deep .few[data-n] .pick {
      min-height: 0;
    }
    :host app-choice ::ng-deep .few[data-n] .pick-main {
      padding: var(--space-3);
    }
    :host app-choice ::ng-deep .few[data-n] .choice-card .name {
      font-size: var(--fs-md);
    }
    :host app-choice ::ng-deep .few[data-n] .choice-card .detail {
      font-size: var(--fs-sm);
    }
  `,
})
export class WizardEquip {
  private readonly i18n = useWizardTexts();
  private readonly dataText = inject(DataTextService);

  readonly character = input.required<Character>();
  readonly items = input.required<Map<string, Item>>();
  /** The sheet's armor and weapon proficiencies (null: unknown, nothing is marked). */
  readonly proficiencies = input<Proficiencies | null>(null);
  /** A change of the character, for the wizard to apply. */
  readonly patch = output<(c: Character) => Character>();

  protected readonly options = computed(() =>
    equipOptions(this.character(), this.items(), this.proficiencies()),
  );

  protected readonly armorItems = computed<ChoiceItem[]>(() => [
    { id: '', name: this.i18n.t('create.noArmor' as never) },
    ...this.options().armor.map((o) => this.card(o, this.armorDetail(o))),
  ]);
  protected readonly shieldItems = computed<ChoiceItem[]>(() => [
    { id: '', name: this.i18n.t('create.equip.noShield' as never) },
    ...this.options().shields.map((o) => this.card(o, this.baseName(o))),
  ]);
  protected readonly weaponItems = computed<ChoiceItem[]>(() =>
    this.options().weapons.map((o) => this.card(o, this.weaponDetail(o))),
  );
  protected readonly held = computed(() =>
    this.options()
      .weapons.filter((w) => w.equipped)
      .map((w) => w.id),
  );

  protected worn(list: EquipOption[]): string {
    return list.find((o) => o.equipped)?.id ?? '';
  }

  protected withArmor(id: string) {
    const items = this.items();
    return (c: Character) => wearArmor(c, id || null, items);
  }
  protected withShield(id: string) {
    const items = this.items();
    return (c: Character) => wearShieldEntry(c, id || null, items);
  }
  protected withWeapon(id: string, on: boolean) {
    const items = this.items();
    return (c: Character) => holdWeapon(c, id, on, items);
  }

  private card(o: EquipOption, detail: string): ChoiceItem {
    return {
      id: o.id,
      name: this.dataText.name(o.item.name),
      ...(detail ? { detail } : {}),
      ...(o.proficient === false ? { mark: this.cap(this.i18n.t('sheet.notProficient')) } : {}),
    };
  }

  /** The base of a magic item ("Cota de malla"), if it has one. */
  private baseName(o: EquipOption): string {
    return o.base && o.base !== o.item ? this.dataText.name(o.base.name) : '';
  }

  private armorDetail(o: EquipOption): string {
    const kind = o.base?.armor?.kind;
    const parts = [this.baseName(o), kind ? this.term('armor', `${kind} armor`) : ''];
    return parts.filter(Boolean).join(' · ');
  }

  /** "Espada larga · Cuerpo a cuerpo · Marcial · A dos manos". */
  private weaponDetail(o: EquipOption): string {
    const w = o.base?.weapon;
    if (!w) return this.baseName(o);
    const hands = weaponProperties(o.base!).filter((p) => p === 'two-handed' || p === 'versatile');
    return [
      this.baseName(o),
      this.cap(this.i18n.t(w.ranged ? 'compendium.ranged' : 'compendium.melee')),
      w.kind ? this.term('weapon', w.kind) : '',
      ...hands.map((p) => this.term('property', p)),
    ]
      .filter(Boolean)
      .join(' · ');
  }

  private term(domain: 'armor' | 'weapon' | 'property', value: string): string {
    return this.cap(term(this.i18n.language(), domain, value));
  }

  private cap(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
}

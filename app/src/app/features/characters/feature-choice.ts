import { Component, computed, inject, input, output, resource, signal } from '@angular/core';

import { DataTextService } from '../../core/i18n/data-text.service';
import { TranslatePipe } from '../../core/i18n/i18n.service';
import { Spell } from '../../core/models/compendium';
import { eligibleWeapons } from '../../core/rules/class-picks';
import { RulesDataService } from '../../core/rules/rules-data.service';
import { SpeciesPick } from '../../core/rules/species-picks';
import { SheetFeatureChoice } from '../../core/rules/sheet';
import { InfoDialog } from '../../shared/info-dialog';
import { MarkdownPipe } from '../../shared/markdown.pipe';
import { SpellLinksPipe } from '../../shared/spell-links/spell-links.pipe';
import { TraitPicks } from '../../shared/trait-picks';
import { briefText } from '../../shared/trait-choice';
import { Choice, ChoiceItem } from '../../shared/wizard/choice';

/**
 * What a class or subclass feature lets the player choose, under the feature on the sheet: one of
 * its options (Divine Order: Protector or Thaumaturge; Hunter's Prey...) and the picks inside it
 * (a skill, a damage type, a cantrip). It only reports the change; the sheet stores it in
 * `choices.traitChoices` / `choices.traitPicks` and computes the sheet again.
 */
@Component({
  selector: 'app-feature-choice',
  imports: [TranslatePipe, MarkdownPipe, SpellLinksPipe, InfoDialog, TraitPicks, Choice],
  template: `
    @let c = choice();
    @if (c.options?.length) {
      <div class="options" [attr.data-testid]="'feature-choice-' + c.key">
        <p class="caption">
          {{ 'sheetx.featureChoice.pick' | t }}
          @if (!c.chosen) {
            <strong class="missing">{{ 'sheetx.featureChoice.missing' | t }}</strong>
          }
        </p>
        @if (c.optionRest) {
          <p class="hint">{{ 'sheetx.featureChoice.rest.' + c.optionRest | t }}</p>
        }
        <app-choice
          [items]="optionItems()"
          [selected]="chosenList()"
          [label]="'sheetx.featureChoice.pick' | t"
          (picked)="onOption($event.id, $event.on)"
        />
        @if (fullOptions().length) {
          <button type="button" class="btn-ghost more" (click)="moreOpen.set(true)">
            {{ 'picker.more' | t }}
          </button>
          <app-info-dialog [(open)]="moreOpen" [title]="'sheetx.featureChoice.pick' | t">
            @for (o of fullOptions(); track o.name) {
              <h4>{{ o.name }}</h4>
              <div class="md" [innerHTML]="o.text | markdown | spellLinks"></div>
            }
          </app-info-dialog>
        }
      </div>
    }
    @for (p of c.picks; track p.key) {
      <app-trait-picks
        [pick]="p"
        [spells]="spells()"
        [weapons]="weaponsFor(p)"
        [level]="level()"
        [compact]="true"
        (changed)="picked.emit({ key: p.key, values: $event })"
      />
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--space-2);
      margin-top: var(--space-2);
    }
    .options {
      display: grid;
      gap: var(--space-2);
      margin: 0;
      padding: var(--space-2) var(--space-3);
      border: 1px dashed var(--line);
      border-radius: var(--radius-md);
    }
    .caption {
      margin: 0;
      font-weight: 700;
    }
    .missing {
      margin-left: var(--space-2);
      color: var(--danger);
    }
    .hint {
      margin: 0;
      font-size: var(--fs-sm);
      color: var(--ink-soft);
    }
    .full h4 {
      margin: 0.5rem 0 0.2rem;
    }
  `,
})
export class FeatureChoice {
  protected readonly moreOpen = signal(false);
  private readonly dataText = inject(DataTextService);
  private readonly rules = inject(RulesDataService);
  private readonly data = resource({ loader: () => this.rules.load() });

  readonly choice = input.required<SheetFeatureChoice>();
  readonly spells = input<readonly Spell[]>([]);
  readonly level = input(1);
  readonly chose = output<{ key: string; option: string }>();
  readonly picked = output<{ key: string; values: string[] }>();

  /** The options, translated; each card shows a short summary of its text. */
  protected readonly optionItems = computed<ChoiceItem[]>(() =>
    (this.choice().options ?? []).map((o) => ({
      id: o.name,
      name: this.dataText.text(o.name),
      detail: briefText(this.dataText.text(o.text)).short,
    })),
  );

  /** Options whose text is cut on their card: the full text is shown below the list. */
  protected readonly fullOptions = computed(() =>
    (this.choice().options ?? [])
      .filter((o) => briefText(this.dataText.text(o.text)).cut)
      .map((o) => ({ name: this.dataText.text(o.name), text: this.dataText.text(o.text) })),
  );

  protected readonly chosenList = computed(() => {
    const chosen = this.choice().chosen;
    return chosen ? [chosen] : [];
  });

  /**
   * The weapons a Kensei Weapons pick may take, without the ones picked in the feature's other
   * slots (each one is "another type of weapon"). Other picks: none needed.
   */
  protected weaponsFor(p: SpeciesPick): string[] {
    if (!p.pick.weapons) return [];
    const taken = new Set(
      this.choice()
        .picks.filter((o) => o !== p && o.pick.weapons)
        .flatMap((o) => o.picked),
    );
    return eligibleWeapons(p.pick, this.data.value()?.items.values() ?? []).filter(
      (w) => !taken.has(w),
    );
  }

  protected onOption(option: string, on: boolean): void {
    if (on) this.chose.emit({ key: this.choice().key, option });
  }
}

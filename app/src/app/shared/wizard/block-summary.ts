import { Component, computed, input } from '@angular/core';

import { Character } from '../../core/models/character';
import { DataNamePipe, DataTextPipe } from '../../core/i18n/data-text.service';
import { TermDomain, TermPipe, term } from '../../core/i18n/glossary';
import { TranslatePipe } from '../../core/i18n/i18n.service';
import { Sheet, SheetFeature } from '../../core/rules/sheet';
import { ABILITIES } from '../../core/rules/tables';
import { MarkdownPipe } from '../markdown.pipe';
import { useWizardTexts } from './wizard-texts';

/** A choice made in the block: what was picked and what was left (already translated). */
export interface BlockChoice {
  label: string;
  chosen: string[];
  notChosen: string[];
}

/**
 * The screen that closes a block of the creation wizard (species, background, classes): all that
 * block gave the character, read from the computed sheet, and each choice with the option picked
 * and the ones left. Read only.
 */
@Component({
  selector: 'app-block-summary',
  imports: [TranslatePipe, DataNamePipe, DataTextPipe, TermPipe, MarkdownPipe],
  template: `
    @let s = sheet();
    <div class="block">
      @switch (block()) {
        @case ('species') {
          <dl class="facts">
            <dt>{{ 'create.species' | t }}</dt>
            <dd>{{ s.species | dataName }}</dd>
            <dt>{{ 'sheet.size' | t }}</dt>
            <dd>{{ character().size || s.size.join(' / ') | term: 'size' }}</dd>
            <dt>{{ 'sheet.speed' | t }}</dt>
            <dd>{{ speeds() }}</dd>
            @if (s.darkvision) {
              <dt>{{ 'sheet.darkvision' | t }}</dt>
              <dd>{{ s.darkvision }} ft</dd>
            }
            <dt>{{ 'sheet.languages' | t }}</dt>
            <dd>{{ languages() }}</dd>
          </dl>
        }
        @case ('background') {
          <dl class="facts">
            <dt>{{ 'create.background' | t }}</dt>
            <dd>{{ s.background | dataName }}</dd>
            <dt>{{ 'create.backgroundIncreases' | t }}</dt>
            <dd>{{ increases() || '—' }}</dd>
            <dt>{{ 'sheet.skills' | t }}</dt>
            <dd>{{ skills() || '—' }}</dd>
            @if (s.proficiencies.tools.length) {
              <dt>{{ 'picker.tool' | t }}</dt>
              <dd>{{ tools() }}</dd>
            }
          </dl>
        }
        @case ('class') {
          <dl class="facts">
            @for (k of s.classes; track k.id) {
              <dt>{{ k.name | dataName }} {{ k.level }}</dt>
              <dd>{{ k.subclass ? (k.subclass | dataName) : '—' }}</dd>
            }
            <dt>{{ 'wizard.block.hp' | t }}</dt>
            <dd>{{ s.hitPoints.max }} · {{ hitDice() }}</dd>
            <dt>{{ 'sheet.savingThrows' | t }}</dt>
            <dd>{{ saves() }}</dd>
            <dt>{{ 'sheet.skills' | t }}</dt>
            <dd>{{ skills() || '—' }}</dd>
            @if (s.proficiencies.armor.length) {
              <dt>{{ 'sheet.armor' | t }}</dt>
              <dd>{{ armor() }}</dd>
            }
            @if (s.proficiencies.weapons.length) {
              <dt>{{ 'sheet.weapons' | t }}</dt>
              <dd>{{ weapons() }}</dd>
            }
            @for (sc of s.spellcasting.classes; track sc.classId) {
              <dt>{{ 'wizard.block.spellcasting' | t }}</dt>
              <dd>
                {{ 'ability.' + sc.ability | t }} ·
                {{ 'wizard.summary.spellDc' | t: { dc: sc.saveDc, attack: signed(sc.attack) } }}
              </dd>
            }
          </dl>
        }
      }

      @if (choices().length) {
        <h3>{{ 'wizard.block.choices' | t }}</h3>
        <ul class="choices">
          @for (ch of choices(); track $index) {
            <li>
              <span class="label">{{ ch.label }}</span>
              <span class="chosen">✓ {{ ch.chosen.join(', ') || '—' }}</span>
              @if (ch.notChosen.length) {
                <span class="left"
                  >{{ 'wizard.block.notChosen' | t }}: {{ ch.notChosen.join(', ') }}</span
                >
              }
            </li>
          }
        </ul>
      }

      @if (features().length) {
        <h3>{{ 'sheet.features' | t }}</h3>
        <ul class="features">
          @for (f of features(); track $index) {
            <li>
              <details>
                <summary>
                  @if (block() === 'class') {
                    <span class="lv">{{ f.level }}</span>
                  }
                  {{ f.name | dataName }}
                  @if (f.source.type === 'feat') {
                    <small>({{ 'picker.feat' | t }})</small>
                  }
                </summary>
                <div class="md" [innerHTML]="f.description | dataText | markdown"></div>
              </details>
            </li>
          }
        </ul>
      }
    </div>
  `,
  styles: `
    .block {
      display: grid;
      gap: var(--space-3);
    }
    .facts {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--space-1) var(--space-3);
      margin: 0;
    }
    dt {
      font-weight: 600;
    }
    dd {
      margin: 0;
    }
    h3 {
      margin: 0;
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
      display: grid;
      gap: var(--space-1);
    }
    .choices li {
      display: grid;
    }
    .choices .label {
      font-weight: 600;
    }
    .choices .left {
      font-size: var(--fs-sm);
      color: var(--ink-soft);
    }
    .features summary {
      min-height: var(--tap);
      display: flex;
      align-items: center;
      gap: var(--space-2);
      cursor: pointer;
    }
    .lv {
      font-family: var(--font-note);
      color: var(--ink-soft);
    }
  `,
})
export class BlockSummary {
  private readonly i18n = useWizardTexts();
  readonly block = input.required<'species' | 'background' | 'class'>();
  readonly sheet = input.required<Sheet>();
  readonly character = input.required<Character>();
  /** The choices of the block, with what was picked and what was left. */
  readonly choices = input<readonly BlockChoice[]>([]);

  private readonly t = (k: string) => this.i18n.t(k as never);
  private readonly g = (domain: TermDomain, v: string) => term(this.i18n.language(), domain, v);

  /** The traits/features the block gave: species (and its feat), background feat, classes. */
  protected readonly features = computed<SheetFeature[]>(() => {
    const b = this.block();
    const c = this.character();
    const speciesFeat = c.choices.featSlots.find((s) => s.slot === 'species')?.featId;
    const bgFeat = this.sheet().background ? 'background' : null;
    return this.sheet().features.filter((f) => {
      if (b === 'species')
        return (
          f.source.type === 'species' || (f.source.type === 'feat' && f.source.id === speciesFeat)
        );
      if (b === 'background')
        return (
          f.source.type === 'background' ||
          (f.source.type === 'feat' && !!bgFeat && this.isBackgroundFeat(f))
        );
      return f.source.type === 'class' || f.source.type === 'subclass';
    });
  });

  private isBackgroundFeat(f: SheetFeature): boolean {
    const slotted = new Set(this.character().choices.featSlots.map((s) => s.featId));
    return !slotted.has(f.source.id);
  }

  protected readonly speeds = computed(() =>
    Object.entries(this.sheet().speed)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => (k === 'walk' ? `${v} ft` : `${this.g('speed', k)} ${v} ft`))
      .join(' · '),
  );
  protected readonly languages = computed(() =>
    this.sheet()
      .languages.map((l) => this.g('language', l))
      .join(', '),
  );
  protected readonly skills = computed(() =>
    this.sheet()
      .skills.filter((s) => s.proficiency === 'full' || s.proficiency === 'expertise')
      .map((s) => this.t('skill.' + s.id) + (s.proficiency === 'expertise' ? ' ★' : ''))
      .join(', '),
  );
  protected readonly tools = computed(() =>
    this.sheet()
      .proficiencies.tools.map((x) => this.g('tool', x))
      .join(', '),
  );
  protected readonly armor = computed(() =>
    this.sheet()
      .proficiencies.armor.map((x) => this.g('armor', x))
      .join(', '),
  );
  protected readonly weapons = computed(() =>
    this.sheet()
      .proficiencies.weapons.map((x) => this.g('weapon', x))
      .join(', '),
  );
  protected readonly saves = computed(() =>
    ABILITIES.filter((a) => this.sheet().savingThrows[a].proficient)
      .map((a) => this.t('ability.' + a))
      .join(', '),
  );
  protected readonly hitDice = computed(() =>
    this.sheet()
      .hitPoints.hitDice.map((h) => `${h.count}d${h.die}`)
      .join(' + '),
  );
  protected readonly increases = computed(() =>
    Object.entries(this.character().background?.abilityIncreases ?? {})
      .filter(([, n]) => !!n)
      .map(([a, n]) => `${this.t('ability.' + a)} +${n}`)
      .join(', '),
  );

  protected signed(n: number): string {
    return n >= 0 ? `+${n}` : `${n}`;
  }
}

import { Component, computed, inject, input, output, signal } from '@angular/core';

import { ALL_TOOLS, TOOL_GROUPS } from '../core/creation/creation-rules';
import { DataTextService } from '../core/i18n/data-text.service';
import { term } from '../core/i18n/glossary';
import { I18nService, TranslatePipe } from '../core/i18n/i18n.service';
import { Spell } from '../core/models/compendium';
import { togglePick } from '../core/rules/feat-effects';
import { SpeciesPick, WEAPON_PREFIX } from '../core/rules/species-picks';
import { SKILL_ABILITY } from '../core/rules/tables';
import { SKILL_IDS } from '../core/rules/trait-choices';
import { InfoDialog } from './info-dialog';
import { MarkdownPipe } from './markdown.pipe';
import { SpellLinksPipe } from './spell-links/spell-links.pipe';
import { ENTRY_FACETS } from './picker/entry-facets';
import { Picker } from './picker/picker';
import { briefText } from './trait-choice';
import { Choice, ChoiceItem } from './wizard/choice';

/** An option of an 'option' pick as shown: translated name and text. */
export interface PickOptionLabel {
  label: string;
  text: string;
}

/**
 * One pick inside a species trait (core/rules/species-picks.ts): skills, a damage type, tools,
 * weapons or tools, a cantrip (the same card picker with filters and "See more" the feats use), or
 * some of a trait's named options. It only reports the new list of values; the screen stores it in
 * `choices.traitPicks[pick.key]`. Values the character already has from elsewhere (`had`) are
 * marked, and can't be picked when the text asks for something new.
 *
 * Every choice is an `app-choice` (one card per option, several with `max` = the count); the
 * cantrip keeps its spell picker.
 */
@Component({
  selector: 'app-trait-picks',
  imports: [TranslatePipe, MarkdownPipe, SpellLinksPipe, InfoDialog, Picker, Choice],
  template: `
    @let p = pick();
    <div class="trait-pick" [attr.data-testid]="'trait-pick-' + p.key">
      <p class="caption">{{ caption() }}</p>
      @if (p.pick.rest && !compact()) {
        <p class="hint">{{ 'traitpick.rest.' + p.pick.rest | t }}</p>
      }
      @if (p.pick.notHad) {
        <p class="hint">{{ 'traitpick.notHad' | t }}</p>
      }
      @if (p.pick.replaces) {
        <p class="hint">{{ 'traitpick.replaces' | t: { spell: spellName(p.pick.replaces) } }}</p>
      }
      @switch (p.pick.kind) {
        @case ('cantrip') {
          <p class="count">{{ p.picked.length }} / {{ p.count }}</p>
          <app-picker
            [multiple]="p.count > 1"
            [items]="cantrips()"
            [facets]="spellFacets"
            [selected]="p.picked"
            [marks]="cantripMarks()"
            [label]="caption()"
            (picked)="pickCantrip($event.id, $event.on)"
          />
        }
        @case ('option') {
          <app-choice
            [multiple]="multi()"
            [max]="p.count"
            [items]="optionItems()"
            [selected]="p.picked"
            [label]="caption()"
            (picked)="toggle($event.id, $event.on)"
          />
          @if (fullOptions().length) {
            <button type="button" class="btn-ghost more" (click)="moreOpen.set(true)">
              {{ 'picker.more' | t }}
            </button>
            <app-info-dialog [(open)]="moreOpen" [title]="caption()">
              @for (o of fullOptions(); track o.name) {
                <h4>{{ o.label }}</h4>
                <div class="md" [innerHTML]="o.text | markdown | spellLinks"></div>
              }
            </app-info-dialog>
          }
        }
        @case ('form') {
          <app-choice
            [items]="formItems()"
            [selected]="p.picked"
            [label]="caption()"
            (picked)="toggle($event.id, $event.on)"
          />
        }
        @case ('skill') {
          <app-choice
            [multiple]="multi()"
            [max]="p.count"
            [items]="skillItems()"
            [selected]="p.picked"
            [label]="caption()"
            (picked)="toggle($event.id, $event.on)"
          />
        }
        @case ('resistance') {
          <app-choice
            [multiple]="multi()"
            [max]="p.count"
            [items]="resistanceItems()"
            [selected]="p.picked"
            [label]="caption()"
            (picked)="toggle($event.id, $event.on)"
          />
        }
        @case ('tool') {
          @if (p.pick.group) {
            <app-choice
              [multiple]="multi()"
              [max]="p.count"
              [items]="groupItems()"
              [selected]="p.picked"
              [label]="caption()"
              (picked)="toggle($event.id, $event.on)"
            />
          } @else {
            <app-choice
              [multiple]="multi()"
              [max]="p.count"
              [items]="slotItems()"
              [otherLabel]="otherLabel()"
              [selected]="p.picked"
              [label]="caption()"
              (picked)="toggle($event.id, $event.on)"
            />
          }
        }
        @default {
          <app-choice
            [multiple]="multi()"
            [max]="p.count"
            [items]="slotItems()"
            [otherLabel]="otherLabel()"
            [selected]="p.picked"
            [label]="caption()"
            (picked)="toggle($event.id, $event.on)"
          />
        }
      }
    </div>
  `,
  styles: `
    .trait-pick {
      min-width: 0;
      display: grid;
      gap: 0.4rem;
    }
    .caption {
      margin: 0;
      font-weight: 600;
    }
    .count {
      margin: 0;
      font-family: var(--font-note);
      color: var(--ink-soft);
    }
    .hint {
      margin: 0;
      font-size: 0.9em;
      opacity: 0.85;
    }
    .full h4 {
      margin: 0.5rem 0 0.2rem;
    }
  `,
})
export class TraitPicks {
  protected readonly moreOpen = signal(false);
  readonly pick = input.required<SpeciesPick>();
  /** Every spell (for a cantrip pick). */
  readonly spells = input<readonly Spell[]>([]);
  /**
   * Names of the weapons that can be picked (simple and martial, not magic); for the 'weapon-*'
   * picks, the allowed ones as "weapon:<name>" values (class-picks.ts' `eligibleWeapons`).
   */
  readonly weapons = input<readonly string[]>([]);
  /** Values the character already has from elsewhere (species-picks.ts' `hadValues`). */
  readonly had = input<ReadonlySet<string>>(new Set());
  readonly level = input(1);
  /** Translated names/texts of an 'option' pick's options, by English name. */
  readonly labels = input<Readonly<Record<string, PickOptionLabel>>>({});
  /** Inside the rest dialog: no reminder that it can be changed on rests. */
  readonly compact = input(false);
  readonly changed = output<string[]>();

  private readonly dataText = inject(DataTextService);
  private readonly i18n = inject(I18nService);

  protected readonly allSkills = [...SKILL_IDS];
  protected readonly spellFacets = ENTRY_FACETS.spell.filter((k) => k !== 'level');

  protected readonly traitName = computed(() => this.dataText.shortName(this.pick().trait));
  /** The question of the pick, as the caption and the accessible name of its list. */
  protected readonly caption = computed(() =>
    this.i18n.t(`create.traitPick.${this.pick().pick.kind}` as never, {
      trait: this.traitName(),
      count: this.pick().count,
    }),
  );
  /** More than one to choose: a multiple list with a counter (otherwise a single choice). */
  protected readonly multi = computed(() => this.pick().count > 1);

  protected readonly cantrips = computed(() => {
    const p = this.pick().pick;
    return this.spells().filter(
      (s) =>
        (p.levels ? p.levels.includes(s.level) : p.spellLevels === 'any' || s.level === 0) &&
        (p.from
          ? p.from.includes(s.id)
          : (!p.lists || p.lists.some((l) => s.classes.includes(l))) &&
            (!p.schools || p.schools.includes(s.school.toLowerCase()))),
    );
  });

  protected readonly cantripMarks = computed(() => {
    const out: Record<string, string> = {};
    const note = this.i18n.t('traitpick.had');
    for (const id of this.had()) out[id] = note;
    return out;
  });

  /** Options of an 'option' pick: a level they need above the character's is greyed. */
  protected readonly optionItems = computed<ChoiceItem[]>(() =>
    (this.pick().options ?? []).map((o) => {
      const locked = o.level > this.level();
      return {
        id: o.name,
        name: this.optionLabel(o.name),
        detail: briefText(this.optionText(o.name, o.text)).short,
        locked,
        mark: locked ? this.i18n.t('traitpick.level', { level: o.level }) : undefined,
      };
    }),
  );

  /** The options whose text is cut on their card: the full text is shown below the list. */
  protected readonly fullOptions = computed(() =>
    (this.pick().options ?? [])
      .filter((o) => briefText(this.optionText(o.name, o.text)).cut)
      .map((o) => ({
        name: o.name,
        label: this.optionLabel(o.name),
        text: this.optionText(o.name, o.text),
      })),
  );

  protected readonly formItems = computed<ChoiceItem[]>(() =>
    (this.pick().pick.from ?? []).map((o) => ({
      id: o,
      name: this.i18n.t(`traitpick.form.${o}` as never),
    })),
  );

  protected readonly skillItems = computed<ChoiceItem[]>(() =>
    (this.pick().pick.from ?? this.allSkills).map((o) => this.skillItem(o)),
  );

  /** A skill card, listed under the ability it uses. */
  private skillItem(id: string, detail?: string): ChoiceItem {
    return {
      ...this.valueItem(id, this.i18n.t(`skill.${id}` as never), detail),
      group: SKILL_ABILITY[id],
    };
  }

  /** Mixed skill + tool lists: the tools go after the skills, under their own heading. */
  protected readonly otherLabel = computed(() =>
    this.pick().pick.kind === 'skill-or-tool' ? this.i18n.t('featchoice.group.tools') : '',
  );

  protected readonly resistanceItems = computed<ChoiceItem[]>(() =>
    (this.pick().pick.from ?? []).map((o) =>
      this.valueItem(o, term(this.i18n.language(), 'damage', o)),
    ),
  );

  protected readonly groupItems = computed<ChoiceItem[]>(() =>
    (TOOL_GROUPS[this.pick().pick.group ?? ''] ?? []).map((o) =>
      this.valueItem(o, term(this.i18n.language(), 'tool', o)),
    ),
  );

  /** The lists of the mixed picks (skills, weapons, tools as the pick allows), one card each. */
  protected readonly groups = computed(() => {
    const kind = this.pick().pick.kind;
    const out: { label: string; values: string[] }[] = [];
    // Kensei Weapons: only weapons, the list already filtered ("weapon:<name>" values)
    if (kind === 'weapon-melee' || kind === 'weapon-ranged' || kind === 'weapon-any')
      return [{ label: 'traitpick.group.weapons', values: [...this.weapons()] }];
    if (kind === 'skill-or-tool')
      out.push({ label: 'featchoice.group.skills', values: [...SKILL_IDS] });
    if (kind === 'weapon-or-tool')
      out.push({
        label: 'traitpick.group.weapons',
        values: this.weapons().map((w) => `${WEAPON_PREFIX}${w}`),
      });
    out.push({ label: 'featchoice.group.tools', values: ALL_TOOLS });
    return out;
  });

  protected readonly slotItems = computed<ChoiceItem[]>(() => {
    const seen = new Set<string>();
    const out: ChoiceItem[] = [];
    // skills + tools: the skills under their ability, the tools under their own heading
    const skillGroups = this.pick().pick.kind === 'skill-or-tool';
    for (const g of this.groups()) {
      for (const v of g.values) {
        if (seen.has(v)) continue;
        seen.add(v);
        out.push(
          skillGroups && SKILL_IDS.has(v)
            ? this.skillItem(v)
            : this.valueItem(
                v,
                this.valueLabel(v),
                skillGroups ? undefined : this.i18n.t(g.label as never),
              ),
        );
      }
    }
    return out;
  });

  /**
   * A value as a card: greyed when the text asks for something new and the character has it
   * (`notHad`), marked when the character already has it.
   */
  private valueItem(value: string, name: string, detail?: string): ChoiceItem {
    const had = this.had().has(value);
    return {
      id: value,
      name,
      detail,
      locked: !this.pick().picked.includes(value) && !!this.pick().pick.notHad && had,
      mark: had ? this.i18n.t('traitpick.had') : undefined,
    };
  }

  protected valueLabel(v: string): string {
    if (SKILL_IDS.has(v)) return this.i18n.t(`skill.${v}` as never);
    if (v.startsWith(WEAPON_PREFIX)) return this.dataText.shortName(v.slice(WEAPON_PREFIX.length));
    return this.dataText.shortName(v);
  }

  protected optionLabel(name: string): string {
    return this.labels()[name]?.label ?? this.dataText.shortName(name);
  }

  protected optionText(name: string, text: string): string {
    return this.labels()[name]?.text ?? this.dataText.text(text);
  }

  protected spellName(id: string): string {
    const sp = this.spells().find((s) => s.id === id);
    return this.dataText.shortName(sp?.name ?? id);
  }

  protected toggle(value: string, on: boolean): void {
    const p = this.pick();
    // a single pick: the new value replaces the old one
    if (p.count === 1 && on) return this.changed.emit([value]);
    this.changed.emit(togglePick(p.picked, value, on, p.count));
  }

  protected pickCantrip(id: string, on: boolean): void {
    this.toggle(id, on);
  }
}

/**
 * A picked value as shown on the sheet and in the rest dialog: a skill, tool, weapon, damage type,
 * cantrip, option or ability, in the current language.
 */
export function pickValueLabel(
  i18n: I18nService,
  dataText: DataTextService,
  spellName: (id: string) => string | undefined,
  kind: string,
  value: string,
): string {
  if (kind === 'ability') return i18n.t(`ability.${value}` as never);
  if (kind === 'form') return i18n.t(`traitpick.form.${value}` as never);
  if (SKILL_IDS.has(value) && kind !== 'cantrip') return i18n.t(`skill.${value}` as never);
  if (kind === 'resistance') return term(i18n.language(), 'damage', value);
  if (kind === 'cantrip') return dataText.shortName(spellName(value) ?? value);
  if (value.startsWith(WEAPON_PREFIX)) return dataText.shortName(value.slice(WEAPON_PREFIX.length));
  if (kind === 'option') return dataText.shortName(value);
  return term(i18n.language(), 'tool', value);
}

import { Component, computed, inject, input, output } from '@angular/core';

import {
  ALL_TOOLS,
  RARE_LANGUAGES,
  STANDARD_LANGUAGES,
  TOOL_GROUPS,
} from '../core/creation/creation-rules';
import { DataTextService } from '../core/i18n/data-text.service';
import { TermDomain, term } from '../core/i18n/glossary';
import { TranslatePipe, TranslationKey } from '../core/i18n/i18n.service';
import { FeatChoice } from '../core/models/character';
import { Spell } from '../core/models/compendium';
import {
  FeatSource,
  PickContext,
  PickRule,
  SPELL_ABILITIES,
  abilityRule,
  featList,
  featPicks,
  featRules,
  pickable,
  siberysSpellIds,
  togglePick,
} from '../core/rules/feat-effects';
import { SKILL_ABILITY } from '../core/rules/tables';
import { ENTRY_FACETS } from './picker/entry-facets';
import { Picker } from './picker/picker';
import { Choice, ChoiceItem } from './wizard/choice';
import { useWizardTexts } from './wizard/wizard-texts';

/** A tap on an app-choice card: the id and whether it is now chosen. */
type Tap = { id: string; on: boolean };

/**
 * What a feat asks the player to choose: the spellcasting ability, the spell list, the cantrips
 * and spell, skills and tools, a language, a damage type. Shows nothing for a feat without choices.
 * It only reports the new choice; the screen stores it (character.choices.featChoices).
 *
 * Short options are app-choice (N picks of the same kind are one multiple choice with max N);
 * spell lists are app-picker (docs/creador-estandares.md).
 */
@Component({
  selector: 'app-feat-choices',
  imports: [TranslatePipe, Picker, Choice],
  template: `
    @if (shown()) {
      <fieldset class="feat-choices" [attr.data-testid]="'feat-choices-' + source().key">
        <legend>{{ 'featchoice.title' | t: { feat: featName() } }}</legend>

        @if (abilityNeeded()) {
          <div class="slot" data-testid="feat-ability">
            <h3>{{ 'featchoice.ability' | t }}</h3>
            <app-choice
              [items]="abilityItems()"
              [selected]="abilitySelected()"
              [label]="'featchoice.ability' | t"
              (picked)="pickAbility($event)"
            />
          </div>
        }

        @if (picks().list && !source().fixedList) {
          <div class="slot" data-testid="feat-list">
            <h3>{{ 'featchoice.list' | t }}</h3>
            <app-choice
              [items]="listItems()"
              [selected]="listSelected()"
              [label]="'featchoice.list' | t"
              (picked)="pickList($event)"
            />
          </div>
        } @else if (list(); as l) {
          <p class="hint">{{ 'featchoice.listFixed' | t: { list: listLabel(l) } }}</p>
        }

        @if (picks().cantrips; as cr) {
          <div class="spell-pick" data-testid="feat-cantrips">
            <h3 [class.issue]="cantripsPicked() > cr.count">
              {{ 'sheet.cantrips' | t }} ({{ cantripsPicked() }} / {{ cr.count }})
            </h3>
            @if (listMissing()) {
              <p class="hint">{{ 'featchoice.pickListFirst' | t }}</p>
            } @else {
              <app-picker
                multiple
                [items]="cantripOptions()"
                [facets]="spellFacets"
                [selected]="cv().cantrips ?? []"
                [label]="'sheet.cantrips' | t"
                (picked)="pickCantrip($event.id, $event.on)"
              />
            }
          </div>
        }

        @if (picks().school) {
          <div class="slot" data-testid="feat-school">
            <h3>{{ 'featchoice.school' | t }}</h3>
            <app-choice
              [items]="schoolItems()"
              [selected]="schoolSelected()"
              [label]="'featchoice.school' | t"
              (picked)="pickSchool($event)"
            />
          </div>
        }

        @if (picks().spell; as sp) {
          <div class="spell-pick" data-testid="feat-spell">
            <h3>
              @if (sp.maxLevel !== undefined) {
                {{ 'featchoice.spellUpTo' | t: { level: sp.maxLevel } }}
              } @else {
                {{ 'featchoice.spell' | t: { level: levelOf(sp) } }}
              }
            </h3>
            @if (sp.table) {
              <p class="hint">{{ 'featchoice.tableHint' | t }}</p>
            }
            @if (blockedKey(sp); as blocked) {
              <p class="hint">{{ blocked | t }}</p>
            } @else {
              <app-picker
                [items]="spellOptions()"
                [facets]="spellFacets"
                [selected]="cv().spell ? [cv().spell!] : []"
                [label]="'featchoice.spell' | t: { level: levelOf(sp) }"
                (picked)="set({ spell: $event.id })"
              />
            }
          </div>
        }

        @if (picks().signature; as sg) {
          <div class="spell-pick" data-testid="feat-signature">
            <h3>{{ 'featchoice.signature' | t: { level: levelOf(sg) } }}</h3>
            @if (blockedKey(sg); as blocked) {
              <p class="hint">{{ blocked | t }}</p>
            } @else {
              <app-picker
                [items]="signatureOptions()"
                [facets]="spellFacets"
                [selected]="cv().signature ? [cv().signature!] : []"
                [label]="'featchoice.signature' | t: { level: levelOf(sg) }"
                (picked)="set({ signature: $event.id })"
              />
            }
          </div>
        }

        @if (skillOrToolCount() > 0) {
          <div class="slot" data-testid="feat-skill-or-tool">
            <h3>{{ 'featchoice.skillOrToolN' | t: { n: skillOrToolCount() } }}</h3>
            <app-choice
              multiple
              [max]="skillOrToolCount()"
              [items]="skillOrToolItems()"
              [otherLabel]="'featchoice.group.tools' | t"
              [otherLabel]="'featchoice.group.tools' | t"
              [selected]="skillOrToolSelected()"
              [label]="'featchoice.skillOrToolN' | t: { n: skillOrToolCount() }"
              (picked)="pickSkillOrTool($event)"
            />
          </div>
        }

        @if (skillCount() > 0) {
          <div class="slot" data-testid="feat-skill">
            <h3>{{ 'featchoice.skillsN' | t: { n: skillCount() } }}</h3>
            <app-choice
              multiple
              [max]="skillCount()"
              [items]="skillItems()"
              [selected]="cv().skills ?? []"
              [label]="'featchoice.skillsN' | t: { n: skillCount() }"
              (picked)="pickSkill($event)"
            />
          </div>
        }

        @if (toolCount() > 0) {
          <div class="slot" data-testid="feat-tool">
            <h3>{{ 'featchoice.toolsN' | t: { n: toolCount() } }}</h3>
            <app-choice
              multiple
              [max]="toolCount()"
              [items]="toolItems()"
              [selected]="cv().tools ?? []"
              [label]="'featchoice.toolsN' | t: { n: toolCount() }"
              (picked)="pickTool($event)"
            />
          </div>
        }

        @if (picks().language; as lang) {
          <div class="slot" data-testid="feat-language">
            <h3>{{ 'featchoice.language' | t: { lang: languageLabel(lang) } }}</h3>
            <app-choice
              [items]="languageItems()"
              [selected]="languageSelected()"
              [label]="'featchoice.language' | t: { lang: languageLabel(lang) }"
              (picked)="pickLanguage($event)"
            />
          </div>
        }

        @if (picks().resistance; as rs) {
          <div class="slot" data-testid="feat-resistance">
            <h3>{{ 'featchoice.resistance' | t }}</h3>
            <app-choice
              [multiple]="rs.count > 1"
              [max]="rs.count > 1 ? rs.count : null"
              [items]="resistanceItems()"
              [selected]="resistanceSelected()"
              [label]="'featchoice.resistance' | t"
              (picked)="pickResistance($event)"
            />
          </div>
        }
      </fieldset>
    }
  `,
  styles: `
    .feat-choices {
      display: grid;
      gap: var(--space-2);
    }
    .slot,
    .spell-pick {
      display: grid;
      gap: var(--space-2);
    }
    .slot h3,
    .spell-pick h3 {
      margin: 0;
    }
  `,
})
export class FeatChoices {
  readonly source = input.required<FeatSource>();
  readonly choice = input<FeatChoice | undefined>(undefined);
  readonly spells = input<readonly Spell[]>([]);
  /** Spell lists of the character's casting classes (casterSpellLists in engine.ts). */
  readonly casterLists = input<readonly string[]>([]);
  /** The text doesn't name the ability and INT/WIS/CHA tie: the player picks it (sheet.featMissing). */
  readonly askAbility = input(false);
  readonly changed = output<FeatChoice>();

  private readonly dataText = inject(DataTextService);
  /** The wizard's texts (the "N elegidos" counter, the slot headings) join the translations. */
  private readonly i18n = useWizardTexts();

  protected readonly abilities = SPELL_ABILITIES;
  protected readonly skills = Object.keys(SKILL_ABILITY);
  protected readonly languages = [...STANDARD_LANGUAGES, ...RARE_LANGUAGES];
  protected readonly allTools = ALL_TOOLS;

  /** Spell facets for a pick: the list and the level are already fixed by the feat. */
  protected readonly spellFacets = ENTRY_FACETS.spell.filter((k) => k !== 'class' && k !== 'level');

  protected readonly picks = computed(() => featPicks(this.source().feat));
  protected readonly featName = computed(() => this.dataText.shortName(this.source().feat.name));
  protected readonly cv = computed(() => this.choice() ?? {});
  protected readonly list = computed(() => featList(this.source(), this.choice()));

  /** Whether the feat's spellcasting ability is for the player to choose. */
  protected readonly abilityNeeded = computed(() => {
    const feat = this.source().feat;
    const p = this.picks();
    return (
      (abilityRule(feat).mode === 'choice' || this.askAbility() || !!this.choice()?.ability) &&
      (featRules(feat).spells.length > 0 || !!p.cantrips || !!p.spell)
    );
  });

  protected readonly shown = computed(() => {
    const p = this.picks();
    return this.abilityNeeded() || Object.keys(p).length > 0;
  });

  protected readonly listMissing = computed(() => !!this.picks().list && !this.list());
  /** Ids of the spells of the feat's own table (Siberys Dragonmark Spells); none for other feats. */
  private readonly tableIds = computed(() => siberysSpellIds(this.source().feat));

  /** "cleric" -> "Clérigo" / "Cleric". */
  protected listLabel(id: string): string {
    return this.dataText.shortName(id[0].toUpperCase() + id.slice(1));
  }

  // -- counts and options -------------------------------------------------------------------

  protected readonly skillOrToolCount = computed(() => this.picks().skillsOrTools ?? 0);
  protected readonly skillCount = computed(() => this.picks().skills?.count ?? 0);
  protected readonly toolCount = computed(() => this.picks().tools?.count ?? 0);

  protected readonly cantripsPicked = computed(() => this.choice()?.cantrips?.length ?? 0);

  protected cantripOptions(): Spell[] {
    const rule = this.picks().cantrips;
    if (!rule || this.listMissing()) return [];
    return pickable(this.spells(), rule, this.list()) as Spell[];
  }

  protected spellOptions(): Spell[] {
    const rule = this.picks().spell;
    if (!rule || this.blockedKey(rule)) return [];
    return pickable(this.spells(), rule, this.list(), this.pickContext()) as Spell[];
  }

  protected signatureOptions(): Spell[] {
    const rule = this.picks().signature;
    if (!rule || this.blockedKey(rule)) return [];
    return pickable(this.spells(), rule, this.list(), this.pickContext()) as Spell[];
  }

  /** The level a spell rule is about: its maximum ("level 7 or lower") or its exact level. */
  protected levelOf(rule: { level?: number; maxLevel?: number }): number {
    return rule.maxLevel ?? rule.level ?? 0;
  }

  /** The translation key of what must be chosen before a spell rule can offer spells; '' if none. */
  protected blockedKey(rule: PickRule): string {
    const p = this.picks();
    if (!rule.lists && !rule.classLists && p.list && !this.list())
      return 'featchoice.pickListFirst';
    if (rule.schoolOfChoice && !this.choice()?.school) return 'featchoice.pickSchoolFirst';
    if (rule.classLists && this.casterLists().length === 0) return 'featchoice.noCaster';
    return '';
  }

  /** What the spell rules are picked among: the list, the school, the casting classes' lists. */
  private pickContext(): PickContext {
    return {
      list: this.list(),
      school: this.choice()?.school ?? null,
      casterLists: this.casterLists(),
      table: this.tableIds(),
    };
  }

  // -- app-choice items and selections (computed: stable references for the child inputs) ---

  /** Items named by a glossary domain (school, tool, language, damage type) in the current language. */
  private termItems(domain: TermDomain, ids: readonly string[]): ChoiceItem[] {
    const language = this.i18n.language();
    return ids.map((id) => ({ id, name: term(language, domain, id) }));
  }

  /** The name of the language a feat asks for, in the current language ("Común", "Common"). */
  protected languageLabel(language: string): string {
    return term(this.i18n.language(), 'language', language);
  }

  private skillItemsOf(ids: readonly string[]): ChoiceItem[] {
    return ids.map((id) => ({
      id,
      name: this.i18n.t(`skill.${id}` as TranslationKey),
      group: SKILL_ABILITY[id],
    }));
  }

  protected readonly abilityItems = computed<ChoiceItem[]>(() =>
    this.abilities.map((a) => ({ id: a, name: this.i18n.t(`ability.${a}` as TranslationKey) })),
  );
  protected readonly abilitySelected = computed(() => {
    const a = this.cv().ability;
    return a ? [a] : [];
  });

  protected readonly listItems = computed<ChoiceItem[]>(() =>
    (this.picks().list ?? []).map((l) => ({ id: l, name: this.listLabel(l) })),
  );
  protected readonly listSelected = computed(() => {
    const l = this.cv().list;
    return l ? [l] : [];
  });

  protected readonly schoolItems = computed(() =>
    this.termItems('school', this.picks().school ?? []),
  );
  protected readonly schoolSelected = computed(() => {
    const s = this.cv().school;
    return s ? [s] : [];
  });

  /** Skilled: skills and tools in one list, as ids "skill:arcana" / "tool:Dice". */
  protected readonly skillOrToolItems = computed<ChoiceItem[]>(() => [
    ...this.skillItemsOf(this.skills).map((i) => ({ ...i, id: `skill:${i.id}` })),
    ...this.termItems('tool', this.allTools).map((i) => ({ ...i, id: `tool:${i.id}` })),
  ]);
  protected readonly skillOrToolSelected = computed(() => [
    ...(this.cv().skills ?? []).map((s) => `skill:${s}`),
    ...(this.cv().tools ?? []).map((t) => `tool:${t}`),
  ]);

  protected readonly skillItems = computed(() =>
    this.skillItemsOf(this.picks().skills?.from ?? this.skills),
  );
  protected readonly toolItems = computed(() => {
    const group = this.picks().tools?.group;
    return this.termItems('tool', group ? (TOOL_GROUPS[group] ?? []) : []);
  });

  protected readonly languageItems = computed(() => this.termItems('language', this.languages));
  protected readonly languageSelected = computed(() => {
    const l = this.cv().languages?.[0];
    return l ? [l] : [];
  });

  protected readonly resistanceItems = computed(() =>
    this.termItems('damage', this.picks().resistance?.from ?? []),
  );
  protected readonly resistanceSelected = computed(() => {
    const c = this.cv();
    if ((this.picks().resistance?.count ?? 1) > 1) return c.resistances ?? [];
    return c.resistance ? [c.resistance] : [];
  });

  // -- changes ----------------------------------------------------------------------------

  protected pickAbility(tap: Tap): void {
    if (tap.on) this.set({ ability: tap.id as FeatChoice['ability'] });
  }

  protected pickSchool(tap: Tap): void {
    // the spells picked from the old school no longer apply
    if (tap.on) this.set({ school: tap.id || undefined, spell: undefined, signature: undefined });
  }

  protected pickList(tap: Tap): void {
    // the spells picked from another list no longer apply
    if (tap.on) this.set({ list: tap.id || undefined, cantrips: [], spell: undefined });
  }

  protected pickLanguage(tap: Tap): void {
    if (!tap.on) return;
    const list = [...(this.cv().languages ?? [])];
    list[0] = tap.id;
    this.set({ languages: list.filter(Boolean) });
  }

  protected pickResistance(tap: Tap): void {
    const rs = this.picks().resistance;
    if (!rs) return;
    if (rs.count <= 1) {
      if (tap.on) this.set({ resistance: tap.id });
      return;
    }
    this.set({ resistances: togglePick(this.cv().resistances ?? [], tap.id, tap.on, rs.count) });
  }

  protected pickSkill(tap: Tap): void {
    this.set({ skills: togglePick(this.cv().skills ?? [], tap.id, tap.on, this.skillCount()) });
  }

  protected pickTool(tap: Tap): void {
    this.set({ tools: togglePick(this.cv().tools ?? [], tap.id, tap.on, this.toolCount()) });
  }

  /** Skilled: a tap adds or removes the skill or tool; the count caps the picks. */
  protected pickSkillOrTool(tap: Tap): void {
    const next = togglePick(this.skillOrToolSelected(), tap.id, tap.on, this.skillOrToolCount());
    this.set({
      skills: next.filter((v) => v.startsWith('skill:')).map((v) => v.slice(6)),
      tools: next.filter((v) => v.startsWith('tool:')).map((v) => v.slice(5)),
    });
  }

  /** Ticks or unticks a cantrip; a pick beyond the feat's count is ignored. */
  protected pickCantrip(id: string, on: boolean): void {
    const rule = this.picks().cantrips;
    if (!rule) return;
    this.set({ cantrips: togglePick(this.choice()?.cantrips ?? [], id, on, rule.count) });
  }

  protected set(patch: Partial<FeatChoice>): void {
    const next = { ...(this.choice() ?? {}), ...patch };
    for (const k of Object.keys(next) as (keyof FeatChoice)[])
      if (next[k] === undefined || (Array.isArray(next[k]) && !(next[k] as unknown[]).length))
        delete next[k];
    this.changed.emit(next);
  }
}

import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';

import { Character } from '../../core/models/character';
import { DataNamePipe, DataTextService } from '../../core/i18n/data-text.service';
import { TermDomain, TermPipe, term } from '../../core/i18n/glossary';
import { TranslatePipe } from '../../core/i18n/i18n.service';
import { Sheet, SheetFeature } from '../../core/rules/sheet';
import { ABILITIES } from '../../core/rules/tables';
import { InfoDialog } from '../info-dialog';
import { MarkdownPipe } from '../markdown.pipe';
import { SpellLinksPipe } from '../spell-links/spell-links.pipe';
import { pickValueLabel } from '../trait-picks';
import { briefText } from '../trait-choice';
import { useWizardTexts } from './wizard-texts';

/** A choice made in the block: what was picked and what was left (already translated). */
export interface BlockChoice {
  label: string;
  chosen: string[];
  notChosen: string[];
  /**
   * English name of the feature the choice is made inside (a lineage in its trait, an option of a
   * class feature): it is then shown inside that feature, not in the list of choices.
   */
  feature?: string;
  /**
   * English name of the feat this choice picked: the feat is listed once, with its text (inside
   * `feature` if given, else as a feature of its own), and this choice is not repeated.
   */
  feat?: string;
}

/** What a feature (or feat) shows: its text, what was picked in it and, if any, the feat it grants. */
interface FeatureView {
  name: string;
  level: number | null;
  /** A feat: tagged "(Dote)". */
  feat: boolean;
  brief: string;
  full: string;
  cut: boolean;
  picks: BlockChoice[];
  granted: FeatureView | null;
}

/**
 * The screen that closes a block of the creation wizard (species, background, classes): all that
 * block gave the character, read from the computed sheet, and each choice with the option picked
 * and the ones left. Read only.
 */
@Component({
  selector: 'app-block-summary',
  imports: [
    TranslatePipe,
    DataNamePipe,
    InfoDialog,
    TermPipe,
    MarkdownPipe,
    SpellLinksPipe,
    NgTemplateOutlet,
  ],
  template: `
    @let s = sheet();
    <div class="block">
      @switch (block()) {
        @case ('species') {
          <dl class="facts quad">
            <div>
              <dt>{{ 'create.species' | t }}</dt>
              <dd>{{ s.species | dataName }}</dd>
            </div>
            @if (!sizeListed()) {
              <div>
                <dt>{{ 'sheet.size' | t }}</dt>
                <dd>{{ character().size || s.size.join(' / ') | term: 'size' }}</dd>
              </div>
            }
            <div>
              <dt>{{ 'sheet.speed' | t }}</dt>
              <dd>{{ speeds() }}</dd>
            </div>
            @if (s.darkvision) {
              <div>
                <dt>{{ 'sheet.darkvision' | t }}</dt>
                <dd>{{ s.darkvision }} ft</dd>
              </div>
            }
          </dl>
          <dl class="facts">
            <dt>{{ 'sheet.languages' | t }}</dt>
            <dd>
              {{ fixedLanguages() }}
              @if (chosenLanguages()) {
                · {{ 'wizard.block.langChosen' | t }}: {{ chosenLanguages() }}
              }
            </dd>
          </dl>
        }
        @case ('background') {
          <dl class="facts quad">
            <div>
              <dt>{{ 'create.background' | t }}</dt>
              <dd>{{ s.background | dataName }}</dd>
            </div>
            <div>
              <dt>{{ 'sheet.skills' | t }}</dt>
              <dd>{{ skills() || '—' }}</dd>
            </div>
            @if (s.proficiencies.tools.length) {
              <div>
                <dt>{{ 'picker.tool' | t }}</dt>
                <dd>{{ tools() }}</dd>
              </div>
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

      @if (listed().length) {
        <h3>{{ 'wizard.block.choices' | t }}</h3>
        <ul class="choices">
          @for (ch of listed(); track $index) {
            <li>
              <span class="label">{{ ch.label }}</span>
              <span class="chosen">{{
                ch.chosen.length ? '✓ ' + ch.chosen.join(', ') : ('wizard.block.pending' | t)
              }}</span>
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
              <ng-container
                *ngTemplateOutlet="featureTpl; context: { $implicit: f, nested: false }"
              />
            </li>
          }
        </ul>
      }

      <ng-template #featureTpl let-f let-nested="nested">
        <div class="head">
          @if (f.level !== null) {
            <span class="lv">{{ f.level }}</span>
          }
          <strong>{{ f.name | dataName }}</strong>
          @if (f.feat) {
            <small>({{ 'picker.feat' | t }})</small>
          }
        </div>
        <p class="brief" [innerHTML]="f.brief | spellLinks: 'text'"></p>
        @if (f.cut) {
          <button type="button" class="btn-ghost more" (click)="more.set(f)">
            {{ 'picker.more' | t }}
          </button>
        }
        @for (p of f.picks; track $index) {
          <p class="pick">
            <span class="label">{{ p.label }}:</span>
            @if (p.chosen.length) {
              <span class="chosen"
                >✓ <span [innerHTML]="p.chosen.join(', ') | spellLinks: 'text'"></span
              ></span>
            } @else {
              <span class="chosen">{{ 'wizard.block.pending' | t }}</span>
            }
            @if (p.notChosen.length) {
              <span class="left"
                >{{ 'wizard.block.notChosen' | t }}:
                <span [innerHTML]="p.notChosen.join(', ') | spellLinks: 'text'"></span
              ></span>
            }
          </p>
        }
        @if (f.granted; as g) {
          <div class="granted">
            <ng-container *ngTemplateOutlet="featureTpl; context: { $implicit: g, nested: true }" />
          </div>
        }
      </ng-template>
    </div>
    @if (more(); as f) {
      <app-info-dialog
        [open]="true"
        (openChange)="$event || more.set(null)"
        [title]="f.name | dataName"
      >
        <div class="md" [innerHTML]="f.full | markdown | spellLinks"></div>
      </app-info-dialog>
    }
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
    .quad {
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
      gap: var(--space-2);
    }
    .quad div {
      display: grid;
      align-content: start;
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
    .features > li {
      display: grid;
      gap: var(--space-1);
      padding-block: var(--space-1);
      border-bottom: 1px solid var(--rule, transparent);
    }
    .head {
      display: flex;
      align-items: baseline;
      gap: var(--space-2);
    }
    .brief {
      margin: 0;
    }
    .more summary {
      min-height: var(--tap);
      display: flex;
      align-items: center;
      cursor: pointer;
      color: var(--ink-soft);
    }
    .pick {
      margin: 0;
      display: flex;
      flex-wrap: wrap;
      gap: 0 var(--space-2);
    }
    .pick .label {
      font-weight: 600;
    }
    .pick .left {
      flex-basis: 100%;
      font-size: var(--fs-sm);
      color: var(--ink-soft);
    }
    .granted {
      margin-top: var(--space-1);
      padding-left: var(--space-3);
      border-left: 2px solid var(--ink-soft);
      display: grid;
      gap: var(--space-1);
    }
    .lv {
      font-family: var(--font-note);
      color: var(--ink-soft);
    }
  `,
})
export class BlockSummary {
  protected readonly more = signal<FeatureView | null>(null);
  private readonly i18n = useWizardTexts();
  readonly block = input.required<'species' | 'background' | 'class'>();
  readonly sheet = input.required<Sheet>();
  readonly character = input.required<Character>();
  /** The choices of the block, with what was picked and what was left. */
  readonly choices = input<readonly BlockChoice[]>([]);

  private readonly t = (k: string) => this.i18n.t(k as never);
  private readonly g = (domain: TermDomain, v: string) => term(this.i18n.language(), domain, v);

  private readonly dataText = inject(DataTextService);
  /** The spells of the compendium by id (names), for the cantrips and spells picked. */
  readonly spellNames = input<ReadonlyMap<string, string>>(new Map());

  /** The size is a choice shown in the list of choices: not repeated in the facts. */
  protected readonly sizeListed = computed(() =>
    this.listed().some((c) => c.label === this.t('sheet.size')),
  );
  protected readonly listed = computed(() => this.choices().filter((c) => !c.feature && !c.feat));

  /** The feats (ids) this block lists: the species', the background's or the classes' slots. */
  private blockFeats(): Set<string> {
    const b = this.block();
    const c = this.character();
    const slots = c.choices.featSlots.filter((s) => s.featId);
    const loose = new Set(c.choices.feats);
    const slotted = new Set(slots.map((s) => s.featId));
    const ids = new Set<string>();
    for (const f of this.sheet().features) {
      if (f.source.type !== 'feat') continue;
      const id = f.source.id;
      if (b === 'species' && slots.some((s) => s.slot === 'species' && s.featId === id))
        ids.add(id);
      else if (b === 'background' && !slotted.has(id) && !loose.has(id)) ids.add(id);
      else if (b === 'class' && slots.some((s) => s.slot !== 'species' && s.featId === id))
        ids.add(id);
    }
    return ids;
  }

  /** The key under which a feat's choices are stored (`choices.featChoices`). */
  private featKey(f: SheetFeature): string {
    const c = this.character();
    const slot = c.choices.featSlots.find((s) => s.featId === f.source.id);
    if (slot) return slot.slot;
    return c.choices.feats.includes(f.source.id) ? `feat:${f.source.id}` : 'background';
  }

  private view(f: SheetFeature, picks: BlockChoice[], isFeat: boolean): FeatureView {
    const full = this.dataText.text(f.description);
    const { short, cut } = briefText(full);
    return {
      name: f.name,
      level: !isFeat && this.block() === 'class' ? f.level : null,
      feat: isFeat,
      brief: short,
      full,
      cut,
      picks,
      granted: null,
    };
  }

  private pickLabel(kind: string, value: string): string {
    const names = this.spellNames();
    return pickValueLabel(this.i18n, this.dataText, (id) => names.get(id), kind, value);
  }

  /** What the player picked inside a feature, from the sheet and from the block's own choices. */
  private featurePicks(f: SheetFeature): BlockChoice[] {
    const own = this.choices().filter(
      (c) => c.feature && !c.feat && c.feature.toLowerCase() === f.name.toLowerCase(),
    );
    const out: BlockChoice[] = own.map((c) => ({
      label: c.label,
      chosen: c.chosen,
      notChosen: c.notChosen,
    }));
    for (const ch of f.chosen ?? []) {
      if (ch.kind === 'option' && own.length) continue;
      out.push({
        label: this.t(ch.kind === 'ability' ? 'wizard.block.feat.ability' : 'wizard.block.picked'),
        chosen: ch.values.map((v) => this.pickLabel(ch.kind, v)),
        notChosen: [],
      });
    }
    return out;
  }

  /** The choices a feat asks (casting ability, list, cantrips, skills...), with the missing ones. */
  private featPicks(f: SheetFeature): BlockChoice[] {
    const key = this.featKey(f);
    const ch = this.character().choices.featChoices?.[key] ?? {};
    const out: BlockChoice[] = [];
    const add = (what: string, values: string[], label: (v: string) => string) => {
      if (values.length)
        out.push({
          label: this.t('wizard.block.feat.' + what),
          chosen: values.map(label),
          notChosen: [],
        });
    };
    const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
    const kind = (k: string) => (v: string) => this.pickLabel(k, v);
    add('ability', ch.ability ? [ch.ability] : [], kind('ability'));
    add('list', ch.list ? [cap(ch.list)] : [], (v) => this.dataText.shortName(v));
    add('school', ch.school ? [cap(ch.school)] : [], (v) => this.dataText.shortName(v));
    add('cantrips', ch.cantrips ?? [], kind('cantrip'));
    add('spell', ch.spell ? [ch.spell] : [], kind('cantrip'));
    add('signature', ch.signature ? [ch.signature] : [], kind('cantrip'));
    add('skills', ch.skills ?? [], kind('skill'));
    add('tools', ch.tools ?? [], kind('tool'));
    add('languages', ch.languages ?? [], (v) => this.g('language', v));
    add('resistance', ch.resistances ?? (ch.resistance ? [ch.resistance] : []), kind('resistance'));
    const done = new Set(out.map((o) => o.label));
    const what: Record<string, string> = {
      ability: 'ability',
      list: 'list',
      cantrips: 'cantrips',
      spell: 'spell',
      signature: 'signature',
      school: 'school',
      caster: 'ability',
      proficiencies: 'skills',
      resistance: 'resistance',
    };
    for (const m of this.sheet().featMissing) {
      if (m.key !== key) continue;
      const label = this.t('wizard.block.feat.' + what[m.what]);
      if (!done.has(label)) {
        done.add(label);
        out.push({ label, chosen: [], notChosen: [] });
      }
    }
    return out;
  }

  /** The traits/features the block gave: species (and its feat), background feat, classes. */
  protected readonly features = computed<FeatureView[]>(() => {
    const b = this.block();
    const feats = this.blockFeats();
    const links = this.choices().filter((c) => c.feat && c.feature);
    const out: FeatureView[] = [];
    const byName = new Map<string, FeatureView>();
    const pending: { holder: string; v: FeatureView }[] = [];
    for (const f of this.sheet().features) {
      if (f.source.type === 'feat') {
        if (!feats.has(f.source.id)) continue;
        const v = this.view(f, this.featPicks(f), true);
        const link = links.find((c) => c.feat === f.name);
        if (link) pending.push({ holder: link.feature!.toLowerCase(), v });
        else out.push(v);
        continue;
      }
      const own =
        (b === 'species' && f.source.type === 'species') ||
        (b === 'background' && f.source.type === 'background') ||
        (b === 'class' && (f.source.type === 'class' || f.source.type === 'subclass'));
      if (!own) continue;
      const v = this.view(f, this.featurePicks(f), false);
      byName.set(f.name.toLowerCase(), v);
      out.push(v);
    }
    for (const p of pending) {
      const holder = byName.get(p.holder);
      if (holder && !holder.granted) holder.granted = p.v;
      else out.push(p.v);
    }
    return out;
  });

  protected readonly speeds = computed(() =>
    Object.entries(this.sheet().speed)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => (k === 'walk' ? `${v} ft` : `${this.g('speed', k)} ${v} ft`))
      .join(' · '),
  );
  protected readonly fixedLanguages = computed(() => {
    const picked = this.character().choices.languages;
    return this.sheet()
      .languages.filter((l) => !picked.includes(l))
      .map((l) => this.g('language', l))
      .join(', ');
  });
  protected readonly chosenLanguages = computed(() =>
    this.character()
      .choices.languages.map((l) => this.g('language', l))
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
  protected signed(n: number): string {
    return n >= 0 ? `+${n}` : `${n}`;
  }
}

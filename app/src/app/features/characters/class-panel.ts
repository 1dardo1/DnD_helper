import { Component, computed, inject, input, output } from '@angular/core';

import { DataNamePipe, DataTextService } from '../../core/i18n/data-text.service';
import { term } from '../../core/i18n/glossary';
import { I18nService, TranslatePipe } from '../../core/i18n/i18n.service';
import { Character } from '../../core/models/character';
import { Monster } from '../../core/models/compendium';
import { PlayResource, PlayState, playResources } from '../../core/play/play-state';
import { Sheet } from '../../core/rules/sheet';
import { WildShapeRules } from '../../core/rules/wild-shape';
import { ActiveStatesBar, HeldWeapon } from '../states/active-states-bar';

/** What one class (or the species and the feats) gives to play with. */
export interface OwnGroup {
  /** Class id; 'species' for what comes from the species and the feats. */
  id: string;
  /** English name of the class (or the species); null: species and feats. */
  name: string | null;
  level: number;
  /** Its own spell save DC and attack bonus. */
  casting: { saveDc: number; attack: number } | null;
  /** Pact Magic slots, apart from the others. */
  pact: { left: number; max: number; level: number } | null;
  resources: { resource: PlayResource; left: number }[];
}

/** Its only use is a mode, whose button says what is left: not said twice. */
function onlyFor(r: PlayResource, sheet: Sheet): boolean {
  return (sheet.combat.states ?? []).some(
    (s) => s.source === r.name || (s.id === 'rage' && s.spends === r.name),
  );
}

/** The class a counter belongs to: its own, or the one of the feature it was read from. */
export function ownerOf(r: PlayResource, sheet: Sheet): string {
  if (sheet.classes.some((c) => c.id === r.classId)) return r.classId;
  const source = sheet.features.find((f) => f.name === r.feat)?.source;
  if (source?.type === 'class' || source?.type === 'subclass') {
    const id = source.id.split('/')[0];
    if (sheet.classes.some((c) => c.id === id)) return id;
  }
  return 'species';
}

/**
 * The counters, spell numbers and Pact Magic slots of the character grouped by where they come
 * from: each class in its order, then the species and the feats. Only what the character has.
 */
export function ownGroups(sheet: Sheet, state: PlayState): OwnGroup[] {
  const resources = playResources(sheet).map((resource) => ({
    resource,
    left: resource.max - Math.min(state.resources[resource.key] ?? 0, resource.max),
    owner: ownerOf(resource, sheet),
  }));
  const pact = sheet.spellcasting.pact;
  const has = (owner: string) =>
    (sheet.combat.states ?? []).some((s) => s.owner === owner) ||
    resources.some((r) => r.owner === owner);
  const groups: OwnGroup[] = sheet.classes.map((c) => {
    const sc = sheet.spellcasting.classes.find((x) => x.classId === c.id);
    return {
      id: c.id,
      name: c.name,
      level: c.level,
      casting: sc ? { saveDc: sc.saveDc, attack: sc.attack } : null,
      pact:
        pact && c.id === 'warlock'
          ? {
              left: pact.slots - Math.min(state.pactSlotsSpent, pact.slots),
              max: pact.slots,
              level: pact.level,
            }
          : null,
      resources: resources.filter((r) => r.owner === c.id),
    };
  });
  const others = resources.filter((r) => r.owner === 'species');
  // only traits of the species: its name; with feats among them, both
  const onlySpecies = others.every(
    ({ resource }) =>
      sheet.features.find((f) => f.name === resource.feat)?.source.type === 'species',
  );
  if (has('species'))
    groups.push({
      id: 'species',
      name: onlySpecies ? sheet.species : null,
      level: 0,
      casting: null,
      pact: null,
      resources: others,
    });
  return groups.filter((g) => g.casting || g.pact || has(g.id));
}

/**
 * The place of what is particular to the character's classes: one block per class with its
 * numbers, what is left of its counters (tapping it opens the reserves) and the modes it can
 * switch on. What every character has stays outside.
 */
@Component({
  selector: 'app-class-panel',
  imports: [TranslatePipe, DataNamePipe, ActiveStatesBar],
  template: `
    @for (g of groups(); track g.id) {
      <section class="own" [attr.data-own]="g.id" [attr.aria-label]="label(g)">
        <button
          type="button"
          class="sum"
          aria-haspopup="dialog"
          [title]="'combat.reserves' | t"
          (click)="reserves.emit()"
          [attr.data-testid]="'own-' + g.id"
        >
          <span class="who">
            @if (g.name) {
              <strong>{{ g.name | dataName: true }} {{ g.level || '' }}</strong>
            } @else {
              <strong>{{ 'combat.own.species' | t }}</strong>
            }
          </span>
          @if (g.casting; as c) {
            <span class="n"
              >{{ 'combat.line.dc' | t: { n: c.saveDc } }} · {{ signed(c.attack) }}</span
            >
          }
          @if (g.pact; as p) {
            <span class="n" [class.none]="!p.left"
              >{{ 'combat.own.pact' | t: { level: p.level } }} <b>{{ p.left }}/{{ p.max }}</b></span
            >
          }
          @for (r of shown(g); track r.resource.key) {
            <span class="n" [class.none]="!r.left"
              >{{ name(r.resource) }} <b>{{ r.left }}/{{ r.resource.max }}</b></span
            >
          }
          <span class="more" aria-hidden="true">›</span>
        </button>
        <app-active-states-bar
          [character]="character()"
          [sheet]="sheet()"
          [owner]="g.id"
          [weapons]="weapons()"
          [forms]="forms()"
          [current]="current()"
          [rules]="rules()"
          (changed)="changed.emit($event)"
        />
      </section>
    }
  `,
  styleUrl: './class-panel.scss',
})
export class ClassPanel {
  readonly character = input.required<Character>();
  readonly sheet = input.required<Sheet>();
  readonly weapons = input<readonly HeldWeapon[]>([]);
  readonly forms = input<readonly Monster[]>([]);
  readonly current = input<Monster | null>(null);
  readonly rules = input<WildShapeRules | null>(null);
  readonly changed = output<PlayState>();
  /** Opens the panel where the counters are marked. */
  readonly reserves = output<void>();

  private readonly i18n = inject(I18nService);
  private readonly data = inject(DataTextService);

  protected readonly groups = computed(() => ownGroups(this.sheet(), this.character().state));

  protected shown(g: OwnGroup): OwnGroup['resources'] {
    return g.resources.filter((r) => !onlyFor(r.resource, this.sheet()));
  }

  protected label(g: OwnGroup): string {
    return g.name ? this.data.shortName(g.name) : this.i18n.t('combat.own.species' as never);
  }

  protected name(r: PlayResource): string {
    return r.labelKey
      ? this.i18n.t(r.labelKey as never)
      : r.feat
        ? this.data.shortName(r.name)
        : term(this.i18n.language(), 'column', r.name);
  }

  protected signed(n: number): string {
    return n >= 0 ? `+${n}` : `${n}`;
  }
}

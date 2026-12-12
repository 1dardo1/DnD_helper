import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { marked } from 'marked';
import { beforeEach, describe, expect, it } from 'vitest';

import esSpecies from '../../../../../data/es/species.json';
import esSpells from '../../../../../data/es/spells.json';
import species from '../../../../../data/species.json';
import spells from '../../../../../data/spells.json';
import { CompendiumService } from '../../core/compendium/compendium.service';
import { Species, Spell } from '../../core/models/compendium';
import { SettingsService } from '../../core/settings/settings.service';
import { MarkdownPipe } from '../markdown.pipe';
import aliasesEs from './spell-aliases.es.json';
import { SpellLinker, spellHref, spellIdOfHref } from './spell-linker';
import { SpellLinksPipe, SpellRef } from './spell-links.pipe';
import { SpellLinksService } from './spell-links.service';

const SPELLS = spells as unknown as Spell[];
const ES_NAMES = new Map((esSpells as unknown as Spell[]).map((s) => [s.id, s.name]));
const ALIASES = Object.entries(aliasesEs as Record<string, string>);

/** The linker the app builds in Spanish: English, official Spanish and machine names. */
const LINKER = new SpellLinker(
  SPELLS.map((s) => ({
    id: s.id,
    names: [s.name, ES_NAMES.get(s.id) ?? ''],
    aliases: ALIASES.filter(([, id]) => id === s.id).map(([n]) => n),
  })),
);

const md = (text: string) => marked.parse(text, { async: false, gfm: true }) as string;
/** The spell ids linked in a markdown text, in order. */
const linked = (text: string, except?: string) =>
  [...LINKER.link(md(text), except).matchAll(/href="([^"]+)"/g)].map((m) => spellIdOfHref(m[1]));

function drow(list: unknown): { description: string } {
  const elf = (list as Species[]).find((s) => s.id === 'elf')!;
  return elf.variants!.find((v) => v.name === 'Drow')!;
}

describe('SpellLinker (real data)', () => {
  it('knows the spells by their English, Spanish and machine-translated names', () => {
    expect(LINKER.idOf('Dancing Lights')).toBe('dancing-lights');
    expect(LINKER.idOf('Luces danzantes')).toBe('dancing-lights');
    expect(LINKER.idOf('Fuego de hadas')).toBe('faerie-fire');
    expect(LINKER.idOf('Fuego feérico')).toBe('faerie-fire');
    expect(LINKER.idOf('Oscuridad')).toBe('darkness');
    expect(LINKER.has('faerie-fire')).toBe(true);
    expect(LINKER.idOf('Darkvision ability')).toBeUndefined();
  });

  it('links the Drow lineage spells, in English and in Spanish', () => {
    expect(linked(drow(species).description)).toEqual([
      'dancing-lights',
      'faerie-fire',
      'darkness',
    ]);
    // "También conoces el truco de Dancing Lights. Nivel 3: Fuego de hadas. Nivel 5: Oscuridad"
    expect(linked(drow(esSpecies).description)).toEqual([
      'dancing-lights',
      'faerie-fire',
      'darkness',
    ]);
  });

  it('links lists of spells and one-word names where the text speaks of a spell', () => {
    expect(
      linked(
        'You know one of the following cantrips of your choice: Dancing Lights, Light, or Sacred Flame.',
      ),
    ).toEqual(['dancing-lights', 'light', 'sacred-flame']);
    expect(linked('You always have the Shield spell prepared.')).toEqual(['shield']);
    expect(linked('Puedes lanzar el conjuro Escudo.')).toEqual(['shield']);
    expect(linked('| d4 | Spell |\n|---|---|\n| 1 | Blur |\n| 2 | Darkness |')).toEqual([
      'blur',
      'darkness',
    ]);
    // the Spanish texts lower-case the rest of a list
    expect(linked('| Nivel | Conjuros |\n|---|---|\n| 3 | Detectar magia, escudo |')).toEqual([
      'detect-magic',
      'shield',
    ]);
  });

  it('leaves the rules words that are also spell names alone', () => {
    expect(linked('You have Resistance to Fire damage.')).toEqual([]);
    expect(linked('You gain training with Light and Medium armor and Shields.')).toEqual([]);
    expect(linked('While you are in Dim Light or Darkness, you can hide.')).toEqual([]);
    expect(linked('When you cast a Divination spell using a spell slot, you regain it.')).toEqual(
      [],
    );
    expect(linked('**Darkvision.** You have Darkvision with a range of 60 feet.')).toEqual([]);
    expect(linked('You gain the Mage Hand Legerdemain feature.')).toEqual([]);
    // the Spanish name of Darkvision has three words, but it is the same rules word
    expect(linked('Tienes Visión en la oscuridad con un alcance de 60 pies.')).toEqual([]);
    expect(linked('Puedes lanzar Visión en la oscuridad sobre ti.')).toEqual(['darkvision']);
  });

  it('does not link a spell inside its own text', () => {
    expect(linked('Faerie Fire works like Misty Step.', 'faerie-fire')).toEqual(['misty-step']);
  });

  it('takes a plain list of picked names as spells', () => {
    const html = LINKER.link('Luces danzantes, Luz', undefined, true);
    expect([...html.matchAll(/href="([^"]+)"/g)].map((m) => spellIdOfHref(m[1]))).toEqual([
      'dancing-lights',
      'light',
    ]);
    expect(LINKER.link('Luz', undefined, false)).toBe('Luz');
  });

  it('makes hash links to the compendium page and reads them back', () => {
    expect(spellHref('faerie-fire')).toBe('#/compendium/spell/faerie-fire');
    expect(spellIdOfHref('#/compendium/spell/faerie-fire')).toBe('faerie-fire');
    expect(spellIdOfHref('#/compendium/feat/alert')).toBeNull();
  });
});

@Component({
  imports: [MarkdownPipe, SpellLinksPipe, SpellRef],
  template: `<div class="md" [innerHTML]="text() | markdown | spellLinks"></div>
    <p class="ref"><app-spell-ref name="Faerie Fire" /></p>`,
})
class Host {
  readonly text = signal(drow(species).description);
}

async function until(fixture: { detectChanges(): void }, ok: () => boolean): Promise<void> {
  for (let i = 0; i < 300 && !ok(); i++) {
    await new Promise((r) => setTimeout(r, 10));
    fixture.detectChanges();
  }
}

describe('SpellLinksPipe and the spell pop-up', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [Host],
      providers: [
        provideRouter([]),
        {
          provide: CompendiumService,
          useValue: {
            all: async (type: string) => (type === 'spell' ? SPELLS : []),
            translated: async () => [],
          },
        },
      ],
    });
    TestBed.inject(SettingsService).update({ language: 'en' });
  });

  it(
    'keeps the links through the sanitiser and opens the spell over the page',
    { timeout: 15000 },
    async () => {
      const fixture = TestBed.createComponent(Host);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      await until(fixture, () => !!el.querySelector('.md a.spell-link'));
      const links = [...el.querySelectorAll<HTMLAnchorElement>('.md a.spell-link')];
      expect(links.map((a) => a.textContent)).toEqual([
        'Dancing Lights',
        'Faerie Fire',
        'Darkness',
      ]);
      expect(links[1].getAttribute('href')).toBe('#/compendium/spell/faerie-fire');
      expect(el.querySelector('.ref a.spell-link')?.getAttribute('href')).toBe(
        '#/compendium/spell/faerie-fire',
      );

      links[1].click();
      await until(fixture, () => !!document.querySelector('app-spell-popup h2'));
      const popup = document.querySelector('app-spell-popup')!;
      expect(popup.querySelector('h2')?.textContent).toContain('Faerie Fire');
      expect(popup.querySelector('.foot a')?.getAttribute('href')).toBe(
        '/compendium/spell/faerie-fire',
      );
      // closing it takes it out of the page
      popup.querySelector<HTMLButtonElement>('button.x')!.click();
      await until(fixture, () => !document.querySelector('app-spell-popup'));
      expect(document.querySelector('app-spell-popup')).toBeNull();
    },
  );

  it('opens a spell by id from the service', async () => {
    const links = TestBed.inject(SpellLinksService);
    await links.show('darkness');
    const title = () => document.querySelector('app-spell-popup h2')?.textContent ?? '';
    await until({ detectChanges: () => undefined }, () => title().includes('Darkness'));
    expect(title()).toContain('Darkness');
    document.querySelector<HTMLButtonElement>('app-spell-popup button.x')!.click();
  });
});

describe('SpellLinksService in Spanish', () => {
  it('knows the official and the machine-translated Spanish names', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: CompendiumService,
          useValue: {
            all: async (type: string) => (type === 'spell' ? SPELLS : []),
            translated: async (type: string) => (type === 'spell' ? esSpells : []),
          },
        },
      ],
    });
    TestBed.inject(SettingsService).update({ language: 'es' });
    const links = TestBed.inject(SpellLinksService);
    const id = (name: string) => links.linker()?.idOf(name);
    await until({ detectChanges: () => undefined }, () => !!id('Fuego de hadas') && !!id('Luz'));
    expect(id('Fuego de hadas')).toBe('faerie-fire');
    expect(id('Fuego feérico')).toBe('faerie-fire');
    expect(id('Dancing Lights')).toBe('dancing-lights');
  });
});

import { Injector, inject, runInInjectionContext } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivateFn, Routes } from '@angular/router';

import type { EntryType } from './core/models/compendium';
import { unsavedEditGuard } from './features/creation/unsaved-edit.guard';

// Every page is its own chunk (loadComponent): the first load only carries the shell. `title` is
// a translation key (core/navigation/title-strategy.ts); `data.preload` marks the pages most
// likely to be opened next, downloaded once the app is idle (core/navigation/idle-preloading.ts).

/** "Conjuros", "Dotes"...: the compendium section in the URL. */
const typeTitle = (route: ActivatedRouteSnapshot) => `type.${route.paramMap.get('type')}`;
const preload = { preload: true };
/** What the rules need for any character (RulesDataService), and the spells. */
const RULES_DATA: EntryType[] = [
  'class',
  'subclass',
  'species',
  'background',
  'feat',
  'item',
  'option',
  'spell',
];

/**
 * Starts loading the game data a page shows while the page's own code arrives, instead of after
 * it. The page asks for it again and gets the same load (or tries again, if this one failed).
 * `code`: the page's code too, for the ones behind a guard that takes a while (the router only
 * asks for it once the guard has answered).
 */
const loadsData =
  (
    types: (route: ActivatedRouteSnapshot) => EntryType[],
    code?: (route: ActivatedRouteSnapshot) => Promise<unknown>,
  ): CanActivateFn =>
  (route) => {
    const injector = inject(Injector);
    import('./core/i18n/data-text.service')
      .then((m) => {
        injector.get(m.DataTextService).preload(types(route));
        return code?.(route);
      })
      .catch(() => undefined); // the page needs the same code: it is the one to say it can't load
    return true;
  };
/** Lists and entries that name their class. */
const NAMES_CLASS: EntryType[] = ['spell', 'subclass', 'option'];
const typeData = loadsData((route) => {
  const type = route.paramMap.get('type') as EntryType;
  return NAMES_CLASS.includes(type) ? [type, 'class'] : [type];
});
const createPage = () => import('./features/creation/character-create');
const levelUpPage = () => import('./features/level-up/level-up');
const sheetPage = () => import('./features/characters/character-sheet');
const opensCombat = (route: ActivatedRouteSnapshot) =>
  route.firstChild?.paramMap.get('tab') === 'combate';
const sheetData = loadsData(
  // the Combat tab also lists the actions of the rules
  (route) => (opensCombat(route) ? [...RULES_DATA, 'rule'] : RULES_DATA),
  (route) =>
    Promise.all([
      sheetPage(),
      opensCombat(route) ? import('./features/characters/combat-tab') : null,
    ]),
);

/**
 * A character in a folder with a password needs it first (features/characters/folder-unlocked.guard).
 * Loaded on demand: the guard brings the character store, which must stay out of the first bundle.
 */
const folderUnlocked: CanActivateFn = (route) => {
  const injector = inject(Injector);
  return import('./features/characters/folder-unlocked.guard').then((m) =>
    runInInjectionContext(injector, () => m.folderUnlocked(route)),
  );
};

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'compendium' },
  {
    path: 'compendium',
    title: 'compendium.title',
    loadComponent: () =>
      import('./features/compendium/compendium-home').then((m) => m.CompendiumHome),
  },
  {
    path: 'compendium/search',
    title: 'search.title',
    loadComponent: () =>
      import('./features/compendium/compendium-search-page').then((m) => m.CompendiumSearchPage),
  },
  {
    path: 'compendium/crafting',
    title: 'crafting.title',
    loadComponent: () => import('./features/compendium/crafting-page').then((m) => m.CraftingPage),
  },
  {
    path: 'compendium/:type',
    title: typeTitle,
    data: preload,
    canActivate: [typeData],
    loadComponent: () => import('./features/compendium/entry-list').then((m) => m.EntryList),
  },
  {
    // ids with "/" (subclasses: "barbarian/path-of-the-zealot") travel encoded as %2F
    path: 'compendium/:type/:id',
    title: typeTitle,
    data: preload,
    canActivate: [typeData],
    loadComponent: () => import('./features/compendium/entry-detail').then((m) => m.EntryDetail),
  },
  {
    path: 'characters',
    title: 'characters.title',
    data: preload,
    loadComponent: () =>
      import('./features/characters/character-list').then((m) => m.CharacterList),
  },
  {
    path: 'characters/new',
    title: 'create.title',
    canActivate: [loadsData(() => RULES_DATA)],
    loadComponent: () => createPage().then((m) => m.CharacterCreate),
  },
  {
    path: 'characters/:id/edit',
    title: 'title.edit',
    canActivate: [loadsData(() => RULES_DATA, createPage), folderUnlocked],
    loadComponent: () => createPage().then((m) => m.CharacterCreate),
    canDeactivate: [unsavedEditGuard],
  },
  {
    path: 'characters/:id/level-up',
    title: 'title.levelUp',
    canActivate: [loadsData(() => RULES_DATA, levelUpPage), folderUnlocked],
    loadComponent: () => levelUpPage().then((m) => m.LevelUp),
  },
  {
    path: 'characters/:id/conflict',
    title: 'title.conflict',
    canActivate: [folderUnlocked],
    loadComponent: () =>
      import('./features/characters/character-conflict').then((m) => m.CharacterConflict),
  },
  {
    path: 'characters/:id',
    title: 'title.sheet',
    data: preload,
    canActivate: [sheetData, folderUnlocked],
    loadComponent: () => sheetPage().then((m) => m.CharacterSheet),
    // the sheet's tabs (resumen, rasgos, conjuros, equipo, invocaciones, notas): the sheet reads
    // the segment itself, so changing tab doesn't rebuild it. The summons screen keeps its old URL.
    children: [
      { path: '', pathMatch: 'full', children: [] },
      { path: ':tab', children: [] },
    ],
  },
  {
    path: 'dm',
    title: 'dm.title',
    loadComponent: () => import('./features/dm/dm-home').then((m) => m.DmHome),
  },
  {
    path: 'dm/encounters',
    title: 'dm.encounters.title',
    loadComponent: () => import('./features/dm/encounter-list').then((m) => m.EncounterList),
  },
  {
    path: 'dm/encounters/:id',
    title: 'dm.encounters.title',
    loadComponent: () => import('./features/dm/encounter-editor').then((m) => m.EncounterEditor),
  },
  {
    path: 'dm/combat',
    title: 'dm.combat.title',
    loadComponent: () => import('./features/dm/combat/combat-page').then((m) => m.CombatPage),
  },
  {
    path: 'assistant',
    title: 'assistant.title',
    loadComponent: () => import('./features/assistant/assistant-page').then((m) => m.AssistantPage),
  },
  {
    path: 'settings',
    title: 'settings.title',
    loadComponent: () => import('./features/settings/settings-page').then((m) => m.SettingsPage),
  },
  { path: '**', redirectTo: 'compendium' },
];

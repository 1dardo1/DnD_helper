import { Injectable, inject } from '@angular/core';

import { CompendiumService } from '../compendium/compendium.service';
import { RulesData } from './engine';

/** Builds the engine's lookup tables from the compendium (loaded once, then from memory). */
@Injectable({ providedIn: 'root' })
export class RulesDataService {
  private readonly compendium = inject(CompendiumService);

  /** `shown: false`: only for the numbers (the character list), see CompendiumService.all(). */
  async load(use = { shown: true }): Promise<RulesData> {
    const [classes, subclasses, species, backgrounds, feats, items, options] = await Promise.all([
      this.compendium.all('class', use),
      this.compendium.all('subclass', use),
      this.compendium.all('species', use),
      this.compendium.all('background', use),
      this.compendium.all('feat', use),
      this.compendium.all('item', use),
      this.compendium.all('option', use),
    ]);
    return {
      classes: byId(classes),
      subclasses: byId(subclasses),
      species: byId(species),
      backgrounds: byId(backgrounds),
      feats: byId(feats),
      items: byId(items),
      options: byId(options),
    };
  }
}

/** The tables already built: the compendium gives the same list until its data changes. */
const tables = new WeakMap<object, Map<string, unknown>>();

function byId<T extends { id: string }>(list: T[]): Map<string, T> {
  let table = tables.get(list) as Map<string, T> | undefined;
  if (!table) tables.set(list, (table = new Map(list.map((x) => [x.id, x]))));
  return table;
}

import { signal } from '@angular/core';

import { DATA_FILES, Entry, EntryType } from '../models/compendium';
import { CompendiumService } from './compendium.service';

/** For the tests (only specs import this file). */

/** A CompendiumService with these lists (empty for the other types), already in use. */
export function fakeCompendium(
  english: Partial<Record<EntryType, unknown[]>> = {},
  translated: Partial<Record<EntryType, unknown[]>> = {},
): CompendiumService {
  return {
    inUse: signal(new Set(Object.keys(english))),
    busy: signal(false),
    offline: signal(false),
    downloading: () => 0,
    all: async (type: EntryType) => english[type] ?? [],
    translated: async (type: EntryType) => translated[type] ?? [],
  } as unknown as CompendiumService;
}

/**
 * data/*.json with one entry of each type ("Name of spell" / "Nombre de spell"), served by a fake
 * network that writes down what is asked for.
 */
export class FakeNetwork {
  meta = { generatedAt: 'g1', translatedAt: 't1', counts: {} };
  /** Files asked for, in order ("spells", "es/spells"), without meta.json. */
  asked: string[] = [];
  down = false;
  /** Files that fail even with a connection. */
  broken = new Set<string>();

  readonly source = {
    kind: 'local',
    canWrite: false,
    readJson: async (path: string) => {
      const file = path.replace(/^data\//, '').replace(/\.json$/, '');
      if (file !== 'meta') this.asked.push(file);
      await new Promise((r) => setTimeout(r));
      if (this.down || this.broken.has(file)) throw new Error('offline');
      return file === 'meta' ? this.meta : entriesOf(file);
    },
  };
}

function entriesOf(file: string): Entry[] {
  const es = file.startsWith('es/');
  const name = file.replace('es/', '');
  const type = (Object.keys(DATA_FILES) as EntryType[]).find((t) => DATA_FILES[t] === name)!;
  return [
    {
      id: `${type}-1`,
      type,
      name: es ? `Nombre de ${type}` : `Name of ${type}`,
      description: es ? `Texto de ${type}` : `Text of ${type}`,
    } as unknown as Entry,
  ];
}

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { DataSource } from '../data/data-source';
import { RepositoryService } from '../data/repository.service';
import { DataTextService } from '../i18n/data-text.service';
import { ENTRY_TYPES } from '../models/compendium';
import { PRELOAD_DELAY_MS } from '../navigation/idle-preloading';
import { RulesDataService } from '../rules/rules-data.service';
import { SettingsService } from '../settings/settings.service';
import { LocalDb } from '../storage/local-db';
import { CompendiumService } from './compendium.service';
import { FakeNetwork } from './compendium.testing';

/** Opens the app: a new one each time, with the device's data of the last one if given. */
function open(net: FakeNetwork, language: 'es' | 'en' = 'es', device?: LocalDb) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      {
        provide: RepositoryService,
        useValue: { source: signal(net.source as unknown as DataSource) },
      },
      ...(device ? [{ provide: LocalDb, useValue: device }] : []),
    ],
  });
  TestBed.inject(SettingsService).update({ language });
  return {
    compendium: TestBed.inject(CompendiumService),
    texts: TestBed.inject(DataTextService),
    rules: TestBed.inject(RulesDataService),
    device: TestBed.inject(LocalDb),
  };
}

const sorted = (files: string[]) => [...files].sort();
const setConnection = (value: unknown) =>
  Object.defineProperty(navigator, 'connection', { value, configurable: true });

describe('what each page downloads', () => {
  it('the spells: their two files and nothing else', async () => {
    const net = new FakeNetwork();
    const { compendium, texts } = open(net);
    await compendium.all('spell');
    await texts.settled();
    expect(net.asked).toEqual(['spells', 'es/spells']);
    expect(texts.name('Name of spell')).toBe('Nombre de spell (Name of spell)');
    expect(texts.text('Text of spell')).toBe('Texto de spell');
    expect(texts.shownLanguage()).toBe('es');
  });

  it('in English, only the English file', async () => {
    const net = new FakeNetwork();
    const { compendium, texts } = open(net, 'en');
    await compendium.all('spell');
    await texts.settled();
    expect(net.asked).toEqual(['spells']);
    expect(texts.name('Name of spell')).toBe('Name of spell');
  });

  it('the backgrounds also bring the feats they give, and these the spells they name', async () => {
    const net = new FakeNetwork();
    const { compendium, texts } = open(net);
    await compendium.all('background');
    await texts.settled();
    expect(sorted(net.asked)).toEqual(
      sorted(['backgrounds', 'feats', 'spells', 'es/backgrounds', 'es/feats', 'es/spells']),
    );
    expect(texts.shortName('Name of feat')).toBe('Nombre de feat');
  });

  it('a page can ask for the names of other types', async () => {
    const net = new FakeNetwork();
    const { compendium, texts } = open(net);
    await compendium.all('monster');
    texts.need('item');
    await texts.settled();
    expect(sorted(net.asked)).toEqual(sorted(['monsters', 'items', 'es/monsters', 'es/items']));
    expect(texts.shortName('Name of item')).toBe('Nombre de item');
  });

  it('the rules of the character sheet: neither monsters nor the rules texts', async () => {
    const net = new FakeNetwork();
    const { rules, texts } = open(net);
    await rules.load();
    await texts.settled();
    expect(net.asked.filter((f) => /monsters|rules/.test(f))).toEqual([]);
    expect(texts.shortName('Name of subclass')).toBe('Nombre de subclass');
  });

  it('only for the numbers (the character list), no translations', async () => {
    const net = new FakeNetwork();
    const { rules, texts } = open(net);
    await rules.load({ shown: false });
    await texts.settled();
    expect(net.asked.some((f) => f.startsWith('es/'))).toBe(false);
  });

  it('the English files go before the translations', async () => {
    const net = new FakeNetwork();
    const { rules, texts } = open(net);
    await rules.load();
    await texts.settled();
    const first = net.asked.findIndex((f) => f.startsWith('es/'));
    expect(net.asked.slice(first).every((f) => f.startsWith('es/'))).toBe(true);
    expect(net.asked.length).toBe(2 * 8);
  });

  it('nothing is downloaded twice, whoever asks', async () => {
    const net = new FakeNetwork();
    const { compendium, rules, texts } = open(net);
    texts.preload(['spell', 'class']);
    await Promise.all([
      compendium.all('spell'),
      compendium.get('spell', 'spell-1'),
      compendium.keepOnDevice('spell', null),
      compendium.keepOnDevice('spell', 'es'),
      rules.load(),
      rules.load(),
    ]);
    await texts.settled();
    await compendium.keepOnDevice('spell', 'es');
    expect(net.asked.length).toBe(new Set(net.asked).size);
  });

  it('an unknown type in the URL asks for nothing', () => {
    const net = new FakeNetwork();
    const { texts } = open(net);
    texts.preload(['nonsense' as never]);
    expect(net.asked).toEqual([]);
  });

  it('a translation that failed is asked for again when a page needs something else', async () => {
    const net = new FakeNetwork();
    net.broken.add('es/spells');
    const { compendium, texts } = open(net);
    await compendium.all('spell');
    await texts.settled();
    expect(texts.shortName('Name of spell')).toBe('Name of spell');
    net.broken.clear();
    await compendium.all('item');
    await texts.settled();
    expect(texts.shortName('Name of spell')).toBe('Nombre de spell');
    expect(texts.shortName('Name of item')).toBe('Nombre de item');
  });
});

describe('without a connection', () => {
  it('the copy of the device is used, in both languages', async () => {
    const net = new FakeNetwork();
    const first = open(net);
    await first.compendium.all('spell');
    await first.texts.settled();
    net.down = true;
    net.asked = [];
    const { compendium, texts } = open(net, 'es', first.device);
    expect((await compendium.all('spell')).map((s) => s.id)).toEqual(['spell-1']);
    await texts.settled();
    expect(texts.shortName('Name of spell')).toBe('Nombre de spell');
    expect(compendium.offline()).toBe(true);
    expect(net.asked).toEqual([]);
  });

  it('with new data published, the old copy is used while the new one cannot arrive', async () => {
    const net = new FakeNetwork();
    const first = open(net);
    await first.compendium.all('spell');
    net.meta = { ...net.meta, generatedAt: 'g2' };
    net.broken.add('spells');
    const { compendium } = open(net, 'en', first.device);
    expect((await compendium.all('spell')).length).toBe(1);
    expect(compendium.offline()).toBe(true);
    net.broken.clear();
    net.asked = [];
    await open(net, 'en', first.device).compendium.all('spell');
    expect(net.asked).toEqual(['spells']);
  });
});

describe('the copy to work offline', () => {
  const all = [...ENTRY_TYPES.map((t) => `file:${t}`), ...ENTRY_TYPES.map((t) => `file:es/${t}`)];
  const missing = async (db: LocalDb) => {
    const found = await Promise.all(all.map((k) => db.get('compendium', k)));
    return all.filter((_, i) => !found[i]);
  };

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    setConnection(undefined);
  });

  async function visit(net: FakeNetwork, language: 'es' | 'en' = 'es', device?: LocalDb) {
    const app = open(net, language, device);
    void app.compendium.all('spell');
    await vi.advanceTimersByTimeAsync(500);
    return app;
  }

  it('waits for the page to be ready, and then every file is on the device', async () => {
    const net = new FakeNetwork();
    const { device } = await visit(net);
    expect(net.asked).toEqual(['spells', 'es/spells']);
    await vi.advanceTimersByTimeAsync(PRELOAD_DELAY_MS + 30_000);
    expect(await missing(device)).toEqual([]);
    expect(net.asked.length).toBe(20);
    expect(new Set(net.asked).size).toBe(20);
  });

  it('then any page opens without a connection, and nothing is asked again with one', async () => {
    const net = new FakeNetwork();
    const { device } = await visit(net);
    await vi.advanceTimersByTimeAsync(PRELOAD_DELAY_MS + 30_000);
    net.asked = [];
    await visit(net, 'es', device);
    await vi.advanceTimersByTimeAsync(PRELOAD_DELAY_MS + 30_000);
    expect(net.asked).toEqual([]);
    net.down = true;
    const { compendium, texts } = open(net, 'es', device);
    void compendium.all('monster');
    await vi.advanceTimersByTimeAsync(500);
    expect(texts.shortName('Name of monster')).toBe('Nombre de monster');
  });

  it('new data published: everything is copied again', async () => {
    const net = new FakeNetwork();
    const { device } = await visit(net);
    await vi.advanceTimersByTimeAsync(PRELOAD_DELAY_MS + 30_000);
    net.asked = [];
    net.meta = { ...net.meta, translatedAt: 't2' };
    await visit(net, 'es', device);
    await vi.advanceTimersByTimeAsync(PRELOAD_DELAY_MS + 30_000);
    expect(new Set(net.asked).size).toBe(20);
    expect(net.asked.length).toBe(20);
  });

  it('in English, the English files', async () => {
    const net = new FakeNetwork();
    await visit(net, 'en');
    await vi.advanceTimersByTimeAsync(PRELOAD_DELAY_MS + 30_000);
    expect(net.asked.length).toBe(10);
    expect(net.asked.some((f) => f.startsWith('es/'))).toBe(false);
  });

  it.each([{ saveData: true }, { effectiveType: '2g' }, { effectiveType: 'slow-2g' }])(
    'not with %o',
    async (connection) => {
      setConnection(connection);
      const net = new FakeNetwork();
      await visit(net);
      await vi.advanceTimersByTimeAsync(PRELOAD_DELAY_MS + 30_000);
      expect(net.asked).toEqual(['spells', 'es/spells']);
    },
  );

  it('stops while a page loads and goes on afterwards; a cut does not mark it as done', async () => {
    const net = new FakeNetwork();
    const { compendium, device } = await visit(net);
    net.broken.add('items');
    await vi.advanceTimersByTimeAsync(PRELOAD_DELAY_MS + 30_000);
    expect(await compendium.isCopied('es')).toBe(false);
    net.broken.clear();
    void compendium.all('monster');
    await vi.advanceTimersByTimeAsync(PRELOAD_DELAY_MS + 30_000);
    expect(await missing(device)).toEqual([]);
    expect(await compendium.isCopied('es')).toBe(true);
  });
});

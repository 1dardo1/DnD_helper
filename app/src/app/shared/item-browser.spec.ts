import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import rawItems from '../../../../data/items.json';
import { itemTree } from '../core/compendium/item-tree';
import { Item } from '../core/models/compendium';
import { shopCatalog } from '../core/rules/starting-equipment';
import { SettingsService } from '../core/settings/settings.service';
import { ItemBrowser } from './item-browser';

const all = rawItems as unknown as Item[];
const shop = shopCatalog(all);
const tree = itemTree(shop, all, { key: 'create.equip.shop' });

@Component({
  imports: [ItemBrowser],
  template: `<app-item-browser
    [tree]="tree"
    [entries]="shop"
    exitLabel="Salir"
    (exit)="exits = exits + 1"
    (picked)="picked.push($event.id)"
  />`,
})
class Host {
  readonly tree = tree;
  readonly shop = shop;
  exits = 0;
  readonly picked: string[] = [];
}

describe('ItemBrowser (shop, real items)', () => {
  function mount() {
    TestBed.inject(SettingsService).update({ language: 'es' });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return fixture;
  }
  const el = (f: { nativeElement: unknown }) => f.nativeElement as HTMLElement;
  const text = (f: { nativeElement: unknown }, sel: string) =>
    [...el(f).querySelectorAll(sel)].map((n) => n.textContent!.trim());
  /** Taps the level card whose name is `name`. */
  const tap = (f: ReturnType<typeof mount>, name: string) => {
    const card = [...el(f).querySelectorAll('app-choice .pick-main')].find(
      (b) => b.querySelector('.name')?.textContent?.trim() === name,
    ) as HTMLButtonElement;
    expect(card, name).toBeTruthy();
    card.click();
    f.detectChanges();
  };
  const back = (f: ReturnType<typeof mount>) => {
    (el(f).querySelector('.back') as HTMLButtonElement).click();
    f.detectChanges();
  };

  it('goes down Armas › Cuerpo a cuerpo › Armas marciales to the list, and back up', () => {
    const f = mount();
    expect(el(f).querySelector('.question')?.textContent).toContain('¿Qué clase de objeto?');
    expect(text(f, 'app-choice .name')).toContain('Objetos mágicos');
    expect(el(f).querySelector('.back')?.textContent).toContain('Salir');

    tap(f, 'Armas');
    // two or three options: "see all" is one more card
    expect(text(f, 'app-choice .name')).toEqual([
      'Cuerpo a cuerpo',
      'A distancia',
      'Munición y otras',
      'Ver todo',
    ]);
    tap(f, 'Cuerpo a cuerpo');
    expect(text(f, 'app-choice .name')).toEqual(['Armas sencillas', 'Armas marciales', 'Ambas']);
    tap(f, 'Armas marciales');
    expect(text(f, '.trail li')).toEqual(['Tienda', 'Armas', 'Cuerpo a cuerpo', 'Armas marciales']);
    expect(el(f).querySelector('app-picker')).toBeTruthy();

    back(f);
    expect(el(f).querySelector('.question')?.textContent).toContain('¿Sencillas o marciales?');
    // the breadcrumb jumps to the top
    (el(f).querySelector('.crumb') as HTMLButtonElement).click();
    f.detectChanges();
    expect(el(f).querySelector('.question')?.textContent).toContain('¿Qué clase de objeto?');
    back(f);
    expect(f.componentInstance.exits).toBe(1);
  });

  it('offers "see all" beside the question when a level has many options', () => {
    const f = mount();
    const all = el(f).querySelector('.see-all') as HTMLButtonElement;
    expect(all.textContent).toContain(`Ver todo (${shop.length})`);
    all.click();
    f.detectChanges();
    expect(el(f).querySelector('app-picker')).toBeTruthy();
    back(f);
    expect(el(f).querySelector('.question')).toBeTruthy();
  });
});

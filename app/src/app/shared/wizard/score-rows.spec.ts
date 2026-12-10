import { TestBed } from '@angular/core/testing';

import { ScoreRow, ScoreRows } from './score-rows';

const ABS = ['STR', 'DEX', 'CON'];
const rows: ScoreRow[] = ABS.map((a) => ({
  ability: a,
  abbr: a,
  name: a,
  star: false,
  issue: false,
  bonus: '',
  total: 10,
  mod: '+0',
  min: 3,
  max: 20,
}));

function setup(base: Record<string, number>) {
  const f = TestBed.createComponent(ScoreRows);
  f.componentRef.setInput('rows', rows);
  f.componentRef.setInput('base', base);
  f.componentRef.setInput('method', 'standard');
  const emitted: Record<string, number>[] = [];
  f.componentInstance.baseChange.subscribe((b) => emitted.push(b));
  f.detectChanges();
  const el = f.nativeElement as HTMLElement;
  const slot = (a: string) => el.querySelector<HTMLElement>(`[data-slot="${a}"]`)!;
  const card = (n: number) =>
    [...el.querySelectorAll<HTMLElement>('.card')].find(
      (b) => b.textContent!.trim() === String(n),
    )!;
  return { f, emitted, slot, card };
}

describe('ScoreRows (standard array by tapping)', () => {
  it('tap a value, then a slot: places it', () => {
    const t = setup({ STR: 0, DEX: 0, CON: 0 });
    t.card(15).click();
    t.f.detectChanges();
    t.slot('DEX').click();
    expect(t.emitted).toEqual([{ STR: 0, DEX: 15, CON: 0 }]);
  });

  it('tap a placed slot, then another: they swap', () => {
    const t = setup({ STR: 15, DEX: 14, CON: 0 });
    t.slot('STR').click();
    t.f.detectChanges();
    t.slot('DEX').click();
    expect(t.emitted).toEqual([{ STR: 14, DEX: 15, CON: 0 }]);
  });

  it('tap a placed slot, then the values: takes it off', () => {
    const t = setup({ STR: 15, DEX: 0, CON: 0 });
    t.slot('STR').click();
    t.f.detectChanges();
    t.card(14).click();
    expect(t.emitted).toEqual([{ STR: 0, DEX: 0, CON: 0 }]);
  });

  it('placed values are greyed out and cannot be picked', () => {
    const t = setup({ STR: 15, DEX: 0, CON: 0 });
    expect(t.card(15).hasAttribute('disabled')).toBe(true);
    expect(t.card(14).hasAttribute('disabled')).toBe(false);
  });
});

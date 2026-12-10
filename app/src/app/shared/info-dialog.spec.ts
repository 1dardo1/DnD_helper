import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';

import { InfoDialog } from './info-dialog';

@Component({
  imports: [InfoDialog],
  template: `<app-info-dialog [(open)]="open" title="Maneuver" [link]="link"
    ><p class="txt">Full text</p></app-info-dialog
  >`,
})
class Host {
  open = signal(false);
  link: string[] | null = ['/compendium', 'option', 'x'];
}

describe('InfoDialog', () => {
  it('builds its content only while open and offers the compendium button', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const f = TestBed.createComponent(Host);
    f.detectChanges();
    const el: HTMLElement = f.nativeElement;
    expect(el.querySelector('.txt')).toBeNull();
    f.componentInstance.open.set(true);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    expect(el.querySelector('.txt')?.textContent).toContain('Full text');
    expect(el.querySelector('a.btn')?.getAttribute('href')).toBe('/compendium/option/x');
    el.querySelector<HTMLButtonElement>('button.x')!.click();
    f.detectChanges();
    expect(f.componentInstance.open()).toBe(false);
  });
});

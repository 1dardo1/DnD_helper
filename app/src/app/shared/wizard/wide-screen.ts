import { DestroyRef, Signal, inject, signal } from '@angular/core';

/**
 * Whether the screen is at least `minRem` wide (default 60: where the summary of the creator is
 * a side column instead of a pop-up). It follows the window; call it in a constructor or field.
 */
export function useWideScreen(minRem = 60): Signal<boolean> {
  const wide = signal(false);
  if (typeof matchMedia !== 'function') return wide;
  const query = matchMedia(`(min-width: ${minRem}rem)`);
  wide.set(query.matches);
  const listener = (e: MediaQueryListEvent) => wide.set(e.matches);
  query.addEventListener('change', listener);
  inject(DestroyRef).onDestroy(() => query.removeEventListener('change', listener));
  return wide;
}

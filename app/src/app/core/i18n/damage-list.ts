import { DAMAGE_TYPES } from '../rules/state-defs';
import { term } from './glossary';
import type { I18nService } from './i18n.service';

/**
 * A list of damage types in words: "contundente, cortante", or the short way when it's nearly all
 * of them ("todo menos fuerza").
 */
export function damageList(types: readonly string[], i18n: I18nService): string {
  const lang = i18n.language();
  const names = (list: readonly string[]) => list.map((x) => term(lang, 'damage', x)).join(', ');
  const has = new Set(types.map((x) => x.toLowerCase()));
  const missing = DAMAGE_TYPES.filter((x) => !has.has(x));
  if (!missing.length) return i18n.t('sheetx.allDamage' as never);
  if (missing.length <= 4) return i18n.t('sheetx.allDamageBut' as never, { types: names(missing) });
  return names(types);
}

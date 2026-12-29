import { DataTextService } from '../../core/i18n/data-text.service';
import { term } from '../../core/i18n/glossary';
import { I18nService } from '../../core/i18n/i18n.service';
import { Change } from '../../core/play/changes';
import { PlayResource } from '../../core/play/play-state';
import { Sheet } from '../../core/rules/sheet';

/** What the names of a change need: the sheet's counters and states, and the spell names. */
export interface ChangeContext {
  sheet: Sheet;
  resources: readonly PlayResource[];
  spellName: (id: string) => string | undefined;
}

/** "−12 PG", "Furia: 1 uso", "Lanzas a nivel 3": a change in the words of the undo line. */
export function changeText(
  c: Change,
  ctx: ChangeContext,
  i18n: I18nService,
  data: DataTextService,
): string {
  const t = (key: string, params?: Record<string, string | number>) => i18n.t(key as never, params);
  const signed = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);
  switch (c.k) {
    case 'hp':
      return t('sheetx.change.hp', { n: signed(c.n) });
    case 'temp':
      return t('sheetx.change.temp', { n: signed(c.n) });
    case 'slot':
      return t(`sheetx.change.slot.${c.source}${c.n > 0 ? '' : '.back'}`, {
        level: c.level,
        n: Math.abs(c.n),
      });
    case 'resource': {
      const r = ctx.resources.find((x) => x.key === c.key);
      const name = !r
        ? c.key.replace(/^[^:]*:/, '')
        : r.labelKey
          ? t(r.labelKey)
          : r.feat
            ? data.shortName(r.name)
            : term(i18n.language(), 'column', r.name);
      return t('sheetx.change.uses', { name, n: signed(-c.n) });
    }
    case 'hitDie':
      return t('sheetx.change.uses', { name: c.die, n: signed(-c.n) });
    case 'condition':
      return t(c.on ? 'sheetx.change.on' : 'sheetx.change.off', { name: t(`cond.${c.id}`) });
    case 'exhaustion':
      return t('sheetx.change.exhaustion', { n: c.level });
    case 'inspiration':
      return t(c.on ? 'sheetx.change.on' : 'sheetx.change.off', {
        name: t('play.heroicInspiration'),
      });
    case 'concentration':
      return t(c.on ? 'sheetx.change.conc' : 'sheetx.change.concOff', {
        name: data.shortName(ctx.spellName(c.spellId) ?? c.spellId),
      });
    case 'death':
      return t(`sheetx.change.death.${c.kind}`, { n: signed(c.n) });
    case 'active': {
      // what was chosen inside a mode: "Oso", "ácido"; a weapon, by the mode it's for
      const [id, choice] = c.id.split(':');
      if (choice) {
        const state = ctx.sheet.combat.states?.find((s) => s.id === id);
        const set = state?.options?.find((o) => o.ids.includes(choice));
        const name = !set
          ? data.shortName(state?.source ?? id)
          : set.damage && choice !== 'presence'
            ? term(i18n.language(), 'damage', choice)
            : t(`state.opt.${choice}`);
        return t(c.on ? 'sheetx.change.on' : 'sheetx.change.off', { name });
      }
      const source = ctx.sheet.combat.states?.find((s) => s.id === c.id)?.source ?? c.id;
      return t(c.on ? 'sheetx.change.on' : 'sheetx.change.off', { name: data.shortName(source) });
    }
  }
}

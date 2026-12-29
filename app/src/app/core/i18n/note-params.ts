import type { DataTextService } from './data-text.service';
import { term } from './glossary';
import type { Language } from '../settings/settings.service';

type Params = Record<string, string | number>;

/**
 * The parameters of a note of the engine in the language shown: a damage type ("type") comes from
 * the glossary, and the feature or state it comes from ("from") from the compendium.
 */
export function noteParams(
  params: Params | undefined,
  language: Language,
  data: Pick<DataTextService, 'shortName'>,
): Params | undefined {
  if (!params) return params;
  const { type, from } = params;
  return {
    ...params,
    ...(typeof type === 'string' ? { type: term(language, 'damage', type) } : {}),
    ...(typeof from === 'string' ? { from: data.shortName(from) } : {}),
  };
}

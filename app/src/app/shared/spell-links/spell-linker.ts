/**
 * Finds the spells named in a text (a trait, a feature, a lineage's table...) and turns each
 * mention into a link to the spell: `<a class="spell-link" href="#/compendium/spell/ID">`. The
 * href is a real link to the compendium (Angular's sanitiser keeps it, and it works on its own);
 * SpellLinksService catches the click and shows the spell in a pop-up instead.
 *
 * Many spell names are also ordinary words of the rules ("Light" armor, "Resistance" to fire,
 * "Shield", "Darkvision", the "Divination" school), so a one-word name is only linked where the
 * text clearly speaks of a spell:
 * - next to the words spell / cantrip / truco / conjuro, or after "cast" / "lanzar";
 * - in a list of spells ("Dancing Lights, Light, or Sacred Flame", "Bane and Bless");
 * - alone in its place: a table cell, a list item, an italic name, the text after a label
 *   ("**Level 5:** Darkness").
 * Names of more than one word ("Faerie Fire", "Fuego feérico") are linked wherever they appear
 * with a capital letter, unless they are part of a longer title ("Mage Hand Legerdemain"); the
 * translation of a one-word name is treated as one ("Visión en la oscuridad", Darkvision). The other
 * names the machine translation gave the spells ("Fuego de hadas", see spell-aliases.es.json) are
 * treated like one-word names: only where the text speaks of a spell.
 * Text inside bold labels, headings, table headers and existing links is left alone.
 */

export interface SpellName {
  id: string;
  /** The English name first and, if any, the translated one. */
  names: readonly string[];
  /**
   * Other names the texts use ("Fuego de hadas", the machine translation's name of Faerie Fire):
   * linked only where the text speaks of a spell, even when they have several words.
   */
  aliases?: readonly string[];
}

export interface SpellMention {
  start: number;
  end: number;
  id: string;
}

/** Where the matches cannot be links. */
const SKIP = new Set(['A', 'STRONG', 'B', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TH', 'CODE', 'PRE']);
/** Places where a name standing alone is the name of a spell. */
const ALONE = new Set(['TD', 'LI', 'EM', 'I', 'P']);

const WORD = String.raw`\p{L}\p{N}'’\-`;
/** "Dancing Lights, Light, or Sacred Flame": what may stand between two names of a list. */
const SEPARATOR =
  /^\s*(?:,\s*(?:(?:and|or|y|o|e|u)\s+)?|\s(?:and|or|and\/or|y|o|e|u)\s+|\s*\/\s*)$/iu;
/** "cast Shield", "el truco Luz", "the spell Fireball". */
const BEFORE =
  /(?:^|[^\p{L}])(?:cast|casts|casting|spell|spells|cantrip|cantrips|lanzar|lanzarlo|lanzarla|lanza|lanzas|lances|lanzando|truco|trucos|conjuro|conjuros)(?:\s+(?:de|del|the))?\s+$/iu;
/** "the Shield spell", "the Light cantrip", "Bane and Bless spells". */
const AFTER = /^\s+(?:spells?|cantrips?|conjuros?|trucos?)(?![\p{L}])/iu;
/** "a Divination spell": a school or a kind of spell, not one spell. */
const KIND_BEFORE = /(?:^|[^\p{L}])(?:a|an|any|one|un|una|cualquier)\s+$/iu;
/** A capitalised word right before ("Dim Light", "Shield Master"): part of another title. */
const TITLE_BEFORE = /(?:^|[^\p{L}\p{N}'’\-])(\p{Lu}[\p{L}'’\-]*) $/u;
const TITLE_AFTER = /^ \p{Lu}/u;
/** Capitalised words that may come before a spell's name without making a title of it. */
const STARTERS = new Set(
  (
    'the a an your you this that each one cast casts learn know choose ' +
    'el la los las un una tu tus este esta conoces aprendes lanza lanzas puedes'
  ).split(' '),
);

const escapeRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export class SpellLinker {
  /** lower-case name → spell id. */
  private readonly byName = new Map<string, string>();
  private readonly ids = new Set<string>();
  /** Lower-case names of more than one word: linked without asking for a context. */
  private readonly multi = new Set<string>();
  private readonly rx: RegExp | null;
  private readonly cache = new Map<string, string>();

  constructor(spells: readonly SpellName[]) {
    const add = (id: string, n: string | undefined, strong: boolean) => {
      const name = n?.trim();
      if (!name || name.length < 3) return;
      const key = name.toLowerCase();
      if (this.byName.has(key)) return;
      this.byName.set(key, id);
      if (strong && /[\s/]/.test(name)) this.multi.add(key);
    };
    // A spell whose English name is one word ("Darkvision") is a rules word in any language
    // ("Visión en la oscuridad"): all its names wait for a context.
    for (const s of spells) {
      const strong = /[\s/]/.test(s.names[0] ?? '');
      for (const n of s.names) add(s.id, n, strong);
    }
    for (const s of spells) this.ids.add(s.id);
    for (const s of spells) for (const n of s.aliases ?? []) add(s.id, n, false);
    const names = [...this.byName.keys()].sort((a, b) => b.length - a.length);
    this.rx = names.length
      ? new RegExp(`(?<![${WORD}])(?:${names.map(escapeRx).join('|')})(?![${WORD}])`, 'giu')
      : null;
  }

  /** The spell id of a name, English or translated ("Fuego de hadas" → "faerie-fire"). */
  idOf(name: string): string | undefined {
    return this.byName.get(name.trim().toLowerCase());
  }

  /** The id is a spell of the compendium. */
  has(id: string): boolean {
    return this.ids.has(id);
  }

  /**
   * The spells named in one piece of text. `alone`: the text is a place of its own (a table
   * cell, a list item...), so a name filling it is a spell even without a context.
   */
  mentions(text: string, alone = false, except?: string): SpellMention[] {
    if (!this.rx) return [];
    const found: (SpellMention & { multi: boolean; lower: boolean })[] = [];
    for (const m of text.matchAll(this.rx)) {
      const word = m[0];
      const start = m.index;
      const end = start + word.length;
      const key = word.toLowerCase();
      const id = this.byName.get(key);
      if (!id || id === except) continue;
      const before = TITLE_BEFORE.exec(text.slice(Math.max(0, start - 40), start));
      if (before && !STARTERS.has(before[1].toLowerCase())) continue;
      if (TITLE_AFTER.test(text.slice(end, end + 2))) continue;
      const lower = !/^\p{Lu}/u.test(word);
      found.push({ start, end, id, multi: this.multi.has(key), lower });
    }
    // Group the names of a list and decide for each list. A name in lower case only counts after
    // one with a capital ("Detectar magia, escudo": the Spanish texts lower-case the rest).
    const out: SpellMention[] = [];
    let i = 0;
    while (i < found.length) {
      if (found[i].lower) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < found.length && SEPARATOR.test(text.slice(found[j].end, found[j + 1].start)))
        j++;
      const run = found.slice(i, j + 1);
      const first = run[0];
      const last = run[run.length - 1];
      const capitals = run.filter((r) => !r.lower);
      const ok =
        capitals.length > 1 ||
        capitals.some((r) => r.multi) ||
        BEFORE.test(text.slice(Math.max(0, first.start - 30), first.start)) ||
        (AFTER.test(text.slice(last.end, last.end + 12)) &&
          !KIND_BEFORE.test(text.slice(Math.max(0, first.start - 12), first.start))) ||
        (alone &&
          /^[\s.,;:()*-]*$/.test(text.slice(0, first.start)) &&
          /^[\s.,;:()*]*$/.test(text.slice(last.end)));
      if (ok) for (const r of run) out.push({ start: r.start, end: r.end, id: r.id });
      i = j + 1;
    }
    return out;
  }

  /**
   * The HTML (from MarkdownPipe) with each spell mention made a link. `alone`: the text outside
   * any element is a place of its own too (a list of picks: "Luces danzantes, Luz").
   */
  link(html: string, except?: string, alone = false): string {
    if (!this.rx || !html || typeof document === 'undefined') return html;
    const key = `${except ?? ''}\u0000${alone ? 1 : 0}\u0000${html}`;
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    this.rx.lastIndex = 0;
    let out = html;
    if (this.rx.test(html)) {
      this.rx.lastIndex = 0;
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      if (this.linkNodes(tpl.content, except, alone)) out = tpl.innerHTML;
    }
    if (this.cache.size > 800) this.cache.clear();
    this.cache.set(key, out);
    return out;
  }

  private linkNodes(root: DocumentFragment, except?: string, rootAlone = false): boolean {
    const doc = root.ownerDocument;
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
    let changed = false;
    for (const node of nodes) {
      if (skipped(node)) continue;
      const parent = node.parentElement;
      const alone = parent
        ? ALONE.has(parent.tagName) && aloneIn(node)
        : rootAlone && node.parentNode === root;
      const found = this.mentions(node.data, alone, except);
      if (!found.length) continue;
      const frag = doc.createDocumentFragment();
      let at = 0;
      for (const m of found) {
        if (m.start > at) frag.append(node.data.slice(at, m.start));
        const a = doc.createElement('a');
        a.className = 'spell-link';
        a.setAttribute('href', spellHref(m.id));
        a.textContent = node.data.slice(m.start, m.end);
        frag.append(a);
        at = m.end;
      }
      if (at < node.data.length) frag.append(node.data.slice(at));
      node.replaceWith(frag);
      changed = true;
    }
    return changed;
  }
}

/** The compendium page of a spell, as a hash link (the app uses hash URLs). */
export function spellHref(id: string): string {
  return `#/compendium/spell/${encodeURIComponent(id)}`;
}

/** The spell id of a link made by SpellLinker (null: not one). */
export function spellIdOfHref(href: string | null): string | null {
  const m = /#\/compendium\/spell\/([^/?#]+)$/.exec(href ?? '');
  return m ? decodeURIComponent(m[1]) : null;
}

function skipped(node: Node): boolean {
  for (let p = node.parentElement; p; p = p.parentElement) if (SKIP.has(p.tagName)) return true;
  return false;
}

/**
 * The text is the whole of its place, or follows a label: "<td>Aid, Bless</td>",
 * "<li>Blur</li>", "<em>Sending</em>", "<strong>Level 5:</strong> Darkness".
 */
function aloneIn(node: Text): boolean {
  const prev = node.previousSibling;
  const next = node.nextSibling;
  const isBreak = (n: ChildNode | null) =>
    !n || (n.nodeType === 1 && ['BR', 'STRONG', 'B'].includes((n as Element).tagName));
  return isBreak(prev) && isBreak(next);
}

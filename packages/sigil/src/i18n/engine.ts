/**
 * Translatable strings, for the framework's own output and for an app's.
 *
 * The English sentence *is* the key. `__`Unknown option "${name}"`` looks up
 * `Unknown option "{0}"` and falls back to the sentence it was handed, so the
 * fallback is in the source rather than in a catalog and is always a correct
 * sentence. There are no dotted key names to invent, no second copy of the
 * English to keep in agreement with the first, and two sites that say the same
 * thing share one entry rather than two -- `Invalid number: {0}` is thrown from
 * two places in `transformValue()` and is one key here.
 *
 * A tag rather than a call because the key falls out of the literal parts and
 * the values arrive separately, which no other spelling gives for free. The
 * slots are numbered rather than named, because `${v}` hands over the value and
 * not the name `v` -- and numbered is still reorderable, which is the whole
 * reason interpolation beats concatenation: a translator writes
 * `Für {1} ist "{0}" ungültig` and the arguments stay where they were.
 * `%s`-style sequential consumption is what cannot be reordered, which is why
 * this is not printf.
 *
 * It renders at the call site, so an error's `.message` is in the user's
 * locale. That is what AGENTS.md already says a parser error is -- "they are
 * what the user sees" -- and it is what makes this one mechanism for errors and
 * for help chrome rather than two.
 *
 * This module imports nothing but the debug logger, which is on the root
 * entry's path already: `renderError()` is reached by every app that answers
 * `--version`, and a resolver that dragged anything behind it would tax all of
 * them.
 */

import debug from '../debug/index.js';
import { errorMessage } from '../util/error-message.js';

const { log } = debug('sigil:i18n');

/**
 * The plural categories CLDR defines. A locale uses some subset: English has
 * `one` and `other`, Polish `one`/`few`/`many`/`other`, Arabic all six.
 */
export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

/**
 * A plural entry: one string per category the target locale uses. `other` is
 * the only one every locale has, so it is the one that is required.
 */
export type PluralForms = Partial<Record<PluralCategory, string>> & { other: string };

/**
 * A catalog is flat and keyed by the English sentence, with `{0}`, `{1}` where
 * the values go. Flat rather than nested because a lookup is then a property
 * access rather than a path walk, and the fallback needs no merge rule.
 */
export type Catalog = Record<string, string | PluralForms>;

/**
 * A locale's catalog, fetched when something asks for it.
 *
 * The shape `Command.load` already is, and for the same reason: a literal
 * specifier inside a dynamic import is the one thing a bundler can see, follow
 * and split on, so `sigil build` gives each locale a chunk of its own and an
 * app shipping twelve ships twelve and loads one.
 *
 * `import('./de.json', { with: { type: 'json' } })` is the cheapest body there
 * is -- node's own JSON module loader does not pull userland `node:fs` in -- but
 * a loader is a function and may do anything.
 */
export type LocaleLoader = () => Promise<Catalog | { default: Catalog }>;

/** The loader map an app declares as `Schema.locales`. */
export type Locales = Record<string, LocaleLoader>;

/**
 * The catalog in effect, or nothing at all for English.
 *
 * Nothing at all rather than an empty object, because it is what the fast path
 * in `__()` tests: with no catalog there is no key to build and no lookup to
 * make, so the English path allocates nothing beyond the string it returns.
 */
let active: Catalog | undefined;

/** The tag `active` was loaded for, for `locale()` to answer with. */
let current: string | undefined;

/** The loader map, kept so that `setLocale()` has something to resolve against. */
let registered: Locales | undefined;

/**
 * The plural selector for `current`, built on first use.
 *
 * `Intl.PluralRules` is the only `Intl` constructor cheap enough to be here --
 * measured at +0.06 to +0.39 ms in a cold process, because it does not
 * initialize ICU, where `Intl.NumberFormat` is +6 ms. It is still built lazily
 * and only when a catalog is active, so the English path constructs no `Intl`
 * at all and `--version` stays free of it.
 */
let rules: Intl.PluralRules | undefined;

/**
 * How many times a locale has been asked for, so that a load which settles after
 * a later request can tell it lost and put nothing into effect.
 */
let generations = 0;

/**
 * What the app last asked for, as a question rather than an answer -- so that an
 * extension mounted later can be told the host's locale (SIG-1009).
 *
 * A function and not a tag because the answer is only worth working out when an
 * extension is mounted: `loadCatalog()` skips resolving a locale for an app with
 * no catalogs, which is most of them, and an app that mounts an extension and
 * ships none of its own still has a locale to hand it. `Intl` is not asked until
 * somebody wants the answer.
 */
let asked: (() => string | undefined) | undefined;

/**
 * This copy of the module, as something another copy can be told apart from.
 *
 * Two copies of the runtime are two modules and so two symbols, and one copy is
 * one: it is how an extension finds out that the host it was mounted into is not
 * a separate runtime -- see {@link loadMountedCatalog}.
 */
const copy: unique symbol = Symbol('sigil.i18n.copy');

/**
 * `{{`, `}}` and a numbered slot, in one pass.
 *
 * One regex rather than three passes, so that `{{0}}` cannot be unescaped into
 * `{0}` and then interpolated. Module scope because it carries the `g` flag and
 * therefore `lastIndex`, which `replace()` resets but a fresh object per call
 * would not be worth building.
 */
const slotRE = /\{\{|\}\}|\{(\d+)\}/g;

/**
 * Interpolates `{0}`-style slots, and unescapes `{{` and `}}`.
 *
 * A slot whose index names no value is left exactly as it was, which is what
 * makes a literal `{0}` in a string with no values safe without anybody having
 * to escape it. `{{` is the escape for the cases that remain.
 *
 * @param text - The string to interpolate.
 * @param values - The values, in the order they were interpolated.
 * @returns The interpolated string.
 */
function fill(text: string, values: readonly unknown[]): string {
  if (!values.length && !text.includes('{')) {
    return text;
  }

  return text.replace(slotRE, (match, index: string | undefined) => {
    if (index === undefined) {
      return match === '{{' ? '{' : '}';
    }

    const at = Number(index);

    return at < values.length ? String(values[at]) : match;
  });
}

/**
 * Builds the catalog key from a template's literal parts.
 *
 * The cooked values rather than the raw ones, so the key is the sentence rather
 * than its source spelling: a `\n` written in the source is a newline in the
 * key, which is what a translator editing JSON expects to see. A cooked value
 * is `undefined` only for an escape that is invalid in an untagged template,
 * which a tagged one is allowed to carry -- the raw text is the honest answer
 * there, and it is a shape nothing in this repository writes.
 *
 * Exported, and taking the parts rather than a `TemplateStringsArray`, because
 * there are two readers of this rule and they have to agree exactly: the tag
 * below is handed the parts by the engine, and the toolchain's extractor reads
 * them off an AST so that `sigil check` can say which keys an app's catalogs
 * are missing. A second implementation of "what is the key" would report a
 * missing key for a string that works, which is the drift `readRoutes()` and
 * `cutAt()` are each written to avoid.
 *
 * @param cooked - The literal parts, as the template evaluates them.
 * @param raw - The same parts unprocessed, for a cooked value that is
 * `undefined`.
 * @returns The key.
 */
export function templateKey(
  cooked: readonly (string | undefined)[],
  raw: readonly string[]
): string {
  let key = cooked[0] ?? raw[0] ?? '';

  for (let i = 1; i < cooked.length; i++) {
    key += `{${i - 1}}${cooked[i] ?? raw[i] ?? ''}`;
  }

  return key;
}

/**
 * The key for a tagged template, which is `templateKey()` of its own parts.
 *
 * @param strings - The literal parts, supplied by the tag.
 * @returns The key.
 */
function keyOf(strings: TemplateStringsArray): string {
  return templateKey(strings, strings.raw);
}

/**
 * Zips a tagged template back together, which is what English is.
 *
 * Deliberately not `fill(keyOf(strings), values)`: that would build a key
 * nobody is going to look up and then interpolate slots back out of it, and it
 * would read a literal `{0}` in the source as a slot. This is the path every
 * run with no catalog takes.
 *
 * @param strings - The literal parts.
 * @param values - The interpolated values.
 * @returns The English string.
 */
function zip(strings: TemplateStringsArray, values: readonly unknown[]): string {
  // the raw fallback is `templateKey()`'s, for its reason and so that the two
  // cannot disagree about what a part *is*: a cooked value is `undefined` only
  // for an escape an untagged template would refuse, and losing that part of
  // the English would be the one place this returns less than it was given
  let out = strings[0] ?? strings.raw[0] ?? '';

  for (let i = 1; i < strings.length; i++) {
    out += `${String(values[i - 1])}${strings[i] ?? strings.raw[i] ?? ''}`;
  }

  return out;
}

/**
 * Reads a translation for a key, logging a miss.
 *
 * A miss is logged only when a catalog is *active*, because with no catalog
 * every lookup is a miss and the English path has nothing to report. The log is
 * a diagnostic for whoever is writing a catalog and deliberately not the check:
 * a line nobody turned on is not a guard, and the guard is `sigil check`
 * comparing the key sets both ways.
 *
 * @param key - The catalog key.
 * @returns The entry, or nothing.
 */
function lookup(key: string): string | PluralForms | undefined {
  const entry = active?.[key];

  if (entry === undefined) {
    log(`missing key for ${current}: ${JSON.stringify(key)}`);
  }

  return entry;
}

/**
 * Translates a sentence, keyed on its English.
 *
 * ```ts
 * throw new Error(__`Unknown option "${subject}"`);
 * ```
 *
 * The key is `Unknown option "{0}"`. With no catalog loaded -- which is every
 * English run -- no key is built at all and the template is simply zipped back
 * together.
 *
 * @param strings - The literal parts, supplied by the tag.
 * @param values - The interpolated values, supplied by the tag.
 * @returns The translated string, or the English one.
 */
export function __(strings: TemplateStringsArray, ...values: unknown[]): string {
  // a declared fast path rather than a guard: without it the key is built, the
  // lookup misses, and the branch below answers with this same `zip()` -- so no
  // answer changes and nothing can be written that fails when it goes. What it
  // buys is that every run of every app with no translations builds no key at
  // all, which is the path this whole design is arranged around
  if (active === undefined) {
    return zip(strings, values);
  }

  const entry = lookup(keyOf(strings));

  // a catalog that answers a plural object where the source asked for a string
  // is a catalog that has drifted from the source, which is `sigil check`'s to
  // report -- here it falls back, because what a wrong shape must not do is
  // replace a working sentence with `[object Object]`
  if (typeof entry !== 'string') {
    if (entry !== undefined) {
      log(`expected a string for ${JSON.stringify(keyOf(strings))}`);
    }

    return zip(strings, values);
  }

  return fill(entry, values);
}

/**
 * Translates a sentence that has a plural, keyed on its singular English.
 *
 * ```ts
 * __n(aliases.length, 'Alias:', 'Aliases:')
 * __n(n, '{0} file changed', '{0} files changed')
 * ```
 *
 * The count is `{0}` and anything else passed is `{1}` onwards. A call rather
 * than a tag because a plural needs two English forms and a template carries
 * one -- the same split gettext has between `__()` and `__n()`.
 *
 * The catalog entry is an object of categories rather than a mini-syntax:
 * `{ one: 'Alias:', other: 'Aliases:' }`, selected with `Intl.PluralRules`, so
 * Polish's four categories and Arabic's six come free rather than needing a
 * grammar written for them. English selects with `count === 1`, which is why
 * no `Intl` is constructed unless a catalog is in play.
 *
 * @param count - What is being counted, and `{0}`.
 * @param one - The English singular, and the catalog key.
 * @param other - The English plural.
 * @param values - Any further values, from `{1}`.
 * @returns The translated string, or the English one.
 */
export function __n(count: number, one: string, other: string, ...values: unknown[]): string {
  const args = [count, ...values];
  const english = (): string => fill(count === 1 ? one : other, args);

  if (active === undefined) {
    return english();
  }

  const entry = lookup(one);

  if (entry === undefined) {
    return english();
  }

  // a plain string where a plural was asked for is taken rather than refused:
  // a language with one form for every count -- Japanese, Chinese, Korean --
  // has nothing an object would say that the string does not
  if (typeof entry === 'string') {
    return fill(entry, args);
  }

  rules ??= new Intl.PluralRules(current);

  const form = entry[rules.select(count) as PluralCategory] ?? entry.other;

  return typeof form === 'string' ? fill(form, args) : english();
}

/**
 * The pair English falls back to, which is also the catalog key for it.
 *
 * The same string in two roles rather than one copy too many: at the call site
 * it is the key -- the English *is* the key -- and here it is the floor a
 * malformed entry lands on. A refusal has to name some vocabulary, and this is
 * the one every user of every locale can rely on.
 */
const ENGLISH_PAIR = ['y', 'n'] as const;

/**
 * The keys a yes-or-no prompt accepts, and the hint they are drawn as.
 *
 * Both halves of one answer, because the whole point is that they cannot come
 * apart: a hint translated on its own gives a prompt that displays `(J/n)` and
 * ignores `j`, which is a hint that parses and lies.
 */
export interface ConfirmKeys {
  /** The hint, `(Y/n)` in English, with the default's half capitalized. */
  hint: string;
  /** Every key that means no, lowercased. */
  no: readonly string[];
  /** Every key that means yes, lowercased. */
  yes: readonly string[];
}

/**
 * The first code point of a string, lowercased, or nothing for an empty one.
 *
 * By code point rather than by code unit, so an astral character is one key
 * rather than half a surrogate pair -- the rule `highlightRuns()` already keeps.
 * `toLowerCase()` rather than the locale variant, for `camelCase()`'s reason read
 * in this function's own direction: the locale one reads the *process* locale, and
 * in Turkish and Azeri `I` lowercases to the dotless `ı`. So an entry of `I/n`
 * would have a key of `ı` on a machine set to `tr-TR` while the reader pressing
 * that key sends `i` -- `confirm()` compares against `k.name.toLowerCase()`, which
 * is not locale-sensitive -- and the key would stop matching there and nowhere
 * else. A result longer than one code point is harmless by contrast, because a key
 * here is only ever compared and never used to index.
 *
 * @param half - One side of the pair.
 * @returns The key, or an empty string.
 */
function keyOfHalf(half: string): string {
  const points = [...half];
  const first = (points[0] ?? '').toLowerCase();

  // a combining mark and a control or format character are each a code point
  // that is not a *key*: a terminal sends no keystroke a reader could match them
  // with, and the mark would attach itself to the `(` the hint opens with -- so
  // `´a/n` drew a hint of `(́a/n)` whose first half advertised `a`, which is not
  // the key
  if (/[\p{C}\p{M}]/u.test(first)) {
    return '';
  }

  // and a first glyph with a shorter **precomposed** form is the same lie one step
  // along, because the precomposed form is what a keyboard sends: a decomposed
  // `e\u0301/n` has a key of `e` and draws `(É/n)`, so a reader pressing the É key
  // sends the single code point `é` and nothing matches. Making the key the whole
  // cluster is not the fix either -- `readOne()` decodes a keystroke by code
  // point, so a two-code-point key could never match anything. So the half is
  // refused and English stands, which is why a catalog writes its pair in the form
  // the keyboard produces.
  //
  // Asked as `NFC` rather than as "is the next code point a mark", which is the
  // approximation this started as and is too broad by two cases that are *not*
  // lies: an emoji with a variation selector draws the same glyph its base code
  // point is the key for, and a flag's two regional indicators have no
  // precomposed form at all, so pressing one sends the first indicator -- which is
  // the key. Both are accepted, and only a half that really has a one-code-point
  // spelling is refused
  const glyph = first + (points[1] ?? '');

  return [...glyph.normalize('NFC')].length < [...glyph].length ? '' : first;
}

/**
 * Builds the hint and the accepted keys from the two halves of a pair.
 *
 * One builder rather than one per path, so that the English fallback and a
 * translated entry cannot produce differently-shaped hints -- and so that the
 * hint is built here rather than parsed back out of a string, which is what
 * keeps one function answering for both.
 *
 * It is rendered from the **halves** rather than from the keys, which is worth
 * being exact about because the loose version of that sentence is what makes the
 * decomposed case below look impossible: `(Ja/nein)` draws a whole word and the
 * key is `j`. So what holds by construction is narrower than "the hint is the
 * keys" -- it is that each key is the first code point of the half drawn, and
 * `keyOfHalf()` refuses every half where that first code point is not also the
 * first thing a reader sees.
 *
 * **The hint is authoritative and English is additive.** `y` and `n` are
 * accepted on top of whatever the entry named, and each is dropped where it
 * would contradict the entry: a romanized `n/a` has `n` meaning *yes*, as the
 * user was told, so English `n` is refused rather than giving one keypress two
 * meanings. That precedence is forced by the hint being the thing on screen.
 *
 * @param yesHalf - The half that means yes, as written.
 * @param noHalf - The half that means no, as written.
 * @param fallback - Whether yes is the default, which is the half capitalized.
 * @returns The hint and the keys.
 */
function pairKeys(yesHalf: string, noHalf: string, fallback: boolean): ConfirmKeys {
  const yes = keyOfHalf(yesHalf);
  const no = keyOfHalf(noHalf);
  const yesKeys = [yes];
  const noKeys = [no];

  if (yes !== 'y' && no !== 'y') {
    yesKeys.push('y');
  }
  if (no !== 'n' && yes !== 'n') {
    noKeys.push('n');
  }

  return {
    hint: `(${fallback ? capitalize(yesHalf) : yesHalf}/${fallback ? noHalf : capitalize(noHalf)})`,
    no: noKeys,
    yes: yesKeys,
  };
}

/**
 * The first code point of a string upper-cased, which is how the default shows.
 *
 * By code point for `keyOfHalf()`'s reason, and `toUpperCase()` for its other
 * one. The capital is only *applied* where pressing what is shown would send the
 * key, which is what keeps the mark from being a lie: `keyOfHalf()` reads the
 * half as written and lowercases it, so the glyph on screen has to lowercase back
 * to that same key.
 *
 * Two mappings fail that and both are reachable. A one-to-many mapping -- `ß` is
 * `SS`, `ﬁ` is `FI` -- would draw `(SS/n)` over a key of `ß`, so a reader presses
 * `s` and nothing happens. And the Turkish dotless `ı` upper-cases to `I`, which
 * is one code point and still the *wrong* one: `I` lowercases to `i`, so pressing
 * the glyph shown sends a key the prompt does not read. Both leave the half as
 * written, which marks nothing and lies about nothing -- the lesser of the two,
 * and the one this file's rule about a hint that parses and lies picks.
 *
 * @param half - One side of the pair.
 * @returns The half with its first character upper-cased, where that is safe.
 */
function capitalize(half: string): string {
  const [first, ...rest] = [...half];

  if (first === undefined) {
    return half;
  }

  const upper = first.toUpperCase();

  return upper.toLowerCase() === first ? upper + rest.join('') : half;
}

/**
 * The accepted keys and the hint for a yes-or-no prompt, read out of a pair.
 *
 * The catalog entry is `y/n` -- the two keys and nothing else -- and the parens
 * and the capital are this function's. Which settles the thing a hint and a
 * pair of key literals would otherwise get wrong in opposite directions: there
 * is **one** entry rather than three, so a translator has no second place to
 * disagree with themselves, and the hint is built here rather than read back out
 * of a sentence. Built from the **halves** rather than from the keys, which
 * `pairKeys()` is exact about and this sentence used to be loose about -- being
 * loose about it is what hid the decomposed case.
 *
 * The *lookup* is the caller's -- `confirmKeys(__`y/n`, { fallback })` -- for two
 * reasons that both point the same way. It is where every other `__` in this
 * repository is, which is what "it renders at the call site" means; and the key
 * generator deliberately skips this module, because the `__` here is a local
 * declaration rather than an import binding and `importBindings()` has nothing
 * to match -- so a tag written here is a key `SIGIL_KEYS` would not carry and
 * `sigil check` would report an app's own translation of it as an orphan.
 *
 * The *parsing* is here, because this is the module that already decides whether
 * a catalog entry is usable and falls back when it is not: `__()` does exactly
 * that for an entry of the wrong shape, through the same logger. `prompt.ts`
 * could not, being a `sigil add` entry that may import only what the package
 * publishes -- `src/debug/` has no subpath, so a parse living there could not
 * say when it had refused an entry.
 *
 * What that costs is **about 700 bytes on the root entry's path**, measured rather
 * than waved at: `dist/index.mjs` imports `./i18n.mjs` for `__`, and an entry
 * chunk is not shaken per importer, so everything this barrel exports is on the
 * graph an app that answers `--version` loads -- 6,825 bytes to 7,513 at the
 * commit that measured it, against the 20 kB ceiling `test/dist.test.ts` holds,
 * which is the number to trust rather than this one. Paid rather than avoided, because the
 * alternative is a published subpath of its own, which is permanent API surface
 * for one consumer, and `prompt.ts` has to reach it through a published subpath
 * whichever module it is in.
 *
 * What is **not** translatable is the punctuation and the order: a locale that
 * shows no first, or wants fullwidth parens, cannot say so. Making those
 * translatable means parsing a sentence to find the keys again, which is the
 * thing this shape exists to avoid.
 *
 * @param pair - The entry, which is `__`y/n`` at the call site.
 * @param options - The one thing the hint depends on besides the pair.
 * @param options.fallback - Whether yes is the default, which is the half capitalized.
 * @returns The hint and the keys.
 */
export function confirmKeys(pair: string, options: { fallback: boolean }): ConfirmKeys {
  // a boolean in this position is the call as it was before SIG-1222, from a caller `tsc` never
  // sees: a `.js` file, or a prompt `sigil add` copied before the change. It is read as the
  // fallback, because refusing it would make every yes-or-no question in such an app throw
  // on upgrade, and destructuring it would draw `(y/N)` over a prompt whose Enter says yes.
  // The type names only the object, so code that type-checks writes the new form
  const fallback: unknown =
    typeof options === 'boolean' ? options : (options as { fallback?: unknown } | null)?.fallback;
  if (typeof fallback !== 'boolean') {
    throw new TypeError('Expected confirmKeys() options to be { fallback: boolean }');
  }
  const halves = pair.split('/').map((half) => half.trim());
  const [yesHalf = '', noHalf = ''] = halves;

  // refused rather than guessed at, which is the rule a data type already
  // follows: two halves or it is not a pair, each has to name a key, and the
  // two keys have to differ or one keypress means both answers. English stands
  // and says so, because a hint nobody can read is worse than an English one
  if (
    halves.length !== 2 ||
    keyOfHalf(yesHalf) === '' ||
    keyOfHalf(noHalf) === '' ||
    keyOfHalf(yesHalf) === keyOfHalf(noHalf)
  ) {
    if (active !== undefined) {
      log(
        `expected two distinct keys for ${JSON.stringify(ENGLISH_PAIR.join('/'))}, ` +
          `got ${JSON.stringify(pair)}`
      );
    }

    return pairKeys(...ENGLISH_PAIR, fallback);
  }

  return pairKeys(yesHalf, noHalf, fallback);
}

/**
 * The POSIX modifiers that name a script, as the script subtag they mean.
 *
 * A `Map` rather than an object literal, because the modifier is read out of the
 * environment and `@constructor` must not find `Object.prototype`'s.
 */
const POSIX_SCRIPTS = new Map([
  ['cyrillic', 'Cyrl'],
  ['latin', 'Latn'],
]);

/** A script subtag: four letters, where a region is two letters or three digits. */
const SCRIPT_RE = /^[a-z]{4}$/i;

/**
 * Turns whatever is in the environment into a BCP 47 tag, or nothing.
 *
 * `Intl` refuses every POSIX form there is -- `en_US.UTF-8`, `pt_BR`,
 * `de_DE@euro` and `C` all throw `RangeError` -- so "lean on
 * `Intl.getCanonicalLocales`" is not an option that exists and this is done by
 * hand. Two traps it has to know: `POSIX` canonicalizes to `posix` rather than
 * throwing, so a resolver that trusts the answer reads the C locale as a
 * language; and `nonsense` canonicalizes to `nonsense`, because
 * canonicalization checks syntax and not existence -- which is harmless, since
 * a tag no loader is keyed by simply reads as English.
 *
 * A POSIX locale never carries a script subtag, and the two modifiers that name
 * one are read as one: `sr_RS@latin` is `sr-Latn-RS` and `uz_UZ@cyrillic` is
 * `uz-Cyrl-UZ`, because dropping them would hand a Latin-script reader the
 * Cyrillic catalog. Every other modifier -- `@euro` -- says nothing about
 * language and is dropped.
 *
 * @param raw - An environment value, or a tag an app named.
 * @returns A canonical tag, or nothing for English.
 */
export function normalizeLocale(raw: string | undefined): string | undefined {
  if (!raw) {
    return;
  }

  // `LANGUAGE` is a `:`-separated preference list and the others are not, so
  // taking the first entry is right for all of them
  const first = raw.split(':')[0].trim();

  // `de_DE.UTF-8@euro` is a tag, a codeset and a modifier; the tag is a
  // question about language, and so is a modifier that names a script
  let tag = first.replace(/[@.].*$/, '').replace(/_/g, '-');

  // the C locale is this feature's `NO_COLOR`: it is what CI generally holds,
  // and English is the right answer for a CI log. Asked before `Intl`, which
  // would throw for `C` and quietly answer `posix` for `POSIX`
  if (!tag || /^(c|posix)$/i.test(tag)) {
    return;
  }

  const script = POSIX_SCRIPTS.get(/@([^.]*)/.exec(first)?.[1].toLowerCase() ?? '');

  if (script) {
    const [language, ...rest] = tag.split('-');

    // a tag that already spells a script keeps its own rather than gaining a
    // second one, which `Intl` would refuse
    if (!SCRIPT_RE.test(rest[0] ?? '')) {
      tag = [language, script, ...rest].join('-');
    }
  }

  try {
    return Intl.getCanonicalLocales(tag)[0];
  } catch {
    // a value nobody meant as a locale is not a decision, which is the rule an
    // empty environment variable already follows in the parser
    return;
  }
}

/**
 * Resolves the locale from an app's own answer and the environment.
 *
 * `AppOptions.locale`, then `SIGIL_LOCALE`, then `LC_ALL`, then `LC_MESSAGES`,
 * then `LANG`, then `Schema.defaultLocale`, then English --
 * `SIGIL_COLOR_SCHEME`'s chain, with its reasons. Each step down is less
 * specific knowledge about the same question. The app is on top because a named
 * locale is a statement about its output rather than a guess at the terminal,
 * and the user is next because what they are correcting is the detection.
 * `LC_ALL` over `LC_MESSAGES` over `LANG` is POSIX's own order, and messages are
 * what this is about.
 *
 * `Schema.defaultLocale` is at the **bottom**, under every environment variable
 * and above English, which is the one place a fallback can go: an app saying
 * "ship in German unless the machine asks otherwise" is a weaker statement than
 * the machine's own `LANG`, and a stronger one than the English in the source.
 * That is also why it is a second property rather than a second writer of
 * `AppOptions.locale` -- two precedences under one name is how a default comes
 * to override the user.
 *
 * `SIGIL_LOCALE` sits above `LC_ALL` because it is the user correcting *this
 * tool* where `LC_ALL` is the system's general answer -- the same place
 * `SIGIL_COLOR_SCHEME` sits relative to `COLORFGBG`. Namespaced because there is
 * no cross-tool convention for forcing a CLI's message locale the way
 * `NO_COLOR` is one for colour, so an unnamespaced name would claim a standard
 * that does not exist.
 *
 * `Intl.DateTimeFormat().resolvedOptions().locale` is deliberately not asked:
 * it reads the *host* rather than the environment, and answers `en-US` on a
 * machine with `LANG=C.UTF-8` set.
 *
 * @param env - The environment to read.
 * @param explicit - What the app named, which outranks all of it.
 * @param fallback - The app's default, which only answers when nothing else did.
 * @returns A canonical tag, or nothing for English.
 */
export function resolveLocale(
  env: Record<string, string | undefined> = {},
  explicit?: string,
  fallback?: string
): string | undefined {
  for (const raw of [explicit, env.SIGIL_LOCALE, env.LC_ALL, env.LC_MESSAGES, env.LANG, fallback]) {
    if (raw?.trim()) {
      return normalizeLocale(raw);
    }
  }

  return undefined;
}

/**
 * The tags to try, most specific first.
 *
 * `de-DE` is `de-DE` then `de`; `zh-Hans-CN` is `zh-Hans-CN`, `zh-Hans`, `zh`.
 * So an app that ships one `zh` catalog serves every Chinese locale there is,
 * and one that ships `pt-BR` and `pt` serves Brazil from the first and Portugal
 * from the second.
 *
 * This is the **literal** chain, truncating what was written. Finding a catalog
 * also walks the chain of the tag's likely-subtags form, so that `zh-TW` -- which
 * truncates straight to `zh` -- reaches a `zh-Hant` catalog; `findLoader()` has
 * the order.
 *
 * @param tag - A canonical tag.
 * @returns The chain, most specific first.
 */
export function localeChain(tag: string): string[] {
  const chain: string[] = [];

  for (let at: string = tag; at; at = at.slice(0, at.lastIndexOf('-'))) {
    chain.push(at);

    if (!at.includes('-')) {
      break;
    }
  }

  return chain;
}

/**
 * The tag with the subtags it leaves implicit filled in, or nothing.
 *
 * `zh-TW` is `zh-Hant-TW` and `pt-BR` is `pt-Latn-BR`: CLDR's likely subtags,
 * which is the only place the script a region-only tag means is written down.
 * The base name, so an extension does not come along into the chain. A tag
 * `Intl` cannot parse is no answer rather than an exception -- the literal chain
 * still stands for it.
 *
 * @param tag - A canonical tag.
 * @returns The maximized tag, or nothing.
 */
function likelyTag(tag: string): string | undefined {
  try {
    return new Intl.Locale(tag).maximize().baseName;
  } catch {
    return undefined;
  }
}

/**
 * Finds the loader for a tag, walking the fallback chain.
 *
 * Both sides are normalized before they are compared, because a loader map is
 * written by hand: an app that keys one `de_DE` or `de-de` means `de-DE`, and
 * matching the spelling rather than the tag would leave it unreachable with
 * nothing to say so.
 *
 * The order is the literal chain down to, and not including, the bare
 * language -- unless the bare language is what was asked for, when it is the
 * whole of that chain; then the chain of the tag's likely-subtags form; then the
 * bare language. So what was asked for still wins exactly, `zh` with `zh` and
 * `zh-Hans` registered included, a registered `zh-TW` beats a `zh-Hant`, and a
 * `zh-Hant` beats a `zh` for a `zh-TW` that never spelled its script -- which no
 * POSIX locale can, so without the second step a script-specific catalog is
 * unreachable from `LANG`. The likely form never changes the language and never
 * swaps one region for another, so `pt-BR` is `pt-Latn-BR` and reaches `pt`
 * rather than `pt-PT`; it can add a region a tag did not name, so `zh-Hant`
 * reaches a registered `zh-Hant-TW`.
 *
 * The likely form is only asked for when the map holds a script-specific
 * catalog in the requested language, because that is the only kind of key it
 * can add -- every tag in its chain the literal chain lacks spells a script --
 * and `maximize()` reads CLDR's likely-subtags data, measured at about 1.3 ms
 * in a cold process against 0.06 for `getCanonicalLocales()`. An app that ships
 * `de` and `pt-BR` never pays it.
 *
 * @param locales - The loader map.
 * @param tag - The canonical tag to serve.
 * @returns The matching tag and its loader, or nothing.
 */
function findLoader(
  locales: Locales,
  tag: string
): { loader: LocaleLoader; tag: string } | undefined {
  const byTag = new Map<string, LocaleLoader>();

  for (const [key, loader] of Object.entries(locales)) {
    const normal = normalizeLocale(key);

    // first spelling wins, so a map with both `de` and `de_DE` keeps the one
    // that was written first rather than depending on key order twice over
    if (normal && !byTag.has(normal)) {
      byTag.set(normal, loader);
    }
  }

  const first = (candidates: string[]): { loader: LocaleLoader; tag: string } | undefined => {
    for (const candidate of candidates) {
      const loader = byTag.get(candidate);

      if (loader) {
        return { loader, tag: candidate };
      }
    }

    return undefined;
  };

  const literal = localeChain(tag);
  const language = literal.at(-1) as string;
  // a bare language is its own whole literal chain, and is what was asked for
  const exact = first(literal.length === 1 ? literal : literal.slice(0, -1));

  if (exact) {
    return exact;
  }

  const scripted = [...byTag.keys()].some((key) => {
    const [head, second = ''] = key.split('-');
    return head === language && SCRIPT_RE.test(second);
  });
  const likely = scripted ? likelyTag(tag) : undefined;

  // the likely chain ends at the language already; it is named again so that
  // a likely form `Intl` could not give still reaches it
  return first([...(likely ? localeChain(likely) : []), language]);
}

/**
 * Reads a catalog out of whatever a loader answered.
 *
 * A JSON module import answers `{ default: … }` and a hand-written loader
 * answers the catalog, so both are taken -- the second is what
 * `{ default: Catalog }` in the type is for.
 *
 * @param answer - What the loader resolved with.
 * @returns The catalog, or nothing when it is not one.
 */
function readCatalog(answer: unknown): Catalog | undefined {
  const value =
    answer && typeof answer === 'object' && 'default' in answer
      ? (answer as { default: unknown }).default
      : answer;

  return value && typeof value === 'object' ? (value as Catalog) : undefined;
}

/**
 * Puts a locale into effect, loading its catalog.
 *
 * A loader that throws, or that answers something that is not a catalog, leaves
 * English in effect and says so through `sigil:i18n`. That is the rule a
 * missing key already follows one step along: what a broken translation must
 * not do is fail a parse, because the English it falls back to is a working
 * message and the user is already being told something went wrong.
 *
 * The **latest** call wins, whatever order the loaders settle in. Each call
 * takes a generation before it awaits anything, and one that finds the
 * generation moved when its loader settles puts nothing into effect and
 * resolves -- never rejects, even where its loader threw, because a load
 * nobody wants any more has failed nobody. Nothing is cleared while a load is
 * in flight either: the catalog, the tag and the plural selector change
 * together, at the one assignment, so `locale()` never changes before the
 * catalog does. `loadCatalog()` comes through here too, so
 * an older `setLocale()` still loading cannot overwrite what a later `main()`
 * resolved.
 *
 * @param tag - A canonical tag, or nothing for English.
 */
async function use(tag: string | undefined): Promise<void> {
  const generation = ++generations;

  const commit = (catalog: Catalog | undefined, resolved: string | undefined): void => {
    active = catalog;
    current = resolved;
    rules = undefined;
  };

  if (!tag || !registered) {
    commit(undefined, tag);
    return;
  }

  const found = findLoader(registered, tag);

  if (!found) {
    log(`no catalog for ${tag}`);
    commit(undefined, tag);
    return;
  }

  let answer: unknown;

  try {
    answer = await found.loader();
  } catch (err) {
    if (generation === generations) {
      log(`loader for ${found.tag} threw: ${errorMessage(err)}`);
      commit(undefined, tag);
    }

    return;
  }

  if (generation !== generations) {
    log(`loader for ${found.tag} was superseded`);
    return;
  }

  const catalog = readCatalog(answer);

  if (!catalog) {
    log(`loader for ${found.tag} answered no catalog`);
  }

  commit(catalog, found.tag);
}

/**
 * Resolves the locale and loads its catalog, once, before anything is printed.
 *
 * Called by `main()` ahead of `parse()`, because `__()` renders where it is
 * called and a parse error is the first thing that can be printed. A `parse()`
 * reached directly, as a library, has had no such call and renders English --
 * which is the rule `renderToString()` already follows by never going and
 * asking for a colour scheme.
 *
 * @param locales - The loader map, kept for `setLocale()`.
 * @param env - The environment to resolve from.
 * @param explicit - What the app named, which outranks the environment.
 * @param fallback - `Schema.defaultLocale`, which the environment outranks.
 */
export async function loadCatalog(
  locales: Locales | undefined,
  env: Record<string, string | undefined> = {},
  explicit?: string,
  fallback?: string
): Promise<void> {
  registered = locales;
  // the variables as they are now: the catalog below is chosen from these, and an
  // extension mounted after a hook has changed the environment must be told the same locale
  const { SIGIL_LOCALE, LC_ALL, LC_MESSAGES, LANG } = env;
  asked = () => resolveLocale({ SIGIL_LOCALE, LC_ALL, LC_MESSAGES, LANG }, explicit, fallback);

  // an app with no catalogs has nothing to resolve a locale *for*, which is
  // most apps -- so the common path never asks `Intl.getCanonicalLocales()`
  // whether `LANG` names a language. A declared fast path rather than a guard:
  // `use(undefined)` is what it skips to, and the only thing it changes is
  // that `locale()` answers nothing, which is the right answer when English is
  // what is in effect
  //
  // a `defaultLocale` is not a catalog, so it does not open this gate: an app
  // that names one and ships none has nothing to load either
  await use(locales ? resolveLocale(env, explicit, fallback) : undefined);
}

/**
 * Takes the catalog, the tag and the loader map, for a nested `main()` to put
 * back.
 *
 * Returns the undo rather than a value to hand to one, so that the shape of
 * what is kept is this file's business and not the caller's. The plural selector
 * is not kept: it is derived from the tag and rebuilt on first use, which is what
 * every other commit already relies on. The generation counter is not kept
 * either -- the undo moves it **forward**, so a load still in flight when the
 * undo runs, a `setLocale()` the nested call did not await, cannot settle on top
 * of what was put back.
 *
 * Unconditional: it overwrites whatever is in effect when it runs, however it
 * got there. Whether to run it is `nested-call.ts`'s decision, and the reason
 * is recorded there.
 *
 * Exported from this file for `nested-call.ts` and from no public entry: `index.ts`
 * does not name it, so it is not on `@ttylabs/sigil/i18n` (SIG-1221). It reads the
 * state above, so it lives beside it; `loadCatalog()` is different because an app
 * calls it.
 *
 * @returns A function that puts the state taken now back.
 */
export function saveLocale(): () => void {
  const was = { active, asked, current, registered };

  return (): void => {
    ({ active, asked, current, registered } = was);
    rules = undefined;
    generations++;
  };
}

/**
 * Runs a function with no catalog in effect, so every `__` inside it answers
 * the English it was written in.
 *
 * For an error that is addressed to whoever wrote the app rather than to the
 * person running it -- a coded developer error is English only -- and whose
 * sentence is built by code that is shared with a path where it is translated.
 * The alternative is a second spelling of each sentence, which is how two
 * readers of one rule come to disagree. Synchronous, so nothing else can build a
 * string while the catalog is out, and the previous state is put back whether
 * `fn` returns or throws. It does not wait for a promise: an async `fn` is
 * translated again after its first `await`, and a catalog change `fn` makes
 * itself is overwritten on the way out. A missing key is not logged, since no catalog is
 * active to miss in.
 *
 * Exported for the parser's route reader and for the toolchain's markdown reference,
 * which prints a sentence help also prints and must not vary it by locale (SIG-1052).
 * Not for apps: it is published at `@ttylabs/sigil/internal/toolchain` and nowhere
 * else (SIG-1222). It carries no internal tag, which would strip it from the
 * declarations the toolchain compiles against: `@ttylabs/cli` is a separate
 * package and imports it by name (SIG-1110).
 *
 * @param fn - What to run.
 * @returns What it returned.
 */
export function inEnglish<T>(fn: () => T): T {
  const was = active;
  active = undefined;

  try {
    return fn();
  } finally {
    active = was;
  }
}

/**
 * Changes the locale after the app has started, which is what a config file is
 * for.
 *
 * Asynchronous because it loads a catalog. What it cannot do is reach back: a
 * string is translated where it is built, so a locale set here does not change
 * one already rendered -- which means a **parse error** always uses the
 * environment's locale, because the parse failed before the app read its
 * config, and so does `--help`, which is printed before `run()`. That is the
 * right answer rather than a gap: an app that never got to read its config
 * never had an answer to offer.
 *
 * `undefined` puts English back, which is also how a test clears one.
 *
 * Two calls that overlap end with the **later** one in effect, however long
 * each loader takes; the earlier one resolves having put nothing into effect,
 * and whatever was in effect stays so until the later one's catalog arrives.
 *
 * @param tag - A locale tag, in any spelling, or nothing for English.
 */
export async function setLocale(tag: string | undefined): Promise<void> {
  const normal = normalizeLocale(tag);

  asked = () => normal;
  await use(normal);
}

/**
 * What a host hands the module of an extension it mounts, so that the extension's
 * own copy of the runtime can pick its own catalog by the host's locale.
 *
 * Plain data, which is the one thing that crosses between two copies of this
 * module: a function the extension exports is called with it, and nothing is put
 * anywhere both copies have to agree on.
 */
export interface MountContext {
  /** The runtime of the host. Equal to the extension's own only where they share one. */
  readonly copy: symbol;
  /** The locale the host was asked for, or nothing for English. */
  readonly locale?: string | undefined;
}

/**
 * The context the host passes to the function an extension's module exports.
 *
 * `locale` is the tag the host **asked for** and not the one its own catalog was
 * found under: `LANG=de_AT` served by a host's `de` is still `de-AT`, so an
 * extension that ships `de-AT` is reached. Asked of the app's last `main()` or
 * `setLocale()`, so a host with no `locales` of its own still has one to hand
 * on, and nothing when neither ran -- a library that called `parse()` directly
 * has no locale, which is the rule it already follows for its own messages.
 *
 * Exported from this file for the mount in `extensions/extension.ts` and from no
 * public entry, as `saveLocale()` is (SIG-1221). The type it returns is public,
 * because the function an extension exports is called with it.
 *
 * @returns The context.
 */
export function mountContext(): MountContext {
  return { copy, locale: asked?.() };
}

/**
 * Puts the catalog of a mounted extension into effect, in the extension's own copy
 * of the runtime, by the locale its host asked for (SIG-1009).
 *
 * An extension is built against a copy of the runtime of its own, so its `__`
 * reads this module's state and not the host's, and the host cannot reach it. What
 * reaches it is the call the host makes: it calls the function the extension's
 * module exports with a {@link MountContext}, and this is what that function does
 * with it. `sigil build` writes the call into the module it generates; a
 * hand-written extension makes it itself.
 *
 * Nothing is done for a call with no context -- a host from before this existed, or
 * the extension run as the program it also is, whose own `main()` loads its catalog
 * -- or where the host is this very copy. That last is a runtime the two share,
 * where the module state is one and loading the extension's catalog would take the
 * host's out of effect; the shared runtime keeps the host's, and the extension's
 * strings are translated only by what the host's catalog holds. An extension that
 * declares no `locales` puts English in effect in its own copy, so that what an
 * earlier extension sharing the copy loaded does not translate it.
 *
 * The host's catalog never translates the extension's sentences and the
 * extension's never translates the host's, because each reads only its own copy --
 * which is true of a runtime the extension carries, and not of one it shares.
 *
 * @param context - What the function was called with.
 * @param locales - The extension's `locales`.
 */
export async function loadMountedCatalog(
  context: unknown,
  locales: Locales | undefined
): Promise<void> {
  if (typeof context !== 'object' || context === null) {
    return;
  }

  const { copy: host, locale: tag } = context as Partial<MountContext>;

  if (typeof host !== 'symbol' || host === copy) {
    return;
  }

  // the host's own resolution, with no environment of the extension's: the host has
  // already read it, and a second reading could disagree with the first
  await loadCatalog(locales, {}, typeof tag === 'string' ? tag : undefined);
}

/**
 * The locale that was resolved, or nothing where English was asked for.
 *
 * Where a catalog was found this is the tag it was found *under* rather than
 * the one that was asked for, so `LANG=de_AT` served by a `de` catalog answers
 * `de` -- which is what `Intl.PluralRules` is constructed with, and is the one
 * reader that has to agree with the catalog rather than with the request.
 *
 * A tag here does **not** mean a catalog is in effect: `LANG=de` with no `de`
 * loader resolves `de` and renders English, and an app that declared no
 * `locales` at all resolves nothing, because there was no question to answer.
 *
 * @returns The tag, or nothing.
 */
export function locale(): string | undefined {
  return current;
}

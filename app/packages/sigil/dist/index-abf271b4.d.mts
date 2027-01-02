/**
 * The plural categories CLDR defines. A locale uses some subset: English has
 * `one` and `other`, Polish `one`/`few`/`many`/`other`, Arabic all six.
 */
type PluralCategory = "zero" | "one" | "two" | "few" | "many" | "other";
/**
 * A plural entry: one string per category the target locale uses. `other` is
 * the only one every locale has, so it is the one that is required.
 */
type PluralForms = Partial<Record<PluralCategory, string>> & {
  other: string;
};
/**
 * A catalog is flat and keyed by the English sentence, with `{0}`, `{1}` where
 * the values go. Flat rather than nested because a lookup is then a property
 * access rather than a path walk, and the fallback needs no merge rule.
 */
type Catalog = Record<string, string | PluralForms>;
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
type LocaleLoader = () => Promise<Catalog | {
  default: Catalog;
}>;
/** The loader map an app declares as `Schema.locales`. */
type Locales = Record<string, LocaleLoader>;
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
declare function templateKey(cooked: readonly (string | undefined)[], raw: readonly string[]): string;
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
declare function __(strings: TemplateStringsArray, ...values: unknown[]): string;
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
declare function __n(count: number, one: string, other: string, ...values: unknown[]): string;
/**
 * The keys a yes-or-no prompt accepts, and the hint they are drawn as.
 *
 * Both halves of one answer, because the whole point is that they cannot come
 * apart: a hint translated on its own gives a prompt that displays `(J/n)` and
 * ignores `j`, which is a hint that parses and lies.
 */
interface ConfirmKeys {
  /** The hint, `(Y/n)` in English, with the default's half capitalized. */
  hint: string;
  /** Every key that means no, lowercased. */
  no: readonly string[];
  /** Every key that means yes, lowercased. */
  yes: readonly string[];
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
declare function confirmKeys(pair: string, options: {
  fallback: boolean;
}): ConfirmKeys;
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
declare function normalizeLocale(raw: string | undefined): string | undefined;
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
declare function resolveLocale(env?: Record<string, string | undefined>, explicit?: string, fallback?: string): string | undefined;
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
declare function localeChain(tag: string): string[];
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
declare function loadCatalog(locales: Locales | undefined, env?: Record<string, string | undefined>, explicit?: string, fallback?: string): Promise<void>;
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
declare function inEnglish<T>(fn: () => T): T;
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
declare function setLocale(tag: string | undefined): Promise<void>;
/**
 * What a host hands the module of an extension it mounts, so that the extension's
 * own copy of the runtime can pick its own catalog by the host's locale.
 *
 * Plain data, which is the one thing that crosses between two copies of this
 * module: a function the extension exports is called with it, and nothing is put
 * anywhere both copies have to agree on.
 */
interface MountContext {
  /** The runtime of the host. Equal to the extension's own only where they share one. */
  readonly copy: symbol;
  /** The locale the host was asked for, or nothing for English. */
  readonly locale?: string | undefined;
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
declare function loadMountedCatalog(context: unknown, locales: Locales | undefined): Promise<void>;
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
declare function locale(): string | undefined;
export { resolveLocale as _, MountContext as a, __ as c, inEnglish as d, loadCatalog as f, normalizeLocale as g, localeChain as h, Locales as i, __n as l, locale as m, ConfirmKeys as n, PluralCategory as o, loadMountedCatalog as p, LocaleLoader as r, PluralForms as s, Catalog as t, confirmKeys as u, setLocale as v, templateKey as y };
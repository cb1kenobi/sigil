/**
 * The public entry of the translation layer, which is `@ttylabs/sigil/i18n`.
 *
 * The implementation and its state are in `engine.ts`, which is private: it holds
 * two functions that exist only to wire up `main()` and the extension mount --
 * `saveLocale()` and `mountContext()` -- and that are no part of the API an app
 * is promised (SIG-1221). They have to read the module's state, so they live
 * beside it, and what keeps them off the public subpath is that this file names
 * what it publishes instead of re-exporting the module whole. The bundler shares
 * `engine.ts` between every entry that reaches it as one chunk, so this is still
 * one copy of the state however the entries are imported -- which
 * `test/dist.test.ts` writes through one built entry and reads through another to
 * prove.
 *
 * A name added to `engine.ts` is therefore not public until it is added here.
 */
import { _ as resolveLocale, a as MountContext, c as __, f as loadCatalog, g as normalizeLocale, h as localeChain, i as Locales, l as __n, m as locale, n as ConfirmKeys, o as PluralCategory, p as loadMountedCatalog, r as LocaleLoader, s as PluralForms, t as Catalog, u as confirmKeys, v as setLocale, y as templateKey } from "./index-abf271b4.mjs";
export { type Catalog, type ConfirmKeys, type LocaleLoader, type Locales, type MountContext, type PluralCategory, type PluralForms, __, __n, confirmKeys, loadCatalog, loadMountedCatalog, locale, localeChain, normalizeLocale, resolveLocale, setLocale, templateKey };
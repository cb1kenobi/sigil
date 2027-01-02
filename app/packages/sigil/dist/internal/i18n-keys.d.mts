/**
 * Every message the framework itself can print, keyed on its English.
 *
 * 350 keys, which is what a catalog has to carry to translate sigil's own
 * output whole. `sigil check` reads this to say which of them an app's
 * catalogs are missing -- and the other way round, so a reworded English
 * sentence shows up as one missing key and one orphan rather than as silence.
 *
 * It is a *generated* list rather than a hand-kept one for the reason every
 * other derived table here is: a second copy of the English that somebody has
 * to remember to edit is a copy that goes out of date, and the key is the
 * English, so there is nothing else for this to be.
 */
export declare const SIGIL_KEYS: readonly string[];
/**
 * The 9 of those whose catalog entry is an object of plural categories
 * rather than a string.
 *
 * A catalog may answer either -- a plain string is taken for a language with
 * one form for every count, which is what Japanese, Chinese and Korean have --
 * so this is what a catalog author needs to know rather than something the
 * lookup enforces.
 */
export declare const SIGIL_PLURAL_KEYS: readonly string[];
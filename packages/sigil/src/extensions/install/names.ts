/**
 * What Windows will not make a file of, written once for the two places that
 * refuse it: an archive's entries (`tar.ts`) and a mount or a version, which
 * are directories (`store.ts`).
 *
 * It is a module of its own because `store.ts` is on the path a mounted
 * `extensions` command loads and `tar.ts` must not be, so neither can import
 * the other for it.
 */

/**
 * A device name Windows reserves, with or without an extension: `CON`, `PRN`,
 * `AUX`, `NUL`, `COM0` to `COM9`, `LPT0` to `LPT9` (the superscript digits
 * count as digits too) and the console handles `CONIN$` and `CONOUT$`.
 */
export const RESERVED: RegExp =
  /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(?:\..*)?$/i;

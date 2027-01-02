/**
 * What `@ttylabs/sigil/error-handler` publishes (SIG-1232).
 *
 * The root entry is the one home of `CLIError`, `UsageError`, `errorExitCode`,
 * `errorHandler`, `errorMessage` and `renderError`, so this subpath exports only what
 * the root does not: the spelling of a value a message echoes, the question that tells
 * a Node system error from a crash, and the refusal of a parse another copy built. It is
 * a file of its own because `error-handler.ts` is the module the root, the renderer and
 * the tests import the handler from, and a module cannot publish less to one importer
 * than it does to another.
 *
 * @module
 */
/**
 * A value as a message may quote it, with nothing in it a terminal would act on
 * and nothing in it that reads differently from what it is.
 *
 * Every control character becomes `\xNN`, two upper-case hex digits -- the
 * spelling the build's escape pass writes and the one `util.inspect` prints --
 * so `ESC ] 0 ; PWNED BEL` in a mistyped command arrives on stderr as the text
 * `\x1B]0;PWNED\x07` rather than as a sequence that renames the reader's
 * window. `\p{Cc}` is exactly C0, `DEL` and C1, every one of them below
 * U+0100, so two digits suffice for each: U+009B, the one-character CSI, is
 * `\x9B`, which is also what that escape means to JavaScript.
 *
 * **A format character, U+2028 and U+2029, and any other default-ignorable
 * character become `\u{NNNN}`** -- upper-case hex, as above, at least four
 * digits and as many more as the code point needs, which is also what that
 * escape means to JavaScript. Every one but the soft hyphen is above U+00FF, so
 * the two-digit spelling cannot hold them. They are not a terminal's
 * to act on, they are a reader's to be misled by: U+202E, the right-to-left
 * override, makes the terminal draw the rest of the line reversed, so a
 * message reads differently from what was written, and U+200B, U+200C and U+200D
 * are not drawn at all, so two values that print identically can differ. U+2028
 * and U+2029 end a line to JavaScript and are drawn as one by some terminals,
 * which is the forged second line again. U+FEFF, the tag characters and the
 * Arabic number signs are `\p{Cf}` too and go the same way. The soft hyphen,
 * U+00AD, is the one format character the two-digit spelling holds, so it is
 * `\xAD`.
 *
 * **The default-ignorable characters that are not format characters go the same
 * way**: U+3164 HANGUL FILLER and U+115F HANGUL CHOSEONG FILLER are letters
 * drawn blank, U+034F is a combining mark with no glyph, and the variation
 * selectors (U+FE00 to U+FE0F and U+E0100 to U+E01EF) draw nothing of their own.
 * Each one makes two values print alike that are not. **U+FE0F is escaped too**,
 * so a heart (U+2764) followed by it echoes as the heart and then `\u{FE0F}`,
 * for the reason the joiner below is.
 *
 * **U+2800 BRAILLE PATTERN BLANK goes the same way**, as `\u{2800}`: it draws as
 * a space but is a symbol rather than a space, so a value holding it prints like
 * one holding U+0020 and differs. The rest of the braille block is visible and
 * is left alone.
 *
 * **The zero-width joiner is escaped like the rest**, so a joined emoji in an
 * echoed value prints with `\u{200D}` between its parts. That is the honest
 * rendering of what was typed: an echoed value is not prose, and a joiner is
 * the one character of the class a person means -- but nobody can tell from the
 * glyph whether it is there, which is the property the rest of the class is
 * escaped for.
 *
 * **`\t`, `\n` and `\r` are escaped too**, which is where this parts company with
 * the build pass. That pass leaves them alone because they are the file's own
 * formatting; inside a quoted value they are the value's content, and a newline
 * there is the worst of the set rather than the most harmless -- `mycli
 * $'x\nError: something else'` would print a second `Error:` line the program
 * never wrote, which is a forged message rather than a garbled one.
 *
 * The backslash is not escaped, so a value that already held the four
 * characters `\x1B` reads the same as one that held `ESC`. That is the price of
 * not doubling every backslash in a Windows path somebody mistyped, and it is a
 * price only in legibility: what reaches the terminal is inert either way.
 *
 * For a value the framework **echoes** -- argv, an environment variable, a
 * config file, a registry -- and not for the message around it: an app's own
 * error message keeps its SGR, because the error handler writes what it is
 * handed, which is the line SIG-412 drew.
 *
 * @param value - The value, of any type; it is turned into a string first.
 * @returns The string, with each control, format or default-ignorable character
 * as `\xNN` or `\u{NNNN}`.
 */
export declare function escapeControls(value: unknown): string;
/** What reads a parse that another copy may have built, for the message. */
declare const READERS: {
  readonly catalog: "command catalog";
  readonly prompt: "prompt";
};
/**
 * Refuses a parse another copy of this package built, before a reader walks it.
 *
 * A prompt that names an `option`, and the command catalog, read a parse's
 * commands at `cmd[Internal]`, which is this copy's symbol: a state another copy
 * built carries that copy's, so the read is `undefined` and what failed was
 * `Cannot read properties of undefined` -- a property of a symbol the caller
 * cannot see. It is the registries' rule again, refuse rather
 * than read, for the same reason: the fields of `Internal` are not a contract
 * between versions, so a reader never reaches through the other copy's key.
 *
 * Asked of the first context only, and only when this copy's key is missing,
 * so a state this copy built -- every one in an app with one runtime -- pays one
 * property read and nothing else; the symbols are walked on the way to a throw.
 *
 * @param contexts - A parse's command chain, as `ParseState.contexts` has it.
 * @param reader - What is about to read it.
 * @throws If the chain was built by another copy.
 */
export declare function assertOwnParse(contexts: readonly unknown[] | undefined, reader: keyof typeof READERS): void;
/**
 * An error Node raised from a system call.
 *
 * A leaf module with no imports, so the error handler and the toolchain can ask
 * it without a cycle. `@ttylabs/sigil/error-handler` publishes it, and the root does not.
 */
/**
 * Whether a thrown value is one of Node's system errors: an `Error` with a string
 * `code` (`ENOENT`, `EACCES`, `EISDIR`) **and** a string `syscall` (`open`,
 * `mkdir`).
 *
 * Both, because `code` alone is set by npm, by rolldown (`PARSE_ERROR`) and by an
 * app's own errors, none of which is the file system answering a request. Node
 * sets `syscall` on every system error and nothing else commonly does, which is
 * what tells them apart. That takes in a failed `spawn` and a refused connection
 * as well as a file the file system refused. The error is tested itself and not through its `cause`: an `Error`
 * an app wrapped one in is the app's own report or its own bug, and which of the
 * two is the app's to say.
 *
 * Never throws, since it is asked on the error path and a getter of somebody's
 * own may.
 *
 * @param err - The thrown value.
 * @returns `true` when it is an `Error` carrying a string `code` and a string `syscall`.
 */
export declare function isSystemError(err: unknown): err is Error & {
  code: string;
  syscall: string;
};
export {};
/**
 * Printing a command somebody will paste into a shell.
 *
 * A message that says what to run has to say it in a form a shell reads back as
 * the same arguments. `word()` is that form for bash and zsh, and
 * `windowsWord()` is the form a native Windows path needs, where `cmd.exe` and
 * PowerShell have to read one command. The messages that print an argument
 * cannot come to disagree about what needs quoting.
 */

/**
 * One argument as a shell would have to read it.
 *
 * Quoted unless it is a single plain word, which is the smaller rule than
 * enumerating what a shell splits on -- and the enumeration was wrong:
 * `/[\s"'\\$`]/u` left `;`, `&`, `|`, `(`, `)` and `<` unquoted, so a
 * destination called `docs/foo;rm` printed a command whose second half is a
 * second command. Measured. The set a shell treats as ordinary is small and
 * known, so that is what is matched rather than the set it does not.
 *
 * **Single** quotes, which is the other half and was `JSON.stringify` -- double
 * quotes, inside which bash, zsh and PowerShell all still expand `$` and a
 * backtick. Measured by having bash parse the printed command: a path ending
 * `foo$HOME` was passed as `foo/Users/chris`, and one ending
 * `` foo`echo PWNED` `` ran the `echo`. A single-quoted string expands nothing
 * at all, and the one character it cannot hold is closed, escaped and reopened,
 * which is the shell's own idiom. Found by review, twice. A native Windows path is
 * `windowsWord()`'s instead: `cmd.exe` does not read these single quotes.
 *
 * @param text - The argument.
 * @returns It, safe to paste.
 */
export function word(text: string): string {
  // no `=`, which zsh expands: an unquoted word beginning with one is
  // equals-expansion, so `--out =out` -- a legal directory name -- printed a
  // command that bash passes as `=out` and **zsh** passes as `/bin/ls`'s
  // directory. Measured in the shell this diagnostic is pasted into by default.
  // `foo=bar` is quoted with it, which costs two characters. Found by review
  if (/^[\w./@:+-]+$/u.test(text)) {
    return text;
  }
  return `'${text.replaceAll("'", String.raw`'\''`)}'`;
}

/**
 * One argument as `cmd.exe` and PowerShell both read it, when it is a native
 * Windows path (SIG-1192).
 *
 * `word()` single-quotes, and a backslash is not a plain word, so every native
 * path would be a name that begins and ends with `'`. `cmd.exe` has no
 * single-quote quoting, so those quotes are characters of the name and a space
 * splits the command. Double quotes are the form both shells read. A `"`
 * (U+0022) cannot occur in a Windows name. A space, an apostrophe, `&` and
 * `^` are literal inside the double quotes in both shells.
 *
 * `cmd.exe` also expands `%NAME%` inside those double quotes when `NAME` is
 * set: the expansion happens before quoting is looked at, and the quotes do
 * not stop it. Pasted into `cmd.exe`, that path is a different path. It is
 * right in PowerShell only, where `%` is literal. A lone `%`, or `%NAME%`
 * where `NAME` is unset, stays literal at the `cmd.exe` prompt. There is no
 * escape for `%` inside quotes there, and no one spelling both shells read,
 * so the path stays double-quoted.
 *
 * `$` and a backtick expand inside PowerShell's double quotes and are literal
 * to `cmd.exe`. PowerShell also reads U+201C, U+201D and U+201E as double
 * quotes, so each of them ends a double-quoted string, and a path holding
 * one of them takes the same branch. That branch is a PowerShell
 * single-quoted string. An apostrophe in it is doubled, and so are U+2018,
 * U+2019, U+201A and U+201B, which PowerShell reads as single quotes.
 * Doubling each is PowerShell's own `EscapeSingleQuotedStringContent`;
 * `'\''` is bash's, and PowerShell reads it as a string that never closes.
 * Those four are literal inside double quotes, so a path that holds one and
 * none of `$`, a backtick or a typographic double quote stays double-quoted.
 * `cmd.exe` reads the single-quoted form as characters of the name, and it
 * does not treat the typographic quotes as quotes. The path that needs the
 * single-quoted form is the rare one.
 *
 * Quoting is all this does. `rmdir` and `del` are `Remove-Item` in PowerShell,
 * whose `-Path` is a wildcard pattern, so a `[`, a `]` or a backtick that
 * reaches it intact is still read as wildcard syntax there. That is outside
 * SIG-1192 and is not handled.
 *
 * @param text - The argument, a native Windows path.
 * @returns It, quoted for PowerShell. Quoted for `cmd.exe` too when it is
 *   double-quoted and holds no `%NAME%` for a variable that is set.
 */
export function windowsWord(text: string): string {
  // the rare path. PowerShell expands `$` and a backtick inside double quotes,
  // and reads U+201C, U+201D and U+201E as double quotes. `cmd.exe` does
  // neither, and it cannot read the single quotes this branch prints
  if (/[$`\u201c\u201d\u201e]/u.test(text)) {
    // double every character PowerShell reads as a single quote: `'`, U+2018,
    // U+2019, U+201A and U+201B. A function, so a `$` in the path is not a
    // replacement pattern
    return `'${text.replaceAll(/['\u2018\u2019\u201a\u201b]/gu, (quote) => quote + quote)}'`;
  }

  return `"${text}"`;
}

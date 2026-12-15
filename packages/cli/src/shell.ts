/**
 * Printing a command somebody will paste into a shell.
 *
 * A message that says what to run has to say it in a form a shell reads back as
 * the same arguments. `word()` is that form for bash, zsh and PowerShell, and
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
 * splits the command. Double quotes are the form both shells read. A `"` cannot
 * occur in a Windows name, and a space or an apostrophe needs nothing else
 * inside them.
 *
 * `$` and a backtick are literal to `cmd.exe` and expand inside PowerShell's
 * double quotes, so a path that holds either is a PowerShell single-quoted
 * string instead. An apostrophe in that form is doubled, which is PowerShell's
 * own escape: `'\''` is bash's, and PowerShell reads it as a string that never
 * closes. `cmd.exe` reads this single-quoted form as characters of the name.
 * The path that needs it is the rare one.
 *
 * @param text - The argument, a native Windows path.
 * @returns It, safe to paste into PowerShell, and into `cmd.exe` when it holds
 *   neither `$` nor a backtick.
 */
export function windowsWord(text: string): string {
  // the rare path. PowerShell expands both inside double quotes; `cmd.exe` does
  // not, and it cannot read the single quotes this branch prints
  if (/[$`]/.test(text)) {
    return `'${text.replaceAll("'", "''")}'`;
  }

  return `"${text}"`;
}

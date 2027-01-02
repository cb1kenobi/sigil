import { treeSitterHighlighter } from '@ttylabs/highlight-tree-sitter';
/**
 * Syntax highlighting with a grammar: tree-sitter behind the same seam
 * `highlightCode()` plugs into.
 *
 *   node demos/components/72-highlight-tree-sitter.js
 *   NO_COLOR=1 node demos/components/72-highlight-tree-sitter.js
 *
 * `@ttylabs/highlight-tree-sitter` is a package of its own, so an app that wants
 * more than a lexer installs it and an app that does not pays nothing. It is async
 * once -- loading WebAssembly is -- and then it is a plain `Highlighter`: the same
 * `(code, lang) => spans` that `markdown()`, `diff()` and `TextArea()` already take,
 * naming the same tokens, so one theme colors both (`65-highlight.js` is the lexer).
 *
 * The first section is what the grammar buys: the places a lexer has to guess and a
 * parser does not. The rest hands it to the seams.
 */
import { diff, highlightCode, markdown, TextArea } from '@ttylabs/sigil/components';
import { renderToString } from '@ttylabs/sigil/element';
import { themedCascade } from '@ttylabs/sigil/theme';

const highlight = await treeSitterHighlighter({
  languages: ['bash', 'diff', 'javascript', 'json', 'markdown', 'typescript'],
});
console.log(`loaded: ${highlight.languages.join(' ')}\n`);

/** What each highlighter says each stretch of `code` is, where the two disagree. */
function disagreements(code, lang) {
  const at = (spans) => {
    const tokens = Array.from({ length: code.length });
    for (const span of spans) {
      tokens.fill(span.token, span.start, span.end);
    }
    return tokens;
  };
  const lexer = at(highlightCode(code, lang));
  const grammar = at(highlight(code, lang));
  const rows = [];
  let start = -1;
  for (let i = 0; i <= code.length; i++) {
    const differs = i < code.length && lexer[i] !== grammar[i];
    if (differs && start < 0) {
      start = i;
    } else if (!differs && start >= 0) {
      rows.push({ grammar: grammar[start], lexer: lexer[start], text: code.slice(start, i) });
      start = -1;
    }
  }
  return rows;
}

const tricky = [
  'if (ready) /ab+c/.test(line);', // a regular expression after a `)`: the lexer sees a division
  'const o = { default: 1, class: 2 };', // a keyword is a property name here
].join('\n');

console.log('where the lexer guesses and the grammar knows:\n');
for (const row of disagreements(tricky, 'ts')) {
  console.log(
    `  ${JSON.stringify(row.text).padEnd(10)} lexer: ${String(row.lexer).padEnd(9)} grammar: ${row.grammar}`
  );
}

const document = `# Release notes

This release is **faster**: \`parse()\` is *incremental* now.

\`\`\`ts
const half = total / 2 / count; // a division, twice
\`\`\`

\`\`\`sh
node ./bin/app.js --verbose "$@" | tee app.log
\`\`\`
`;

console.log(
  '\nmarkdown(), whose headings and inline spans are the grammar’s, and whose fences are read as their language:\n'
);
console.log(markdown(document, { highlight, width: 72 }));

const patch = [
  '--- a/app.json',
  '+++ b/app.json',
  '@@ -1,3 +1,3 @@',
  ' {',
  '-  "port": 3000,',
  '+  "port": 8080,',
  '   "verbose": false',
].join('\n');

console.log('\ndiff():\n');
console.log(diff({ patch }, { highlight, width: 72 }));

console.log('\na TextArea with lang: "ts", drawn by the default theme:\n');
const area = TextArea({
  highlight,
  lang: 'ts',
  lineNumbers: true,
  value: 'export const answer: number = 42; // the one that is\nconst re = /\\d+/g;',
});
console.log(renderToString(area, { cascade: themedCascade(), height: 4, width: 72 }));

highlight.dispose();

import { ERASE, treeSitterHighlighter } from '../src/index.js';
import { everything, holdClock, said } from './helpers.js';
import { getWasmPath } from 'tree-sitter-wasm';
import { describe, expect, it, vi } from 'vitest';
import { Language, Parser, Query } from 'web-tree-sitter';

holdClock();

describe('the highlighter', () => {
  it('should be a synchronous Highlighter once it has resolved', async () => {
    const highlight = await everything();

    // the seam is `(code, lang) => spans`, and a promise here would be the whole defect
    const spans = highlight('const a = 1;', 'ts');
    expect(Array.isArray(spans)).toBe(true);
    expect(said('const a = 1;', spans)).toStrictEqual([
      ['const', 'keyword'],
      ['1', 'number'],
    ]);
  });

  it('should load every built-in language by default and name them', async () => {
    const highlight = await everything();

    for (const name of [
      'bash',
      'diff',
      'javascript',
      'json',
      'markdown',
      'tsx',
      'typescript',
      'yaml',
    ]) {
      expect(highlight.languages, name).toContain(name);
    }
  });

  it('should draw TypeScript the way a grammar reads it', async () => {
    const highlight = await everything();
    const code = [
      '// note',
      'interface Point { x: number }',
      'export async function load<T>(path: string): Promise<T> {',
      '  return await read(path, 3, `a ${path}`);',
      '}',
    ].join('\n');

    const tokens = said(code, highlight(code, 'typescript'));

    expect(tokens).toContainEqual(['// note', 'comment']);
    expect(tokens).toContainEqual(['interface', 'keyword']);
    expect(tokens).toContainEqual(['Point', 'type']);
    expect(tokens).toContainEqual(['number', 'type']);
    expect(tokens).toContainEqual(['load', 'function']);
    expect(tokens).toContainEqual(['read', 'function']);
    expect(tokens).toContainEqual(['3', 'number']);
    expect(tokens).toContainEqual(['`a ${path}`', 'string']);
  });

  it('should tell a regular expression after a condition from a division', async () => {
    // `highlightCode()` guesses by the token before, and `)` is a division to it
    const highlight = await everything();
    const code = 'if (ok) /ab+/.test(s);\nconst half = a / 2 / 3;';

    const tokens = said(code, highlight(code, 'js'));

    expect(tokens).toContainEqual(['/ab+/', 'regexp']);
    expect(tokens.filter(([text]) => text.includes('/'))).toStrictEqual([['/ab+/', 'regexp']]);
  });

  it('should leave a keyword used as a property name alone', async () => {
    const highlight = await everything();
    const code = 'const o = { default: 1, class: 2 };\no.default;';

    const tokens = said(code, highlight(code, 'js'));

    expect(tokens.filter(([, token]) => token === 'keyword')).toStrictEqual([['const', 'keyword']]);
  });

  it('should draw a JSON key as a property and a value as what it is', async () => {
    const highlight = await everything();
    const code = '{ "a": "x", "b": [1, true, null] }';

    expect(said(code, highlight(code, 'json'))).toStrictEqual([
      ['"a"', 'property'],
      ['"x"', 'string'],
      ['"b"', 'property'],
      ['1', 'number'],
      ['true', 'constant'],
      ['null', 'constant'],
    ]);
  });

  it('should draw shell, YAML and a patch', async () => {
    const highlight = await everything();

    const sh = 'if [ -f x ]; then echo "$HOME" | grep y; fi # done';
    const shTokens = said(sh, highlight(sh, 'sh'));
    expect(shTokens).toContainEqual(['if', 'keyword']);
    expect(shTokens).toContainEqual(['echo', 'function']);
    expect(shTokens).toContainEqual(['HOME', 'variable']);
    expect(shTokens).toContainEqual(['# done', 'comment']);

    const yaml = '# c\nname: a\nlist: [1, true]\nref: &x null';
    const yamlTokens = said(yaml, highlight(yaml, 'yml'));
    expect(yamlTokens).toContainEqual(['name', 'property']);
    expect(yamlTokens).toContainEqual(['1', 'number']);
    expect(yamlTokens).toContainEqual(['# c', 'comment']);

    const patch = '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n';
    const patchTokens = said(patch, highlight(patch, 'diff'));
    expect(patchTokens).toContainEqual(['@@ -1 +1 @@', 'hunk']);
    expect(patchTokens).toContainEqual(['-old', 'deleted']);
    expect(patchTokens).toContainEqual(['+new', 'inserted']);
  });

  it('should draw Markdown, its inline spans, and the code in its fences as that language', async () => {
    const highlight = await everything();
    const doc = '# Title\n\nSome *emph*, **strong** and `code`.\n\n```ts\nconst a = 1;\n```\n';

    const tokens = said(doc, highlight(doc, 'md'));

    expect(tokens).toContainEqual(['Title', 'heading']);
    expect(tokens).toContainEqual(['*emph*', 'emphasis']);
    expect(tokens).toContainEqual(['**strong**', 'strong']);
    expect(tokens).toContainEqual(['`code`', 'code']);
    // the fence's body is TypeScript, not "code"
    expect(tokens).toContainEqual(['const', 'keyword']);
    expect(tokens).toContainEqual(['1', 'number']);
  });

  it('should not read a paragraph too long to be one for its emphasis, which is not linear', async () => {
    const highlight = await everything();
    // 12,000 characters of unclosed emphasis took 1.8 seconds to read as inline Markdown
    const doc = `# Title\n\n${'*a '.repeat(4000)}\n`;

    // `performance.now()` is held, and with it the deadline that would hide a slow read
    const before = Date.now();
    const tokens = said(doc, highlight(doc, 'md'));
    const took = Date.now() - before;

    expect(tokens).toContainEqual(['Title', 'heading']);
    expect(tokens.map(([, token]) => token)).not.toContain('emphasis');
    expect(took).toBeLessThan(1000);
    // and a paragraph under the limit is read
    expect(said('*a* b', highlight('*a* b', 'md'))).toContainEqual(['*a*', 'emphasis']);
  });

  it('should not read a fence in a language it does not have', async () => {
    const highlight = await everything();
    const doc = '```cobol\nIDENTIFICATION DIVISION.\n```\n';

    const tokens = said(doc, highlight(doc, 'markdown'));

    expect(tokens.map(([, token]) => token)).not.toContain('keyword');
  });

  it('should answer in offsets into the value, past what is wider than a code unit', async () => {
    const highlight = await everything();
    const code = 'const s = "\u{1F600}\u{1F600}"; const n = 12;';

    const tokens = said(code, highlight(code, 'ts'));

    expect(tokens).toContainEqual(['"\u{1F600}\u{1F600}"', 'string']);
    expect(tokens).toContainEqual(['12', 'number']);
  });

  it('should name every language by what a fence, an extension or a person would type', async () => {
    const highlight = await everything();
    const code = 'const a = 1;';
    const expected = highlight(code, 'typescript');

    for (const alias of ['ts', 'TS', ' typescript ', 'mts', 'cts', 'TypeScript']) {
      expect(highlight(code, alias), alias).toStrictEqual(expected);
    }
    expect(highlight('echo hi', 'zsh')).toStrictEqual(highlight('echo hi', 'bash'));
    expect(highlight('echo hi', 'shell')).toStrictEqual(highlight('echo hi', 'sh'));
    expect(highlight('a: 1', 'yaml')).toStrictEqual(highlight('a: 1', 'yml'));
    expect(highlight('{}', 'jsonc')).toStrictEqual(highlight('{}', 'json'));
    expect(highlight('+a', 'patch')).toStrictEqual(highlight('+a', 'diff'));
  });

  it('should read JSX as JavaScript, and TSX as its own grammar', async () => {
    const highlight = await everything();
    const jsx = 'const a = <div className="x">{n}</div>;';

    expect(said(jsx, highlight(jsx, 'jsx'))).toContainEqual(['"x"', 'string']);
    expect(said(jsx, highlight(jsx, 'tsx'))).toContainEqual(['"x"', 'string']);
    // a type argument is TypeScript's, which `.ts` cannot say and `.tsx` can
    const tsx = 'const a = useState<string>("x");';
    expect(said(tsx, highlight(tsx, 'tsx'))).toContainEqual(['string', 'type']);
  });

  it('should answer with no spans for a language it has no grammar for, and for none', async () => {
    const highlight = await everything();

    expect(highlight('x = 1', 'cobol')).toStrictEqual([]);
    expect(highlight('x = 1')).toStrictEqual([]);
    expect(highlight('x = 1', '')).toStrictEqual([]);
    expect(highlight('x = 1', 'constructor')).toStrictEqual([]);
    expect(highlight('x = 1', '__proto__')).toStrictEqual([]);
    expect(highlight(undefined as never, 'ts')).toStrictEqual([]);
    expect(highlight('', 'ts')).toStrictEqual([]);
  });

  it('should answer with spans that are in order and never overlap, for every language', async () => {
    const highlight = await everything();
    const doc = '# t\n\n```sh\necho "$a" # c\n```\n\n*a* `b` [c](d)\n';

    for (const [code, lang] of [
      ['const a = /x/g; // c\n`${a}`', 'ts'],
      ['{ "a": [1, null] }', 'json'],
      [doc, 'markdown'],
      ['a: [1, &x b]\n# c', 'yaml'],
      ['echo "a" | b # c', 'sh'],
      ['-a\n+b\n@@ -1 +1 @@', 'diff'],
    ] as const) {
      const spans = highlight(code, lang);
      let last = 0;
      for (const span of spans) {
        expect(span.start, `${lang} ${JSON.stringify(span)}`).toBeGreaterThanOrEqual(last);
        expect(span.end).toBeGreaterThan(span.start);
        expect(span.end).toBeLessThanOrEqual(code.length);
        last = span.end;
      }
      expect(spans.length, lang).toBeGreaterThan(0);
    }
  });

  it('should draw only token names a class can carry', async () => {
    const highlight = await everything();
    const code = '# a\n\n*b* **c** `d` [e](f)\n\n```js\nconst a = 1; // c\n```\n';

    for (const span of highlight(code, 'md')) {
      expect(span.token).toMatch(/^[A-Za-z][\w-]*$/);
    }
  });

  it('should hand the same answer back for the same value', async () => {
    const highlight = await everything();
    const code = 'let a = 1;';

    expect(highlight(code, 'ts')).toBe(highlight(code, 'ts'));
  });
});

describe('the options', () => {
  it('should load only the languages it was asked for', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['json'] });

    expect(highlight.languages).toStrictEqual(['json', 'jsonc']);
    expect(highlight('{ "a": 1 }', 'json').length).toBeGreaterThan(0);
    expect(highlight('const a = 1;', 'ts')).toStrictEqual([]);
    highlight.dispose();
  });

  it('should load Markdown with the inline grammar it needs', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['markdown'] });

    expect(said('*a*', highlight('*a*', 'md'))).toStrictEqual([['*a*', 'emphasis']]);
    highlight.dispose();
  });

  it('should add an app grammar, by name and by alias, and draw it through the table', async () => {
    // JSON's own compiled grammar, under a name of the app's: the point is the route,
    // from a path and a query to spans, and not what the grammar is
    const highlight = await treeSitterHighlighter({
      grammars: {
        config: {
          aliases: ['cfg'],
          highlights: '(string) @string\n(number) @number\n(comment) @comment',
          wasm: getWasmPath('json'),
        },
      },
      languages: [],
    });

    expect(highlight.languages).toStrictEqual(['cfg', 'config']);
    for (const lang of ['config', 'CFG']) {
      expect(said('[1, "a"]', highlight('[1, "a"]', lang))).toStrictEqual([
        ['1', 'number'],
        ['"a"', 'string'],
      ]);
    }
    highlight.dispose();
  });

  it('should read an app grammar from bytes and from a file URL', async () => {
    const { readFileSync } = await import('node:fs');
    const { pathToFileURL } = await import('node:url');
    const wasm = getWasmPath('json');
    const highlight = await treeSitterHighlighter({
      grammars: {
        a: { highlights: '(number) @number', wasm: new Uint8Array(readFileSync(wasm)) },
        b: { highlights: '(number) @number', wasm: pathToFileURL(wasm) },
      },
      languages: [],
    });

    expect(said('[1]', highlight('[1]', 'a'))).toStrictEqual([['1', 'number']]);
    expect(said('[1]', highlight('[1]', 'b'))).toStrictEqual([['1', 'number']]);
    highlight.dispose();
  });

  it('should let an app grammar replace a built-in of the same name', async () => {
    const highlight = await treeSitterHighlighter({
      grammars: { json: { highlights: '(number) @comment', wasm: getWasmPath('json') } },
      languages: ['json'],
    });

    expect(said('[1, "a"]', highlight('[1, "a"]', 'json'))).toStrictEqual([['1', 'comment']]);
    highlight.dispose();
  });

  it('should join a query given in parts, the later part winning', async () => {
    const highlight = await treeSitterHighlighter({
      grammars: {
        data: {
          highlights: ['(number) @number', '(number) @comment'],
          wasm: getWasmPath('json'),
        },
      },
      languages: [],
    });

    expect(said('[1]', highlight('[1]', 'data'))).toStrictEqual([['1', 'comment']]);
    highlight.dispose();
  });

  it('should read a grammar own captures before the table, and the app before both', async () => {
    const highlight = await treeSitterHighlighter({
      captures: { number: 'constant', string: 'type' },
      grammars: {
        data: {
          captures: { string: 'invalid' },
          highlights: '(number) @number (string) @string',
          wasm: getWasmPath('json'),
        },
      },
      languages: [],
    });

    // the app-wide row for `string` beats the grammar's; `number` has only the app's
    expect(said('[1, "a"]', highlight('[1, "a"]', 'data'))).toStrictEqual([
      ['1', 'constant'],
      ['"a"', 'type'],
    ]);
    highlight.dispose();
  });

  it("should let an app's row beat a built-in grammar's row for the same capture", async () => {
    const highlight = await treeSitterHighlighter({
      captures: { property: 'property', 'string.special': 'string' },
      languages: ['javascript'],
    });
    const code = 'obj.name = /re+/g;';

    // the built-in script grammars draw `property` as nothing and `string.special` as a regexp
    expect(said(code, highlight(code, 'js'))).toStrictEqual(
      expect.arrayContaining([
        ['name', 'property'],
        ['/re+/g', 'string'],
      ])
    );
    highlight.dispose();
  });

  it('should draw nothing for a capture it was told to draw as null', async () => {
    const highlight = await treeSitterHighlighter({
      captures: { comment: null },
      languages: ['json'],
    });

    expect(highlight('{ /* c */ "a": 1 }', 'json').map((span) => span.token)).not.toContain(
      'comment'
    );
    highlight.dispose();
  });

  it('should let a later pattern win and @none clear what an earlier one drew', async () => {
    const highlight = await treeSitterHighlighter({
      grammars: {
        data: {
          highlights: '(array) @string\n(number) @number\n((number) @none (#eq? @none "2"))',
          wasm: getWasmPath('json'),
        },
      },
      languages: [],
    });
    const code = '[1, 2, 3]';

    expect(said(code, highlight(code, 'data'))).toStrictEqual([
      ['[', 'string'],
      ['1', 'number'],
      [', ', 'string'],
      [', ', 'string'],
      ['3', 'number'],
      [']', 'string'],
    ]);
    highlight.dispose();
  });

  it('should name a language that is not built in, rather than fail on a property of nothing', async () => {
    // plain JavaScript reaches here with no type to stop it
    await expect(treeSitterHighlighter({ languages: ['python' as never] })).rejects.toThrow(
      /^tree-sitter: "python" is not a built-in language\. Expected one of: bash, /
    );
    await expect(treeSitterHighlighter({ languages: ['constructor' as never] })).rejects.toThrow(
      /"constructor" is not a built-in language/
    );
    await expect(
      treeSitterHighlighter({ languages: ['markdown_inline' as never] })
    ).rejects.toThrow(/"markdown_inline" is not a built-in language/);
  });

  it('should say which grammar an alias in languages belongs to', async () => {
    await expect(treeSitterHighlighter({ languages: ['ts' as never] })).rejects.toThrow(
      /"ts" is not a built-in language; it is an alias of "typescript", which is the name to list/
    );
    await expect(treeSitterHighlighter({ languages: ['yml' as never] })).rejects.toThrow(
      /alias of "yaml"/
    );
  });

  it('should name the language, and say why, when a grammar will not load', async () => {
    await expect(
      treeSitterHighlighter({
        grammars: { bad: { highlights: '(x) @y', wasm: new Uint8Array([1, 2, 3]) } },
        languages: [],
      })
    ).rejects.toThrow(/grammar for "bad" did not load/);
  });

  it('should name the language, and say why, when a query will not compile', async () => {
    await expect(
      treeSitterHighlighter({
        grammars: { data: { highlights: '(no_such_node) @string', wasm: getWasmPath('json') } },
        languages: [],
      })
    ).rejects.toThrow(/query for "data" did not compile/);
  });

  it('should answer with nothing after dispose', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['json'] });
    expect(highlight('[1]', 'json')).toHaveLength(1);

    highlight.dispose();

    expect(highlight('[1]', 'json')).toStrictEqual([]);
    expect(highlight.languages.length).toBeGreaterThan(0);
    expect(() => highlight.dispose()).not.toThrow();
  });

  it('should keep two highlighters apart', async () => {
    const one = await treeSitterHighlighter({ languages: ['json'] });
    const two = await treeSitterHighlighter({ languages: ['json'] });

    one('[1]', 'json');
    one.dispose();

    expect(two('[1]', 'json')).toHaveLength(1);
    two.dispose();
  });
});

describe('a regular expression, in every grammar that has one', () => {
  it.each(['js', 'ts', 'tsx'])('should draw one as a regexp in %s', async (lang) => {
    const highlight = await everything();
    const code = 'if (ok) /re+/g.test(x);';

    expect(said(code, highlight(code, lang))).toContainEqual(['/re+/g', 'regexp']);
  });
});

describe('what a highlighter holds', () => {
  it('should not list the inline grammar as a language, nor read a fence that names it', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['markdown'] });

    expect(highlight.languages).not.toContain('markdown_inline');
    expect(highlight('*a*', 'markdown_inline')).toStrictEqual([]);
    // a fence naming it is no more a language than the lexer's `lang` is: the block
    // keeps the color of the fence it is, and the emphasis in it is not read
    const fenced = '```markdown_inline\n*a* `b`\n```\n';
    expect(said(fenced, highlight(fenced, 'md')).map(([, token]) => token)).not.toContain(
      'emphasis'
    );
    // and Markdown still reads its paragraphs with it
    expect(said('*a*', highlight('*a*', 'md'))).toStrictEqual([['*a*', 'emphasis']]);
    highlight.dispose();
  });

  it('should accept ERASE as a row of an app, which clears what an earlier pattern drew', async () => {
    const highlight = await treeSitterHighlighter({
      captures: { number: ERASE },
      languages: ['json'],
    });

    expect(highlight('[1]', 'json')).toStrictEqual([]);
    highlight.dispose();
  });

  it('should compile a grammar once however many highlighters read it', async () => {
    const first = await treeSitterHighlighter({ languages: ['json'] });
    const load = vi.spyOn(Language, 'load');

    const second = await treeSitterHighlighter({ languages: ['json'] });
    first.dispose();
    const third = await treeSitterHighlighter({ languages: ['json'] });

    expect(load).not.toHaveBeenCalled();
    expect(third('[1]', 'json')).toHaveLength(1);
    second.dispose();
    third.dispose();
    load.mockRestore();
  });

  it('should free what it built when a later grammar does not load', async () => {
    const parserDeletes = vi.spyOn(Parser.prototype, 'delete');
    const queryDeletes = vi.spyOn(Query.prototype, 'delete');

    await expect(
      treeSitterHighlighter({
        grammars: {
          broken: {
            highlights: '(pair) @key',
            // the first query compiles and this one does not
            injections: '(nope) @x',
            wasm: getWasmPath('json'),
          },
        },
        languages: ['json', 'yaml'],
      })
    ).rejects.toThrow(/"broken".*did not compile/);

    // json, yaml and the broken grammar's own: one parser and one query each
    expect(parserDeletes).toHaveBeenCalledTimes(3);
    expect(queryDeletes).toHaveBeenCalledTimes(3);
    parserDeletes.mockRestore();
    queryDeletes.mockRestore();
  });

  it('should parse again only the paragraph of Markdown that changed', async () => {
    const highlight = await treeSitterHighlighter({ languages: ['markdown'] });
    const doc = '*one*\n\n*two*\n\n*three*\n\n*four*\n';
    highlight(doc, 'md');
    const parse = vi.spyOn(Parser.prototype, 'parse');

    const after = highlight(doc.replace('two', 'to'), 'md');
    const whole = await treeSitterHighlighter({ languages: ['markdown'] });

    // the document's own parse and the one paragraph, where it was five
    expect(parse).toHaveBeenCalledTimes(2);
    expect(after).toStrictEqual(whole(doc.replace('two', 'to'), 'md'));
    whole.dispose();
    parse.mockRestore();
    highlight.dispose();
  });
});

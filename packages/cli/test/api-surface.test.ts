import {
  codeIdentifiers,
  declaredExports,
  declaredValues,
  documentedBySubpath,
  documentedIn,
  documentedNames,
  entries,
  isDecided,
  isInternal,
  key,
  registryImports,
  runtimeNames,
  type Entry,
} from './api-surface.ts';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * The published surface, held to what the README says about it.
 *
 * `@ttylabs/sigil` has 131 public subpaths and a semver promise over every one but
 * `./internal/*` (README, "What semver covers"). 1.0 will ship nearly every feature
 * in the backlog, so exports keep arriving, and without this each of them became
 * API by default: nobody decided, the build said nothing, and the first anyone knew
 * was the release that had to keep it.
 *
 * Three questions, asked of the **built** package because that is what an app
 * installs -- which is why this lives with `demos.test.ts` rather than beside the
 * source, and why it needs `pnpm build` first.
 *
 * 1. **Is every export decided?** A value a public subpath exports is documented in
 *    the README or `docs/`, imported by a component `sigil add` copies, or named in
 *    one of the two lists below. A new export fails until somebody does one of the
 *    four things to it: documents it, allowlists it with a reason, unexports it, or
 *    puts it on the pending list with the ticket that will. The last is for names
 *    that exist today; the list is meant to shrink to nothing, and a new name
 *    belongs in one of the first three.
 * 2. **Do the runtime and the declarations agree?** The emitter drops an export whose
 *    comment merely contains the internal tag, so a wanted export could vanish from
 *    the types with nothing failing.
 * 3. **Does a copied component import nothing from `internal/*`?** Copied code is the
 *    app's code, and an app gets no promise there.
 *
 * ## What it decides, and where it is deliberately loose
 *
 * - **Values only, here.** The types are asked the same question by
 *   `api-surface-types.test.ts` (SIG-1231), with a pending list of their own in
 *   `api-surface-types.ts`, so that the two lists shrink separately.
 * - **"Documented" is a name in a code span or a code block of the section about
 *   that subpath** -- see `documentedIn()`. A section runs from a heading to the
 *   next of the same rank or higher, and it is about every subpath its heading
 *   names and any an ancestor heading names. A value import counts too, unless a
 *   heading in that chain names a different subpath (`./layout` does not document
 *   `./style`). An import's own names are still that import's. A word in a string
 *   or a comment counts for a heading's subpath and not for one the fence only
 *   imports. A template literal counts for an imported subpath only inside its
 *   `${}` interpolations. An import specifier is a path, and a span that spells
 *   a subpath exactly is the entry: neither is read for names, so
 *   `` `@ttylabs/sigil/jsx-runtime` `` does not document `jsx`. The root is not
 *   an extension of every subpath, so an import from `@ttylabs/sigil` under
 *   `./layout` does not document the root. An import's clause stops at the
 *   first `from` followed by a quote, so a missing semicolon cannot attach a
 *   later specifier. An import in the page title is not inherited by later
 *   sections. A prose block is also about a subpath a span in that block names,
 *   so one sentence can point at the entry it documents, and the other spans in
 *   that same block count too. A guide whose opening paragraph names exactly
 *   one subpath is that subpath, and a mention later in the introduction is
 *   not. A name exported from two subpaths has to be shown for both, or be
 *   imported by a copied component, which is still matched by name across
 *   subpaths because the barrels re-export one binding. `default` is never a
 *   documented name.
 * - **The allowlist of names a copied component imports is computed** from
 *   `registry/`, which `generate-registry.mjs` writes from `src/components/`. A
 *   hand-kept copy of it is a second list that drifts, and these names cannot be
 *   unexported or moved anyway: copied code imports them.
 */

/**
 * Names that are undecided today, with the ticket that settles each.
 *
 * It starts as every undecided name on 2026-12-14 and may only shrink. An entry
 * fails the moment it is no longer true -- the name is documented for that subpath, a copied
 * component imports it, or it is no longer exported -- so a list like this one
 * cannot outlive its reason. Taking a name off is the other half of the ticket that
 * documents or unexports it, and a ticket that does either fails here until it does.
 *
 * A name with no ticket is the part nobody has decided yet.
 */
interface Pending {
  /** Subpath to names. */
  readonly names: Readonly<Record<string, readonly string[]>>;
  /** The ticket that settles them. */
  readonly ticket: string | undefined;
}

const PENDING: readonly Pending[] = [
  {
    // covered by no ticket yet: each is a decision, document it or unexport it
    names: {
      './ansi': ['ansiMatcher', 'codes'],
      './components': [
        'ASCII',
        'BORDER_RUN_MIN',
        'CP437',
        'LOG_SYMBOLS',
        'MAX_MATCHES',
        'SPARK_ASCII',
        'SPARK_BLOCKS',
        'borderRun',
        'byLine',
        'byWord',
        'calendarView',
        'checkSlotValue',
        'clockView',
        'createRepl',
        'createTypewriter',
        'decryptFrameAt',
        'decryptPlan',
        'decryptState',
        'decryptView',
        'decryptedFrame',
        'encodeQr',
        'entryPath',
        'fitColumns',
        'fitKeyHelp',
        'formatClock',
        'isTableCellView',
        'keyHelpEntries',
        'largeTextView',
        'multiProgressView',
        'pagerLines',
        'parentOf',
        'parseFlf',
        'pendingLength',
        'promptAnswerFits',
        'promptRowCap',
        'qrLines',
        'qrcodeView',
        'renderFiglet',
        'resolveEditor',
        'revealSteps',
        'searchLines',
        'searchPattern',
        'slotsFor',
        'softWrap',
        'thumbExtent',
        'typewriterReveal',
        'typewriterState',
        'typewriterView',
      ],
      './components/border-label': ['BORDER_RUN_MIN', 'borderRun'],
      './components/calendar': ['calendarView'],
      './components/catalog': ['slotsFor'],
      './components/chart': ['SPARK_ASCII', 'SPARK_BLOCKS'],
      './components/clock': ['clockView', 'formatClock'],
      './components/data-table': ['fitColumns'],
      './components/decrypt': [
        'ASCII',
        'CP437',
        'decryptFrameAt',
        'decryptPlan',
        'decryptState',
        'decryptView',
        'decryptedFrame',
      ],
      './components/editor': ['resolveEditor'],
      './components/file-picker': ['entryPath', 'parentOf'],
      './components/key-help': ['fitKeyHelp', 'keyHelpEntries'],
      './components/keys': ['pendingLength'],
      './components/large-text': ['largeTextView', 'parseFlf', 'renderFiglet'],
      './components/log': ['LOG_SYMBOLS'],
      './components/multi-progress': ['multiProgressView'],
      './components/pager': [
        'MAX_MATCHES',
        'pagerLines',
        'searchLines',
        'searchPattern',
        'softWrap',
      ],
      './components/palette': ['checkSlotValue'],
      './components/prompt': ['promptAnswerFits', 'promptRowCap'],
      './components/qrcode': ['encodeQr', 'qrLines', 'qrcodeView'],
      './components/repl': ['createRepl'],
      './components/scroll-box': ['thumbExtent'],
      './components/table': ['isTableCellView'],
      './components/typewriter': [
        'byLine',
        'byWord',
        'createTypewriter',
        'revealSteps',
        'typewriterReveal',
        'typewriterState',
        'typewriterView',
      ],
      './extensions/install': ['INTEGRITY_ALGORITHMS'],
      './help': ['createSections', 'definitions', 'hanging', 'labelLines', 'section'],
      './jsx-dev-runtime': ['Fragment', 'jsxDEV'],
      './jsx-runtime': ['Fragment', 'jsx', 'jsxDEV', 'jsxs'],
      './png': ['MAX_PIXELS'],
      './reference': ['JSON_SCHEMA_DIALECT'],
      './signals': ['introspectSinks', 'sinkCount', 'unowned'],
      './template': ['Expr', 'emit', 'isHost', 'templateDiagnostic', 'templateError', 'textValue'],
      './theme': ['FRAMEWORK_CSS', 'frameworkSheet'],
      './updates': ['isNewer', 'versionFrom'],
      './vt': ['Emulator', 'Line', 'MAX_OSC', 'createParser'],
      './which': ['candidates'],
      './width': ['charWidth', 'wideRanges'],
      './wrap': ['ASCII_ELLIPSIS', 'createSgrState', 'isSgr', 'tokenize'],
    },
    ticket: undefined,
  },
];

/**
 * Names that are not documented and are public on purpose, each with why.
 *
 * Not a place to put a name to make the test pass: a name belongs here only where
 * somebody decided that it should be API without a page, and the reason is that
 * decision. It fails when it stops being needed, as the pending list does.
 */
const ALLOWED: readonly {
  readonly name: string;
  readonly reason: string;
  readonly subpath: string;
}[] = [
  {
    name: 'InternalState',
    reason:
      'the root exports `Internal`, `ErrorState` and `InternalState` so that code holding a state can read it; SIG-1115 considered all three fine',
    subpath: '.',
  },
];

/**
 * Names the runtime exports and the declarations do not. The emitter drops a name whose
 * comment contains `@internal`, so a name on this list is plumbing still exported at run
 * time. It is empty since SIG-1221 unexported `mountContext` and `saveLocale`, and it
 * stays as the one place such a name may be tolerated: a name here must also be on
 * `PENDING`, and one that is declared again fails.
 */
const DROPPED_BY_EMITTER: Readonly<Record<string, readonly string[]>> = {};

/**
 * What `sigil build` writes into an app: the protocol of SIG-1114, read off the
 * emitters in `packages/cli/AGENTS.md`. A change to the signature or meaning of any
 * of them is semver-major for both packages, so it has to stay exported. Each is
 * documented, the template helpers since SIG-1223.
 *
 * The two baked `Symbol.for()` keys are not exports and are not here.
 */
const BUILD_PROTOCOL: Readonly<Record<string, readonly string[]>> = {
  '.': ['CLIError', 'errorHandler', 'main'],
  './element': ['box', 'text'],
  './i18n': ['__', 'loadMountedCatalog'],
  './template': [
    'appendValue',
    'applyProp',
    'applyRef',
    'applyText',
    'rawElement',
    'rootElement',
    'runComponent',
  ],
};

/** Every pending name as the key `key()` makes of it. */
function pendingKeys(): Set<string> {
  const found = new Set<string>();
  for (const { names } of PENDING) {
    for (const [subpath, list] of Object.entries(names)) {
      for (const name of list) {
        found.add(key(subpath, name));
      }
    }
  }
  return found;
}

describe('the published surface', () => {
  const published = entries();
  const runtime = new Map<string, string[]>();
  const documented = documentedBySubpath();
  const registry = registryImports();

  beforeAll(async () => {
    for (const entry of published) {
      runtime.set(entry.subpath, await runtimeNames(entry));
    }
  }, 120_000);

  /** Whether a name is settled without either list. */
  function decided(subpath: string, name: string): boolean {
    return isDecided(registry, documented, subpath, name);
  }

  it('should have found the subpaths it checks', () => {
    // a map that came back empty makes every assertion below vacuous
    expect(published.length).toBeGreaterThan(100);
    const subpaths = published.map((entry) => entry.subpath);
    expect(subpaths).toContain('.');
    expect(subpaths).toContain('./internal/routes');
    expect(subpaths).not.toContain('./package.json');
    expect(documentedNames().size).toBeGreaterThan(1000);
    expect(registry.names.size).toBeGreaterThan(20);
  });

  describe('every export is decided', () => {
    it('should document, allowlist, or list as pending every value a public subpath exports', () => {
      const pending = pendingKeys();
      const allowed = new Set(ALLOWED.map(({ name, subpath }) => key(subpath, name)));
      const undecided: string[] = [];
      for (const [subpath, names] of runtime) {
        // `./internal/*` is outside semver, so it has nothing to decide
        if (isInternal(subpath)) {
          continue;
        }
        for (const name of names) {
          if (
            !decided(subpath, name) &&
            !pending.has(key(subpath, name)) &&
            !allowed.has(key(subpath, name))
          ) {
            undecided.push(`${subpath} exports ${name}`);
          }
        }
      }
      expect(
        undecided,
        'A new export is public API from the day it ships. Show it as code in README.md or docs/, ' +
          'put it on ALLOWED with the reason, or unexport it'
      ).toEqual([]);
    });

    it('should keep the pending list to names that are still undecided', () => {
      const stale: string[] = [];
      const seen = new Set<string>();
      const allowed = new Set(ALLOWED.map(({ name, subpath }) => key(subpath, name)));
      for (const { names } of PENDING) {
        for (const [subpath, list] of Object.entries(names)) {
          for (const name of list) {
            const where = `${subpath} ${name}`;
            if (seen.has(key(subpath, name))) {
              stale.push(`${where} is listed twice`);
            }
            seen.add(key(subpath, name));
            if (!runtime.get(subpath)?.includes(name)) {
              stale.push(`${where} is no longer exported: take it off`);
            } else if (documented.get(subpath)?.has(name)) {
              stale.push(`${where} is documented now: take it off`);
            } else if (decided(subpath, name)) {
              stale.push(`${where} is imported by a copied component now: take it off`);
            } else if (allowed.has(key(subpath, name))) {
              // a name allowed on purpose has been decided, so it is not pending as well
              stale.push(`${where} is on ALLOWED: take it off PENDING`);
            }
          }
        }
      }
      expect(stale, 'An entry no longer describes an undecided name').toEqual([]);
    });

    it('should keep what the emitter drops to names that are still dropped, and still pending', () => {
      const stale: string[] = [];
      const pending = pendingKeys();
      for (const [subpath, names] of Object.entries(DROPPED_BY_EMITTER)) {
        for (const name of names) {
          if (!runtime.get(subpath)?.includes(name)) {
            stale.push(`${subpath} ${name} is no longer exported: take it off`);
          } else if (!pending.has(key(subpath, name))) {
            stale.push(`${subpath} ${name} is not pending: it is dropped and undecided together`);
          }
        }
      }
      expect(stale).toEqual([]);
    });

    it('should keep the allowlist to names that need it', () => {
      const stale: string[] = [];
      const seen = new Set<string>();
      for (const { name, reason, subpath } of ALLOWED) {
        const where = `${subpath} ${name}`;
        if (seen.has(key(subpath, name))) {
          stale.push(`${where} is listed twice`);
        }
        seen.add(key(subpath, name));
        if (reason.length === 0) {
          stale.push(`${where} has no reason`);
        } else if (!runtime.get(subpath)?.includes(name)) {
          stale.push(`${where} is no longer exported: take it off`);
        } else if (decided(subpath, name)) {
          stale.push(`${where} is documented or imported by a component now: take it off`);
        }
      }
      expect(stale).toEqual([]);
    });

    it('should keep every name `sigil build` writes exported', () => {
      const missing: string[] = [];
      for (const [subpath, names] of Object.entries(BUILD_PROTOCOL)) {
        for (const name of names) {
          if (!runtime.get(subpath)?.includes(name)) {
            missing.push(`${subpath} does not export ${name}`);
          }
        }
      }
      expect(missing, 'The build protocol is semver-major to change (SIG-1114)').toEqual([]);
    });
  });

  describe('the runtime and the declarations agree', () => {
    it('should declare as a value every name a built entry exports, and nothing else', () => {
      // only the names on DROPPED_BY_EMITTER are tolerated, and only while the emitter
      // still drops them: a wider exemption would let any pending name vanish from the types
      const dropped = new Set(
        Object.entries(DROPPED_BY_EMITTER).flatMap(([subpath, names]) =>
          names.map((name) => key(subpath, name))
        )
      );
      const mismatched: string[] = [];
      for (const entry of published) {
        const exported = runtime.get(entry.subpath) ?? [];
        const declared = declaredValues(entry);
        for (const name of exported) {
          if (!declared.includes(name) && !dropped.has(key(entry.subpath, name))) {
            mismatched.push(`${entry.subpath} exports ${name} but its declarations do not`);
          }
        }
        for (const name of declared) {
          if (dropped.has(key(entry.subpath, name))) {
            mismatched.push(
              `${entry.subpath} declares ${name} now: take it off DROPPED_BY_EMITTER`
            );
          }
          if (!exported.includes(name)) {
            mismatched.push(`${entry.subpath} declares ${name} but does not export it`);
          }
        }
      }
      expect(
        mismatched,
        'The declaration emitter drops an export whose comment contains the internal tag'
      ).toEqual([]);
    });

    it('should read a value and a type apart, by following a name to its declaration', () => {
      // `ButtonProps` and `Button` are both written `export { ... }` with no `type`
      const button = published.find((entry) => entry.subpath === './components/button') as Entry;
      const kinds = declaredExports(button.declarations);
      expect(kinds.get('Button')).toBe('value');
      expect(kinds.get('ButtonProps')).toBe('type');
      // a namespace of types alone erases, and that is `JSX`
      const jsx = published.find((entry) => entry.subpath === './jsx-runtime') as Entry;
      expect(declaredExports(jsx.declarations).get('JSX')).toBe('type');
    });
  });

  describe('a copied component', () => {
    it('should import nothing from `internal/*`', () => {
      expect(
        registry.internal,
        "`internal/*` is for @ttylabs/cli only, and copied code is the app's"
      ).toEqual([]);
    });

    it('should import only names its subpath exports', () => {
      const missing: string[] = [];
      for (const [subpath, names] of registry.names) {
        const exported = runtime.get(subpath);
        if (!exported) {
          missing.push(`${subpath} is not a subpath`);
          continue;
        }
        for (const name of names) {
          if (!exported.includes(name)) {
            missing.push(`${subpath} does not export ${name}`);
          }
        }
      }
      expect(missing).toEqual([]);
    });
  });
});

describe('codeIdentifiers()', () => {
  it('should read a fenced block and a span, and not prose', () => {
    const found = codeIdentifiers(
      [
        'A `Button` and the word text and `{ a, b }`.',
        '',
        '```js',
        "import { runApp } from '@ttylabs/sigil/app';",
        '```',
        '',
        'Then build, and ``` `quoted` ``` too.',
      ].join('\n')
    );
    expect(found.has('Button')).toBe(true);
    expect(found.has('a')).toBe(true);
    expect(found.has('runApp')).toBe(true);
    expect(found.has('quoted')).toBe(true);
    // prose
    expect(found.has('text')).toBe(false);
    expect(found.has('build')).toBe(false);
    expect(found.has('word')).toBe(false);
  });

  it('should close a fence only with the same character and no less of it', () => {
    const found = codeIdentifiers(['````md', '```', 'inside', '```', '````', 'after'].join('\n'));
    expect(found.has('inside')).toBe(true);
    expect(found.has('after')).toBe(false);
  });

  it('should keep a span inside its paragraph, so one stray backtick reads nothing after it', () => {
    const found = codeIdentifiers('A stray ` tick here.\n\nNext para and `Code` end.\n');
    expect(found.has('Code')).toBe(true);
    expect(found.has('tick')).toBe(false);
    expect(found.has('para')).toBe(false);
  });

  it('should keep a span inside its list item, heading, quote or table row', () => {
    // a list with no blank lines between items is still one block per item
    const list = codeIdentifiers('- a stray ` tick\n- item `Code` end\n');
    expect([...list]).toEqual(['Code']);

    const ordered = codeIdentifiers('1. a stray ` tick\n2) item `Code` end\n');
    expect([...ordered]).toEqual(['Code']);

    const quote = codeIdentifiers('A stray ` tick\n> quoted `Code` end\n');
    expect([...quote]).toEqual(['Code']);

    const heading = codeIdentifiers('# A stray ` tick\nthen `Code` end\n');
    expect([...heading]).toEqual(['Code']);

    const table = codeIdentifiers('| a stray ` tick |\n| item `Code` end |\n');
    expect([...table]).toEqual(['Code']);
  });

  it('should read a span across the lines of one list item', () => {
    // a lazy continuation belongs to the item it follows, so a span may wrap onto it
    expect([...codeIdentifiers('- a span `that\nwraps` here\n')]).toEqual(['that', 'wraps']);
  });

  it('should read a line that starts with a span as prose, and refuse a fence never closed', () => {
    expect(codeIdentifiers('```inline``` then words\n').has('words')).toBe(false);
    expect(() => codeIdentifiers('```js\nunclosed\n')).toThrow('never closed');
  });

  it('should not close a span at a longer run of backticks', () => {
    // a lone backtick span containing a doubled one is one span
    expect(codeIdentifiers('`` a ` b ``').has('b')).toBe(true);
  });
});

describe('registryImports()', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-api-surface-'));
  afterAll(() => {
    rmSync(dir, { force: true, recursive: true });
  });

  it('should record nothing for a side-effect import, rather than every name on its subpath', () => {
    writeFileSync(join(dir, 'effect.ts'), "import '@ttylabs/sigil/style';\n");
    writeFileSync(join(dir, 'named.ts'), "import { box } from '@ttylabs/sigil/element';\n");
    const found = registryImports(dir);
    expect([...found.namespaces]).toEqual([]);
    expect(found.names.has('./style')).toBe(false);
    expect([...(found.names.get('./element') ?? [])]).toEqual(['box']);
  });
});

describe('isDecided()', () => {
  const registry = {
    internal: [],
    names: new Map([['./ansi', new Set(['default', 'bold'])]]),
    namespaces: new Set(['./canvas']),
    types: new Map(),
  };
  const documented = new Map<string, ReadonlySet<string>>();

  it('should decide a default import on its own subpath and no other', () => {
    expect(isDecided(registry, documented, './ansi', 'default')).toBe(true);
    expect(isDecided(registry, documented, '.', 'default')).toBe(false);
    expect(isDecided(registry, documented, './terminal', 'default')).toBe(false);
  });

  it('should decide any other imported name on every subpath, since the barrels re-export it', () => {
    expect(isDecided(registry, documented, '.', 'bold')).toBe(true);
    expect(isDecided(registry, documented, './canvas', 'anything')).toBe(true);
    expect(isDecided(registry, documented, '.', 'italic')).toBe(false);
  });
});

describe('documentedIn()', () => {
  const none = {
    internal: [],
    names: new Map(),
    namespaces: new Set<string>(),
    types: new Map(),
  };

  it('should not count a name documented under one subpath as documented under another', () => {
    const documented = documentedIn(
      [
        '### `sigil/ansi`',
        '',
        '`bold` is a color.',
        '',
        '### `sigil/wrap`',
        '',
        '```js',
        "import { wrap } from '@ttylabs/sigil/wrap';",
        '```',
        '',
        '## Hooks',
        '',
        'A `matches` hook runs after.',
      ].join('\n')
    );
    expect(isDecided(none, documented, './ansi', 'bold')).toBe(true);
    expect(isDecided(none, documented, './wrap', 'wrap')).toBe(true);
    expect(isDecided(none, documented, './wrap', 'bold')).toBe(false);
    expect(isDecided(none, documented, './ansi', 'wrap')).toBe(false);
    expect(isDecided(none, documented, './style', 'matches')).toBe(false);
  });

  it('should count a name for the subpath its own paragraph names, and a child section for its ancestor', () => {
    const documented = documentedIn(
      [
        '### `sigil/components`',
        '',
        '#### Prompts',
        '',
        '`text()` asks.',
        '',
        '`commandPalette`, from `@ttylabs/sigil/components/palette`.',
      ].join('\n')
    );
    expect(documented.get('./components')?.has('text')).toBe(true);
    expect(documented.get('./components/prompt')?.has('text')).toBeFalsy();
    expect(documented.get('./components/palette')?.has('commandPalette')).toBe(true);
    expect(documented.get('./components')?.has('commandPalette')).toBe(true);
    expect(documented.get('./components/palette')?.has('text')).toBeFalsy();
  });

  it('should not read the words of an import path in a prose span as names', () => {
    const documented = documentedIn(
      [
        '### `sigil/components`',
        '',
        "Use `import { QRCode } from '@ttylabs/sigil/components/qrcode'`.",
      ].join('\n')
    );
    expect(documented.get('./components')?.has('QRCode')).toBe(true);
    for (const word of ['qrcode', 'components', 'ttylabs', 'sigil']) {
      expect(documented.get('./components')?.has(word), word).toBeFalsy();
    }
  });

  it('should treat a guide whose opening names one subpath as that subpath', () => {
    const documented = documentedIn(
      [
        'The helpers in `@ttylabs/sigil/testing`.',
        '',
        '## Driving',
        '',
        '`render()` runs.',
        '',
      ].join('\n')
    );
    expect(documented.get('./testing')?.has('render')).toBe(true);
    expect(documented.get('./style')?.has('render')).toBeFalsy();
  });

  it('should count a name a multiline import brings in for that subpath', () => {
    const documented = documentedIn(
      [
        '```js',
        "import { readFileSync } from 'node:fs';",
        'import {',
        '  Collapsible,',
        "} from '@ttylabs/sigil/components/collapsible';",
        '```',
      ].join('\n')
    );
    expect(documented.get('./components/collapsible')?.has('Collapsible')).toBe(true);
  });

  it('should not take a subpath named later in the introduction as the page', () => {
    const documented = documentedIn(
      [
        'This guide lists coded errors.',
        '',
        'An app may use `@ttylabs/sigil/signals` without the renderer.',
        '',
        '## SIGIL_SELECTOR_SYNTAX',
        '',
        '```js',
        "parseSelector('.card >');",
        '```',
      ].join('\n')
    );
    expect(documented.get('./style')?.has('parseSelector')).toBeFalsy();
    expect(documented.get('./signals')?.has('parseSelector')).toBeFalsy();
  });

  it('should not count a name under a heading about a different subpath just because that section imports another', () => {
    const documented = documentedIn(
      [
        '### `sigil/layout`',
        '',
        '```js',
        "import { declare } from '@ttylabs/sigil/style';",
        '```',
        '',
        '`percent` of `available`.',
      ].join('\n')
    );
    expect(documented.get('./style')?.has('declare')).toBe(true);
    expect(documented.get('./style')?.has('percent')).toBeFalsy();
    expect(documented.get('./layout')?.has('percent')).toBe(true);
  });

  it('should not count a string in a fence for a subpath that fence only imports', () => {
    const documented = documentedIn(
      [
        '## Config files',
        '',
        '```js',
        "import { configHome } from '@ttylabs/sigil/paths';",
        "const layer = { name: 'runtime', store: object() };",
        '// runtime is not a call here',
        '```',
      ].join('\n')
    );
    expect(documented.get('./paths')?.has('configHome')).toBe(true);
    expect(documented.get('./paths')?.has('runtime')).toBeFalsy();
    expect(documented.get('./paths')?.has('object')).toBe(true);
  });

  it('should still count a string for a subpath the heading names', () => {
    const documented = documentedIn(
      ['### `sigil/paths`', '', '```js', "const dir = 'runtime';", '```'].join('\n')
    );
    expect(documented.get('./paths')?.has('runtime')).toBe(true);
  });

  it('should still count a child section for the subpath it imports under a parent of that subpath', () => {
    const documented = documentedIn(
      [
        '### `sigil/components`',
        '',
        '#### Spinner',
        '',
        '```js',
        "import { Spinner } from '@ttylabs/sigil/components/spinner';",
        '```',
        '',
        '`DOTS` is a frame set.',
      ].join('\n')
    );
    expect(documented.get('./components/spinner')?.has('Spinner')).toBe(true);
    expect(documented.get('./components/spinner')?.has('DOTS')).toBe(true);
    expect(documented.get('./components')?.has('DOTS')).toBe(true);
  });

  it('should read an import that starts a line, and every subpath a heading names', () => {
    const typed = documentedIn(
      [
        '```ts',
        "import type { A } from 'x'",
        "import { wrap } from '@ttylabs/sigil/wrap'",
        '```',
      ].join('\n')
    );
    // `A` is still a code word in the fence, so it counts for `./wrap` once that
    // import is seen. What the missing semicolon used to do was drop `wrap`.
    expect(typed.get('./wrap')?.has('wrap')).toBe(true);

    const merged = documentedIn(
      [
        '```js',
        "import { readFileSync } from 'node:fs'",
        "import { wrap } from '@ttylabs/sigil/wrap'",
        '```',
      ].join('\n')
    );
    expect(merged.get('./wrap')?.has('wrap')).toBe(true);

    const comment = documentedIn(
      [
        '```js',
        '// import the helper',
        'const x = 1',
        "const y = 1 // from '@ttylabs/sigil/ansi'",
        '```',
      ].join('\n')
    );
    expect(comment.has('./ansi')).toBe(false);

    const both = documentedIn(['### `sigil/a` and `sigil/b`', '', '`foo` here'].join('\n'));
    expect(both.get('./a')?.has('foo')).toBe(true);
    expect(both.get('./b')?.has('foo')).toBe(true);
  });

  it('should not count a subpath spelling as a name that subpath documents', () => {
    const span = documentedIn(
      ['## Hooks', '', '`HostProps` (from `@ttylabs/sigil/jsx-runtime`) includes it.'].join('\n')
    );
    expect(span.get('./jsx-runtime')?.has('HostProps')).toBe(true);
    expect(span.get('./jsx-runtime')?.has('jsx')).toBeFalsy();
    expect(span.get('./jsx-runtime')?.has('runtime')).toBeFalsy();

    const heading = documentedIn(['### `sigil/wrap`', '', 'Nothing here.'].join('\n'));
    expect(heading.get('./wrap')?.has('wrap')).toBeFalsy();
    expect(heading.get('./wrap')?.has('sigil')).toBeFalsy();

    const leaf = documentedIn(
      [
        '### `sigil/components`',
        '',
        '```js',
        "import { QRCode } from '@ttylabs/sigil/components/qrcode';",
        '```',
      ].join('\n')
    );
    expect(leaf.get('./components/qrcode')?.has('QRCode')).toBe(true);
    expect(leaf.get('./components')?.has('qrcode')).toBeFalsy();
    expect(leaf.get('./components/qrcode')?.has('qrcode')).toBeFalsy();
    expect(leaf.get('./components')?.has('components')).toBeFalsy();
  });

  it('should not count an import from the root for a section about another subpath', () => {
    const documented = documentedIn(
      [
        '### `sigil/layout`',
        '',
        '```js',
        "import { main } from '@ttylabs/sigil';",
        '```',
        '',
        '`bold` of `available`.',
      ].join('\n')
    );
    expect(documented.get('.')?.has('main')).toBe(true);
    expect(documented.get('.')?.has('bold')).toBeFalsy();
    expect(documented.get('.')?.has('available')).toBeFalsy();
    expect(documented.get('./layout')?.has('bold')).toBe(true);
  });

  it('should count an interpolation for a subpath the fence only imports', () => {
    const documented = documentedIn(
      [
        '## Spinner',
        '',
        '```js',
        "import { Spinner } from '@ttylabs/sigil/components/spinner';",
        'const view = ui`<${Spinner} frames=${DOTS} />`;',
        'const other = LINE;',
        '```',
      ].join('\n')
    );
    expect(documented.get('./components/spinner')?.has('DOTS')).toBe(true);
    expect(documented.get('./components/spinner')?.has('LINE')).toBe(true);
    expect(documented.get('./components/spinner')?.has('Spinner')).toBe(true);
    expect(documented.get('./components/spinner')?.has('frames')).toBeFalsy();
  });

  it('should not let a missing semicolon attach a later specifier to an earlier import', () => {
    const open = documentedIn(
      [
        '```js',
        "import x from 'y'",
        "const z = 1 // taken from '@ttylabs/sigil/ansi'",
        'bold(z)',
        '```',
      ].join('\n')
    );
    expect(open.get('./ansi')?.has('bold')).toBeFalsy();

    const closed = documentedIn(
      [
        '```js',
        "import x from 'y';",
        "const z = 1 // taken from '@ttylabs/sigil/ansi'",
        'bold(z)',
        '```',
      ].join('\n')
    );
    expect(closed.get('./ansi')?.has('bold')).toBeFalsy();

    // a line that starts with the word, whose first `from` names a sigil subpath, is still one
    const prose = documentedIn(
      [
        '```text',
        'import the names you need',
        "each comes from '@ttylabs/sigil/ansi'",
        'bold',
        '```',
      ].join('\n')
    );
    expect(prose.get('./ansi')?.has('bold')).toBe(true);
  });

  it('should count every span in a block that names a subpath', () => {
    const documented = documentedIn(
      [
        '### `sigil/components`',
        '',
        'A tree of `heading`, `paragraph` blocks. `text()` from `@ttylabs/sigil/element` takes an `href`.',
      ].join('\n')
    );
    expect(documented.get('./element')?.has('paragraph')).toBe(true);
    expect(documented.get('./element')?.has('heading')).toBe(true);
    expect(documented.get('./element')?.has('text')).toBe(true);
    expect(documented.get('./components')?.has('paragraph')).toBe(true);
  });

  it('should not carry an import from the page title into later sections', () => {
    const documented = documentedIn(
      [
        '# sigil',
        '',
        '```js',
        "import { main } from '@ttylabs/sigil';",
        '```',
        '',
        '## Later',
        '',
        '`bold` is mentioned.',
      ].join('\n')
    );
    expect(documented.get('.')?.has('main')).toBe(true);
    expect(documented.get('.')?.has('bold')).toBeFalsy();
  });
});

describe('declaredExports()', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-api-declarations-'));
  afterAll(() => {
    rmSync(dir, { force: true, recursive: true });
  });

  it('should report a file that fails to read the same way twice, rather than as a cycle', () => {
    const file = join(dir, 'broken.d.mts');
    writeFileSync(file, 'export declare const = ;\n');
    expect(() => declaredExports(file)).toThrow(/does not parse/);
    expect(() => declaredExports(file)).toThrow(/does not parse/);
  });

  it('should read what `export type *` brings in as types, a value included', () => {
    writeFileSync(
      join(dir, 'chunk.d.mts'),
      'export declare const foo: number;\nexport type Bar = string;\n'
    );
    writeFileSync(join(dir, 'all.d.mts'), "export type * from './chunk.mjs';\n");
    writeFileSync(join(dir, 'ns.d.mts'), "export type * as ns from './chunk.mjs';\n");
    writeFileSync(
      join(dir, 'values.d.mts'),
      "export * from './chunk.mjs';\nexport * as ns from './chunk.mjs';\n"
    );
    expect([...declaredExports(join(dir, 'all.d.mts'))]).toEqual([
      ['foo', 'type'],
      ['Bar', 'type'],
    ]);
    expect([...declaredExports(join(dir, 'ns.d.mts'))]).toEqual([['ns', 'type']]);
    expect([...declaredExports(join(dir, 'values.d.mts'))]).toEqual([
      ['foo', 'value'],
      ['Bar', 'type'],
      ['ns', 'value'],
    ]);
  });
});

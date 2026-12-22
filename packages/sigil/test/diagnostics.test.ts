import { box, type Element, text } from '../src/element/index.js';
import { type App, AppContext, runApp, useApp } from '../src/renderer/app.js';
import { createRoot, provideContext } from '../src/renderer/index.js';
import { Computed, createEffects, effect, State, Watcher } from '../src/signals/index.js';
import { Cascade, parseStylesheet } from '../src/style/index.js';
import { jsx } from '../src/template/runtime.js';
import { createTestTerminal } from '../src/testing/index.js';
import { parseTheme } from '../src/theme/index.js';
import { CLIError } from '../src/util/cli-error.js';
import { DIAGNOSTICS, type DiagnosticCode } from '../src/util/diagnostic-codes.js';
import { diagnostic, splitDiagnostic } from '../src/util/diagnostic.js';
import { UsageError } from '../src/util/usage-error.js';
import { SITE_CLASSES, siteRaised } from './diagnostics-sites.js';
import { PARSER_CLASSES, parserSites } from './parser/diagnostic-sites.js';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The three places a developer error's code lives -- the table in `src`, the
 * guide in `docs/errors.md`, and the throw sites -- agree with each other, and a
 * user error never carries one. See "Coded diagnostics for developer errors" in
 * `src/signals/AGENTS.md`.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
// a checkout may have turned the guide's line endings into CRLF
const guide = readFileSync(join(here, '..', 'docs', 'errors.md'), 'utf8').replace(/\r\n/gu, '\n');
const codes = Object.keys(DIAGNOSTICS) as DiagnosticCode[];

/**
 * A code of the table written as a string. Matched by the table's own names, because
 * `SIGIL_COLOR_SCHEME` and the other `SIGIL_` environment variables are strings too.
 */
const literal = new RegExp(`'(${codes.join('|')})'`, 'gu');

/** Every file under every package's `src/`, but the table, with its text. */
function sources(): { file: string; source: string }[] {
  const found: { file: string; source: string }[] = [];
  for (const pkg of readdirSync(join(root, 'packages'))) {
    const src = join(root, 'packages', pkg, 'src');
    let names: string[];
    try {
      names = readdirSync(src, { recursive: true, encoding: 'utf8' });
    } catch {
      continue;
    }
    for (const name of names) {
      if (!/\.tsx?$/u.test(name) || name.endsWith('diagnostic-codes.ts')) {
        continue;
      }
      found.push({ file: join(src, name), source: readFileSync(join(src, name), 'utf8') });
    }
  }
  return found;
}

/** The sections of the guide: each heading, and the first paragraph under it. */
function sections(): { heading: string; first: string }[] {
  const found: { heading: string; lines: string[] }[] = [];
  let fenced = false;
  for (const line of guide.split('\n')) {
    if (line.startsWith('```')) {
      fenced = !fenced;
    }
    const heading = fenced ? null : /^## (.+)$/u.exec(line);
    if (heading) {
      found.push({ heading: heading[1]!, lines: [] });
    } else {
      found.at(-1)?.lines.push(line);
    }
  }
  return found.map(({ heading, lines }) => ({
    heading,
    first: lines
      .join('\n')
      .trim()
      .split(/\n\s*\n/u)[0]!
      .trim(),
  }));
}

describe('the code table and docs/errors.md', () => {
  it('should have a section for every code, and a code for every section', () => {
    expect(
      sections()
        .map((s) => s.heading)
        .toSorted()
    ).toEqual([...codes].toSorted());
  });

  it("should open each section with its code's title", () => {
    expect(sections()).toHaveLength(codes.length);
    for (const { heading, first } of sections()) {
      expect(first.startsWith(DIAGNOSTICS[heading as DiagnosticCode]), heading).toBe(true);
    }
  });

  it('should spell every code as SIGIL_ and upper snake case, which is what keeps its anchor its own name lower-cased', () => {
    // `_` is kept by GitHub's slug and by the website's, and nothing else in
    // this spelling is dropped, so the anchor is the code in lower case
    for (const code of codes) {
      expect(code).toMatch(/^SIGIL_[A-Z]+(?:_[A-Z]+)*$/u);
    }
  });

  it('should hold the anchor each error links to in the guide', () => {
    for (const code of codes) {
      const error = diagnostic(Error, code, 'x');
      const anchor = splitDiagnostic(error.message)?.guide.split('#')[1];
      expect(
        sections().some((s) => s.heading.toLowerCase() === anchor),
        code
      ).toBe(true);
    }
  });
});

describe('where a code is raised', () => {
  it('should raise every code somewhere in src, and nowhere with a class that is a user error', () => {
    const raised = new Set<string>();
    for (const { file, source } of sources()) {
      for (const hit of source.matchAll(literal)) {
        const before = source.slice(0, hit.index);
        // a consumer may ask which code an error carries, which gives it none
        if (/\.code\s*===\s*$/u.test(before)) {
          raised.add(hit[1]!);
          continue;
        }
        const call =
          /\b(?:diagnostic\(\s*(\w+)\s*,|(templateDiagnostic|styleDiagnostic)\()\s*$/u.exec(before);
        // a code written anywhere but as the second argument of `diagnostic()`
        // is a `code:` on something else, which is how a `CLIError` would get one
        expect(call, `${file}: ${hit[1]} is not an argument of diagnostic()`).not.toBeNull();
        // `templateDiagnostic()` and `styleDiagnostic()` fix the class themselves: an
        // `Error` and a `StyleError`, neither of them a user error
        expect(call![1] ?? 'Error', `${file}: ${hit[1]}`).toMatch(
          /^(?:Error|TypeError|RangeError|SyntaxError)$/u
        );
        raised.add(hit[1]!);
      }
    }
    expect([...raised].toSorted()).toEqual([...codes].toSorted());
  });

  it('should refuse a CLIError or a UsageError as the class, in the type', () => {
    // never called: what is asserted is that tsc refuses both, which is what
    // `type-check` runs over this directory
    const refusedInType = (): unknown[] => [
      // @ts-expect-error a CLIError has a `code` of its own and is for the user
      diagnostic(CLIError, 'SIGIL_ASYNC_EFFECT', 'x'),
      // @ts-expect-error and so is a UsageError
      diagnostic(UsageError, 'SIGIL_ASYNC_EFFECT', 'x'),
    ];
    expect(typeof refusedInType).toBe('function');
  });

  it('should raise each code from its site, as the class the site always threw', async () => {
    const code = (fn: () => unknown): { code?: string; error: Error } => {
      try {
        fn();
      } catch (error) {
        return { code: (error as { code?: string }).code, error: error as Error };
      }
      throw new Error('nothing was thrown');
    };
    const raised: Record<string, { code?: string; error: Error }> = {};

    raised.SIGIL_ASYNC_EFFECT = code(() => createEffects().effect((async () => {}) as never));
    raised.SIGIL_BARE_EFFECT_IN_COMPONENT = code(() =>
      createRoot(() => jsx((): Element => (effect(() => {}), box()), {}))
    );
    raised.SIGIL_COMPUTED_CYCLE = code(() => {
      const c: Computed<number> = new Computed(() => c.get() + 1);
      c.get();
    });
    // a chain too deep for the stack to read in one go
    raised.SIGIL_COMPUTED_TOO_DEEP = code(() => {
      let tail: State<number> | Computed<number> = new State(0);
      for (let i = 0; i < 30_000; i++) {
        const previous: State<number> | Computed<number> = tail;
        tail = new Computed(() => previous.get() + 1);
      }
      tail.get();
    });
    raised.SIGIL_COMPUTED_WRITE = code(() => {
      const s = new State(0);
      new Computed(() => s.set(1)).get();
    });

    // a watcher's callback is where neither a read nor a write is allowed
    const callbackErrors: { read?: unknown; write?: unknown } = {};
    const watched = new State(0);
    const computed = new Computed(() => watched.get());
    const watcher = new Watcher(() => {
      try {
        watched.get();
      } catch (error) {
        callbackErrors.read = error;
      }
      try {
        watched.set(9);
      } catch (error) {
        callbackErrors.write = error;
      }
    });
    watcher.watch(computed);
    computed.get();
    watched.set(1);
    raised.SIGIL_NOTIFY_READ = {
      code: (callbackErrors.read as { code?: string }).code,
      error: callbackErrors.read as Error,
    };
    raised.SIGIL_NOTIFY_WRITE = {
      code: (callbackErrors.write as { code?: string }).code,
      error: callbackErrors.write as Error,
    };

    // an effect that writes what it read never settles, and is reported to the handler
    const own = createEffects();
    const reported: unknown[] = [];
    own.setErrorHandler((error) => reported.push(error));
    own.setScheduler(() => {});
    const loop = new State(0);
    own.effect(() => loop.set(loop.get() + 1));
    own.flush();
    raised.SIGIL_EFFECTS_UNSETTLED = {
      code: (reported[0] as { code?: string }).code,
      error: reported[0] as Error,
    };

    raised.SIGIL_USE_APP_OUTSIDE_APP = code(() => useApp());
    raised.SIGIL_APP_WITHOUT_INPUT = code(() =>
      provideContext(AppContext, { exit() {} } as unknown as App, () => useApp())
    );

    const term = () => createTestTerminal({ columns: 30, rows: 6 });
    raised.SIGIL_THEME_ORIGIN = code(() =>
      runApp(() => text('x'), {
        detect: false,
        terminal: term().terminal,
        theme: parseStylesheet('.a { color: red }'),
      })
    );
    const shared = parseTheme('.a { color: green }');
    raised.SIGIL_SHEET_TWO_ROLES = code(() =>
      runApp(() => text('x'), {
        detect: false,
        sheets: [shared],
        terminal: term().terminal,
        theme: shared,
      })
    );

    // an app that refused to start has neither a cascade nor a view
    const refused = runApp(() => text('x'), {
      terminal: createTestTerminal({ isTTY: false }).terminal,
    });
    raised.SIGIL_APP_CASCADE_UNAVAILABLE = code(() => refused.cascade);
    raised.SIGIL_APP_VIEW_UNAVAILABLE = code(() => refused.view);

    // a cascade the app was handed is not one it can swap a theme in
    const handed = runApp(() => text('x'), {
      cascade: new Cascade(),
      detect: false,
      terminal: term().terminal,
    });
    raised.SIGIL_THEME_CASCADE_OPTION = code(() => handed.setTheme('.a { color: red }'));
    handed.exit();

    // the templates', the elements' and the styles' sites are listed in their own file
    Object.assign(raised, siteRaised());
    // the parser's codes, each provoked in `test/parser/diagnostic-sites.ts`
    Object.assign(raised, await parserSites());

    expect(Object.keys(raised).toSorted()).toEqual([...codes].toSorted());
    for (const [name, { code: got, error }] of Object.entries(raised)) {
      expect(got, name).toBe(name);
      expect(error.message.startsWith(`[${name}] `), name).toBe(true);
      // the class the site threw before it had a code, which a code does not change
      expect(error.constructor, name).toBe(
        {
          SIGIL_ASYNC_EFFECT: TypeError,
          SIGIL_COMPUTED_TOO_DEEP: RangeError,
          ...SITE_CLASSES,
          ...PARSER_CLASSES,
        }[name] ?? Error
      );
    }
  });
});

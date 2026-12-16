import { ALLOWED_TYPES, PENDING_TYPES } from './api-surface-types.ts';
import {
  declaredExports,
  declaredOrigins,
  declaredTypes,
  documentedBySubpath,
  entries,
  isInternal,
  isTypeDecided,
  key,
  registryImports,
} from './api-surface.ts';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * The published types, held to what the README says about them (SIG-1231).
 *
 * `api-surface.test.ts` asks of every exported **value** whether somebody decided it
 * should be API. That left the types out, and a type is covered by semver as much as
 * a function is: renaming or removing an exported interface breaks an app's type check
 * exactly as removing a function breaks its run. This is the same question, asked of
 * the names each entry's `.d.mts` declares as types and not as values.
 *
 * A type is decided when its name is shown as code in the README or a page of `docs/`
 * about that subpath, when a copied component imports it, when it is on `ALLOWED_TYPES`
 * with a reason, or when it is on `PENDING_TYPES`. The readers are the ones the value
 * check uses -- `documentedBySubpath()` and `registryImports()` -- so the two cannot come
 * to disagree about what documented means.
 *
 * - **A name that is a type and a value is a value.** `declaredExports()` reads it so, and
 *   the value check already asks about it.
 * - **A type is decided by a component's import of the same binding**, from whichever
 *   subpath re-exports it, by `import type` or a `type` specifier, and by a
 *   whole-namespace import of its subpath. A value is matched by spelling; a type is
 *   not, because unrelated types share names (`isTypeDecided()` names them).
 * - **`default` is not a type.** An entry whose default export is an interface would
 *   have to be asked about by hand.
 */

describe('the published types', () => {
  const published = entries();
  const documented = documentedBySubpath();
  const registry = registryImports();
  const declared = new Map(published.map((entry) => [entry.subpath, declaredTypes(entry)]));
  const origins = new Map(
    published.map((entry) => [entry.subpath, declaredOrigins(entry.declarations)])
  );

  it('should have found the types it checks', () => {
    // a map that came back empty makes every assertion below vacuous
    const total = [...declared.values()].reduce((sum, names) => sum + names.length, 0);
    expect(total).toBeGreaterThan(1000);
    expect(declared.get('./components/button')).toContain('ButtonProps');
    expect(declared.get('./jsx-runtime')).toContain('JSX');
    // a value is not a type, whatever else is declared beside it
    expect(declared.get('./components/button')).not.toContain('Button');
    expect(registry.types.size).toBeGreaterThan(10);
    // a barrel and the subpath it re-exports name one binding, and two declarations of one
    // spelling name two: if either stopped holding, a type import would settle too much or
    // nothing across subpaths
    expect(origins.get('./components')?.get('ButtonProps')).toBe(
      origins.get('./components/button')?.get('ButtonProps')
    );
    const diffOptions = new Set(
      [...origins.values()].map((names) => names.get('DiffOptions')).filter((o) => o !== undefined)
    );
    expect(diffOptions.size).toBeGreaterThan(1);
    // `default` is not asked about, so an entry whose default export is a type would go
    // undecided without a word: it has to be read by hand, and this is what says so
    expect(
      published.filter((entry) => declaredExports(entry.declarations).get('default') === 'type')
    ).toEqual([]);
  });

  describe('every type is decided', () => {
    it('should document, allowlist, or list as pending every type a public subpath exports', () => {
      const pending = new Set<string>();
      for (const { names } of PENDING_TYPES) {
        for (const [subpath, list] of Object.entries(names)) {
          for (const name of list) {
            pending.add(key(subpath, name));
          }
        }
      }
      const allowed = new Set(ALLOWED_TYPES.map(({ name, subpath }) => key(subpath, name)));
      const undecided: string[] = [];
      for (const [subpath, names] of declared) {
        // `./internal/*` is outside semver, so it has nothing to decide
        if (isInternal(subpath)) {
          continue;
        }
        for (const name of names) {
          if (
            !isTypeDecided(registry, documented, origins, subpath, name) &&
            !pending.has(key(subpath, name)) &&
            !allowed.has(key(subpath, name))
          ) {
            undecided.push(`${subpath} exports the type ${name}`);
          }
        }
      }
      expect(
        undecided,
        'A new type is public API from the day it ships. Show it as code in README.md or docs/, ' +
          'put it on ALLOWED_TYPES with the reason, or stop exporting it'
      ).toEqual([]);
    });

    it('should keep the pending list to types that are still undecided', () => {
      const stale: string[] = [];
      const seen = new Set<string>();
      const allowed = new Set(ALLOWED_TYPES.map(({ name, subpath }) => key(subpath, name)));
      for (const { group, names } of PENDING_TYPES) {
        for (const [subpath, list] of Object.entries(names)) {
          for (const name of list) {
            const where = `${subpath} ${name} (${group})`;
            if (seen.has(key(subpath, name))) {
              stale.push(`${where} is listed twice`);
            }
            seen.add(key(subpath, name));
            if (declared.get(subpath)?.includes(name) !== true) {
              stale.push(`${where} is no longer exported as a type: take it off`);
            } else if (documented.get(subpath)?.has(name)) {
              stale.push(`${where} is documented now: take it off`);
            } else if (isTypeDecided(registry, documented, origins, subpath, name)) {
              stale.push(`${where} is imported by a copied component now: take it off`);
            } else if (allowed.has(key(subpath, name))) {
              // a type allowed on purpose has been decided, so it is not pending as well
              stale.push(`${where} is on ALLOWED_TYPES: take it off the pending list`);
            }
          }
        }
      }
      expect(stale, 'An entry no longer describes an undecided type').toEqual([]);
    });

    it('should keep the allowlist to types that need it', () => {
      const stale: string[] = [];
      const seen = new Set<string>();
      for (const { name, reason, subpath } of ALLOWED_TYPES) {
        const where = `${subpath} ${name}`;
        if (seen.has(key(subpath, name))) {
          stale.push(`${where} is listed twice`);
        }
        seen.add(key(subpath, name));
        if (reason.length === 0) {
          stale.push(`${where} has no reason`);
        } else if (declared.get(subpath)?.includes(name) !== true) {
          stale.push(`${where} is no longer exported as a type: take it off`);
        } else if (isTypeDecided(registry, documented, origins, subpath, name)) {
          stale.push(`${where} is documented or imported by a component now: take it off`);
        }
      }
      expect(stale).toEqual([]);
    });
  });
});

describe('the types of functions that are not exported', () => {
  const declared = new Map(entries().map((entry) => [entry.subpath, declaredTypes(entry)]));

  it('should not export a type that only an unexported function mentions', () => {
    // SIG-1239: `selectionRuns()`, `selectionText()`, `paintSelection()` and `selectableAt()` went with
    // SIG-1224, and a function that is not exported leaves its types with nothing public to describe.
    // `Selectable` and `SelectionRun` are what they take and return, so they went too: documenting
    // one would have promised a name nothing a caller can reach produces
    expect(declared.get('./canvas')).not.toContain('Selectable');
    expect(declared.get('./canvas')).not.toContain('SelectionRun');
    expect(declared.get('./element')).not.toContain('Selectable');
    // and the escape-sequence parser's four, after SIG-1229 unexported `createParser()`: the emulator
    // holds its parser in a private field, so no public signature reaches one
    for (const name of ['CsiSequence', 'Param', 'Parser', 'ParserHandler']) {
      expect(declared.get('./vt'), name).not.toContain(name);
    }
    // the canvas's selection that is API stays: `createSelection()` builds one and a renderer takes it
    expect(declared.get('./canvas')).toContain('Selection');
  });
});

describe('registryImports() types', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-api-surface-types-'));
  afterAll(() => {
    rmSync(dir, { force: true, recursive: true });
  });

  it('should record a type import apart from a value import, and decide only the type', () => {
    writeFileSync(
      join(dir, 'kinds.ts'),
      [
        "import type { PanelProps } from '@ttylabs/sigil/components/panel';",
        "import { type RuleProps, rule } from '@ttylabs/sigil/components/rule';",
        "export type { ButtonProps } from '@ttylabs/sigil/components/button';",
        '',
      ].join('\n')
    );
    const found = registryImports(dir);
    expect([...(found.types.get('./components/panel') ?? [])]).toEqual(['PanelProps']);
    expect([...(found.types.get('./components/rule') ?? [])]).toEqual(['RuleProps']);
    expect([...(found.names.get('./components/rule') ?? [])]).toEqual(['rule']);
    expect([...(found.types.get('./components/button') ?? [])]).toEqual(['ButtonProps']);
    expect(found.names.has('./components/panel')).toBe(false);
    expect(found.names.has('./components/button')).toBe(false);
  });

  it('should not read `import type * as ns` as a namespace that decides every name', () => {
    writeFileSync(join(dir, 'kinds.ts'), "import type * as ansi from '@ttylabs/sigil/ansi';\n");
    expect([...registryImports(dir).namespaces]).toEqual([]);
  });
});

describe('isTypeDecided()', () => {
  const registry = {
    internal: [],
    names: new Map([['./ansi', new Set(['bold'])]]),
    namespaces: new Set(['./canvas']),
    types: new Map([['./components/button', new Set(['ButtonProps'])]]),
  };
  const documented = new Map([['./style', new Set(['StyleNode'])]]);
  const origins = new Map([
    ['./components', new Map([['ButtonProps', 'button.d.mts#ButtonProps']])],
    ['./components/button', new Map([['ButtonProps', 'button.d.mts#ButtonProps']])],
    // the same spelling, declared on its own: an import of the button's says nothing about it
    ['./forms', new Map([['ButtonProps', 'forms.d.mts#ButtonProps']])],
  ]);
  const decided = (subpath: string, name: string): boolean =>
    isTypeDecided(registry, documented, origins, subpath, name);

  it('should decide a type a component imports on every subpath that re-exports that binding', () => {
    expect(decided('./components', 'ButtonProps')).toBe(true);
    expect(decided('./components/button', 'ButtonProps')).toBe(true);
    expect(decided('./components', 'SpinnerProps')).toBe(false);
  });

  it('should not decide an unrelated type of the same spelling on another subpath', () => {
    expect(decided('./forms', 'ButtonProps')).toBe(false);
  });

  it('should decide a type for the subpath that documents it and no other', () => {
    expect(decided('./style', 'StyleNode')).toBe(true);
    expect(decided('./layout', 'StyleNode')).toBe(false);
  });

  it('should decide every type of a subpath a component imports a namespace of', () => {
    expect(decided('./canvas', 'Anything')).toBe(true);
    expect(decided('./element', 'Anything')).toBe(false);
  });
});

import { ALLOWED_TYPES, PENDING_TYPES } from './api-surface-types.ts';
import {
  declaredExports,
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
 * - **A type is decided by a component's import across subpaths**, by `import type`
 *   or a `type` specifier, and by a whole-namespace import of its subpath, as a value is.
 * - **`default` is not a type.** An entry whose default export is an interface would
 *   have to be asked about by hand.
 */

describe('the published types', () => {
  const published = entries();
  const documented = documentedBySubpath();
  const registry = registryImports();
  const declared = new Map(published.map((entry) => [entry.subpath, declaredTypes(entry)]));

  it('should have found the types it checks', () => {
    // a map that came back empty makes every assertion below vacuous
    const total = [...declared.values()].reduce((sum, names) => sum + names.length, 0);
    expect(total).toBeGreaterThan(1000);
    expect(declared.get('./components/button')).toContain('ButtonProps');
    expect(declared.get('./jsx-runtime')).toContain('JSX');
    // a value is not a type, whatever else is declared beside it
    expect(declared.get('./components/button')).not.toContain('Button');
    expect(registry.types.size).toBeGreaterThan(10);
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
            !isTypeDecided(registry, documented, subpath, name) &&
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
            } else if (isTypeDecided(registry, documented, subpath, name)) {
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
        } else if (isTypeDecided(registry, documented, subpath, name)) {
          stale.push(`${where} is documented or imported by a component now: take it off`);
        }
      }
      expect(stale).toEqual([]);
    });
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

  it('should decide a type a component imports on every subpath, since the barrels re-export it', () => {
    expect(isTypeDecided(registry, documented, './components', 'ButtonProps')).toBe(true);
    expect(isTypeDecided(registry, documented, './components/button', 'ButtonProps')).toBe(true);
    expect(isTypeDecided(registry, documented, './components', 'SpinnerProps')).toBe(false);
  });

  it('should decide a type for the subpath that documents it and no other', () => {
    expect(isTypeDecided(registry, documented, './style', 'StyleNode')).toBe(true);
    expect(isTypeDecided(registry, documented, './layout', 'StyleNode')).toBe(false);
  });

  it('should decide every type of a subpath a component imports a namespace of', () => {
    expect(isTypeDecided(registry, documented, './canvas', 'Anything')).toBe(true);
    expect(isTypeDecided(registry, documented, './element', 'Anything')).toBe(false);
  });
});

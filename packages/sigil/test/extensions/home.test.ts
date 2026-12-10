import { tree } from './fixtures.js';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The home directory a declared `~` is put over (SIG-1025).
 *
 * `os.homedir()` is the platform's to answer and `paths.ts` keeps what it says, so a test that
 * wants a home of its own has to give a module that has not asked yet one that says so: the same
 * seam `paths.test.ts` uses. The module under test is imported after the mock, from a fresh
 * registry, and the mock is removed again when the case is over.
 */
async function withHome(home: string): Promise<typeof import('../../src/extensions/manifest.js')> {
  vi.resetModules();
  vi.doMock('node:os', async (importOriginal) => ({
    ...(await importOriginal<typeof import('node:os')>()),
    homedir: () => home,
  }));

  return import('../../src/extensions/manifest.js');
}

afterEach(() => {
  vi.doUnmock('node:os');
  vi.resetModules();
});

describe('a declared ~', () => {
  it('should be the home directory, for a string and for the path of an object', async () => {
    const home = tree('home', {
      'ext/package.json': { name: '@acme/greeter', sigil: { extension: './extension.mjs' } },
      'ext/extension.mjs': 'export default {};',
    });
    const { inspectExtension, normalizeDeclaration, readExtension } = await withHome(home);

    expect(inspectExtension('~/ext')).toMatchObject({ kind: 'sigil', path: join(home, 'ext') });
    expect(readExtension('greet', normalizeDeclaration('~/ext'))).toMatchObject({
      name: 'greet',
      path: join(home, 'ext'),
    });
    expect(readExtension('greet', { path: '~/ext' })).toMatchObject({ path: join(home, 'ext') });
  });

  it('should be put over the home it is given and no other, so the expansion is the one under test', async () => {
    const one = tree('home-one', { 'tool.mjs': '' });
    const other = tree('home-other', { 'tool.mjs': '' });

    expect((await withHome(one)).inspectExtension('~/tool.mjs').path).toBe(join(one, 'tool.mjs'));
    expect((await withHome(other)).inspectExtension('~/tool.mjs').path).toBe(
      join(other, 'tool.mjs')
    );
  });

  it('should be refused as another user, and say how to write a directory called that', async () => {
    const { inspectExtension } = await withHome(tree('home-user', { 'ext/tool.mjs': '' }));

    expect(() => inspectExtension('~someone/ext')).toThrow(
      /neither a path nor a package name \(`~user` is a shell's way.*npm:~name for a package called that\)\. A path is written \.\/name/
    );
  });

  it('should not be read as a home when it is a ./ directory called that', async () => {
    const home = tree('home-literal', { 'x/tool.mjs': '' });
    const dir = tree('literal-dir', { '~/tool.mjs': '' });
    const { inspectExtension } = await withHome(home);

    expect(inspectExtension('./~/tool.mjs', dir).path).toBe(join(dir, '~', 'tool.mjs'));
  });
});

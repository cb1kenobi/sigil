import { chooseShared, hostRuntime, sharedModule } from '../../src/extensions/share.js';
import { tree } from './fixtures.js';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const host = { root: '/host', version: '1.4.2' };

/**
 * Which runtime a host has to give an extension's shared form, and when it says no.
 *
 * The hook that makes a shared form's imports mean the host's copy is process-wide and so is
 * proved in a spawned host, by `extension-shared-runtime.test.ts` in `packages/cli`. What is
 * asked here is the decision, which is a pure function of two manifests.
 */
describe('the runtime a host shares with an extension', () => {
  describe('hostRuntime()', () => {
    it('should find the package this module is part of', () => {
      const found = hostRuntime();

      expect(found?.version).toMatch(/^\d+\.\d+\.\d+/u);
    });

    it('should find the nearest manifest, and take it only if it is this package', () => {
      const dir = tree('host', {
        'node_modules/@ttylabs/sigil/dist/chunk.mjs': '',
        'node_modules/@ttylabs/sigil/package.json': { name: '@ttylabs/sigil', version: '3.2.1' },
      });
      const root = join(dir, 'node_modules', '@ttylabs', 'sigil');

      expect(hostRuntime(pathToFileURL(join(root, 'dist', 'chunk.mjs')).href)).toStrictEqual({
        root,
        version: '3.2.1',
      });
    });

    it('should find nothing for an app that bundled the runtime, whose manifest is its own', () => {
      // the app sits **inside** a package of the runtime's name: still not a copy to share,
      // because the nearest manifest is the app's
      const dir = tree('bundled', {
        'node_modules/@ttylabs/sigil/app/dist/app.mjs': '',
        'node_modules/@ttylabs/sigil/app/package.json': { name: 'app', version: '1.0.0' },
        'node_modules/@ttylabs/sigil/package.json': { name: '@ttylabs/sigil', version: '9.9.9' },
      });
      const file = join(dir, 'node_modules', '@ttylabs', 'sigil', 'app', 'dist', 'app.mjs');

      expect(hostRuntime(pathToFileURL(file).href)).toBeUndefined();
    });

    it('should find nothing for a manifest that is not readable, or has no version', () => {
      const dir = tree('broken', {
        'a/dist/x.mjs': '',
        'a/package.json': '{ not json',
        'b/dist/x.mjs': '',
        'b/package.json': { name: '@ttylabs/sigil' },
      });

      expect(hostRuntime(pathToFileURL(join(dir, 'a', 'dist', 'x.mjs')).href)).toBeUndefined();
      expect(hostRuntime(pathToFileURL(join(dir, 'b', 'dist', 'x.mjs')).href)).toBeUndefined();
    });

    it('should find nothing for a module that has no place on disk', () => {
      expect(hostRuntime('data:text/javascript,')).toBeUndefined();
    });
  });

  describe('chooseShared()', () => {
    const shared = '/ext/dist/extension.shared.mjs';

    it.each([
      ['a caret range', '^1.2.0'],
      ['an exact version', '1.4.2'],
      ['any version', '*'],
      ['a range with an alternative', '^0.5.0 || ^1.0.0'],
    ])('should share for %s that the host satisfies', (_, peer) => {
      expect(chooseShared({ peer, shared }, host)).toBe(shared);
    });

    it.each([
      ['a range of another major', '^2.0.0'],
      ['a range the host is below', '>=1.5.0'],
      ['a workspace range, which is never parsed', 'workspace:*'],
      ['a range an .npmrc would rewrite', 'catalog:'],
      ['a tag', 'latest'],
    ])('should not share for %s', (_, peer) => {
      expect(chooseShared({ peer, shared }, host)).toBeUndefined();
    });

    it('should not share a pre-release host with a range that did not write one', () => {
      expect(chooseShared({ peer: '^1.0.0', shared }, { ...host, version: '1.4.2-beta.1' })).toBe(
        undefined
      );
      expect(
        chooseShared({ peer: '^1.4.2-beta.0', shared }, { ...host, version: '1.4.2-beta.1' })
      ).toBe(shared);
    });

    it('should not share without a shared form, or without a range', () => {
      expect(chooseShared({ peer: '^1.0.0' }, host)).toBeUndefined();
      expect(chooseShared({ shared }, host)).toBeUndefined();
    });

    it('should not share where the host has no package of its own', () => {
      expect(chooseShared({ peer: '*', shared }, undefined)).toBeUndefined();
    });
  });

  describe('sharedModule()', () => {
    it('should answer without touching module resolution when there is nothing to share', () => {
      expect(sharedModule({ path: '/ext' })).toBeUndefined();
      expect(sharedModule({ path: '/ext', shared: '/ext/dist/s.mjs' })).toBeUndefined();
      expect(sharedModule({ path: '/ext', peer: '*' })).toBeUndefined();
    });
  });
});

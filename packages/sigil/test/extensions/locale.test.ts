import {
  __,
  type Catalog,
  loadCatalog,
  loadMountedCatalog,
  mountContext,
  saveLocale,
  setLocale,
} from '../../src/i18n/engine.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(async () => {
  await loadCatalog(undefined, {});
});

/** A second copy of the module, which is what an extension built against its own package carries. */
async function otherCopy(): Promise<typeof import('../../src/i18n/engine.js')> {
  vi.resetModules();
  return import('../../src/i18n/engine.js');
}

const de: Catalog = { 'Hello, {0}!': 'Hallo, {0}!' };

/**
 * The host's locale reaching an extension's own copy of the runtime (SIG-1009).
 *
 * The extension's `__` reads its copy's state and the host cannot import into it, so what
 * crosses is the argument of a call: `mountContext()` is what the host passes, and
 * `loadMountedCatalog()` is what the extension's function does with it.
 */
describe('a locale handed to an extension', () => {
  describe('what the host says it was asked for', () => {
    it('should be nothing where nothing asked, which is a library that called parse()', () => {
      expect(mountContext().locale).toBeUndefined();
    });

    it('should be the tag the host asked for rather than the one its catalog was found under', async () => {
      await loadCatalog({ de: async () => de }, { LANG: 'de_AT.UTF-8' });

      // `de-AT` is served by `de` and an extension that ships `de-AT` is reached by the first
      expect(mountContext().locale).toBe('de-AT');
    });

    it('should be there for a host that ships no catalog, which resolves no locale of its own', async () => {
      await loadCatalog(undefined, { SIGIL_LOCALE: 'de' });

      expect(mountContext().locale).toBe('de');
    });

    it('should follow the explicit locale a main() was given, then the default it was given', async () => {
      await loadCatalog(undefined, { SIGIL_LOCALE: 'fr' }, 'ja');
      expect(mountContext().locale).toBe('ja');

      await loadCatalog(undefined, {}, undefined, 'it');
      expect(mountContext().locale).toBe('it');
    });

    it('should be the environment the catalog was chosen from, not the one at the mount', async () => {
      const env: Record<string, string> = { SIGIL_LOCALE: 'de' };
      await loadCatalog(undefined, env);

      // a hook that runs between the two
      env.SIGIL_LOCALE = 'fr';

      expect(mountContext().locale).toBe('de');
    });

    it('should follow setLocale(), and English where it was cleared', async () => {
      await loadCatalog({ de: async () => de }, {});
      await setLocale('de_DE');
      expect(mountContext().locale).toBe('de-DE');

      await setLocale(undefined);
      expect(mountContext().locale).toBeUndefined();
    });

    it('should be put back with the rest of the locale by a nested main()', async () => {
      await loadCatalog(undefined, { SIGIL_LOCALE: 'de' });
      const restore = saveLocale();

      await loadCatalog(undefined, { SIGIL_LOCALE: 'fr' });
      expect(mountContext().locale).toBe('fr');

      restore();
      expect(mountContext().locale).toBe('de');
    });
  });

  describe('what an extension does with it', () => {
    it('should put its catalog into effect in its own copy, by the host’s locale', async () => {
      await loadCatalog({ de: async () => ({ 'Hello, {0}!': 'Servus, {0}!' }) }, { LANG: 'de' });
      const context = mountContext();
      const ext = await otherCopy();

      // really two copies: nothing is shared by the module graph
      expect(ext.loadMountedCatalog).not.toBe(loadMountedCatalog);
      expect(ext.mountContext().copy).not.toBe(context.copy);

      await ext.loadMountedCatalog(context, { de: async () => de });

      expect(ext.__`Hello, ${'x'}!`).toBe('Hallo, x!');
      // and the host's own copy still says what its own catalog does
      expect(__`Hello, ${'x'}!`).toBe('Servus, x!');
    });

    it('should leave a host with no locale in English', async () => {
      const ext = await otherCopy();

      await ext.loadMountedCatalog(mountContext(), { de: async () => de });

      expect(ext.__`Hello, ${'x'}!`).toBe('Hello, x!');
    });

    it('should do nothing without a context, which is the extension run as the program it also is', async () => {
      const ext = await otherCopy();

      await ext.loadMountedCatalog(undefined, { de: async () => de });
      await ext.loadMountedCatalog({ locale: 'de' }, { de: async () => de });

      expect(ext.__`Hello, ${'x'}!`).toBe('Hello, x!');
    });

    it('should put English in effect for an extension with no locales, not what an earlier one left', async () => {
      // two extensions that resolve one copy of the runtime, neither of them the host's
      const ext = await otherCopy();
      const context = { copy: Symbol('host'), locale: 'de' };

      await ext.loadMountedCatalog(context, { de: async () => de });
      expect(ext.__`Hello, ${'x'}!`).toBe('Hallo, x!');

      await ext.loadMountedCatalog(context, undefined);
      expect(ext.__`Hello, ${'x'}!`).toBe('Hello, x!');
    });

    it('should leave a runtime the host and the extension share alone, which is one module state', async () => {
      await loadCatalog({ de: async () => ({ 'Hello, {0}!': 'Servus, {0}!' }) }, { LANG: 'de' });

      // the same copy: taking its own catalog into effect would take the host's out
      await loadMountedCatalog(mountContext(), { de: async () => de });

      expect(__`Hello, ${'x'}!`).toBe('Servus, x!');
    });

    it('should fall back to the language of the locale, as the host does', async () => {
      await loadCatalog(undefined, { LANG: 'de_AT.UTF-8' });
      const context = mountContext();
      const ext = await otherCopy();

      await ext.loadMountedCatalog(context, { de: async () => de });

      expect(ext.__`Hello, ${'x'}!`).toBe('Hallo, x!');
    });
  });
});

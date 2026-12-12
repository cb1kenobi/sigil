import { CommandRegistry } from '../../src/parser/command/command-registry.js';
import { initCommand } from '../../src/parser/command/init-command.js';
import { OptionRegistry } from '../../src/parser/option/option-registry.js';
import { getQuiet, quietGeneration, resolveOutput, setQuiet } from '../../src/style/output.js';
import { Internal } from '../../src/types.js';
import { foreignInternal } from '../../src/util/foreign-internal.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  setQuiet(undefined);
});

/** A second copy of the modules, which is what an extension built against its own package is. */
async function otherCopy() {
  vi.resetModules();
  const [init, option, output, types] = await Promise.all([
    import('../../src/parser/command/init-command.js'),
    import('../../src/parser/option/init-option.js'),
    import('../../src/style/output.js'),
    import('../../src/types.js'),
  ]);
  return { initCommand: init.initCommand, initOption: option.initOption, output, types };
}

describe('two copies of the runtime', () => {
  describe('quiet', () => {
    it('should reach a spinner the other copy draws, which is the host’s --quiet reaching an extension', async () => {
      const other = await otherCopy();
      // really two copies: nothing is shared by the module graph
      expect(other.output.setQuiet).not.toBe(setQuiet);

      setQuiet(true);

      expect(other.output.getQuiet()).toBe(true);
      expect(other.output.resolveOutput({ live: true })).toBe('quiet');
    });

    it('should be written by either copy and read by the other', async () => {
      const other = await otherCopy();

      other.output.setQuiet(true);
      expect(getQuiet()).toBe(true);
      expect(resolveOutput({ live: true })).toBe('quiet');

      setQuiet(false);
      expect(other.output.getQuiet()).toBe(false);
    });

    it('should share the generation, so a restore in one copy knows whether the other wrote', async () => {
      const other = await otherCopy();
      const before = quietGeneration();

      other.output.setQuiet(true);

      expect(quietGeneration()).toBe(before + 1);
      expect(other.output.quietGeneration()).toBe(before + 1);
    });
  });

  describe('a command or an option built by the other copy', () => {
    it('should be refused by a registry with a code that says whose copy built it', async () => {
      const other = await otherCopy();
      const foreign = await other.initCommand({ name: 'ext', run() {} });

      expect(foreign[Internal]).toBeUndefined();
      expect(foreignInternal(foreign)).toBe(true);
      expect(() => new CommandRegistry().add(foreign)).toThrow(
        /SIGIL_FOREIGN_INTERNAL\] The command "ext" was built by another copy of sigil/u
      );
    });

    it('should be refused as a replacement too', async () => {
      const other = await otherCopy();
      const foreign = await other.initCommand({ name: 'ext', run() {} });
      const registry = new CommandRegistry();
      const own = await initCommand({ name: 'ext', run() {} });
      registry.add(own);

      expect(() => registry.replace(own, foreign)).toThrow(/SIGIL_FOREIGN_INTERNAL/u);
    });

    it('should be refused for an option, which would otherwise be rebuilt without a word', async () => {
      const other = await otherCopy();
      const foreign = await other.initOption({ format: '--region <r>' });

      await expect(new OptionRegistry().add(foreign)).rejects.toThrow(
        /SIGIL_FOREIGN_INTERNAL\] The option "region" was built by another copy/u
      );
    });

    it('should say what to do instead, which is to declare it', async () => {
      const other = await otherCopy();
      const foreign = await other.initOption({ format: '--region <r>' });

      await expect(new OptionRegistry().add(foreign)).rejects.toThrow(
        /options\.add\(declaration\)/u
      );
    });

    it('should say that a command is declared, since the app that mounted it is the one to build it', async () => {
      const other = await otherCopy();
      const foreign = await other.initCommand({ name: 'ext', run() {} });

      expect(() => new CommandRegistry().add(foreign)).toThrow(
        /declared on its schema's `commands`, or from a hook with commands\.add\(declaration\)/u
      );
    });

    it('should leave a plain declaration alone, which is the way an extension adds one', async () => {
      const registry = new OptionRegistry();
      const commands = new CommandRegistry();

      await registry.add({ format: '--region <r>' });
      await commands.add({ name: 'declared', run() {} });
      await new CommandRegistry().add(await initCommand({ name: 'ok', run() {} }));

      expect(registry.has('region')).toBe(true);
      expect(commands.has('declared')).toBe(true);
    });

    it('should not mistake an ordinary symbol, or something that is not an object, for another copy', () => {
      expect(foreignInternal({ [Symbol('other')]: {} })).toBe(false);
      expect(foreignInternal({ [Internal]: {} })).toBe(false);
      expect(foreignInternal(null)).toBe(false);
      expect(foreignInternal('x')).toBe(false);
    });

    it('should not be fooled by the other copy having been the first to load', async () => {
      const other = await otherCopy();
      // `Internal` is described, and that is all two copies of a symbol share
      expect(other.types.Internal.description).toBe(Internal.description);
      expect(other.types.Internal).not.toBe(Internal);
    });
  });
});

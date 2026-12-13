import { commandCatalog, slotsFor } from '../../src/components/catalog.js';
import { confirm, select } from '../../src/components/prompt.js';
import { CommandRegistry } from '../../src/parser/command/command-registry.js';
import { initCommand } from '../../src/parser/command/init-command.js';
import { OptionRegistry } from '../../src/parser/option/option-registry.js';
import { parse } from '../../src/parser/parse.js';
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
  const [init, option, parser, output, types] = await Promise.all([
    import('../../src/parser/command/init-command.js'),
    import('../../src/parser/option/init-option.js'),
    import('../../src/parser/parse.js'),
    import('../../src/style/output.js'),
    import('../../src/types.js'),
  ]);
  return {
    initCommand: init.initCommand,
    initOption: option.initOption,
    output,
    parse: parser.parse,
    types,
  };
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

  describe('a parse built by the other copy', () => {
    /** What the other copy's `parse()` hands a command, which is what a mounted extension's `run()` is given. */
    async function foreignState() {
      const other = await otherCopy();
      return await other.parse({
        argv: ['deploy'],
        env: {},
        schema: { commands: { deploy: { options: { '--region [name]': {} }, run() {} } } },
      });
    }

    /** A parse of this copy's own, which is the ordinary case. */
    async function ownState() {
      return await parse({
        argv: ['deploy'],
        env: {},
        schema: { commands: { deploy: { options: { '--region [name]': {} }, run() {} } } },
      });
    }

    it('should be refused by a prompt that reads it, with the code, and not a TypeError about an undefined', async () => {
      const state = await foreignState();
      // really another copy's: this copy's key is not on it
      expect(state.contexts[0]![Internal]).toBeUndefined();
      expect(foreignInternal(state.contexts[0])).toBe(true);

      for (const ask of [
        () => select({ choices: ['us', 'eu'], message: 'Region?', option: '--region', state }),
        () => confirm({ message: 'Sure?', option: '--region', state }),
      ]) {
        const err = await ask().then(
          () => undefined,
          (thrown: unknown) => thrown
        );

        expect(err).toBeInstanceOf(TypeError);
        expect((err as { code?: string }).code).toBe('SIGIL_FOREIGN_INTERNAL');
        expect((err as Error).message).toMatch(
          /This prompt was handed a parse that another copy of sigil built/u
        );
        expect((err as Error).message).toMatch(/can only read one its own runtime built/u);
        expect((err as Error).message).toMatch(/two copies of @ttylabs\/sigil/u);
        expect((err as Error).message).not.toMatch(/reading 'options'/u);
      }
    });

    it('should leave a prompt that names no option alone, since it reads nothing of the parse', async () => {
      const state = await foreignState();

      // no terminal in this process, so it fails as any prompt does there -- and not as a foreign parse
      const err = await select({ choices: ['us', 'eu'], message: 'Region?', state }).then(
        () => undefined,
        (thrown: unknown) => thrown
      );
      expect((err as { code?: string } | undefined)?.code).not.toBe('SIGIL_FOREIGN_INTERNAL');
    });

    it('should be refused by the command catalog, which reads the same key', async () => {
      const state = await foreignState();

      expect(() => commandCatalog(state)).toThrow(
        /SIGIL_FOREIGN_INTERNAL\] This command catalog was handed a parse that another copy/u
      );
      expect(() => slotsFor(state.contexts)).toThrow(/SIGIL_FOREIGN_INTERNAL/u);
    });

    it('should leave a parse this copy built alone', async () => {
      const state = await ownState();

      await expect(
        select({ choices: ['us', 'eu'], message: 'Region?', option: '--region', state })
      ).rejects.not.toMatchObject({ code: 'SIGIL_FOREIGN_INTERNAL' });
      expect(commandCatalog(state).length).toBeGreaterThan(0);
      expect(slotsFor(state.contexts)).toEqual([]);
    });
  });
});

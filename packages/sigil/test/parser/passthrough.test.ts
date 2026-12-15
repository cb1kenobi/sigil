import { openCommandLine } from '../../src/completion/command-line.js';
import { completionSpec } from '../../src/completion/spec.js';
import { usageTakesOptions } from '../../src/help/command-slot.js';
import { defaultPassthroughNote, resolveHelp } from '../../src/help/index.js';
import { main } from '../../src/index.js';
import { parse } from '../../src/parser/parse.js';
import type { Schema } from '../../src/types.js';
import { describe, expect, it } from 'vitest';

/** A host with one declared option of its own and a command that claims argv. */
function host(extra: Partial<Schema> = {}): Schema {
  return {
    commands: {
      build: { desc: 'A command of the host', options: { '--out <dir>': 'Where' } },
      tool: { desc: 'A different program', passthrough: true },
    },
    name: 'mycli',
    options: { '--verbose': 'Say more' },
    ...extra,
  };
}

describe('passthrough', () => {
  describe('what follows the name', () => {
    it('should hand every token after the name over as typed', async () => {
      const state = await parse({ argv: ['tool', 'a', '-x', '--y', 'z'], schema: host() });

      expect(state.cmd?.name).toBe('tool');
      expect(state.passthrough).toStrictEqual(['a', '-x', '--y', 'z']);
    });

    it('should leave --help to the command rather than the host', async () => {
      const state = await parse({ argv: ['tool', '--help'], schema: host() });

      expect(state.help).toBeUndefined();
      expect(state.passthrough).toStrictEqual(['--help']);
    });

    it('should leave -h, --version and --quiet to the command', async () => {
      const state = await parse({
        argv: ['tool', '-h', '--version', '-V', '--quiet', '-q'],
        schema: host({ version: '1.2.3' }),
      });

      expect(state.help).toBeUndefined();
      expect(state.version).toBeUndefined();
      expect(state.quiet).toBeUndefined();
      expect(state.passthrough).toStrictEqual(['-h', '--version', '-V', '--quiet', '-q']);
    });

    it('should not read an option the host declared', async () => {
      const state = await parse({ argv: ['tool', '--verbose', '--out', 'x'], schema: host() });

      expect(state.argv.verbose).toBe(false);
      expect(state.passthrough).toStrictEqual(['--verbose', '--out', 'x']);
    });

    it('should not call an option nobody declared unknown, even when unknown ones are refused', async () => {
      const state = await parse({
        argv: ['tool', '--nope', '-z=3'],
        schema: host(),
        settings: { allowUnknownOptions: false },
      });

      expect(state.passthrough).toStrictEqual(['--nope', '-z=3']);
      expect(state.argv).not.toHaveProperty('nope');
    });

    it('should hand over a -- right after the name like any other token', async () => {
      const state = await parse({ argv: ['tool', '--', 'a', '--b'], schema: host() });

      expect(state.passthrough).toStrictEqual(['--', 'a', '--b']);
      expect(state._).toStrictEqual([]);
    });

    it('should hand over an =-joined token whole, not as a name and a value', async () => {
      const state = await parse({
        argv: ['tool', '--foo=bar', '-Dkey=value', '--empty=', '--name="a b"'],
        schema: host(),
      });

      expect(state.passthrough).toStrictEqual([
        '--foo=bar',
        '-Dkey=value',
        '--empty=',
        '--name="a b"',
      ]);
    });

    it('should keep the tokens exactly, whitespace and look-alike names included', async () => {
      const state = await parse({
        argv: ['tool', ' padded ', 'build', 'tool', '', '--no-verbose'],
        schema: host(),
      });

      expect(state.passthrough).toStrictEqual([' padded ', 'build', 'tool', '', '--no-verbose']);
    });

    it('should be an empty list when nothing follows the name', async () => {
      const state = await parse({ argv: ['tool'], schema: host() });

      expect(state.passthrough).toStrictEqual([]);
    });
  });

  describe('what it is not', () => {
    it('should not be an implicit --', async () => {
      // `--` would be `Extra arguments are not allowed` under the defaults, and
      // would land in `state._` where the host's own positionals go
      const state = await parse({ argv: ['tool', 'a', 'b'], schema: host() });

      expect(state._).toStrictEqual([]);
    });

    it('should leave state.passthrough unset when another command matched', async () => {
      const state = await parse({ argv: ['build', '--out', 'x'], schema: host() });

      expect(state.cmd?.name).toBe('build');
      expect(state.passthrough).toBeUndefined();
    });

    it('should leave state.passthrough unset when no command matched', async () => {
      const state = await parse({ argv: [], schema: host() });

      expect(state.passthrough).toBeUndefined();
    });
  });

  describe('what precedes the name', () => {
    it('should still be the host for tokens before the name', async () => {
      const state = await parse({
        argv: ['--quiet', '--verbose', 'tool', '--help', '-x'],
        schema: host(),
      });

      expect(state.quiet).toBe(true);
      expect(state.argv.verbose).toBe(true);
      expect(state.help).toBeUndefined();
      expect(state.passthrough).toStrictEqual(['--help', '-x']);
    });

    it('should still answer --help before the name', async () => {
      const state = await parse({ argv: ['--help', 'tool', '-x'], schema: host() });

      expect(state.help).toBeDefined();
    });

    it('should refuse a positional before the name, which the command has no argument for', async () => {
      await expect(parse({ argv: ['stray', 'tool'], schema: host() })).rejects.toThrow(
        /Unexpected argument/
      );
    });

    it('should still validate the options of the host that are required', async () => {
      await expect(
        parse({
          argv: ['tool', '--must', 'x'],
          schema: host({ options: { '--must <value>': 'Needed' } }),
        })
      ).rejects.toThrow(/--must/);
    });

    it('should take the required option of the host from before the name', async () => {
      const state = await parse({
        argv: ['--must', 'x', 'tool', '--must', 'y'],
        schema: host({ options: { '--must <value>': 'Needed' } }),
      });

      expect(state.argv.must).toBe('x');
      expect(state.passthrough).toStrictEqual(['--must', 'y']);
    });
  });

  describe('how the name was reached', () => {
    it('should claim the rest of argv after the last segment of a topic path', async () => {
      const state = await parse({
        argv: ['--quiet', 'ext:tool', '--help', '--flag=1'],
        schema: {
          commands: {
            ext: { commands: { tool: { passthrough: true } } },
          },
          name: 'mycli',
          topicSeparator: ':',
        },
      });

      expect(state.quiet).toBe(true);
      expect(state.help).toBeUndefined();
      expect(state.cmd?.name).toBe('tool');
      expect(state.passthrough).toStrictEqual(['--help', '--flag=1']);
    });

    it('should claim the rest of argv after a nested command named with spaces', async () => {
      const state = await parse({
        argv: ['ext', 'tool', '--help'],
        schema: {
          commands: { ext: { commands: { tool: { passthrough: true } } } },
          name: 'mycli',
        },
      });

      expect(state.help).toBeUndefined();
      expect(state.passthrough).toStrictEqual(['--help']);
    });

    it('should claim argv for a command found through an alias', async () => {
      const state = await parse({
        argv: ['t', '--help'],
        schema: { commands: { tool: { alias: 't', passthrough: true } }, name: 'mycli' },
      });

      expect(state.cmd?.name).toBe('tool');
      expect(state.passthrough).toStrictEqual(['--help']);
    });

    it('should claim argv for a command whose module declares it', async () => {
      const state = await parse({
        argv: ['tool', '--help', '-x'],
        schema: {
          commands: { tool: { load: async () => ({ default: { passthrough: true } }) } },
          name: 'mycli',
        },
      });

      expect(state.help).toBeUndefined();
      expect(state.passthrough).toStrictEqual(['--help', '-x']);
    });

    it('should hand a default passthrough command an empty list, since nothing named it', async () => {
      const state = await parse({
        argv: ['--verbose'],
        schema: {
          commands: { tool: { default: true, passthrough: true } },
          name: 'mycli',
          options: { '--verbose': 'Say more' },
        },
      });

      expect(state.cmd?.name).toBe('tool');
      expect(state.argv.verbose).toBe(true);
      expect(state.passthrough).toStrictEqual([]);
    });

    it('should not claim what follows a command named through the default of its parent', async () => {
      // `mycli --help` is the host's: the default was never named, so nothing is
      // after its name
      const state = await parse({
        argv: ['--help'],
        schema: { commands: { tool: { default: true, passthrough: true } }, name: 'mycli' },
      });

      expect(state.help).toBeDefined();
    });
  });

  describe('running', () => {
    it('should hand state.passthrough to the command that runs', async () => {
      const seen: unknown[] = [];

      await main({
        argv: ['--verbose', 'tool', '--help', 'x'],
        schema: host({
          commands: {
            tool: {
              passthrough: true,
              run(state) {
                seen.push(state.passthrough, state._, state.argv.verbose);
              },
            },
          },
        }),
      });

      expect(seen).toStrictEqual([['--help', 'x'], [], true]);
    });
  });

  describe('declaring it', () => {
    it.each([
      ['args', { args: ['<a>'] }],
      ['options', { options: { '--x': 'x' } }],
      ['commands', { commands: { sub: {} } }],
      ['format', { format: true }],
    ] as const)('should refuse passthrough beside %s', async (key, extra) => {
      const err = await parse({
        argv: [],
        schema: { commands: { tool: { passthrough: true, ...extra } }, name: 'mycli' },
      }).catch((error: unknown) => error);

      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toContain(`Cannot combine "passthrough" with "${key}"`);
      expect((err as Error).message).toContain('SIGIL_CONTRADICTORY_DECLARATION');
    });

    it('should refuse an option a lazily loaded module adds, when the module loads', async () => {
      await expect(
        parse({
          argv: ['tool'],
          schema: {
            commands: {
              tool: {
                load: async () => ({ default: { options: { '--x': 'x' } } }),
                passthrough: true,
              },
            },
            name: 'mycli',
          },
        })
      ).rejects.toThrow(/Cannot combine "passthrough" with "options"/);
    });

    it.each(['tool <file>', 'tool [file]'])(
      'should refuse an argument written into the name, %s',
      async (name) => {
        await expect(
          parse({
            argv: [],
            schema: { commands: { [name]: { passthrough: true } }, name: 'mycli' },
          })
        ).rejects.toThrow(/Cannot combine "passthrough" with inline arguments/);
      }
    );

    it('should refuse a value that is not a boolean', async () => {
      await expect(
        parse({
          argv: [],
          schema: { commands: { tool: { passthrough: 'yes' as never } }, name: 'mycli' },
        })
      ).rejects.toThrow(/Expected "passthrough" in the "tool" command to be a boolean/);
    });

    it('should allow passthrough: false beside everything', async () => {
      const state = await parse({
        argv: ['tool', '--x', '1'],
        schema: {
          commands: { tool: { options: { '--x <n>': 'x' }, passthrough: false } },
          name: 'mycli',
        },
      });

      expect(state.argv.x).toBe('1');
      expect(state.passthrough).toBeUndefined();
    });
  });

  describe('helping', () => {
    // `--help` and `help` before the name are the host's, so this is how help for
    // the command is asked for at all: after the name it is the command's own
    async function screen(...argv: string[]): Promise<string> {
      const state = await parse({ argv, schema: host({ completion: false }) });
      return resolveHelp(state, { width: 72 });
    }

    it.each([[['--help', 'tool']], [['help', 'tool']]])(
      "should list none of the host's options under a command that claims argv: %j",
      async (argv) => {
        const text = await screen(...argv);

        expect(text.split('\n')[0]).toBe('Usage: mycli tool');
        expect(text).not.toContain('--verbose');
        expect(text).not.toContain('Global options');
        expect(text).not.toContain('--help');
      }
    );

    it('should say the host options still apply under a default passthrough command, once', async () => {
      // a default command is dispatched when argv never named it, so `--verbose` is read
      // there: the screen lists none (nothing after the name reaches the host) and says
      // so in one sentence rather than in a second list (SIG-1052)
      const state = await parse({
        argv: ['--help', 'tool'],
        schema: host({
          commands: { tool: { default: true, desc: 'A different program', passthrough: true } },
          completion: false,
        }),
      });
      const text = await resolveHelp(state, { width: 200 });

      expect(text).not.toContain('--verbose');
      expect(text).not.toContain('Global options');
      expect(text.match(/still apply/g)).toHaveLength(1);
      expect(text).toContain(defaultPassthroughNote());
    });

    it("should promise no [options] on a passthrough command's usage line for a help hook's section", async () => {
      // a hook is the command's own words about itself, so its section is still printed
      // -- but the markdown page cannot see a hook and prints no `[options]`, and help
      // printing one was the two disagreeing about the same line (SIG-1054)
      // no option on the host, so that the hook's section is the only thing that could put
      // `[options]` on the line of the command that does not claim argv
      const hooked = (flag: boolean) =>
        host({
          completion: false,
          help: false,
          options: {},
          quiet: false,
          schema: false,
          commands: {
            tool: {
              desc: 'A different program',
              hooks: {
                help: async ({ sections }) => {
                  await sections.add({
                    options: { '--device <id>': 'Which device' },
                    title: 'Tool',
                  });
                },
              },
              passthrough: flag,
            },
          },
        });
      const usage = async (flag: boolean) => {
        const state = await parse({ argv: ['--help', 'tool'], schema: hooked(flag) });
        return resolveHelp(state, { width: 72 });
      };

      const claimed = await usage(true);
      expect(claimed.split('\n')[0]).toBe('Usage: mycli tool');
      expect(claimed).toContain('--device <id>');
      // and without the claim the same hook does promise them
      expect((await usage(false)).split('\n')[0]).toBe('Usage: mycli tool [options]');
    });

    it('should answer usageTakesOptions() as help and the page both need it', () => {
      const none = { contributed: false, inherited: false, own: false, passthrough: false };

      expect(usageTakesOptions(none)).toBe(false);
      expect(usageTakesOptions({ ...none, own: true })).toBe(true);
      expect(usageTakesOptions({ ...none, inherited: true })).toBe(true);
      expect(usageTakesOptions({ ...none, contributed: true })).toBe(true);
      // a command that claims argv promises nothing it inherits or is contributed...
      expect(usageTakesOptions({ ...none, inherited: true, passthrough: true })).toBe(false);
      expect(usageTakesOptions({ ...none, contributed: true, passthrough: true })).toBe(false);
      // ...but its own options still are
      expect(usageTakesOptions({ ...none, own: true, passthrough: true })).toBe(true);
    });

    it('should say nothing of the sort under a named-only passthrough command', async () => {
      expect(await screen('--help', 'tool')).not.toContain('still apply');
    });

    it("should still list the host's options under a command that does not", async () => {
      const text = await screen('--help', 'build');

      expect(text.split('\n')[0]).toBe('Usage: mycli build [options]');
      expect(text).toContain('Global options:');
      expect(text).toContain('--verbose');
    });

    it("should list the host's options on the host's own screen", async () => {
      expect(await screen('--help')).toContain('--verbose');
    });
  });

  describe('completing', () => {
    const session = { exit: (): void => undefined, history: (): readonly string[] => [] };

    async function labels(line: string): Promise<string[]> {
      const reader = await openCommandLine({ schema: host({ completion: false }), session });
      const found = await reader.complete(line, line.length, new AbortController().signal);
      return (found?.items ?? []).map((item) => item.label);
    }

    it('should offer the host options and commands before the name', async () => {
      expect(await labels('--ver')).toContain('--verbose');
      expect(await labels('to')).toContain('tool');
    });

    it("should offer nothing after the name, where the line is the command's", async () => {
      expect(await labels('tool ')).toStrictEqual([]);
      expect(await labels('tool --')).toStrictEqual([]);
      expect(await labels('tool --ver')).toStrictEqual([]);
      expect(await labels('tool bui')).toStrictEqual([]);
    });

    it('should list no option for the command in what a shell script is printed from', async () => {
      const spec = await completionSpec(
        await parse({ argv: [], schema: host({ completion: false }) })
      );
      const options = (path: string): string[] =>
        spec.commands
          .find((cmd) => cmd.path.join(' ') === path)!
          .options.flatMap((opt) => opt.spellings);

      expect(options('tool')).toStrictEqual([]);
      expect(options('build')).toContain('--verbose');
    });

    it('should still offer the host options after another command', async () => {
      expect(await labels('build --')).toContain('--out');
    });
  });
});

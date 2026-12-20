import { initCommand } from '../../src/parser/command/init-command.js';
import { initOption, initOptionSync } from '../../src/parser/option/init-option.js';
import { optionDeclarations } from '../../src/parser/option/option-map.js';
import { OptionRegistry } from '../../src/parser/option/option-registry.js';
import { parse } from '../../src/parser/parse.js';
import { Internal, type Option, type Schema } from '../../src/types.js';
import { camelCase } from '../../src/util/camel-case.js';
import { copyDeclaration } from '../../src/util/copy-declaration.js';
import { resolveDesc } from '../../src/util/resolve-desc.js';
import { describe, it, expect, vi } from 'vitest';

/**
 * SIG-1337: building a schema got faster, and each change is held to the answer it replaced.
 * The speed is in `benchmarks/` and in `packages/sigil/src/parser/AGENTS.md`; what is here is
 * what must not have moved.
 */

/** What a format string came to, or the message it was refused with. */
type Outcome =
  | {
      hint: string | undefined;
      long: string[];
      name: string;
      required: boolean | undefined;
      short: string[];
    }
  | { error: string };

/**
 * The format reading `initOption()` had before `match()` became `test()` and a slice: the same
 * regular expressions, asked the way they were. Written out so that the loop it replaced is
 * still in the repository to disagree with, since a change that is only a refactor has nothing
 * else to be held to.
 */
function oldReading(format: string): Outcome {
  const optionSplitRE = /[ ,|=]+/;
  const optionLongLikeRE = /^--(.*)$/;
  const optionLongRE = /^--(\w[\w-]*)$/;
  const optionNameRE = /^\w[\w-]*$/;
  const optionShortRE = /^-\w$/;
  const optionHintRE = /^(\[(?=.+\]$)|<(?=.+>$))(.+?)[\]>]$/;
  const optionNegateRE = /^no-(\w[\w-]*)$/;

  const long = new Set<string>();
  const short = new Set<string>();
  let name: string | undefined;
  let hint: string | undefined;
  let required: boolean | undefined;
  let isFlag = true;

  if (!format) {
    return { error: 'Expected option format to be a non-empty string' };
  }

  for (const p of new Set(format.split(optionSplitRE))) {
    let m = p.match(optionLongLikeRE);
    if (m) {
      m = p.match(optionLongRE);
      if (!m) {
        return { error: `Invalid option format: ${p}` };
      }
      long.add(p);
      name ??= m[1];
      continue;
    }

    m = p.match(optionShortRE);
    if (m) {
      short.add(m[0]);
    } else {
      m = p.match(optionHintRE);
      if (m) {
        hint ??= m[2];
        isFlag = false;
        if (m[1] === '<') {
          required ??= true;
        }
      } else if (!optionNameRE.test(p)) {
        return { error: `Invalid option format: ${p}` };
      } else if (!name) {
        name = p;
        long.add(`--${name}`);
      }
    }
  }

  name ??= short[Symbol.iterator]().next().value?.slice(1);
  if (name && long.size === 0 && short.size === 0) {
    long.add(`--${name}`);
  }
  if (!name) {
    return { error: 'Expected option name to be a non-empty string' };
  }

  const negated = name.match(optionNegateRE);
  if (negated && isFlag) {
    name = negated[1];
    long.add(`--${name}`);
  }

  return { hint, long: [...long], name, required, short: [...short] };
}

async function newReading(format: string): Promise<Outcome> {
  try {
    const opt = await initOption({ format });
    return {
      hint: opt.hint,
      long: [...opt[Internal].long],
      name: opt.name,
      required: opt.required,
      short: [...opt[Internal].short],
    };
  } catch (err) {
    // the message carries the code and a link; the reading is the sentence before them
    return { error: (err as Error).message.split('\n')[0].replace(/ \(SIGIL_[A-Z_]+\).*$/, '') };
  }
}

const FORMATS = [
  '--all',
  '-a',
  '-a, --all',
  '-a --all',
  '-p, --path <hint>',
  '--opt <value>',
  '--opt [value]',
  '--opt=<value>',
  '--opt|-o [v]',
  'all',
  'a-b',
  '<v>',
  '[v]',
  '--no-cheese',
  '--no-cheese [type]',
  '--no-',
  '--log-level [level]',
  '--a-b-',
  '--',
  '---triple',
  '-ws',
  '-',
  '--a --a',
  '--a, -a, --b',
  'foo bar',
  '--é',
  '--a\n',
  '<>',
  '[]',
  '<a',
  'a>',
  '--x <a> [b]',
  '-x -y',
  '--0',
  '--_under',
  '',
];

describe('building an option (SIG-1337)', () => {
  it('should read every format as it did before it stopped allocating a match per token', async () => {
    for (const format of FORMATS) {
      const old = oldReading(format);
      const now = await newReading(format);
      if ('error' in old) {
        expect(now, JSON.stringify(format)).toHaveProperty('error');
        expect((now as { error: string }).error, JSON.stringify(format)).toContain(
          old.error.replace(/\n.*/s, '').slice(0, 24)
        );
      } else {
        expect(now, JSON.stringify(format)).toEqual(old);
      }
    }
  });

  it('should build the same option from a copy it owns as from one it copies', () => {
    const declarations: Option[] = [
      { desc: 'd', format: '--a, -a' },
      { choices: ['x', 'y'], format: '--m [mode]' },
      { alias: ['-z', '--zed'], env: ['A', 'B'], format: '--n [n]', type: 'int' },
      { default: ['p'], format: '--t [t]', multiple: true },
      { format: '--no-c' },
      { format: '--v <v>', hidden: true, required: false },
    ];

    for (const decl of declarations) {
      const copied = initOptionSync(decl);
      const owned = initOptionSync(copyDeclaration(decl), true);
      const view = (o: typeof copied) => ({
        keys: Object.keys(o),
        plain: { ...o },
        state: {
          dest: o[Internal].dest,
          envs: [...o[Internal].envs],
          label: o[Internal].label,
          long: [...o[Internal].long],
          short: [...o[Internal].short],
        },
      });
      expect(view(owned)).toEqual(view(copied));
    }
  });

  it('should leave the declaration alone when it builds from the copy the option map made', () => {
    const choices = ['a', 'b'];
    const alias = ['-q'];
    const map = { '--pick [x]': { alias, choices, desc: 'Pick' } };
    const [yielded] = [...optionDeclarations(map)];

    // a copy of its own, arrays and all: the option built from it is the only holder
    expect(yielded).not.toBe(map['--pick [x]']);
    expect(yielded!.choices).not.toBe(choices);
    expect(yielded!.alias).not.toBe(alias);

    const built = initOptionSync(yielded!, true);
    (built.choices as string[]).push('c');
    expect(choices).toEqual(['a', 'b']);
    expect(alias).toEqual(['-q']);
  });

  it('should leave a schema untouched across parses, whatever a hook does to what was built', async () => {
    const schema: Schema = {
      commands: {
        go: {
          hooks: {
            init: ({ options }) => {
              const built = options.get('mode');
              (built!.choices as string[]).push('hooked');
            },
          },
          options: { '--mode [mode]': { alias: ['-m'], choices: ['a', 'b'] } },
          run() {},
        },
      },
      completion: false,
      schema: false,
    };

    for (let i = 0; i < 3; i++) {
      await parse({ argv: ['go'], schema });
    }

    const declared = (schema.commands as Record<string, { options: Record<string, Option> }>).go!
      .options['--mode [mode]']!;
    expect(declared.choices).toEqual(['a', 'b']);
    expect(declared.alias).toEqual(['-m']);
    // the built option froze the list it was given, and that was its own copy
    expect(Object.isFrozen(declared.alias)).toBe(false);
  });
});

describe('a registry that is built without awaiting (SIG-1337)', () => {
  it('should throw from addSync() what add() rejects with, and register what add() registers', async () => {
    const bad = [
      { format: '---triple' },
      { format: '--ok', type: 'nope' },
      { name: '' },
    ] as Option[];

    for (const decl of bad) {
      const sync = new OptionRegistry();
      const wait = new OptionRegistry();
      let thrown: unknown;
      try {
        sync.addSync(decl);
      } catch (err) {
        thrown = err;
      }
      await expect(wait.add(decl)).rejects.toThrow((thrown as Error).message);
      expect(sync.size).toBe(0);
      expect(wait.size).toBe(0);
    }

    const sync = new OptionRegistry();
    const wait = new OptionRegistry();
    for (const decl of [
      { format: '-a, --all' },
      { format: '--cheese [t]' },
      { format: '--no-cheese' },
    ]) {
      sync.addSync(decl);
      await wait.add(decl);
    }
    expect([...sync.keys()]).toEqual([...wait.keys()]);
    expect(sync.find('-a')?.name).toBe(wait.find('-a')?.name);
    expect(sync.find('--cheese')?.[Internal].negatedTwin?.name).toBe('cheese');
  });

  it('should still let a hook await options.add() and see the option', async () => {
    const schema: Schema = {
      commands: {
        go: {
          hooks: {
            init: async ({ options }) => {
              await options.add({ format: '--late [x]' });
            },
          },
          run() {},
        },
      },
      completion: false,
      schema: false,
    };
    const state = await parse({ argv: ['go', '--late', 'v'], schema });
    expect(state.argv.late).toBe('v');
  });

  it('should fire the init hooks of sibling commands in declaration order, whatever each declares', async () => {
    // they used to fire in the order the siblings finished building -- `b e c a d` here --
    // because every option a command declared cost the build a turn of the microtask queue,
    // so the command with the fewest options was first. A command's options now cost none
    const order: string[] = [];
    const hook = (name: string) => ({ init: () => void order.push(name) });
    await initCommand({
      commands: {
        a: { hooks: hook('a'), options: { '--a1': 'x', '--a2': 'x', '--a3': 'x' }, run() {} },
        b: { hooks: hook('b'), run() {} },
        c: { hooks: hook('c'), options: { '--c1': 'x' }, run() {} },
        d: { commands: { e: { hooks: hook('e'), run() {} } }, hooks: hook('d') },
      },
      name: 'x',
    });
    expect(order).toEqual(['a', 'b', 'c', 'e', 'd']);
  });

  it('should report the first declared sibling that is invalid, not the one with the fewest options', async () => {
    // `Promise.all()` rejects with whichever sibling fails first, which used to be the one
    // with the least to build and is now the first declared: `---worse` before, `---bad` now
    await expect(
      initCommand({
        commands: {
          a: { options: { '--a1': 'x', '--a2': 'x', '---bad': 'x' }, run() {} },
          b: { options: { '---worse': 'x' }, run() {} },
        },
        name: 'x',
      })
    ).rejects.toThrow('Invalid option format: ---bad');
  });
});

describe('what a build used to compute on every call (SIG-1337)', () => {
  it('should camel-case a name as the pattern does, with or without a separator in it', () => {
    const old = (s: string) => s.replace(/[-_ ]+(\w)/g, (_m, c: string) => c.toUpperCase());
    for (const name of [
      '',
      'a',
      'abc',
      'log-level',
      'log_level',
      'log level',
      '-lead',
      'trail-',
      'a--b',
      'a-_ b',
      'x-1',
      'ünï-code',
      'a-é',
      'ALL-CAPS',
      'o0',
    ]) {
      expect(camelCase(name), JSON.stringify(name)).toBe(old(name));
    }
    expect(camelCase()).toBe('');
  });

  it('should not build a description message for a description that is fine', () => {
    const what = vi.fn(() => 'the "x" option');
    expect(resolveDesc('plain', what)).toBe('plain');
    expect(resolveDesc(() => 'thunk', what)).toBe('thunk');
    expect(resolveDesc(undefined, what)).toBeUndefined();
    expect(what).not.toHaveBeenCalled();
  });

  it('should say what a bad description was for, however it is told', () => {
    expect(() => resolveDesc(42, () => 'the "x" option')).toThrow(
      'Expected desc for the "x" option to be a string or a function'
    );
    expect(() => resolveDesc(() => 42, 'the "y" option')).toThrow(
      'Expected desc for the "y" option to return a string'
    );
  });

  it('should copy the arrays of a declaration and nothing else of it', () => {
    const run = () => {};
    const nested = { a: 1 };
    const decl = { alias: ['x'], nested, run, text: 'k' };
    const copy = copyDeclaration(decl);
    expect(copy).toEqual(decl);
    expect(copy).not.toBe(decl);
    expect(copy.alias).not.toBe(decl.alias);
    expect(copy.nested).toBe(nested);
    expect(copy.run).toBe(run);
    expect(Object.keys(copy)).toEqual(Object.keys(decl));
  });
});

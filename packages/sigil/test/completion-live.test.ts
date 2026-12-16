import { bashScript } from '../src/completion/bash.js';
import { openCommandLine, type Completion } from '../src/completion/command-line.js';
import { answerLive } from '../src/completion/live.js';
import { LIVE_TIMEOUT_SECONDS } from '../src/completion/query.js';
import { completionSpec } from '../src/completion/spec.js';
import { callSource, liveText, valuesAt } from '../src/completion/typed.js';
import { zshScript } from '../src/completion/zsh.js';
import { main } from '../src/index.js';
import { parse } from '../src/parser/parse.js';
import type { CompleteContext, Schema } from '../src/types.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * A `complete` source: values for a slot that are known only when the slot is
 * asked about (SIG-753). The two readers of it are the REPL's completer and a
 * generated shell script, which asks the running app; the script's half is run
 * in real shells in `packages/cli/test/completion-live.test.ts`, which is where
 * a spawned app can import the built package.
 */

/** What an app's source was called with, most recent last. */
const calls: CompleteContext[] = [];

afterEach(() => {
  calls.length = 0;
  vi.useRealTimers();
});

/** An app with a source on an argument and on an option, and one command that has neither. */
function app(): Schema {
  return {
    commands: {
      get: {
        args: [
          {
            complete(ctx: CompleteContext): string[] {
              calls.push(ctx);
              return ['alpha', 'beta', 'gamma'];
            },
            name: '<name>',
          },
        ],
        desc: 'Get one',
        options: {
          '--zone <z>': {
            complete(ctx: CompleteContext): string[] {
              calls.push(ctx);
              return ['east', 'west'];
            },
            desc: 'Where',
          },
        },
        run: () => undefined,
      },
      plain: { args: [{ choices: ['x', 'y'], name: '[v]' }], run: () => undefined },
    },
    completion: false,
    name: 'live',
    schema: false,
  };
}

const session = { exit: (): void => undefined, history: (): readonly string[] => [] };

/** The completion at the end of a line. */
async function complete(
  schema: Schema,
  line: string,
  timeout?: number
): Promise<Completion | undefined> {
  const reader = await openCommandLine({ schema, session, timeout });
  return reader.complete(line, line.length, new AbortController().signal);
}

async function labels(schema: Schema, line: string, timeout?: number): Promise<string[]> {
  return ((await complete(schema, line, timeout))?.items ?? []).map((item) => item.label);
}

/** A schema whose one argument has this declaration. */
function withArg(arg: Record<string, unknown>): Schema {
  return {
    commands: { go: { args: [{ name: '<v>', ...arg }], run: () => undefined } },
    completion: false,
    name: 'live',
    schema: false,
  };
}

describe('the REPL completer, over a complete source', () => {
  it('should offer what an argument source returns, which is read when asked', async () => {
    expect(await labels(app(), 'get ')).toEqual(['alpha', 'beta', 'gamma']);
  });

  it("should offer an option's source after the option, and after its =", async () => {
    expect(await labels(app(), 'get --zone ')).toEqual(['east', 'west']);
    const attached = await complete(app(), 'get --zone=w');
    expect(attached?.items.map((item) => item.value)).toContain('--zone=west ');
  });

  it('should be called each time it is asked, with the world as it is now', async () => {
    const world = ['one'];
    const schema = withArg({ complete: () => [...world] });
    expect(await labels(schema, 'go ')).toEqual(['one']);
    world.push('two');
    expect(await labels(schema, 'go ')).toEqual(['one', 'two']);
  });

  it('should hand the source the words typed so far and the value to the cursor', async () => {
    await labels(app(), 'get --zone e');
    await labels(app(), 'get al');
    expect(calls.map(({ typed, words }) => ({ typed, words }))).toEqual([
      { typed: 'e', words: ['get', '--zone'] },
      { typed: 'al', words: ['get'] },
    ]);
  });

  it('should hand the words unquoted, and the value without the quote', async () => {
    const seen: CompleteContext[] = [];
    const schema = withArg({
      complete: (ctx: CompleteContext) => {
        seen.push(ctx);
        return ['a b'];
      },
      name: '<v...>',
    });
    const reader = await openCommandLine({ schema, session });
    const line = `'go' "it's a" 'a`;
    await reader.complete(line, line.length, new AbortController().signal);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.words).toEqual(['go', "it's a"]);
    expect(seen[0]!.typed).toBe('a');
  });

  it('should answer at once for a slot with no source, and later for one with', async () => {
    const reader = await openCommandLine({ schema: app(), session });
    const signal = new AbortController().signal;
    expect(reader.complete('plain ', 6, signal)).not.toBeInstanceOf(Promise);
    expect(reader.complete('get ', 4, signal)).toBeInstanceOf(Promise);
  });

  it('should accept a source that returns a promise', async () => {
    const schema = withArg({ complete: async () => ['late'] });
    expect(await labels(schema, 'go ')).toEqual(['late']);
  });

  it('should quote what it offers like any other value', async () => {
    const schema = withArg({ complete: () => ['two words', "it's"] });
    const done = await complete(schema, 'go ');
    expect(done?.items.map((item) => item.value)).toEqual(["'two words' ", "'it'\\''s' "]);
  });

  it('should offer nothing from a source that throws, and not break', async () => {
    const schema = withArg({
      complete: () => {
        throw new Error('the lookup broke');
      },
    });
    expect(await labels(schema, 'go ')).toEqual([]);
  });

  it('should offer nothing from a source that rejects', async () => {
    const schema = withArg({ complete: () => Promise.reject(new Error('no network')) });
    expect(await labels(schema, 'go ')).toEqual([]);
  });

  it('should give up on a source that is slow, and say nothing rather than wait', async () => {
    const schema = withArg({ complete: () => new Promise<string[]>(() => undefined) });
    const started = performance.now();
    expect(await labels(schema, 'go ', 30)).toEqual([]);
    // the one assertion about time is an upper bound, which a loaded machine
    // cannot fail: the source never answers, so only the timeout ends this
    expect(performance.now() - started).toBeLessThan(5000);
  });

  it('should tell a slow source it is no longer wanted', async () => {
    let aborted = false;
    const schema = withArg({
      complete: ({ signal }: CompleteContext) =>
        new Promise<string[]>(() => {
          signal.addEventListener('abort', () => void (aborted = true));
        }),
    });
    await labels(schema, 'go ', 20);
    expect(aborted).toBe(true);
  });

  it('should drop what is not a string, a duplicate, and what no shell can type', async () => {
    const schema = withArg({ complete: () => ['a', 'a', 1, null, '', 'b\u001bc', 'd'] });
    expect(await labels(schema, 'go ')).toEqual(['a', 'd']);
  });

  it('should offer nothing from a source that returns something that is not an array', async () => {
    const schema = withArg({ complete: () => 'abc' });
    expect(await labels(schema, 'go ')).toEqual([]);
  });

  it('should stop waiting when the line moves on', async () => {
    const schema = withArg({ complete: () => new Promise<string[]>(() => undefined) });
    const reader = await openCommandLine({ schema, session });
    const control = new AbortController();
    const answer = reader.complete('go ', 3, control.signal);
    control.abort();
    expect(await answer).toBeUndefined();
  });
});

describe('a complete source beside choices', () => {
  it('should narrow what the source says to the choices, which is what the parse accepts', async () => {
    const schema = withArg({ choices: ['a', 'b', 'c'], complete: () => ['c', 'z', 'a'] });
    expect(await labels(schema, 'go ')).toEqual(['c', 'a']);
  });

  it('should offer the choices when the source fails, as they were offered before it', async () => {
    const schema = withArg({
      choices: ['a', 'b'],
      complete: () => {
        throw new Error('down');
      },
    });
    expect(await labels(schema, 'go ')).toEqual(['a', 'b']);
  });

  it('should offer the type words beside a source, which suggests and adds', async () => {
    const schema: Schema = {
      commands: { go: { options: { '--on <b>': { complete: () => ['maybe'], type: 'bool' } } } },
      completion: false,
      name: 'live',
      schema: false,
    };
    expect(await labels(schema, 'go --on ')).toEqual(['true', 'false', 'maybe']);
  });

  it('should leave a declaration with no source exactly as it was', async () => {
    expect(await labels(app(), 'plain ')).toEqual(['x', 'y']);
  });

  it('should still validate against choices, whatever the source suggested', async () => {
    const run = vi.fn();
    const schema: Schema = {
      commands: {
        go: {
          args: [{ choices: ['a', 'b'], complete: () => ['a', 'b', 'zzz'], name: '<v>' }],
          run,
        },
      },
      completion: false,
      name: 'live',
      schema: false,
    };
    await expect(parse({ argv: ['go', 'zzz'], schema })).rejects.toThrow(
      'Invalid value "zzz" for argument <v>'
    );
    expect(run).not.toHaveBeenCalled();
  });

  it('should not validate a value the source never suggested, where there are no choices', async () => {
    const run = vi.fn();
    const schema: Schema = {
      commands: { go: { args: [{ complete: () => ['a'], name: '<v>' }], run } },
      completion: false,
      name: 'live',
      schema: false,
    };
    await main({ argv: ['go', 'anything'], schema });
    expect(run).toHaveBeenCalledOnce();
  });
});

describe('the declaration', () => {
  it('should take a source on an option whose format says it has a value', async () => {
    const state = await parse({
      argv: ['go', '--name', 'zed'],
      schema: {
        commands: { go: { options: { '--name <n>': { complete: () => ['a'] } } } },
        name: 'live',
      },
    });
    expect(state.argv).toEqual({ name: 'zed' });
  });

  it('should refuse a source on an option whose format has no value (SIG-1154)', async () => {
    await expect(
      parse({
        argv: [],
        schema: { name: 'live', options: { '--name': { complete: () => ['a'] } } },
      })
    ).rejects.toThrow('Option "name" declares `complete` but its format has no value');
  });

  it('should refuse a source that is not a function, on an option and an argument', async () => {
    await expect(
      parse({
        argv: [],
        schema: { name: 'live', options: { '--x <v>': { complete: 'nope' as never } } },
      })
    ).rejects.toThrow('Expected option complete to be a function');
    await expect(
      parse({
        argv: [],
        schema: { args: [{ complete: 'nope' as never, name: '[x]' }], name: 'live' },
      })
    ).rejects.toThrow('Expected argument complete to be a function');
  });
});

describe('what a script is told about a source', () => {
  async function specOf(schema: Schema) {
    return completionSpec(await parse({ argv: [], schema }));
  }

  it('should mark a command with a sourced argument, and an option with a source', async () => {
    const spec = await specOf(app());
    const get = spec.commands.find((cmd) => cmd.path.join(' ') === 'get')!;
    const plain = spec.commands.find((cmd) => cmd.path.join(' ') === 'plain')!;
    expect(get.argLive).toBe(true);
    expect(get.options.find((opt) => opt.spellings.includes('--zone'))?.live).toBe(true);
    expect(plain.argLive).toBe(false);
    expect(plain.options.some((opt) => opt.live)).toBe(false);
  });

  it('should keep the baked-in values beside the flag, which is what it offers when the app cannot answer', async () => {
    const spec = await specOf(withArg({ choices: ['a', 'b'], complete: () => ['a'] }));
    expect(spec.commands.find((cmd) => cmd.path.join(' ') === 'go')!.argValues).toEqual(['a', 'b']);
  });

  it('should print a script that never runs the app when nothing has a source', async () => {
    const spec = await specOf({
      commands: { go: { args: [{ choices: ['a'], name: '<v>' }], run: () => undefined } },
      name: 'mycli',
    });
    // nothing of the machinery is in a script that has no use for it, which is what
    // keeps one for an app with no source what it was before there were any
    for (const script of [bashScript(spec), zshScript(spec)]) {
      expect(script).not.toContain('--live=');
      expect(script).not.toMatch(/_ask|_arglive|_live/);
      expect(script).toContain('a tab costs no process at all');
    }
  });

  it('should print a script that asks the app, and says so, when something does', async () => {
    const spec = await specOf(app());
    for (const script of [bashScript(spec), zshScript(spec)]) {
      expect(script).toContain('completion "--live=');
      // the bound on the app, which neither shell has a command for
      expect(script).toContain(`sleep ${LIVE_TIMEOUT_SECONDS} &`);
      expect(script).toContain('the one place a tab runs `live`');
      expect(script).not.toContain('Nothing in here runs');
    }
  });
});

describe('answerLive(), what a script asks for', () => {
  async function ask(schema: Schema, words: string[]): Promise<readonly string[] | undefined> {
    const state = await parse({ argv: [], schema });
    return (await answerLive(state, words.join(' ')))?.map((entry) => entry.value);
  }

  it('should answer for the slot the last word is on', async () => {
    expect(await ask(app(), ['get', ''])).toEqual(['alpha', 'beta', 'gamma']);
    expect(await ask(app(), ['get', '--zone', 'w'])).toEqual(['east', 'west']);
    expect(await ask(app(), ['get', '--zone=w'])).toEqual(['east', 'west']);
  });

  it('should answer undefined for a slot with no source, so the script offers what it carries', async () => {
    expect(await ask(app(), ['plain', ''])).toBeUndefined();
    expect(await ask(app(), ['get', '--'])).toBeUndefined();
    expect(await ask(app(), ['get', 'alpha', ''])).toBeUndefined();
  });

  it('should answer the positional the cursor is at, where only one of two has a source', async () => {
    const schema: Schema = {
      commands: {
        go: {
          args: [{ name: '<first>' }, { complete: () => ['second-a'], name: '<second>' }],
          run: () => undefined,
        },
      },
      name: 'live',
    };
    expect(await ask(schema, ['go', ''])).toBeUndefined();
    expect(await ask(schema, ['go', 'x', ''])).toEqual(['second-a']);
  });

  it('should answer a source that fails with what choices say, or nothing', async () => {
    const down = (): never => {
      throw new Error('down');
    };
    expect(await ask(withArg({ complete: down }), ['go', ''])).toBeUndefined();
    expect(await ask(withArg({ choices: ['q'], complete: down }), ['go', ''])).toEqual(['q']);
  });
});

describe('the source call', () => {
  it('should not call a source that has already been told to stop', async () => {
    const source = vi.fn(() => ['a']);
    const control = new AbortController();
    control.abort();
    expect(
      await callSource(source, { signal: control.signal, typed: '', words: [] })
    ).toBeUndefined();
    expect(source).not.toHaveBeenCalled();
  });

  it('should answer an empty list as an empty list, which is a source saying nothing matches', async () => {
    const asked = { signal: new AbortController().signal, typed: '', words: [] };
    expect(await callSource(() => [], asked)).toEqual([]);
    expect(await valuesAt({ choices: ['a'], complete: () => [], type: 'string' }, asked)).toEqual(
      []
    );
  });
});

describe('a description beside a suggestion (SIG-782)', () => {
  const described = (): Schema =>
    withArg({
      complete: () => [
        'bare',
        { description: 'us-east1-b  RUNNING', value: 'web-1' },
        { description: '', value: 'blank' },
        { description: 'two\nlines\u0007', value: 'multi' },
      ],
    });

  it('should show the description in the REPL as the hint, and nothing where there is none', async () => {
    const done = await complete(described(), 'go ');
    expect(done?.items.map((item) => [item.label, item.hint])).toEqual([
      ['bare', undefined],
      ['web-1', 'us-east1-b RUNNING'],
      ['blank', undefined],
      ['multi', 'two lines'],
    ]);
  });

  it("should show an option's descriptions too, after it and after its =", async () => {
    const schema: Schema = {
      commands: {
        go: {
          options: {
            '--zone <z>': { complete: () => [{ description: 'closest', value: 'east' }, 'west'] },
          },
          run: () => undefined,
        },
      },
      completion: false,
      name: 'live',
      schema: false,
    };
    for (const line of ['go --zone ', 'go --zone=']) {
      const done = await complete(schema, line);
      expect(done?.items.map((item) => [item.label, item.hint])).toEqual([
        ['east', 'closest'],
        ['west', undefined],
      ]);
    }
  });

  it('should keep a plain string source exactly as it was, with no hint', async () => {
    const done = await complete(withArg({ complete: () => ['a', 'b'] }), 'go ');
    expect(done?.items.map((item) => item.hint)).toEqual([undefined, undefined]);
  });

  it('should drop an entry whose value is not a string or cannot be typed, as for a bare one', async () => {
    const schema = withArg({
      complete: () => [
        { description: 'no value' },
        { description: 'not a string', value: 1 },
        { description: 'cannot be typed', value: 'a\u001bb' },
        null,
        { description: 'kept', value: 'ok' },
      ],
    });
    expect(await labels(schema, 'go ')).toEqual(['ok']);
  });

  it('should keep the first spelling of a repeat, and take a description it lacked', async () => {
    const schema = withArg({
      complete: () => [
        'a',
        { description: 'later', value: 'a' },
        { description: 'first', value: 'b' },
        { description: 'second', value: 'b' },
      ],
    });
    const done = await complete(schema, 'go ');
    expect(done?.items.map((item) => [item.label, item.hint])).toEqual([
      ['a', 'later'],
      ['b', 'first'],
    ]);
  });

  it('should narrow described entries to choices, carrying the description', async () => {
    const schema = withArg({
      choices: ['a', 'c'],
      complete: () => [
        { description: 'about c', value: 'c' },
        { description: 'about z', value: 'z' },
        'a',
      ],
    });
    const done = await complete(schema, 'go ');
    expect(done?.items.map((item) => [item.label, item.hint])).toEqual([
      ['c', 'about c'],
      ['a', undefined],
    ]);
  });

  it('should write a description after a tab, which no value can hold', async () => {
    const state = await parse({ argv: [], schema: described() });
    const answer = await answerLive(state, 'go ');
    expect(liveText(answer ?? [])).toBe(
      '\nsigil-live-answer\nbare\nweb-1\tus-east1-b RUNNING\nblank\nmulti\ttwo lines\n'
    );
  });

  it('should leave out a value that is the marker, described or not', () => {
    expect(
      liveText([
        { value: 'sigil-live-answer', description: 'x' },
        { value: 'sigil-live-answer' },
        { value: 'ok' },
      ])
    ).toBe('\nsigil-live-answer\nok\n');
  });
});

import { readArguments } from '../../scripts/arguments.mjs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * How the by-hand scripts read their command line.
 *
 * `layout-measure.mjs` and `stress-allocation.mjs` share one reader, so what they
 * accept cannot come apart: `-h` was taken for a checkout path by both, `--name=value`
 * was an unknown option in both, and a bare `--child` was a `TypeError` about a path.
 */

const scripts = resolve(import.meta.dirname, '../../scripts');
const OPTIONS = { count: { min: 1 }, name: { string: true }, zero: { min: 0 } } as const;

const read = (...argv: string[]) => readArguments(argv, OPTIONS);

describe('readArguments()', () => {
  it('should read --name=value as it reads --name value', () => {
    expect(read('--count=3', '--name=a=b', 'root')).toEqual(
      read('--count', '3', '--name', 'a=b', 'root')
    );
    expect(read('--count=3', '--name=a=b', 'root')).toEqual({
      help: false,
      positional: ['root'],
      values: { count: 3, name: 'a=b' },
    });
  });

  it('should name an option left without its value', () => {
    expect(() => read('--count')).toThrow('--count needs a value');
    expect(() => read('root', '--name')).toThrow('--name needs a value');
  });

  it('should refuse an empty or fractional number, and one under its own bound', () => {
    expect(() => read('--count=')).toThrow('--count takes a whole number above zero');
    expect(() => read('--count=0')).toThrow('--count takes a whole number above zero');
    expect(() => read('--count=1.5')).toThrow('--count takes a whole number above zero');
    expect(() => read('--zero=')).toThrow('--zero takes a whole number');
    expect(read('--zero=0').values).toEqual({ zero: 0 });
  });

  it('should answer -h and --help even beside a mistake', () => {
    expect(read('-h').help).toBe(true);
    expect(read('--bogus', '--help').help).toBe(true);
  });

  it('should refuse a dash-led word that is not an option, and one that is not declared', () => {
    expect(() => read('-z')).toThrow('unknown option -z');
    expect(() => read('--bogus=1')).toThrow('unknown option --bogus');
    expect(() => read('--constructor')).toThrow('unknown option --constructor');
  });
});

describe.each(['layout-measure.mjs', 'stress-allocation.mjs'])('%s', (script) => {
  const run = (...argv: string[]) =>
    spawnSync(process.execPath, [join(scripts, script), ...argv], { encoding: 'utf8' });

  it('should print its usage for --help and exit 0', () => {
    const result = run('--help');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`usage: node packages/sigil/scripts/${script}`);
  });

  it('should name the base checkout it was not given, without crashing', () => {
    const result = run();
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe('name the base checkout, and optionally the head one');
  });

  it('should refuse an unknown option written with an equals sign', () => {
    const result = run('base', '--bogus=1');
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe('unknown option --bogus');
  });
});

describe('stress-allocation.mjs', () => {
  it('should name --child given no value, where it read the missing value as a path', () => {
    const result = spawnSync(
      process.execPath,
      [join(scripts, 'stress-allocation.mjs'), '--child'],
      {
        encoding: 'utf8',
      }
    );
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe('--child needs a value');
  });

  it('should refuse --rounds=0 written with an equals sign', () => {
    const result = spawnSync(
      process.execPath,
      [join(scripts, 'stress-allocation.mjs'), 'base', '--rounds=0'],
      { encoding: 'utf8' }
    );
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe('--rounds takes a whole number above zero');
  });
});

describe('layout-measure.mjs --base-ref (SIG-943)', () => {
  const root = resolve(scripts, '../../..');
  const run = (...argv: string[]) =>
    spawnSync(process.execPath, [join(scripts, 'layout-measure.mjs'), ...argv], {
      encoding: 'utf8',
    });

  it('should name a ref that is no commit in one line', () => {
    const result = run('--base-ref', 'no-such-ref-for-sig-943');
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe(`no commit named "no-such-ref-for-sig-943" in ${root}`);
    expect(result.stdout).toBe('');
  });

  it('should read --base-ref=value as it reads --base-ref value', () => {
    const result = run('--base-ref=no-such-ref-for-sig-943');
    expect(result.stderr.trim()).toContain('no commit named "no-such-ref-for-sig-943"');
  });

  it('should refuse an empty ref, and a base named beside one', () => {
    const empty = run('--base-ref=');
    expect(empty.status).toBe(1);
    expect(empty.stderr.trim()).toBe('--base-ref needs a ref');

    const both = run('--base-ref', 'main', 'one', 'two');
    expect(both.status).toBe(1);
    expect(both.stderr.trim()).toBe(
      '--base-ref is the base, so name the head checkout alone, or none'
    );
  });

  it('should say how to use it in the usage', () => {
    expect(run('--help').stdout).toMatch(/--base-ref REF[\s\S]*removed/);
  });
});

describe('layout-measure.mjs --size (SIG-976)', () => {
  const run = (...argv: string[]) =>
    spawnSync(process.execPath, [join(scripts, 'layout-measure.mjs'), ...argv], {
      encoding: 'utf8',
    });

  // each is a spelling that names no size, and was refused before any checkout was read
  it.each([
    '80',
    '80x',
    'x24',
    '-1x5',
    '8.5x4',
    '80 x 24',
    '80X24',
    '80x24x2',
    '',
    ' 80x24',
    '0x-1',
  ])('should refuse %j in one line', (size) => {
    const result = run('base', `--size=${size}`);
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe('--size takes WIDTHxHEIGHT, such as 80x24');
    expect(result.stdout).toBe('');
  });

  it('should name --size given no value', () => {
    const result = run('base', '--size');
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe('--size needs a value');
  });

  it('should refuse a malformed size beside --base-ref before it makes anything', () => {
    const result = run('--base-ref', 'no-such-ref-for-sig-976', '--size', 'big');
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe('--size takes WIDTHxHEIGHT, such as 80x24');
  });

  it('should say how to use it in the usage', () => {
    expect(run('--help').stdout).toMatch(/--size WxH[\s\S]*not have is measured/);
  });

  // SIG-987
  it('should refuse a class it does not have, beside --base-ref, before it makes anything', () => {
    const result = run('--base-ref', 'no-such-ref-for-sig-987', '--class', 'wide');
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe('--class is one of column, corpus');
  });

  it('should name --class given no value', () => {
    const result = run('base', '--class');
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe('--class needs a value');
  });
});

import { CLIError, UsageError } from '../../src/error-handler.js';
import { parse } from '../../src/parser/parse.js';
import { transformValue } from '../../src/util/transform.js';
import { describe, expect, it } from 'vitest';

/**
 * Which of the parser's errors carry a code, and which do not. See "Coded
 * diagnostics for the schema" in `src/parser/AGENTS.md`. That every code is
 * raised from a real site is `test/diagnostics.test.ts`'s, through
 * `diagnostic-sites.ts`; what is held here is the line between a developer error
 * and the rest.
 */

/** The error a parse rejects with. */
async function rejection(opts: Parameters<typeof parse>[0]): Promise<unknown> {
  try {
    await parse(opts);
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
}

describe('the parser and its codes', () => {
  it('should give an invalid declaration a code, whether or not argv reached it', async () => {
    const err = await rejection({ argv: [], schema: { options: { '-ws': 'x' } } });

    expect((err as { code?: string }).code).toBe('SIGIL_OPTION_FORMAT_INVALID');
    expect((err as Error).message).toMatch(
      /^\[SIGIL_OPTION_FORMAT_INVALID\] Invalid option format/
    );
    expect((err as Error).message).toMatch(/errors\.md#sigil_option_format_invalid$/);
  });

  it('should leave what argv got wrong a UsageError with its own lower-case code', async () => {
    const err = await rejection({
      argv: ['--nope'],
      schema: { settings: { allowUnknownOptions: false } },
    });

    expect(err).toBeInstanceOf(UsageError);
    expect((err as UsageError).code).toBe('unknown-option');
    expect((err as Error).message).not.toContain('SIGIL_');
  });

  it('should leave a value argv supplied a UsageError, though its type is the one a default is refused by', async () => {
    const err = await rejection({
      argv: ['--n', 'eight'],
      schema: { options: { '--n <n>': { type: 'int' } } },
    });

    expect(err).toBeInstanceOf(UsageError);
    expect((err as UsageError).code).toBe('invalid-value');
  });

  it('should code a default its type refuses, and keep what transformValue() said as the cause', async () => {
    const err = await rejection({
      argv: [],
      schema: { options: { '--n <n>': { default: 'eight', type: 'int' } } },
    });

    expect((err as { code?: string }).code).toBe('SIGIL_DEFAULT_INVALID');
    expect(err).not.toBeInstanceOf(UsageError);
    expect((err as Error).message).toContain('Invalid integer: eight');
    expect(((err as Error).cause as Error).message).toBe('Invalid integer: eight');
    expect(((err as Error).cause as { code?: string }).code).toBeUndefined();
  });

  it('should leave transformValue() itself without a code, since the prompts and config files share it', () => {
    let caught: unknown;
    try {
      transformValue('eight', 'int');
    } catch (error) {
      caught = error;
    }

    expect((caught as { code?: string }).code).toBeUndefined();
  });

  it('should leave what parse() asks of its own arguments without a code', async () => {
    for (const opts of [{ argv: '' }, { env: '' }, { schema: '' }, ''] as never[]) {
      const err = await rejection(opts);

      expect(err, JSON.stringify(opts)).toBeInstanceOf(TypeError);
      expect((err as { code?: string }).code).toBeUndefined();
      expect((err as Error).message).not.toContain('SIGIL_');
    }
  });

  it('should never put a code on a CLIError', async () => {
    const err = await rejection({ argv: [], schema: { options: { '-ws': 'x' } } });

    expect(err).not.toBeInstanceOf(CLIError);
  });
});

import main, { options } from '../src/index.js';
import { describe, expect, it } from 'vitest';

describe('options()', () => {
  // it is the identity function: everything it is for happens in the type system,
  // so what there is to test is that it changes nothing at runtime
  it('should hand back the object it was given', () => {
    const decl = { '-v, --verbose': 'Say more', '--port [n]': { type: 'int' } };
    expect(options(decl)).toBe(decl);
  });

  it('should declare the same options as a literal would', async () => {
    const group = options({ '-v, --verbose': 'Say more', '--port [n]': { type: 'int' } });
    let seen: unknown;
    await main({
      argv: ['--verbose', '--port', '8080'],
      schema: {
        help: false,
        name: 'mycli',
        options: group,
        run: ({ argv }) => void (seen = argv),
      },
    });

    expect(seen).toMatchObject({ port: 8080, verbose: true });
  });

  it('should declare the same group in more than one place', async () => {
    const group = options({ '--force': 'Do it anyway' });
    let seen: unknown;
    await main({
      argv: ['build', '--force'],
      schema: {
        help: false,
        name: 'mycli',
        commands: {
          build: { options: group, run: ({ argv }) => void (seen = argv) },
          clean: { options: group },
        },
      },
    });

    expect(seen).toMatchObject({ force: true });
  });
});

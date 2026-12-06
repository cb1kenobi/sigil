import { dist } from './static-graph.js';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The framework's own components keep their names in what ships (SIG-902).
 *
 * An owner path in a coded error is `in <App> > <For> > effect`, and the name in
 * it is `Function.prototype.name` -- which the minifier renames, so a published
 * build said `<B>` where the source says `For`. `tsdown.config.ts` reserves them.
 * This reads `dist/` rather than `src/`, because the bundler is exactly what
 * the property can be lost in: nothing in the source changes when it is.
 */

const src = join(import.meta.dirname, '..', 'src');

/** Every exported function whose name is capitalized, which is what a component is. */
function sourceComponents(): string[] {
  const names = new Set<string>();
  for (const file of readdirSync(src, { recursive: true, encoding: 'utf-8' })) {
    if (file.endsWith('.ts') && !file.endsWith('.d.ts')) {
      for (const match of readFileSync(join(src, file), 'utf-8').matchAll(
        /^export function ([A-Z][A-Za-z0-9_]*)/gm
      )) {
        names.add(match[1]!);
      }
    }
  }
  return [...names].sort();
}

/** One built entry, imported by file. */
async function entry(name: string): Promise<Record<string, unknown>> {
  return (await import(pathToFileURL(join(dist, name)).href)) as Record<string, unknown>;
}

describe('the built components', () => {
  it('should keep the name every framework component has in the source', async () => {
    const built = new Map<string, unknown>();
    for (const file of ['components.mjs', 'renderer.mjs', 'jsx-runtime.mjs']) {
      for (const [key, value] of Object.entries(await entry(file))) {
        built.set(key, value);
      }
    }

    const wrong = sourceComponents()
      .filter((name) => (built.get(name) as { name?: string } | undefined)?.name !== name)
      .map((name) => `${name} is ${JSON.stringify((built.get(name) as Function)?.name)}`);

    // a component the entries above do not export is a name this list has to learn
    // about, which is what failing here rather than skipping it is for
    expect(wrong).toEqual([]);
  });

  it('should say <For> in an owner path, not what the minifier called it', async () => {
    const { createEffect, createRoot, For } = (await entry('renderer.mjs')) as unknown as {
      createEffect: (fn: () => Promise<void>) => void;
      createRoot: <T>(fn: () => T) => T;
      For: (props: unknown) => unknown;
    };
    const { jsx } = (await entry('jsx-runtime.mjs')) as unknown as {
      jsx: (type: unknown, props: unknown) => unknown;
    };

    let message = '';
    try {
      // a row is built inside For's own effect, so the refusal is raised under it
      createRoot(() =>
        jsx(For, {
          children: () => {
            createEffect(async () => {});
            return null;
          },
          each: () => ['a'],
        })
      );
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('[SIGIL_ASYNC_EFFECT]');
    expect(message.split('\n')[1]).toBe('in <For> > effect');
  });
});

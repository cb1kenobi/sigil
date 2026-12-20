import type { Pty } from '../src/index.js';
import { strip } from '@ttylabs/sigil/ansi';
import { fileURLToPath } from 'node:url';

/** A fixture's path, to hand a child as the script it runs. */
export function fixture(name: string): string {
  return fileURLToPath(new URL(`fixtures/${name}`, import.meta.url));
}

/** A pty's pid, where it is known at the spawn -- anywhere but Node on Windows -- and an error where it is not. */
export function knownPid(pty: Pty): number {
  if (pty.pid === undefined) {
    throw new Error('The pty has no pid yet');
  }
  return pty.pid;
}

/** What a pty has written so far, read through one streaming decoder, and a way to wait for more. */
export interface Reader {
  /** Everything written so far, as text. */
  text(): string;
  /** Every chunk as it arrived, to ask what type each one was. */
  readonly chunks: unknown[];
  /** Resolves once the text so far contains `words`, and rejects with what it has after `ms`. */
  until(words: string, ms?: number): Promise<void>;
}

/** Reads everything a pty writes from now on. */
export function read(pty: Pty): Reader {
  const decoder = new TextDecoder();
  const chunks: unknown[] = [];
  let text = '';
  const waiting = new Set<() => void>();
  pty.onData((data) => {
    chunks.push(data);
    text += decoder.decode(data, { stream: true });
    for (const wake of waiting) {
      wake();
    }
  });
  return {
    chunks,
    text: () => text,
    until(words, ms = 10_000) {
      return new Promise((resolve, reject) => {
        const check = (): void => {
          // without the escape sequences, which ConPTY puts wherever it redraws
          if (strip(text).includes(words)) {
            clearTimeout(timer);
            waiting.delete(check);
            resolve();
          }
        };
        const timer = setTimeout(() => {
          waiting.delete(check);
          reject(new Error(`Never saw ${JSON.stringify(words)} in ${JSON.stringify(text)}`));
        }, ms);
        waiting.add(check);
        check();
      });
    },
  };
}

/**
 * The JSON lines a `report.mjs` child has written so far, in order.
 *
 * Read with the escape sequences taken out: ConPTY redraws what a child wrote rather
 * than passing it through, and puts its own cursor sequences between the lines.
 */
export function events(text: string): Record<string, unknown>[] {
  return strip(text)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('{') && line.endsWith('}'))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

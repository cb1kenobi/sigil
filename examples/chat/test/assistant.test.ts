import { MODELS, pieces, replyTo, streamReply, type Turn } from '../src/assistant.ts';
import { describe, expect, it } from 'vitest';

/**
 * The simulated assistant on its own, with no screen: which reply a message gets, how
 * the reply is cut, and that stopping it stops it. `streamReply()` is the function an
 * app would replace, so what is asserted here is the contract a real one has to keep.
 */

/** A conversation that ends with `text` from the user. */
function asking(...texts: string[]): Turn[] {
  return texts.map((text) => ({ role: 'user', text }));
}

/** Everything a stream yields. */
async function drain(stream: AsyncIterable<string>): Promise<string[]> {
  const out: string[] = [];
  for await (const piece of stream) {
    out.push(piece);
  }
  return out;
}

describe('replyTo()', () => {
  it.each([
    ['write me some code', '```ts'],
    ['how do I install it', '```sh'],
    ['show me a json config', '```json'],
    ['compare the models in a table', '| Model |'],
    ['hello', 'simulated'],
  ])('should answer %j with a reply that holds %j', (asked, expected) => {
    expect(replyTo(asking(asked), 'sigil-1')).toContain(expected);
  });

  it('should answer anything else with a different canned reply each time', () => {
    const first = replyTo(asking('what is the weather'), 'sigil-1');
    const second = replyTo(asking('what is the weather', 'and tomorrow?'), 'sigil-1');
    expect(first).not.toBe(second);
    // and loops, since there are only so many
    const third = replyTo(asking('a', 'b', 'c'), 'sigil-1');
    expect(third).toBe(first);
  });

  it('should keep the short model to the first paragraph, and never cut inside a code fence', () => {
    const short = replyTo(asking('hello'), 'sigil-mini');
    expect(short).not.toContain('\n\n');
    expect(replyTo(asking('hello'), 'sigil-1')).toContain('\n\n');
    // a reply that opens with a fence is whole: cutting it would leave a block open
    for (const asked of ['code', 'install', 'json', 'table']) {
      const reply = replyTo(asking(asked), 'sigil-mini');
      expect((reply.match(/```/g) ?? []).length % 2).toBe(0);
    }
  });
});

describe('pieces()', () => {
  it('should join back to the text it was cut from, in several sizes', () => {
    const text = 'a reply with a fence ```ts\nlet x = 1;\n``` in it';
    const cut = pieces(text);
    expect(cut.join('')).toBe(text);
    expect(new Set(cut.slice(0, -1).map((piece) => piece.length)).size).toBeGreaterThan(1);
  });

  it('should not cut a character outside the basic plane in two', () => {
    const text = '\u{1F600}'.repeat(40);
    for (const piece of pieces(text)) {
      expect(piece).toBe([...piece].join(''));
      expect(piece).not.toMatch(/[\uD800-\uDBFF]$/);
    }
    expect(pieces(text).join('')).toBe(text);
  });

  it('should be nothing for nothing', () => {
    expect(pieces('')).toEqual([]);
  });
});

describe('streamReply()', () => {
  it('should yield the whole reply as pieces that join to it', async () => {
    const turns = asking('hello');
    const got = await drain(
      streamReply(turns, { model: 'sigil-1', pace: 0, signal: new AbortController().signal })
    );
    expect(got.length).toBeGreaterThan(10);
    expect(got.join('')).toBe(replyTo(turns, 'sigil-1'));
  });

  it('should stop yielding when the signal is aborted, and end rather than throw', async () => {
    const controller = new AbortController();
    const got: string[] = [];
    for await (const piece of streamReply(asking('code'), {
      model: 'sigil-1',
      pace: 0,
      signal: controller.signal,
    })) {
      got.push(piece);
      if (got.length === 3) {
        controller.abort();
      }
    }
    expect(got).toHaveLength(3);
  });

  it('should not wait out its pace once the signal is aborted', async () => {
    const controller = new AbortController();
    const started = performance.now();
    const running = drain(
      streamReply(asking('code'), { model: 'sigil-1', pace: 60_000, signal: controller.signal })
    );
    setTimeout(() => controller.abort(), 10);
    expect(await running).toEqual([]);
    expect(performance.now() - started).toBeLessThan(5000);
  });

  it('should give every model a reply, and the models are the ones it offers', async () => {
    expect(MODELS.map((model) => model.name)).toEqual(['sigil-1', 'sigil-mini', 'sigil-pro']);
    for (const { name } of MODELS) {
      const got = await drain(
        streamReply(asking('hello'), { model: name, pace: 0, signal: new AbortController().signal })
      );
      expect(got.join('')).not.toBe('');
    }
  });
});

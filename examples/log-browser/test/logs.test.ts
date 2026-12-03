import { acceptLine, fileFeed, levelOf, type LogLine, sourceOf } from '../src/logs.ts';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

describe('levelOf()', () => {
  it('should read the first word that names a level, in any case', () => {
    expect(levelOf('2026-11-10T09:00:00Z ERROR could not')).toBe('error');
    expect(levelOf('[warn] disk at 81%')).toBe('warn');
    expect(levelOf('level=debug msg=hi')).toBe('debug');
    expect(levelOf('W1110 09:00 something')).toBe('info');
    expect(levelOf('FATAL out of memory')).toBe('error');
    expect(levelOf('Warning: deprecated')).toBe('warn');
    expect(levelOf('trace enter fn')).toBe('debug');
    expect(levelOf('ERR_SOCKET_CLOSED')).toBe('info');
    expect(levelOf('just a line')).toBe('info');
  });

  it('should take the first one, so a message quoting a level keeps its own', () => {
    expect(levelOf('INFO retrying after error')).toBe('info');
  });
});

describe('sourceOf()', () => {
  it('should read the pod a simulated line names', () => {
    expect(sourceOf('09:00:01.250 WARN  api-7d9f-x2k4q slow query')).toBe('api-7d9f-x2k4q');
    expect(sourceOf('09:00:01.250 INFO  web-1 GET /')).toBe('web-1');
  });

  it('should answer nothing for a line that is not in the cluster’s shape', () => {
    expect(sourceOf('2026-11-10T09:00:00Z INFO starting')).toBe('');
    expect(sourceOf('just a line')).toBe('');
    expect(sourceOf('')).toBe('');
  });
});

describe('acceptLine()', () => {
  it('should let everything through as nothing at all, which the pager does not have to track', () => {
    expect(acceptLine('debug', undefined)).toBeUndefined();
  });

  it('should keep a level and the ones worse than it', () => {
    const test = acceptLine('warn', undefined) as (text: string) => boolean;
    expect(test('09:00:00.000 DEBUG api-1 cache hit')).toBe(false);
    expect(test('09:00:00.000 INFO  api-1 GET /')).toBe(false);
    expect(test('09:00:00.000 WARN  api-1 slow')).toBe(true);
    expect(test('09:00:00.000 ERROR api-1 failed')).toBe(true);
  });

  it('should keep one pod, and not a line that only mentions it', () => {
    const test = acceptLine('debug', 'api-1') as (text: string) => boolean;
    expect(test('09:00:00.000 INFO  api-1 GET /')).toBe(true);
    expect(test('09:00:00.000 INFO  api-2 calling api-1')).toBe(false);
    expect(test('2026-11-10T09:00:00Z INFO api-1 starting')).toBe(false);
  });

  it('should ask both of a line', () => {
    const test = acceptLine('error', 'db-1') as (text: string) => boolean;
    expect(test('09:00:00.000 ERROR db-1 down')).toBe(true);
    expect(test('09:00:00.000 ERROR api-1 down')).toBe(false);
    expect(test('09:00:00.000 INFO  db-1 up')).toBe(false);
  });
});

describe('fileFeed()', () => {
  const temp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'log-browser-feed-'));
    dirs.push(dir);
    return join(dir, 'app.log');
  };
  const texts = (lines: readonly LogLine[]) => lines.map((l) => l.text);

  it('should read the whole file, then what was appended', () => {
    const file = temp();
    writeFileSync(file, 'one\ntwo\n');
    let id = 0;
    const feed = fileFeed(file, () => id++);
    expect(feed.name).toBe('app.log');
    const first = feed.read();
    expect(texts(first)).toStrictEqual(['one', 'two']);
    expect(first.map((l) => l.id)).toStrictEqual([0, 1]);
    expect(feed.read()).toStrictEqual([]);
    appendFileSync(file, 'three\r\n');
    expect(texts(feed.read())).toStrictEqual(['three']);
  });

  it('should hold half a line until its newline arrives', () => {
    const file = temp();
    writeFileSync(file, 'one\ntw');
    const feed = fileFeed(file, () => 0);
    expect(texts(feed.read())).toStrictEqual(['one']);
    appendFileSync(file, 'o\n');
    expect(texts(feed.read())).toStrictEqual(['two']);
  });

  it('should read a file that got shorter from the top, as a rotated log is', () => {
    const file = temp();
    writeFileSync(file, 'one\ntwo\nthree\n');
    const feed = fileFeed(file, () => 0);
    feed.read();
    writeFileSync(file, 'new\n');
    expect(texts(feed.read())).toStrictEqual(['new']);
  });

  it('should keep a character whole when a read ends inside it', () => {
    const file = temp();
    const euro = Buffer.from('€');
    writeFileSync(file, Buffer.concat([Buffer.from('cost '), euro.subarray(0, 1)]));
    const feed = fileFeed(file, () => 0);
    expect(feed.read()).toStrictEqual([]);
    appendFileSync(file, Buffer.concat([euro.subarray(1), Buffer.from('5\n')]));
    expect(texts(feed.read())).toStrictEqual(['cost €5']);
  });

  it("should read each line's level", () => {
    const file = temp();
    writeFileSync(file, 'INFO a\nWARN b\nERROR c\n');
    const feed = fileFeed(file, () => 0);
    expect(feed.read().map((l) => l.level)).toStrictEqual(['info', 'warn', 'error']);
  });
});

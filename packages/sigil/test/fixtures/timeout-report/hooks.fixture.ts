import { spawn } from 'node:child_process';
import { beforeAll, beforeEach, describe, it } from 'vitest';

describe('a suite hook', () => {
  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      spawn(process.execPath, ['-e', 'setTimeout(() => {}, 900)']).on('close', () => resolve());
    });
  });
  it('is never run', () => {});
});

describe('a test hook', () => {
  beforeEach(async () => {
    await new Promise((resolve) => setTimeout(resolve, 900));
  });
  it('is never run either', () => {});
});

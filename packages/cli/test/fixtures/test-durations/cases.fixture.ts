import { describe, expect, it } from 'vitest';

let tries = 0;

describe('a group', () => {
  it('should pass', () => {
    expect(1).toBe(1);
  });

  describe('and a nested one', () => {
    it('should take a little while', async () => {
      await new Promise((settle) => setTimeout(settle, 60));
    });
  });
});

it('should fail', () => {
  expect(1).toBe(2);
});

it.skip('should be skipped', () => {});

it.todo('should be written');

it('should pass on its second attempt', { retry: 1 }, () => {
  expect(++tries).toBe(2);
});

it('should be skipped with a reason', (ctx) => {
  ctx.skip('a reason it gave');
});

it('should keep a note it passed with', ({ task }) => {
  (task.meta as { notes?: string[] }).notes = ['a note', 'and another'];
});

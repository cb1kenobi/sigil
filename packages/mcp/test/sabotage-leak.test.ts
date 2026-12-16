import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('should leave a directory behind, on purpose', () => {
  expect(mkdtempSync(join(tmpdir(), 'sabotage-leak-'))).toBeTruthy();
});

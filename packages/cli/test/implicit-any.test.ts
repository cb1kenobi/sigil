import { root } from './guides.ts';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * That the repository type-checks the way the apps it scaffolds do (SIG-1121).
 *
 * `sigil new` writes a `strict` tsconfig, and `strict` is what turns on
 * `noImplicitAny`. The base tsconfig carried `noImplicitAny: false` over from the
 * repository this one grew out of, so a parameter with no type compiled here and
 * failed TS7006 in the app that copied the file -- which is what `menubar.ts` did.
 * Nothing but `tsc` complains about it, and `tsc` only complains when nobody has
 * written the line back, so this reads the files.
 */
describe('the repository tsconfig', () => {
  const tracked = execFileSync('git', ['ls-files', '*tsconfig*.json'], {
    cwd: root,
    encoding: 'utf-8',
  })
    .split('\n')
    .filter(Boolean);

  it('should find the tsconfig files it is asked about', () => {
    expect(tracked).toContain('tsconfig.base.json');
    expect(tracked.length).toBeGreaterThan(10);
  });

  it('should be strict, which is what implies noImplicitAny', () => {
    const base = JSON.parse(readFileSync(join(root, 'tsconfig.base.json'), 'utf-8')) as {
      compilerOptions: { strict?: boolean };
    };

    expect(base.compilerOptions.strict).toBe(true);
  });

  it('should turn noImplicitAny off in no tsconfig', () => {
    const off = tracked.filter((file) => {
      const text = readFileSync(join(root, file), 'utf-8');
      return /"noImplicitAny"\s*:\s*false/.test(text);
    });

    expect(off).toEqual([]);
  });

  it('should turn strict off in no tsconfig', () => {
    const off = tracked.filter((file) =>
      /"strict"\s*:\s*false/.test(readFileSync(join(root, file), 'utf-8'))
    );

    expect(off).toEqual([]);
  });
});

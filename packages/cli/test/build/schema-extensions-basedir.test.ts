import { parseModule } from '../../src/build/parse-module.ts';
import { extensionsIn, isFullyQualified } from '../../src/build/schema-extensions.ts';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * What a schema says its relative `extensions` paths are relative to (SIG-1012).
 *
 * A build can resolve a relative path only if the source says what it is relative to,
 * and `import.meta.dirname` is the one spelling that is a directory the build knows.
 * What is not read is as much of the claim as what is: a guessed directory is an
 * extension bundled from a place the app never meant.
 */

const file = resolve('app', 'index.ts');

/** The base directory a schema module says, as the reader reads it. */
function baseDirOf(source: string): string | undefined {
  return extensionsIn(parseModule(file, source))?.baseDir;
}

const map = "extensions: { shout: './shout' }";

describe('the base directory of a schema', () => {
  it('should be the directory of the module for `import.meta.dirname`', () => {
    expect(baseDirOf(`export default { baseDir: import.meta.dirname, ${map} };`)).toBe(
      dirname(file)
    );
  });

  it('should look through a type assertion', () => {
    expect(baseDirOf(`export default { baseDir: (import.meta.dirname as string), ${map} };`)).toBe(
      dirname(file)
    );
  });

  it('should be an absolute string as written', () => {
    const absolute = resolve('elsewhere');
    expect(baseDirOf(`export default { baseDir: ${JSON.stringify(absolute)}, ${map} };`)).toBe(
      absolute
    );
  });

  it.each([
    ['none', ''],
    ['a relative string', "baseDir: './here',"],
    ['a call', 'baseDir: here(),'],
    ['a name', 'baseDir: here,'],
    ['another meta property', 'baseDir: import.meta.url,'],
    ['a computed member', "baseDir: import.meta['dirname'],"],
    ['a spread that may replace it after', 'baseDir: import.meta.dirname, ...other,'],
  ])('should be unknown for %s', (_, written) => {
    expect(baseDirOf(`export default { ${written} ${map} };`)).toBeUndefined();
  });

  it('should be read where the spread cannot reach it', () => {
    expect(baseDirOf(`export default { ...other, baseDir: import.meta.dirname, ${map} };`)).toBe(
      dirname(file)
    );
  });
});

describe('a path that names one place', () => {
  it.each(['/opt/ext', '/', '/a/b'])('should be absolute on a POSIX platform: %s', (path) => {
    expect(isFullyQualified(path, false)).toBe(true);
  });

  it.each(['./x', '../x', 'x', ''])('should not be absolute on a POSIX platform: %j', (path) => {
    expect(isFullyQualified(path, false)).toBe(false);
  });

  it.each(['C:\\ext', 'c:/ext', 'D:\\', '\\\\host\\share\\ext', '//host/share/ext'])(
    'should be fully qualified on Windows: %s',
    (path) => {
      expect(isFullyQualified(path, true)).toBe(true);
    }
  );

  // `/opt/ext` is on the drive of whoever resolves it, and a build on C: reading an app on D:
  // would take the other directory
  it.each(['/opt/ext', '\\opt\\ext', 'C:ext', './x', 'x'])(
    'should not be on Windows, where it has no drive: %j',
    (path) => {
      expect(isFullyQualified(path, true)).toBe(false);
    }
  );
});

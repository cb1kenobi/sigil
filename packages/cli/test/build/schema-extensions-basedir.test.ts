import { parseModule } from '../../src/build/parse-module.ts';
import {
  commandExtensionsIn,
  extensionsIn,
  isFullyQualified,
} from '../../src/build/schema-extensions.ts';
import { dirname, resolve, win32 } from 'node:path';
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
function baseDirOf(source: string, windows?: boolean): string | undefined {
  return extensionsIn(parseModule(file, source), { windows })?.baseDir;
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
    ["import { join } from 'node:path';", "join(import.meta.dirname, 'lib')"],
    ["import { resolve as at } from 'path';", "at(import.meta.dirname, 'lib')"],
    ["import path from 'node:path';", "path.join(import.meta.dirname, 'lib')"],
  ])('should be what node:path computes, after %s', (imported, written) => {
    // SIG-1531: and so an extension beside one is bundled from there
    expect(baseDirOf(`${imported}\nexport default { baseDir: ${written}, ${map} };`)).toBe(
      resolve(dirname(file), 'lib')
    );
  });

  it.each([
    ['none', ''],
    ['a join that is not node:path', "baseDir: join(import.meta.dirname, 'lib'),"],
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

/**
 * What `baseDir` as a string means on Windows, asked from any machine (SIG-1043).
 *
 * A rooted path with no drive is the working directory's drive's, so a build on one drive
 * would read a different directory from an app run on another. The rule was only read by
 * eye, because the reader took the running platform; it takes it as an option now.
 */
describe('a baseDir written as a string on Windows', () => {
  it.each([
    ['a drive', win32.join(`C:${win32.sep}`, 'ext')],
    ['a drive with forward slashes', 'D:/ext'],
    ['a UNC share', win32.join(`${win32.sep}${win32.sep}host`, 'share', 'ext')],
  ])('should be read when it has %s', (_, path) => {
    expect(baseDirOf(`export default { baseDir: ${JSON.stringify(path)}, ${map} };`, true)).toBe(
      path
    );
  });

  it.each([
    ['rooted with no drive', win32.join(win32.sep, 'opt', 'ext')],
    ['rooted with no drive, forward slashes', '/opt/ext'],
    ['a drive with no root', 'C:ext'],
  ])('should be unknown when it is %s, because the drive is whoever resolves it', (_, path) => {
    expect(
      baseDirOf(`export default { baseDir: ${JSON.stringify(path)}, ${map} };`, true)
    ).toBeUndefined();
  });

  it('should be read for the same rooted path anywhere else', () => {
    expect(
      baseDirOf(`export default { baseDir: ${JSON.stringify('/opt/ext')}, ${map} };`, false)
    ).toBe('/opt/ext');
  });

  it('should be the directory of the module for `import.meta.dirname`, whatever the rule', () => {
    expect(baseDirOf(`export default { baseDir: import.meta.dirname, ${map} };`, true)).toBe(
      dirname(file)
    );
  });
});

describe('the same on a command module that was loaded', () => {
  it("should apply the rule to the command's own baseDir too", () => {
    const read = (path: string) =>
      commandExtensionsIn(
        parseModule(file, `export default { baseDir: ${JSON.stringify(path)}, ${map} };`),
        { loaded: true, windows: true }
      )[0]?.baseDir;

    const withDrive = win32.join(`D:${win32.sep}`, 'ext');
    expect(read(withDrive)).toBe(withDrive);
    expect(read('/opt/ext')).toBeUndefined();
  });
});

import { extractTo, wrapper } from '../../../src/extensions/install/extract.js';
import { hideScratch, withoutScratch } from '../../../src/extensions/install/store.js';
import { readTar, safePath, TAR_LIMITS } from '../../../src/extensions/install/tar.js';
import { tar, tgz } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

/**
 * The tar reader, which is the one place an archive nobody vouched for is
 * parsed. Every refusal happens before a byte is written, so a refusal test is
 * a test that the reader said no, and the extraction tests are separate.
 */
describe('readTar()', () => {
  it('should read files and directories, gzipped or not', () => {
    const members = [
      { path: 'a/' },
      { data: 'one', path: 'a/one.txt' },
      { data: '#!/bin/sh\n', mode: 0o755, path: 'a/run.sh' },
    ];

    for (const bytes of [tar(members), tgz(members)]) {
      expect(readTar(bytes).map(({ path, type }) => [path, type])).toEqual([
        ['a', 'directory'],
        ['a/one.txt', 'file'],
        ['a/run.sh', 'file'],
      ]);
    }

    expect(readTar(tar(members))[1]!.data.toString()).toBe('one');
  });

  it('should drop a leading ./ and the archive root', () => {
    expect(
      readTar(tar([{ path: './' }, { data: 'x', path: './a.txt' }])).map((e) => e.path)
    ).toEqual(['a.txt']);
  });

  it('should read a name that does not fit the header, from a pax record and from GNU', () => {
    const path = `deep/${'d'.repeat(60)}/${'e'.repeat(60)}/file.txt`;

    for (const long of ['pax', 'gnu'] as const) {
      expect(
        readTar(tar([{ data: 'x', long, path }])).map((e) => e.path),
        long
      ).toEqual([path]);
    }
  });

  it('should read a ustar prefix', () => {
    const members = tar([{ data: 'x', path: 'f.txt' }]);

    // the header's prefix field is 345..500; checksum is recomputed
    members.write('some/prefix', 345, 'utf8');
    const sum = [...members.subarray(0, 512)].reduce(
      (total, byte, at) => total + (at >= 148 && at < 156 ? 0x20 : byte),
      0
    );
    members.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'latin1');

    expect(readTar(members).map((e) => e.path)).toEqual(['some/prefix/f.txt']);
  });

  describe('what it refuses', () => {
    it('should refuse a symbolic link', () => {
      expect(() =>
        readTar(tgz([{ data: '/etc/passwd', path: 'package/link', type: '2' }]))
      ).toThrow(/"package\/link" is a symbolic link/);
    });

    it('should refuse a hard link', () => {
      expect(() =>
        readTar(tgz([{ data: 'package/real', path: 'package/hard', type: '1' }]))
      ).toThrow(/"package\/hard" is a hard link/);
    });

    it.each(['3', '6'] as const)('should refuse a device or a pipe (type %s)', (type) => {
      expect(() => readTar(tar([{ path: 'package/dev', type }]))).toThrow(/is a device or a pipe/);
    });

    it('should refuse an entry type it does not know', () => {
      expect(() => readTar(tar([{ path: 'package/sparse', type: 'S' }]))).toThrow(
        /an entry of a kind this reader does not know/
      );
    });

    it('should refuse a path with ..', () => {
      for (const path of ['../evil', 'package/../../evil', 'package/a/../../../evil']) {
        expect(() => readTar(tar([{ data: 'x', path }])), path).toThrow(/climbs out/);
      }
    });

    it('should refuse an absolute path', () => {
      expect(() => readTar(tar([{ data: 'x', path: '/etc/evil' }]))).toThrow(/is absolute/);
    });

    it('should refuse a backslash, a drive and a stream', () => {
      expect(() => readTar(tar([{ data: 'x', path: 'package\\..\\evil' }]))).toThrow(/backslash/);
      expect(() => readTar(tar([{ data: 'x', path: 'C:/evil' }]))).toThrow(/":"/);
      expect(() => readTar(tar([{ data: 'x', path: 'package/file:stream' }]))).toThrow(/":"/);
    });

    it('should refuse a name Windows will not write as spelled', () => {
      for (const path of [
        'package/con',
        'package/NUL.txt',
        'package/aux.js',
        'package/COM0',
        'package/lpt0.txt',
        'package/CONIN$',
        'package/com\u00b9',
        'package/a.',
        'package/a ',
      ]) {
        expect(() => readTar(tar([{ data: 'x', path }])), path).toThrow(/Windows/);
      }
    });

    it('should refuse a path with a control character', () => {
      expect(() => readTar(tar([{ data: 'x', path: 'package/a\u001bb' }]))).toThrow(
        /control character/
      );
    });

    it('should refuse an unsafe path that arrives in a pax record', () => {
      expect(() => readTar(tar([{ data: 'x', long: 'pax', path: '../../evil' }]))).toThrow(
        /climbs out/
      );
    });

    it('should say nothing was extracted, and name the path escaped', () => {
      expect(() => readTar(tar([{ data: 'x', path: 'package/../../x\u001b[31m' }]))).toThrow(
        /Nothing was extracted/
      );

      try {
        readTar(tar([{ data: 'x', path: '../x\u001b[31m' }]));
        expect.unreachable();
      } catch (error) {
        expect((error as Error).message).not.toContain('\u001b');
        expect((error as Error).message).toMatch(/climbs out/);
      }
    });

    it('should leave out the AppleDouble files bsdtar writes, so the wrapper is still found', () => {
      const entries = readTar(
        tar([
          { data: 'meta', path: '._package' },
          { data: '{}', path: 'package/package.json' },
          { data: 'meta', path: 'package/._package.json' },
          { data: 'meta', path: './._.' },
        ])
      );

      expect(entries.map((entry) => entry.path)).toEqual(['package/package.json']);
    });

    it('should refuse an archive that is empty, or that stops before it says it is finished', () => {
      expect(() => readTar(Buffer.alloc(0))).toThrow(/not a tar archive/);
      expect(() => readTar(Buffer.alloc(1024))).toThrow(/not a tar archive/);

      const whole = tar([
        { data: 'a', path: 'one' },
        { data: 'b', path: 'two' },
      ]);
      // an entry is a header and a block, so cutting after the second leaves no zero block
      const atBoundary = whole.subarray(0, 4 * 512);
      const midHeader = whole.subarray(0, 4 * 512 + 100);

      expect(() => readTar(atBoundary)).toThrow(/cut off/);
      expect(() => readTar(midHeader)).toThrow(/cut off/);
    });

    it('should refuse something that is not a tar archive', () => {
      expect(() => readTar(Buffer.from('this is not an archive. '.repeat(100)))).toThrow(
        /not a tar archive/
      );
      expect(() => readTar(gzipSync(Buffer.from('nor is this. '.repeat(100))))).toThrow(
        /not a tar archive/
      );
    });

    it('should refuse an archive that is cut off', () => {
      const whole = tar([{ data: 'x'.repeat(2000), path: 'f.txt' }]);

      expect(() => readTar(whole.subarray(0, 1024))).toThrow(/cut off/);
    });

    it('should refuse a corrupt gzip stream', () => {
      const bytes = tgz([{ data: 'x'.repeat(5000), path: 'f.txt' }]);

      expect(() => readTar(bytes.subarray(0, bytes.length - 20))).toThrow(/not readable/);
    });

    it('should refuse an archive that inflates past the limit, without inflating it', () => {
      // a gzip bomb in miniature: a megabyte of zeros is a few hundred bytes
      const bomb = tgz([{ data: Buffer.alloc(1024 * 1024), path: 'zeros' }]);

      expect(bomb.length).toBeLessThan(10_000);
      expect(() => readTar(bomb, { ...TAR_LIMITS, inflated: 64 * 1024 })).toThrow(
        /inflates to more than/
      );
    });

    it('should refuse an archive with more entries than the limit', () => {
      const many = tar(Array.from({ length: 5 }, (_, at) => ({ data: 'x', path: `f${at}` })));

      expect(() => readTar(many, { ...TAR_LIMITS, entries: 3 })).toThrow(/more than 3 entries/);
    });
  });
});

describe('safePath()', () => {
  it('should normalize what is safe', () => {
    expect(safePath('./a//b/./c', 'x')).toBe('a/b/c');
    expect(safePath('./', 'x')).toBe('');
  });
});

describe('extractTo()', () => {
  it('should strip the one directory an npm tarball wraps everything in', () => {
    const entries = readTar(
      tar([
        { path: 'package/' },
        { data: '{}', path: 'package/package.json' },
        { data: 'x', path: 'package/dist/a.js' },
      ])
    );

    expect(wrapper(entries)).toBe('package');

    const into = tempDir('sigil-extract-');

    extractTo(entries, into);
    expect(readFileSync(join(into, 'package.json'), 'utf-8')).toBe('{}');
    expect(readFileSync(join(into, 'dist', 'a.js'), 'utf-8')).toBe('x');
  });

  it('should strip whatever the one directory is called, which is how a GitHub tarball names it', () => {
    const entries = readTar(tar([{ data: '{}', path: 'repo-abc123/package.json' }]));

    expect(wrapper(entries)).toBe('repo-abc123');
  });

  it('should keep the directory when something sits beside it, or the package.json is at the root', () => {
    expect(
      wrapper(
        readTar(
          tar([
            { data: '{}', path: 'package.json' },
            { data: 'x', path: 'dist/a.js' },
          ])
        )
      )
    ).toBeUndefined();
    expect(
      wrapper(
        readTar(
          tar([
            { data: 'x', path: 'a/x' },
            { data: 'y', path: 'b/y' },
          ])
        )
      )
    ).toBeUndefined();
    // a single top-level directory in a package that has a package.json at its
    // root is that package's own directory
    expect(
      wrapper(
        readTar(
          tar([
            { data: '{}', path: 'package.json' },
            { data: 'x', path: 'package/a' },
          ])
        )
      )
    ).toBeUndefined();
  });

  it('should make a file executable if the archive did, and never more than that', () => {
    const into = tempDir('sigil-extract-mode-');

    extractTo(
      readTar(
        tar([
          { data: 'a', mode: 0o4755, path: 'bin/tool' },
          { data: 'b', mode: 0o666, path: 'plain.txt' },
        ])
      ),
      into
    );

    if (process.platform !== 'win32') {
      expect(statSync(join(into, 'bin', 'tool')).mode & 0o7777 & ~0o022).toBe(0o755);
      expect(statSync(join(into, 'plain.txt')).mode & 0o7000).toBe(0);
      expect(statSync(join(into, 'plain.txt')).mode & 0o111).toBe(0);
    }

    expect(existsSync(join(into, 'bin', 'tool'))).toBe(true);
  });

  it('should write a file whose name starts with two dots, which is inside the directory', () => {
    const into = tempDir('sigil-extract-dots-');

    extractTo(readTar(tar([{ data: 'x', path: '..foo' }])), into);
    expect(readFileSync(join(into, '..foo'), 'utf-8')).toBe('x');
  });

  it('should say what could not be written, naming the entry', () => {
    const into = tempDir('sigil-extract-clash-');

    expect(() =>
      extractTo(
        readTar(
          tar([
            { data: 'file', path: 'a' },
            { data: 'x', path: 'a/b' },
          ])
        ),
        into
      )
    ).toThrow(/Could not extract "a\/b"/);
  });

  it('should hide a scratch directory in a Node system error as well as a CLIError', () => {
    const error = Object.assign(
      new Error("ENOENT: no such file, stat '/box/.partial-1/archive.tar'"),
      {
        code: 'ENOENT',
      }
    );

    expect((hideScratch(error, '/box/.partial-1', 'the repository') as Error).message).toBe(
      "ENOENT: no such file, stat 'the repository/archive.tar'"
    );
  });

  it('should hide a scratch directory in the spelling git for Windows prints, with forward slashes', () => {
    expect(
      withoutScratch("fatal: '/box/.partial-1/repo' is not", '/box/.partial-1', 'the repository')
    ).toBe("fatal: 'the repository/repo' is not");
    expect(
      withoutScratch('failed in C:/box/.partial-1/repo', 'C:\\box\\.partial-1', 'the repository')
    ).toBe('failed in the repository/repo');
  });

  it('should not name the directory it was extracting into, which is a scratch one', () => {
    const into = tempDir('sigil-extract-hidden-');
    let said = '';

    try {
      extractTo(
        readTar(
          tar([
            { data: 'file', path: 'a' },
            { data: 'x', path: 'a/b' },
          ])
        ),
        into
      );
    } catch (error) {
      said = (error as Error).message;
    }

    expect(said).toMatch(/^Could not extract "a\/b": .*the package/);
    expect(said).not.toContain(into);
  });
});

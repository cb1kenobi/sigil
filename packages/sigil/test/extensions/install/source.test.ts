import { parseSource } from '../../../src/extensions/install/source.js';
import { expand } from '../../../src/paths.js';
import { describe, expect, it } from 'vitest';

/**
 * What `extensions install` makes of the text after it.
 *
 * The order is the whole rule: a path is asked for **before** any URL is
 * parsed, because `new URL('C:\\x')` is a good URL whose scheme is `c:`. The
 * Windows spellings run on every platform here, since which spelling it is has
 * nothing to do with the machine the test runs on.
 */
describe('parseSource()', () => {
  describe('a path', () => {
    it.each([
      ['./local', './local'],
      ['../up/one', '../up/one'],
      ['/abs/dir', '/abs/dir'],
      ['.', '.'],
      ['./dist/thing.tgz', './dist/thing.tgz'],
      ['thing.tgz', 'thing.tgz'],
      ['THING.TGZ', 'THING.TGZ'],
    ])('should read %s as a path', (text, path) => {
      expect(parseSource(text)).toEqual({ kind: 'path', path });
    });

    it('should read a drive letter as a path and not as a URL scheme', () => {
      // the check that has to come first
      expect(new URL('C:\\x').protocol).toBe('c:');

      for (const text of ['C:\\work\\ext', 'c:/work/ext', 'D:', 'C:ext.tgz']) {
        expect(parseSource(text), text).toEqual({ kind: 'path', path: text });
      }
    });

    it('should read a UNC path as a path', () => {
      expect(parseSource('\\\\server\\share\\ext.tgz')).toEqual({
        kind: 'path',
        path: '\\\\server\\share\\ext.tgz',
      });
    });

    it('should expand a ~ to the home directory', () => {
      expect(parseSource('~/ext')).toEqual({ kind: 'path', path: expand('~/ext') });
    });

    it('should read a file: URL through fileURLToPath() on the platform it is read for', () => {
      expect(parseSource('file:///opt/ext', { windows: false })).toEqual({
        kind: 'path',
        path: '/opt/ext',
      });

      // the Windows reading of the same kind of URL, with a drive and with a
      // host, which is a UNC path there
      expect(parseSource('file:///C:/work/ext', { windows: true })).toEqual({
        kind: 'path',
        path: 'C:\\work\\ext',
      });
      expect(parseSource('file://server/share/ext.tgz', { windows: true })).toEqual({
        kind: 'path',
        path: '\\\\server\\share\\ext.tgz',
      });
    });

    it('should refuse a file: URL that is relative, rather than read it as /x', () => {
      expect(() => parseSource('file:./x')).toThrow(/a file: URL is absolute/);
      expect(() => parseSource('file:x.tgz')).toThrow(/a file: URL is absolute/);
    });

    it('should decode a file: URL rather than slicing the scheme off it', () => {
      expect(parseSource('file:///opt/my%20ext', { windows: false })).toEqual({
        kind: 'path',
        path: '/opt/my ext',
      });
    });

    it('should refuse a file: URL with a host where the platform has none to use', () => {
      expect(() => parseSource('file://server/share/ext', { windows: false })).toThrow(
        /Cannot read file:\/\/server\/share\/ext as a file path/
      );
    });

    it('should take FILE: in any case', () => {
      expect(parseSource('FILE:///opt/ext', { windows: false })).toEqual({
        kind: 'path',
        path: '/opt/ext',
      });
    });
  });

  describe('a URL', () => {
    it('should read an https URL', () => {
      expect(parseSource('https://example.com/a/ext-1.0.0.tgz')).toEqual({
        kind: 'url',
        url: 'https://example.com/a/ext-1.0.0.tgz',
      });
    });

    it('should keep a query string, which is how a signed address carries its token', () => {
      expect(parseSource('https://example.com/a/ext.tgz?sig=abc&exp=1')).toEqual({
        kind: 'url',
        url: 'https://example.com/a/ext.tgz?sig=abc&exp=1',
      });
    });

    it.each([
      'https://user:hunter2@example.com/ext.tgz',
      'https://hunter2@example.com/ext.tgz',
      'https://:hunter2@example.com/ext.tgz',
      'https://@example.com/ext.tgz?sig=hunter2',
      'https://example.com@example.org/ext.tgz?x=hunter2',
      'https:////user:hunter2@example.com/ext.tgz',
      'HTTPS://user:hunter2@example.com/ext.tgz',
    ])('should refuse a URL with credentials in it, and never print them: %s', (text) => {
      let message = '';

      try {
        parseSource(text);
      } catch (error) {
        message = (error as Error).message;
      }

      expect(message).toMatch(/credentials/);
      expect(message).not.toContain('hunter2');
    });

    it('should not take an @ in the path or the query for credentials', () => {
      for (const text of [
        'https://example.com/@scope/ext.tgz',
        'https://example.com/ext.tgz?email=a@b.example',
        'https://example.com/ext.tgz#a@b',
      ]) {
        expect(parseSource(text), text).toEqual({ kind: 'url', url: text });
      }
    });

    it.each([
      'https://\t/user:hunter2@example.com/ext.tgz',
      'https://\n\\user:hunter2@example.com/ext.tgz',
      'https:///\t/hunter2@example.com/ext.tgz',
    ])(
      'should read the authority as the URL parser does, tabs and newlines removed: %j',
      (text) => {
        // what the parser makes of it, so the case is not a guess
        expect(new URL(text).password + new URL(text).username).toContain('hunter2');
        expect(() => parseSource(text)).toThrow(/credentials/);
        expect(() => parseSource(text)).not.toThrow(/hunter2/);
      }
    );

    it.each([
      ' https://user:hunter2@example.com/ext.tgz?sig=hunter2',
      'https://user:hunter2@example.com/ext.tgz?sig=hunter2 ',
      'https://user:hunter2@example.com/ext.tgz?sig=hunter2\n',
      'h\tttps://user:hunter2@example.com/ext.tgz?sig=hunter2',
      'ext.tgz?sig=hunter2 ',
      'file://user:hunter2@example.com/ext.tgz?sig=hunter2',
    ])('should not echo a secret in any refusal of what was typed: %j', (text) => {
      let message = '';

      try {
        parseSource(text);
      } catch (error) {
        message = (error as Error).message;
      }

      expect(message).not.toBe('');
      expect(message).not.toContain('hunter2');
    });

    it.each([
      '\u0000https://user:hunter2@example.com/ext.tgz?sig=hunter2',
      '\u0001https://user:hunter2@example.com/pkg',
      '\u001fhttps://user:hunter2@example.com/pkg?sig=hunter2',
      '\u0000https://user:hunter2@example.com/ext.tgz',
      '\u0001https://user:hunter2@example.com/ext.tgz',
    ])(
      'should not echo a secret after a leading control character the URL parser strips: %j',
      (text) => {
        expect(new URL(text).password).toBe('hunter2');

        let message = '';

        try {
          parseSource(text);
        } catch (error) {
          message = (error as Error).message;
        }

        expect(message).not.toBe('');
        expect(message).not.toContain('hunter2');
      }
    );

    it.each([
      "'https://user:hunter2@example.com/pkg'",
      '"https://user:hunter2@example.com/pkg"',
      '<https://user:hunter2@example.com/pkg>',
      '\u200bhttps://user:hunter2@example.com/pkg',
      'install https://user:hunter2@example.com/pkg',
    ])('should not echo userinfo when the URL is not the whole of what was typed: %j', (text) => {
      let message = '';

      try {
        parseSource(text);
      } catch (error) {
        message = (error as Error).message;
      }

      expect(message).not.toBe('');
      expect(message).not.toContain('hunter2');
    });

    it.each([
      'https:// /user:hunter2@example.com/ext.tgz',
      'https://\u0000/user:hunter2@example.com/ext.tgz',
      'https://example.com/a b?sig=hunter2',
    ])(
      'should refuse an https URL with a space or control character, echoing nothing: %j',
      (text) => {
        let message = '';

        try {
          parseSource(text);
        } catch (error) {
          message = (error as Error).message;
        }

        expect(message).toMatch(/space or a control character/);
        expect(message).not.toContain('hunter2');
      }
    );

    it('should not echo a query or credentials in the refusal of another scheme', () => {
      const http = () => parseSource('http://user:hunter2@example.com/ext.tgz?sig=hunter2');
      const git = () => parseSource('git+https://user:hunter2@example.com/ext.git?sig=hunter2');

      for (const read of [http, git]) {
        expect(read).toThrow(/example\.com/);
        expect(read).not.toThrow(/hunter2/);
      }
    });

    it('should refuse plain http, saying why', () => {
      expect(() => parseSource('http://example.com/ext.tgz')).toThrow(/only https URLs/);
    });

    it.each([
      'git+https://github.com/acme/ext.git',
      'git+ssh://git@github.com/acme/ext.git',
      'git://github.com/acme/ext.git',
      'github:acme/ext',
      'ssh://host/ext',
    ])('should refuse the git source %s, saying it is not supported yet', (text) => {
      expect(() => parseSource(text)).toThrow(/git sources are not supported yet/);
    });
  });

  describe('an npm name', () => {
    it.each([
      ['deploy', 'deploy', ''],
      ['deploy@1.4.0', 'deploy', '1.4.0'],
      ['deploy@^1', 'deploy', '^1'],
      ['deploy@next', 'deploy', 'next'],
      ['deploy@>=1 <2', 'deploy', '>=1 <2'],
      ['@acme/deploy', '@acme/deploy', ''],
      ['@acme/deploy@1.4.0', '@acme/deploy', '1.4.0'],
      ['@acme/deploy@^1.2', '@acme/deploy', '^1.2'],
      ['JSONStream', 'JSONStream', ''],
    ])('should read %s', (text, name, spec) => {
      expect(parseSource(text)).toEqual({ kind: 'npm', name, spec, text });
    });

    it('should never read a bare name as a relative directory', () => {
      // `./foo` is how a directory is named: npm's own rule
      expect(parseSource('foo')).toMatchObject({ kind: 'npm' });
      expect(parseSource('./foo')).toMatchObject({ kind: 'path' });
    });

    it.each(['', ' deploy', 'a/b', '@acme', 'a b', 'foo/bar'])(
      'should refuse %j, which is no name, URL or path',
      (text) => {
        expect(() => parseSource(text)).toThrow(
          /is not (?:an npm package name|something to install)/
        );
      }
    );
  });
});

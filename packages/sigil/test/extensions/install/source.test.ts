import { parseSource } from '../../../src/extensions/install/source.js';
import { expand } from '../../../src/paths.js';
import { CLIError } from '../../../src/util/cli-error.js';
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
      'ext@https://user:hunter2@example.com/ext.tgz?sig=hunter2',
      '@scope/ext@git+https://user:hunter2@example.com/ext.git',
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

    it.each([
      'https:user:hunter2@example.com/ext.tgz',
      'https:/user:hunter2@example.com/ext.tgz',
      'https:\\user:hunter2@example.com/ext.tgz',
      'http:user:hunter2@example.com/ext.tgz',
      'wss:user:hunter2@example.com/ext.tgz',
    ])('should not echo the credentials in a slashless address, %s', (text) => {
      expect(new URL(text).password).toBe('hunter2');
      expect(() => parseSource(text)).toThrow(/example\.com/);
      expect(() => parseSource(text)).not.toThrow(/hunter2/);
    });

    it('should refuse plain http, saying why', () => {
      expect(() => parseSource('http://example.com/ext.tgz')).toThrow(/only https URLs/);
    });

    it('should refuse a scheme it does not read, naming the ones it does', () => {
      expect(() => parseSource('ssh://host/ext')).toThrow(/not a kind of source this reads/);
      expect(() => parseSource('ssh://host/ext')).toThrow(/github:user\/repo/);
    });
  });

  describe('a git source', () => {
    it.each([
      ['github:acme/ext', { owner: 'acme', repo: 'ext' }],
      ['GitHub:acme/ext', { owner: 'acme', repo: 'ext' }],
      ['github:acme/ext.git', { owner: 'acme', repo: 'ext' }],
      ['github:acme/ext#main', { owner: 'acme', ref: 'main', repo: 'ext' }],
      ['github:acme/ext.js#v1.2.0', { owner: 'acme', ref: 'v1.2.0', repo: 'ext.js' }],
      ['github:acme/.github#feature/x', { owner: 'acme', ref: 'feature/x', repo: '.github' }],
    ])('should read %s as a GitHub repository, fetched without git', (text, expected) => {
      expect(parseSource(text)).toEqual({
        ...expected,
        bare: false,
        kind: 'github',
        shown: `github:${expected.owner}/${expected.repo}`,
      });
    });

    it('should read a bare owner/repo as GitHub, as npm does, and remember it was bare', () => {
      expect(parseSource('acme/ext')).toEqual({
        bare: true,
        kind: 'github',
        owner: 'acme',
        repo: 'ext',
        shown: 'github:acme/ext',
      });
      expect(parseSource('acme/ext#v2')).toMatchObject({ bare: true, ref: 'v2' });
    });

    it('should leave a relative .tgz, a scoped package and a ./ path as what they were', () => {
      expect(parseSource('dist/ext.tgz')).toEqual({ kind: 'path', path: 'dist/ext.tgz' });
      expect(parseSource('@acme/ext')).toMatchObject({ kind: 'npm', name: '@acme/ext' });
      expect(parseSource('./acme/ext')).toEqual({ kind: 'path', path: './acme/ext' });
    });

    it.each([
      ['git+https://host.example/acme/ext.git', 'https://host.example/acme/ext.git'],
      ['git+ssh://git@host.example/acme/ext.git', 'ssh://git@host.example/acme/ext.git'],
      ['git+ssh://host.example:2222/acme/ext.git', 'ssh://host.example:2222/acme/ext.git'],
      ['git+file:///srv/git/ext.git', 'file:///srv/git/ext.git'],
      ['git+file:///C:/srv/ext.git', 'file:///C:/srv/ext.git'],
    ])('should read %s as a repository git is given %s', (text, url) => {
      expect(parseSource(text)).toEqual({ kind: 'git', shown: text, url });
    });

    it.each([
      ['git@github.com:acme/ext.git'],
      ['git@host:ext.git'],
      ['deploy@host.example:acme/ext.git'],
      ['git@host.example:/srv/git/ext.git'],
    ])('should read the scp form %s, which git is given as it is', (text) => {
      expect(parseSource(text)).toEqual({ kind: 'git', shown: text, url: text });
    });

    it('should not read name@github:user/repo as a host, since the host has no dot and the user is not git', () => {
      expect(() => parseSource('deploy@github:acme/ext')).toThrow(
        /is not a version, a tag or a range/
      );
      // and the message says what to write instead
      expect(() => parseSource('deploy@github:acme/ext')).toThrow(/github:user\/repo/);
    });

    it('should take a ref after the # and keep it out of the address', () => {
      expect(parseSource('git+https://host.example/a/b.git#release/1.x')).toEqual({
        kind: 'git',
        ref: 'release/1.x',
        shown: 'git+https://host.example/a/b.git',
        url: 'https://host.example/a/b.git',
      });
      expect(parseSource('git@host.example:a/b.git#abc1234')).toMatchObject({ ref: 'abc1234' });
    });

    it.each([
      '#',
      '#-x',
      '#-upload-pack=x',
      '#--output=x',
      '#a..b',
      '#a b',
      '#a:b',
      '#semver:^1',
      '#HEAD^',
      '#main~1',
      '#@{1}',
      '#/x',
      '#x/',
      '#.x',
      '#x.lock',
      '#x.',
    ])('should refuse the ref %j, which git could read as an option or an expression', (ref) => {
      for (const base of ['github:acme/ext', 'acme/ext', 'git+https://h.example/a/b.git']) {
        expect(() => parseSource(`${base}${ref}`)).toThrow(/is not a ref this can fetch/);
      }
    });

    it('should say a semver range is not resolved, since a git source has no registry to ask', () => {
      expect(() => parseSource('acme/ext#semver:^1')).toThrow(/semver range is not resolved/);
    });

    it.each(['github:acme', 'github:acme/ext/sub', 'github:', 'github:acme/..', 'github:acme/.'])(
      'should refuse %s, which is not a repository',
      (text) => {
        expect(() => parseSource(text)).toThrow(CLIError);
      }
    );

    it.each([
      'git+https://user:hunter2@host.example/a/b.git',
      'git+https://hunter2@host.example/a/b.git',
      'git+ssh://user:hunter2@host.example/a/b.git',
    ])('should refuse credentials in %s and never echo them', (text) => {
      let message = '';

      try {
        parseSource(text);
      } catch (error) {
        message = (error as Error).message;
      }

      expect(message).toMatch(/credentials|password/);
      expect(message).toContain('host.example');
      expect(message).not.toContain('hunter2');
    });

    it('should accept an ssh user with no password, which is a name and not a secret', () => {
      expect(parseSource('git+ssh://git@host.example/a/b.git')).toMatchObject({
        shown: 'git+ssh://git@host.example/a/b.git',
      });
    });

    it('should use a query and never show it, as it does for an https URL', () => {
      expect(parseSource('git+https://host.example/a/b.git?token=hunter2#v1')).toEqual({
        kind: 'git',
        ref: 'v1',
        shown: 'git+https://host.example/a/b.git?…',
        url: 'https://host.example/a/b.git?token=hunter2',
      });
    });

    it.each([
      'git+ssh://-oProxyCommand=x@host.example/a',
      'git+ssh://git@-oProxyCommand=x/a',
      'git+ssh://%2doProxyCommand=x@host.example/a',
      'git+ssh://@/a',
    ])('should refuse %s, whose host or user ssh would read as an option', (text) => {
      expect(() => parseSource(text)).toThrow(/not a host and a user ssh can be given/);
    });

    it.each([
      'git+https://x\\:hunter2@host.example/a/b.git',
      'git://host.example\\@x/a/b.git',
      'git+ssh://git@host.example\\/a/b.git',
      'git@host.example:a\\b.git',
    ])(
      'should refuse a backslash in %j, where the parser git and curl use finds no credentials',
      (text) => {
        let message = '';

        try {
          parseSource(text);
        } catch (error) {
          message = (error as Error).message;
        }

        expect(message).toMatch(/backslash/);
        expect(message).not.toContain('hunter2');
      }
    );

    it.each(['#-x', '#a..b', '#semver:^1'])(
      'should refuse a backslash before it names the address for a bad ref (%s)',
      (ref) => {
        for (const text of [
          `git+https://x\\:hunter2@host.example/a/b.git${ref}`,
          `git+ssh://user\\:hunter2@host.example/a.git${ref}`,
        ]) {
          let message = '';

          try {
            parseSource(text);
          } catch (error) {
            message = (error as Error).message;
          }

          expect(message).toMatch(/backslash/);
          expect(message).not.toContain('hunter2');
        }
      }
    );

    it('should read an scp address to an IPv4 host, which has a dot and no letter', () => {
      expect(parseSource('alice@10.1.2.3:srv/ext.git')).toMatchObject({
        kind: 'git',
        url: 'alice@10.1.2.3:srv/ext.git',
      });
      expect(() => parseSource('alice@1.2:x')).toThrow(/is not a version, a tag or a range/);
    });

    it("should refuse npm's git+ssh://git@host:owner/repo.git, which ssh reads as a host called host:owner", () => {
      expect(() => parseSource('git+ssh://git@github.com:npm/cli.git#v1')).toThrow(
        /is a port and takes digits.*git@host:owner\/repo\.git/
      );
      // a real port, and a bracketed address, are what they were
      expect(parseSource('git+ssh://git@host.example:2222/a/b.git')).toMatchObject({ kind: 'git' });
      expect(parseSource('git+ssh://git@[::1]:2222/a/b.git')).toMatchObject({ kind: 'git' });
    });

    it('should write the scheme git is given in lower case, which is all its transport list knows', () => {
      expect(parseSource('GIT+HTTPS://host.example/a/b.git')).toMatchObject({
        url: 'https://host.example/a/b.git',
      });
      expect(parseSource('GIT+SSH://host.example/a/b.git')).toMatchObject({
        url: 'ssh://host.example/a/b.git',
      });
    });

    it('should refuse an ssh host that is an option in brackets, and an scp path that is one', () => {
      expect(() => parseSource('git+ssh://[-oProxyCommand=x]/y')).toThrow(/not a host and a user/);
      expect(() => parseSource('git@host.example:--upload-pack=x')).toThrow(CLIError);
      expect(() => parseSource('git@host.example:-x')).toThrow(CLIError);
    });

    it('should not show a query in an scp address, and use it', () => {
      expect(parseSource('git@host.example:a/b.git?token=hunter2#main')).toEqual({
        kind: 'git',
        ref: 'main',
        shown: 'git@host.example:a/b.git?…',
        url: 'git@host.example:a/b.git?token=hunter2',
      });
    });

    it('should not read a leading + as a ref, which git would take for a forced refspec', () => {
      expect(() => parseSource('acme/ext#+refs/heads/main')).toThrow(/is not a ref this can fetch/);
    });

    it('should refuse a scp address whose user is an option to ssh', () => {
      // not read as scp at all, so it is no git source and no package name either
      expect(() => parseSource('-oProxyCommand=x@host.example:a/b')).toThrow(CLIError);
    });

    it.each([
      'git://host.example/a/b.git',
      'GIT://host.example/a/b.git#main',
      'git+git://host.example/a/b.git',
      `git://host.example/a/b.git#${'a'.repeat(40)}`,
      'git://hunter2@host.example/a/b.git?token=hunter2',
    ])('should refuse %s, which nothing authenticates (SIG-1409)', (text) => {
      expect(() => parseSource(text)).toThrow(
        /^Refusing .*only https.*git\+https:\/\/, or git\+ssh/
      );
      expect(() => parseSource(text, { context: 'declaration' })).toThrow(/^only https/);
      expect(() => parseSource(text)).not.toThrow(/hunter2/);
    });

    it('should refuse plain http, ftp and a file address with a host, saying what is read', () => {
      expect(() => parseSource('git+http://host.example/a/b.git')).toThrow(/only https/);
      expect(() => parseSource('git+ftp://host.example/a/b.git')).toThrow(
        /git\+https:\/\/, git\+ssh/
      );
      expect(() => parseSource('git+file://host.example/a/b.git')).toThrow(/git\+file:\/\/\/path/);
    });

    it('should refuse a space or a control character in an address, echoing none of it', () => {
      for (const text of [
        'git+https://host.example/a b.git',
        'git+https://host.example/a\x07b.git',
        'git@host.example:a b.git',
      ]) {
        expect(() => parseSource(text)).toThrow(/space or a control character/);
      }
    });

    it('should not take a reference to be the address in a refusal, nor print a token the ref was behind', () => {
      let message = '';

      try {
        parseSource('git+https://host.example/a.git?token=hunter2#-x');
      } catch (error) {
        message = (error as Error).message;
      }

      expect(message).toContain('git+https://host.example/a.git?…');
      expect(message).not.toContain('hunter2');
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

    it('should read npm:deploy@1 as deploy@1, and record it without the prefix', () => {
      expect(parseSource('npm:deploy@1')).toEqual({
        kind: 'npm',
        name: 'deploy',
        spec: '1',
        text: 'deploy@1',
      });
      expect(parseSource('NPM:@acme/deploy')).toEqual({
        kind: 'npm',
        name: '@acme/deploy',
        spec: '',
        text: '@acme/deploy',
      });
      expect(parseSource('npm:@acme/deploy@^1.2')).toMatchObject({
        name: '@acme/deploy',
        spec: '^1.2',
      });
    });

    it("should read npm:~name as the registry's package of that name, which is how one is installed", () => {
      expect(parseSource('npm:~name')).toEqual({
        kind: 'npm',
        name: '~name',
        spec: '',
        text: '~name',
      });
      expect(parseSource('npm:~name@^1.2')).toEqual({
        kind: 'npm',
        name: '~name',
        spec: '^1.2',
        text: '~name@^1.2',
      });
      expect(parseSource('npm:@acme/~name@1')).toMatchObject({ name: '@acme/~name', spec: '1' });
    });

    it('should name npm:~name in the refusal of ~user, which is the way to the package', () => {
      expect(() => parseSource('~name')).toThrow(/npm:~name --name word for a package called that/);
    });

    it.each(['npm:foo.tgz', 'NPM:foo.TGZ', 'npm:foo.tgz@1', 'foo.tgz@1', 'foo.tgz@^1.2'])(
      'should refuse %j, since an unscoped name ending in .tgz is a file and npm says so',
      (text) => {
        expect(() => parseSource(text)).toThrow(
          /foo\.tgz is a file, and a file takes no npm: prefix/i
        );
      }
    );

    it('should still read a scoped name ending in .tgz as a package, which npm does', () => {
      expect(parseSource('npm:@acme/foo.tgz')).toMatchObject({
        kind: 'npm',
        name: '@acme/foo.tgz',
      });
      expect(parseSource('@acme/foo.tgz@1')).toMatchObject({ kind: 'npm', name: '@acme/foo.tgz' });
    });

    it.each(['npm:a@b.tgz', 'npm:@acme/a@b.tgz'])(
      'should refuse %j, a file spelled after a name, as npm does',
      (text) => {
        expect(() => parseSource(text)).toThrow(/is not a version, a tag or a range/);
      }
    );

    it('should read a bare scoped name ending in .tgz as the package npm reads it as', () => {
      expect(parseSource('@acme/foo.tgz')).toEqual({
        kind: 'npm',
        name: '@acme/foo.tgz',
        spec: '',
        text: '@acme/foo.tgz',
      });
    });

    it.each(['@archive.tgz', '@local/sub/art.tgz', '@acme\\release.tgz'])(
      'should still read %j, which is no scoped package name, as a file',
      (text) => {
        expect(parseSource(text)).toEqual({ kind: 'path', path: text });
      }
    );

    it('should still read a bare name ending in .tgz as a file', () => {
      expect(parseSource('foo.tgz')).toEqual({ kind: 'path', path: 'foo.tgz' });
    });

    it.each(['npm:', 'npm:a/b', 'npm:@acme'])('should refuse %j with a name message', (text) => {
      expect(() => parseSource(text)).toThrow(/is not an npm package name/);
    });

    it.each(['alias@npm:deploy@1', '@acme/alias@npm:deploy', 'deploy@github:acme/deploy'])(
      'should refuse the alias or source %j, which is not a spec',
      (text) => {
        expect(() => parseSource(text)).toThrow(/is not a version, a tag or a range/);
      }
    );

    it.each(['~user', '~user@1.0.0', '~user/ext', '~user/ext.tgz', '~.tgz'])(
      "should refuse %j rather than read it as a package or another user's home",
      (text) => {
        expect(() => parseSource(text)).toThrow(/`~user` is a shell's way/);
      }
    );

    it('should still read ~ and ~/x as the home directory', () => {
      expect(parseSource('~')).toEqual({ kind: 'path', path: expand('~') });
      expect(parseSource('~/x')).toEqual({ kind: 'path', path: expand('~/x') });
    });

    it.each(['', ' deploy', 'a/b/c', '@acme', 'a b', 'foo/bar/baz'])(
      'should refuse %j, which is no name, URL or path',
      (text) => {
        expect(() => parseSource(text)).toThrow(
          /is not (?:an npm package name|something to install)/
        );
      }
    );
  });

  // SIG-1024: a schema's `extensions` asks the same question, in words that do not read as
  // though the user had run an install
  describe('read as a declaration', () => {
    const declaration = { context: 'declaration' } as const;
    const nbsp = String.fromCharCode(0xa0);
    const bell = String.fromCharCode(7);

    it.each([
      './local',
      '/abs/dir',
      'C:\\work\\ext',
      '\\\\server\\share\\ext',
      'thing.tgz',
      'https://example.com/x.tgz',
      'github:owner/repo#main',
      'git+https://example.com/owner/repo.git',
      '@acme/cli-auth',
      'cli-auth@1.0.0',
      'npm:~name',
    ])('should read %j as an install does, which is one rule', (text) => {
      expect(parseSource(text, declaration)).toEqual(parseSource(text));
    });

    it.each([
      '~user',
      'ftp://example.com/x',
      'http://example.com/x.tgz',
      'https://user:secret@example.com/x.tgz',
      'github:owner',
      'git+http://example.com/owner/repo.git',
      'git+https://user:secret@example.com/owner/repo.git',
      'git+ssh://user:secret@example.com/owner/repo.git',
      'git+ssh://git@example.com:owner/repo.git',
      'git+file://example.com/owner/repo.git',
      'git+ftp://example.com/owner/repo.git',
      'github:owner/repo#bad..ref',
      'name@github:owner/repo',
      'foo.tgz@1',
      'a/b/c',
      '',
      'git+ssh://-x/owner/repo.git',
      'github:owner/..',
      'file:./x',
      'https://example.com/a b',
      'git+https://example.com/a b',
      'git+https://example.com\\x/repo',
    ])('should refuse %j either way, and in a declaration without saying install', (text) => {
      expect(() => parseSource(text), 'an install').toThrow(CLIError);

      let message = '';
      try {
        parseSource(text, declaration);
      } catch (error) {
        message = (error as Error).message;
      }

      expect(message, 'a declaration').not.toBe('');
      expect(message).not.toMatch(/install/i);
      // the caller names the value, so the message does not, and a secret is not in it either
      expect(message).not.toContain('secret');
    });

    it('should keep whitespace at the end of a path, which a file name may have', () => {
      for (const text of ['./x ', '/abs/x  ', 'C:\\work\\x ', `../x${nbsp}`]) {
        expect(parseSource(text, declaration), text).toEqual({ kind: 'path', path: text });
      }

      expect(parseSource('~/x ', declaration)).toEqual({ kind: 'path', path: expand('~/x ') });
    });

    it('should refuse the same space in an install, where it is a paste', () => {
      for (const text of ['./x ', '/abs/x  ', '~/x ']) {
        expect(() => parseSource(text), text).toThrow(/is not something to install/);
      }
    });

    it('should refuse a control character at either end of a path', () => {
      for (const text of ['./x\n', './x\t', `/abs/x${bell}`, '\n./x']) {
        expect(() => parseSource(text, declaration), JSON.stringify(text)).toThrow(
          /whitespace or a control character at one end/
        );
      }
    });

    it('should refuse whitespace at either end of what is not a path', () => {
      for (const text of [' pkg', 'pkg ', ' ./x', 'https://example.com/x.tgz ', `@acme/x${nbsp}`]) {
        expect(() => parseSource(text, declaration), JSON.stringify(text)).toThrow(
          /whitespace or a control character at one end/
        );
      }
    });

    it('should give the reason alone, without the value or the action', () => {
      expect(() => parseSource('a/b/c', declaration)).toThrow(/^it is not an npm package name$/);
      expect(() => parseSource('~user', declaration)).toThrow(
        /^`~user` is a shell's way to another user's home directory.*npm:~name for a package called that$/
      );
      expect(() => parseSource('', declaration)).toThrow(/^it is empty$/);
    });
  });
});

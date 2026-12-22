import { withoutBundlerSuffixes } from '../src/api/lookup.ts';
import { describe, expect, it } from 'vitest';

/**
 * `withoutBundlerSuffixes()` (SIG-1353): the display of a signature the declaration
 * bundler renamed a type in, which is a rewrite that must not make two types read as one.
 */
describe('withoutBundlerSuffixes', () => {
  const none: ReadonlySet<string> = new Set();
  const renamed = (...names: string[]): ReadonlySet<string> => new Set(names);

  it('should take the suffix off a name nothing else in the chunk is called', () => {
    expect(
      withoutBundlerSuffixes('declare function jsx(type: string): Element$1;', renamed('Element$1'))
    ).toBe('declare function jsx(type: string): Element;');
    expect(
      withoutBundlerSuffixes('type Pair = [Element$12, Element$12];', renamed('Element$12'))
    ).toBe('type Pair = [Element, Element];');
  });

  it('should keep the suffix where the chunk declares or imports the bare name', () => {
    const text = 'type HostProps = HostProps$1 & { a: 1 };';

    expect(withoutBundlerSuffixes(text, renamed('HostProps', 'HostProps$1'))).toBe(text);
  });

  it('should keep the suffix where the signature uses the bare name itself', () => {
    // a namespace member `Element` that is an alias of the imported one
    const text = 'namespace JSX { type Element = Element$1; }';

    expect(withoutBundlerSuffixes(text, renamed('Element$1'))).toBe(text);
  });

  it('should keep both where two suffixes of one name are in one signature', () => {
    const text = 'type Both = Style$1 | Style$2;';

    expect(withoutBundlerSuffixes(text, renamed('Style$1', 'Style$2'))).toBe(text);
  });

  it('should keep both where two suffixes of one name are in the chunk, whichever one a signature has', () => {
    const taken = renamed('Foo$1', 'Foo$2');

    expect(withoutBundlerSuffixes('declare function a(): Foo$1;', taken)).toBe(
      'declare function a(): Foo$1;'
    );
    expect(withoutBundlerSuffixes('declare function b(): Foo$2;', taken)).toBe(
      'declare function b(): Foo$2;'
    );
  });

  it('should keep the name a signature is the declaration of, which declaredAs reports', () => {
    const text = 'declare function run$1<T>(): X$1;';

    expect(withoutBundlerSuffixes(text, renamed('run$1', 'X$1'), text, 'run$1')).toBe(
      'declare function run$1<T>(): X;'
    );
  });

  it('should leave what only looks like a suffix alone', () => {
    // a template literal's placeholder, a price, and a name with a dollar and no digits: none of
    // them is a name the chunk declares or imports
    const text = 'type T = `a${string}` | "US$5" | $1 | a$ | $x$1y;';

    expect(withoutBundlerSuffixes(text, none)).toBe(text);
    // even where the chunk has a different suffixed name
    expect(withoutBundlerSuffixes(text, renamed('Element$1'))).toBe(text);
  });

  it('should decide from the text without comments when the comments are kept', () => {
    const decided = 'declare function f(): Element$1;';
    const shown = '/** Returns an Element. */\ndeclare function f(): Element$1;';

    expect(withoutBundlerSuffixes(shown, renamed('Element$1'), decided)).toBe(
      '/** Returns an Element. */\ndeclare function f(): Element;'
    );
    // and without the third argument the comment's \`Element\` is a use of the bare name
    expect(withoutBundlerSuffixes(shown, renamed('Element$1'))).toBe(shown);
  });
});

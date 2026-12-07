import { nameRestorer } from '../src/build/keep-names.ts';
import { describe, expect, it } from 'vitest';

/**
 * Writing a framework component's name back where a bundler took it (SIG-957).
 *
 * The bundler's second claim on a name is `Pane$1`, and the build's minifier
 * reserves `Pane` and not that, so the component was minified. What is asked of
 * the pass is small and specific: a function declaration with that spelling
 * gets a statement after it that sets its `name`, and nothing else is touched.
 */
describe('writing a framework component name back', () => {
  const keep = nameRestorer(['Pane', 'For']);
  const fix = (name: string, value: string): string =>
    `Object.defineProperty(${name},"name",{value:"${value}"});`;

  it('should write the name after a declaration the bundler renamed', () => {
    const kept = keep('function Pane$1(e){return e}function Pane(){}\n', 'chunk.js');

    expect(kept?.code).toBe(
      `function Pane$1(e){return e}${fix('Pane$1', 'Pane')}function Pane(){}\n`
    );
    expect(kept?.count).toBe(1);
  });

  it('should write it after an exported declaration, which is one statement', () => {
    const kept = keep(
      'export function For$2(){}\nexport default function Pane$1(){}\n',
      'chunk.mjs'
    );

    expect(kept?.code).toBe(
      `export function For$2(){}${fix('For$2', 'For')}\n` +
        `export default function Pane$1(){}${fix('Pane$1', 'Pane')}\n`
    );
    expect(kept?.count).toBe(2);
  });

  it('should find a declaration the bundler wrapped in a function of its own', () => {
    const kept = keep('var init=__esm(()=>{function For$1(){}});', 'chunk.js');

    expect(kept?.code).toBe(`var init=__esm(()=>{function For$1(){}${fix('For$1', 'For')}});`);
  });

  it('should leave a chunk with no renamed component exactly as it is', () => {
    expect(keep('function Pane(){}function For(){}', 'chunk.js')).toBeUndefined();
  });

  it('should leave what is merely near a name alone', () => {
    // the app's own names, a longer name, a count with a letter after it and a
    // renamed thing that is not a function declaration
    expect(
      keep(
        'function Pane$x(){}function Panel$1(){}function XPane$1(){}function Other$1(){}' +
          'var Pane$2=function(){};class For$1{}',
        'chunk.js'
      )
    ).toBeUndefined();
  });

  it('should map what it moved', () => {
    const kept = keep('function Pane$1(){}', 'chunk.js');

    expect(kept?.map.sources).toEqual(['chunk.js']);
  });
});

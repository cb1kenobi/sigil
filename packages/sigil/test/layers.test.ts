import * as canvas from '../src/canvas/index.js';
import * as element from '../src/element/index.js';
import * as style from '../src/style/index.js';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src');

/**
 * The layers, lowest first, and what sits above each: the other layers over it, and the modules
 * built on all of them. The README says "a layer imports nothing above it" (The layers under the renderer), and this
 * is where that sentence is held to the source -- a correct sentence turns wrong the first time
 * somebody reaches up, and nothing in a build reads prose.
 */
const LAYERS = ['canvas', 'style', 'layout', 'element'] as const;
const BUILT_ON_ALL = ['renderer', 'components', 'theme', 'template', 'help'] as const;

/** The directories a layer's source imports from, by the specifier's first segment. */
function importedDirectories(layer: string): Set<string> {
  const found = new Set<string>();
  const dir = join(src, layer);
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.ts')) {
      continue;
    }
    const source = readFileSync(join(dir, file), 'utf-8');
    // static imports, re-exports, side-effect imports and dynamic imports alike, in either quote:
    // any `'../x/...'` string a module path can be reached through
    for (const match of source.matchAll(/(?:from|import\(?)\s*['"]\.\.\/([a-z-]+)\//g)) {
      found.add(match[1]!);
    }
  }
  return found;
}

describe('the layers', () => {
  it('should import nothing above a layer from inside it', () => {
    LAYERS.forEach((layer, index) => {
      const above = new Set<string>([...LAYERS.slice(index + 1), ...BUILT_ON_ALL]);
      for (const imported of importedDirectories(layer)) {
        expect(above.has(imported), `${layer} imports ${imported}, which sits above it`).toBe(
          false
        );
      }
    });
  });

  it('should not export what the frame loop calls between layers', () => {
    // SIG-1224: (the `AnimationFrame` type went with `Animator`; a type is not a key to read.)
    // each of these is one step the renderer or the input router runs in a frame, and
    // none means anything called outside one. They were exported by default because a barrel
    // re-exports whatever a module does, which is how a name becomes API without anybody
    // deciding it. The tests that read them import the module that defines them
    const seams: Record<string, { module: object; names: string[] }> = {
      canvas: {
        module: canvas,
        names: [
          'composite',
          'compositeAll',
          'inSelection',
          'LINK_OFF',
          'paintSelection',
          'RESET',
          'selectionRuns',
          'selectionText',
        ],
      },
      element: {
        module: element,
        names: [
          'ancestry',
          'arrangedExtent',
          'clipsContent',
          'contains',
          'hitTest',
          'overlaps',
          'paintOrder',
          'selectableAt',
          'settleResized',
          'settleStyles',
        ],
      },
      style: {
        module: style,
        names: [
          'Animator',
          'degradeInto',
          'DIRTY_ORDER',
          'keysFor',
          'longhandsFor',
          'oklab',
          'readSettings',
          'resolveKeyword',
          'rgbFromOklab',
          'SCHEME_MIDPOINT',
          'shorthandLonghands',
          'UNIVERSAL_KEY',
          'wideKeyword',
        ],
      },
    };

    for (const [subpath, { module, names }] of Object.entries(seams)) {
      for (const name of names) {
        expect(Object.keys(module), `${name} is exported from ${subpath}`).not.toContain(name);
      }
    }
  });

  it('should still export what the layers are driven with by hand', () => {
    // the other half of the one above: the names demos/element/01-tree.js and
    // @ttylabs/screenshot import, which the unexporting must not have taken
    expect(canvas).toMatchObject({
      CONTINUATION: expect.any(String),
      createInlineCanvas: expect.any(Function),
      createSelection: expect.any(Function),
      DEFAULT_STYLE: expect.any(Object),
    });
    expect(element).toMatchObject({
      arrange: expect.any(Function),
      createTree: expect.any(Function),
      paint: expect.any(Function),
      resolveStyles: expect.any(Function),
    });
    expect(style).toMatchObject({
      Cascade: expect.any(Function),
      parseStylesheet: expect.any(Function),
      Restyler: expect.any(Function),
      StyleError: expect.any(Function),
    });
  });
});

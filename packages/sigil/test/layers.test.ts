import * as canvas from '../src/canvas/index.js';
import * as element from '../src/element/index.js';
import * as style from '../src/style/index.js';
import { tempDir } from './temp.js';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src');

/**
 * The layers, lowest first. The README says "a layer imports nothing above it" (The layers
 * under the renderer), and this is where that sentence is held to the source -- a correct
 * sentence turns wrong the first time somebody reaches up, and nothing in a build reads prose.
 *
 * It is an allowlist rather than a list of what is above: a layer may import itself, a layer
 * below it and `FOUNDATION`, and anything else fails, so a module nobody thought to list as
 * "above" cannot be reached quietly.
 */
const LAYERS = ['canvas', 'style', 'layout', 'element'] as const;

/**
 * What every layer may build on: modules that import no layer themselves, which the last test
 * holds them to. Measured, not guessed: these are exactly the ones the layers import today.
 */
const FOUNDATION = ['ansi', 'png', 'signals', 'terminal', 'util', 'width', 'wrap'] as const;

/**
 * An import a layer makes of a module that is not below it, which is tolerated only as
 * `import type`: a type erases, so nothing above is loaded. `element` names the handler types
 * `input` defines, and `input` builds on `element`, so a value import there would be a cycle.
 */
const TYPE_ONLY: Readonly<Record<string, readonly string[]>> = { element: ['input'] };

/** One relative import: the file it is in, what it resolves to under `src/`, and whether it erases. */
interface Import {
  readonly file: string;
  readonly target: string;
  readonly typeOnly: boolean;
}

/**
 * Every relative import in a directory's source, however deep the file and however many
 * levels its specifier climbs: static imports, re-exports, side-effect imports and dynamic
 * imports alike, in either quote. Each is resolved against the importing file's folder and
 * named by the first folder, or file, under `root` it lands in.
 *
 * @param root - The `src` directory the targets are named under.
 * @param dir - The directory to read, under `root`.
 * @returns The imports.
 */
function importsUnder(root: string, dir: string): Import[] {
  const found: Import[] = [];
  for (const entry of readdirSync(join(root, dir), { recursive: true })) {
    const name = String(entry);
    if (!/\.[cm]?tsx?$/.test(name)) {
      continue;
    }
    const file = join(root, dir, name);
    const source = readFileSync(file, 'utf-8');
    const pattern =
      /\b(import\s+type\b[^'"]*?\bfrom|export\s+type\b[^'"]*?\bfrom|from|import\s*\(?)\s*['"](\.{1,2}\/[^'"]+)['"]/g;
    for (const match of source.matchAll(pattern)) {
      const target = relative(root, resolve(dirname(file), match[2]!)).split(sep)[0]!;
      found.push({
        file: relative(root, file),
        target: target.replace(/\.[cm]?[jt]sx?$/, ''),
        typeOnly: /^(?:import|export)\s+type\b/.test(match[1]!),
      });
    }
  }
  return found;
}

/**
 * What a layer imports that it may not.
 *
 * @param root - The `src` directory.
 * @param layer - The layer.
 * @returns One line per offending import.
 */
function reachesUp(root: string, layer: string): string[] {
  const index = LAYERS.indexOf(layer as (typeof LAYERS)[number]);
  const allowed = new Set<string>([...LAYERS.slice(0, index + 1), ...FOUNDATION]);
  return importsUnder(root, layer)
    .filter(({ target, typeOnly }) => {
      if (allowed.has(target)) {
        return false;
      }
      return !(typeOnly && TYPE_ONLY[layer]?.includes(target));
    })
    .map(
      ({ file, target, typeOnly }) => `${file} imports ${typeOnly ? 'a type from ' : ''}${target}`
    );
}

describe('the layers', () => {
  it('should import nothing above a layer from inside it', () => {
    for (const layer of LAYERS) {
      expect(reachesUp(src, layer), `${layer} reaches above itself`).toEqual([]);
    }
  });

  it('should build the layers on modules that import no layer', () => {
    for (const module of FOUNDATION) {
      const reached = importsUnder(src, module)
        .filter(({ target }) => (LAYERS as readonly string[]).includes(target))
        .map(({ file, target }) => `${file} imports ${target}`);
      expect(reached, `${module} is not below the layers`).toEqual([]);
    }
  });

  it('should find an import in a nested folder, up any number of levels, of a module nobody listed', () => {
    // the reader is what the two tests above trust, so it is asked directly about the shapes a
    // shallow read would miss: a file in a subfolder, a `../../`, and a module outside every list
    const root = tempDir('sigil-layers-');
    mkdirSync(join(root, 'canvas', 'deep'), { recursive: true });
    writeFileSync(
      join(root, 'canvas', 'deep', 'a.ts'),
      [
        "import { x } from '../../renderer/index.js';",
        "import type { Y } from '../../form/index.js';",
        "export * from '../../app.js';",
        "const z = await import('../../element/index.js');",
        "import { w } from '../../util/w.js';",
        "import { v } from '../b.js';",
      ].join('\n')
    );
    expect(reachesUp(root, 'canvas')).toEqual([
      `canvas${sep}deep${sep}a.ts imports renderer`,
      `canvas${sep}deep${sep}a.ts imports a type from form`,
      `canvas${sep}deep${sep}a.ts imports app`,
      `canvas${sep}deep${sep}a.ts imports element`,
    ]);
  });

  it('should tolerate an exception only as a type import', () => {
    const root = tempDir('sigil-layers-');
    mkdirSync(join(root, 'element'), { recursive: true });
    writeFileSync(
      join(root, 'element', 'a.ts'),
      "import type { K } from '../input/index.js';\nimport { focus } from '../input/focus.js';\n"
    );
    expect(reachesUp(root, 'element')).toEqual([`element${sep}a.ts imports input`]);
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

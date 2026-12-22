import * as canvas from '../src/canvas/index.js';
import * as element from '../src/element/index.js';
import * as style from '../src/style/index.js';
import { tempDir } from './temp.js';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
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
 * What every layer may build on. Measured, not guessed: these are the modules the layers load
 * at run time today, directly or through one another. A layer may import them, and what it
 * loads through them is held to the same list, file by file -- `util` is a folder of unrelated
 * helpers, and one of them reaching `types.ts` and the parser does not put the parser under a
 * layer that never loads that helper.
 */
const FOUNDATION = [
  'ansi',
  'output',
  'png',
  'signals',
  'terminal',
  'util',
  'width',
  'wrap',
] as const;

/**
 * An import a layer makes of a module that is not below it, which is tolerated only as
 * `import type`: a type erases, so nothing above is loaded. `element` names the handler types
 * `input` defines, and `input` builds on `element`, so a value import there would be a cycle.
 */
const TYPE_ONLY: Readonly<Record<string, readonly string[]>> = { element: ['input'] };

/** One relative import: the specifier as written, and whether it erases. */
interface Specifier {
  readonly specifier: string;
  readonly typeOnly: boolean;
}

/**
 * The relative imports of one file: static imports, re-exports, side-effect imports and
 * dynamic imports alike, in either quote. Comments are taken out first, so an import a
 * docblock shows as an example is not read as one.
 *
 * @param file - The source file.
 * @returns The specifiers.
 */
function specifiersOf(file: string): Specifier[] {
  const code = readFileSync(file, 'utf-8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"])\/\/.*$/gm, '$1');
  // a type-only clause stops at a `;` or an `=`: `export type Size = { ... }` is an alias, and
  // reading on from it to the next `from` would make a value import after it look like a type
  const pattern =
    /\b(import\s+type\b[^'";=]*?\bfrom|export\s+type\b[^'";=]*?\bfrom|from|import\s*\(?)\s*['"](\.{1,2}\/[^'"]+)['"]/g;
  return [...code.matchAll(pattern)].map((match) => ({
    specifier: match[2]!,
    typeOnly: /^(?:import|export)\s+type\b/.test(match[1]!),
  }));
}

/**
 * The first folder, or file without its extension, under `root` that a path lands in.
 *
 * @param root - The `src` directory.
 * @param path - An absolute path under it.
 * @returns The module's name.
 */
function moduleOf(root: string, path: string): string {
  return relative(root, path)
    .split(sep)[0]!
    .replace(/\.[cm]?[jt]sx?$/, '');
}

/**
 * A relative specifier as the file it names: a `.js` written for a `.ts`, or a folder's index.
 *
 * @param from - The importing file.
 * @param specifier - What it imports.
 * @returns The file, or `undefined` when nothing on disk matches.
 */
function fileOf(from: string, specifier: string): string | undefined {
  const path = resolve(dirname(from), specifier);
  const candidates = [
    path.replace(/\.js$/, '.ts'),
    path.replace(/\.js$/, '.tsx'),
    path,
    `${path}.ts`,
    join(path, 'index.ts'),
  ];
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

/** Every source file under a directory, at any depth. */
function sourcesUnder(root: string, dir: string): string[] {
  return readdirSync(join(root, dir), { recursive: true })
    .map(String)
    .filter((name) => /\.[cm]?tsx?$/.test(name))
    .map((name) => join(root, dir, name));
}

/** What a layer may load: itself, the layers below it and the foundation. */
function allowedFor(layer: string): Set<string> {
  const index = LAYERS.indexOf(layer as (typeof LAYERS)[number]);
  return new Set<string>([...LAYERS.slice(0, index + 1), ...FOUNDATION]);
}

/**
 * What a layer imports that it may not, by its own imports.
 *
 * @param root - The `src` directory.
 * @param layer - The layer.
 * @returns One line per offending import.
 */
function reachesUp(root: string, layer: string): string[] {
  const allowed = allowedFor(layer);
  const found: string[] = [];
  for (const file of sourcesUnder(root, layer)) {
    for (const { specifier, typeOnly } of specifiersOf(file)) {
      const target = moduleOf(root, resolve(dirname(file), specifier));
      if (allowed.has(target) || (typeOnly && TYPE_ONLY[layer]?.includes(target))) {
        continue;
      }
      found.push(`${relative(root, file)} imports ${typeOnly ? 'a type from ' : ''}${target}`);
    }
  }
  return found;
}

/**
 * What a layer loads at run time that it may not, through anything it builds on: every value
 * import followed from the layer's files, file by file, with the chain that reached each.
 *
 * @param root - The `src` directory.
 * @param layer - The layer.
 * @returns One chain per file reached outside the allowed modules.
 */
function loadsUp(root: string, layer: string): string[] {
  const allowed = allowedFor(layer);
  const via = new Map<string, string | undefined>();
  const queue = sourcesUnder(root, layer);
  for (const file of queue) {
    via.set(file, undefined);
  }
  for (let i = 0; i < queue.length; i++) {
    const file = queue[i]!;
    for (const { specifier, typeOnly } of specifiersOf(file)) {
      const target = typeOnly ? undefined : fileOf(file, specifier);
      if (target !== undefined && !via.has(target)) {
        via.set(target, file);
        queue.push(target);
      }
    }
  }
  const found: string[] = [];
  for (const file of via.keys()) {
    if (allowed.has(moduleOf(root, file))) {
      continue;
    }
    const chain: string[] = [];
    for (let at: string | undefined = file; at !== undefined; at = via.get(at)) {
      chain.unshift(relative(root, at));
    }
    found.push(chain.join(' -> '));
  }
  return found;
}

describe('the layers', () => {
  it('should import nothing above a layer from inside it', () => {
    for (const layer of LAYERS) {
      expect(reachesUp(src, layer), `${layer} reaches above itself`).toEqual([]);
    }
  });

  it('should load nothing above a layer through the modules it builds on', () => {
    for (const layer of LAYERS) {
      expect(loadsUp(src, layer), `${layer} loads something above itself`).toEqual([]);
    }
  });

  it('should find an import in a nested folder, up any number of levels, of a module nobody listed', () => {
    // the reader is what the tests above trust, so it is asked directly about the shapes a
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
        "/** import { u } from '../../theme/index.js'; */",
        "// import { t } from '../../help/index.js';",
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

  it('should read a value import after a type alias as a value import', () => {
    // a type-only clause that read on past an alias to the next `from` hid both of these
    const root = tempDir('sigil-layers-');
    for (const dir of ['element', 'canvas', 'util', 'renderer', 'input']) {
      mkdirSync(join(root, dir), { recursive: true });
    }
    writeFileSync(
      join(root, 'element', 'x.ts'),
      "export type Size = { width: number };\nexport { focus } from '../input/focus.js';\n"
    );
    expect(reachesUp(root, 'element')).toEqual([`element${sep}x.ts imports input`]);

    writeFileSync(join(root, 'canvas', 'a.ts'), "import { h } from '../util/h.js';\n");
    writeFileSync(
      join(root, 'util', 'h.ts'),
      "export type A = { a: number }\nimport { r } from '../renderer/index.js';\n"
    );
    writeFileSync(join(root, 'renderer', 'index.ts'), 'export const r = 1;\n');
    expect(loadsUp(root, 'canvas')).toEqual([
      [`canvas${sep}a.ts`, `util${sep}h.ts`, `renderer${sep}index.ts`].join(' -> '),
    ]);
  });

  it('should follow a layer through the foundation, and not through a type', () => {
    // canvas -> util -> renderer is a layer loading what is above it with no import of its own
    // naming it, which a check of direct imports cannot see; a type import loads nothing
    const root = tempDir('sigil-layers-');
    for (const dir of ['canvas', 'util', 'renderer', 'form']) {
      mkdirSync(join(root, dir), { recursive: true });
    }
    writeFileSync(join(root, 'canvas', 'a.ts'), "import { h } from '../util/h.js';\n");
    writeFileSync(
      join(root, 'util', 'h.ts'),
      "import { r } from '../renderer/index.js';\nimport type { F } from '../form/index.js';\n"
    );
    writeFileSync(join(root, 'util', 'unused.ts'), "import { f } from '../form/index.js';\n");
    writeFileSync(join(root, 'renderer', 'index.ts'), 'export const r = 1;\n');
    writeFileSync(join(root, 'form', 'index.ts'), 'export const f = 1;\n');
    expect(reachesUp(root, 'canvas')).toEqual([]);
    expect(loadsUp(root, 'canvas')).toEqual([
      [`canvas${sep}a.ts`, `util${sep}h.ts`, `renderer${sep}index.ts`].join(' -> '),
    ]);
  });

  it('should not export what the frame loop calls between layers', () => {
    // SIG-1224: (the `AnimationFrame` type went with `Animator`, and SIG-1239's `Selectable` and
    // `SelectionRun` with the selection functions; a type is not a key to read, so
    // `api-surface-types.test.ts` holds those off the declarations.)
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

  it("should not export the stylesheet engine's own parts, which nothing outside the runtime imports (SIG-1272)", () => {
    // the parsers and tables the entry used to list beside `parseStylesheet()`: the selector,
    // declaration, shorthand and value readers, the origin and layer tables, the colour and
    // easing helpers, and the property plumbing. The tests that read them import the module that
    // defines them; the toolchain's own are on `internal/toolchain`
    const engine = [
      'ANIMATABLE_PROPERTIES',
      'AUTO',
      'cells',
      'COLOR_PROPERTIES',
      'compareSpecificity',
      'degradeColor',
      'degradeStyle',
      'difference',
      'ease',
      'expandShorthand',
      'forcedMotion',
      'getQuiet',
      'inheritFrom',
      'INHERITED',
      'initialStyle',
      'INTERPOLATION',
      'interpolate',
      'isKnownProperty',
      'isProperty',
      'isShorthand',
      'kebab',
      'LAYERS',
      'LAYOUT_PROPERTIES',
      'LINEAR',
      'luminance',
      'matches',
      'matchesMedia',
      'mixColors',
      'NONE',
      'ORIGINS',
      'parseBoolean',
      'parseColor',
      'parseDeclaration',
      'parseEasing',
      'parseInteger',
      'parseIterations',
      'parseLength',
      'parseMediaQueryList',
      'parseSelector',
      'parseSelectorList',
      'parseTime',
      'percent',
      'PROPERTIES',
      'PROPERTY_NAMES',
      'readDeclarations',
      'resolveMotion',
      'schemeForBackground',
      'SHORTHAND_NAMES',
      'STATES',
    ];

    for (const name of engine) {
      expect(Object.keys(style), `${name} is exported from style`).not.toContain(name);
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
      declare: expect.any(Function),
      parseStylesheet: expect.any(Function),
      Restyler: expect.any(Function),
      StyleError: expect.any(Function),
    });
  });
});

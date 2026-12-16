// Writes the launcher, which is what the `sigil` bin runs (SIG-1152): run after `sigil build`, by
// the package's `build` script.
//
// `sigil build` writes the toolchain to `dist/sigil.mjs`, named after the bin. That file imports
// `@ttylabs/sigil` before it does anything, so under pnpm -- which gives the toolchain the app's
// copy of the runtime, in range or not -- an out-of-range runtime failed Node's own resolution
// before the toolchain could refuse it. This renames that file to `dist/toolchain.mjs` and writes
// `src/launcher.ts` in its place, bundled with everything it reads, which is one range check
// (`src/build/runtime-range.ts`), the semver reader and the error handler, taken from the runtime the
// toolchain was built against. See "A launcher in front of the toolchain" in AGENTS.md.
//
// A plain script and not `sigil build` for the reason the build cannot be pointed at a second
// entry: it writes one executable, empties its output directory, and treats `@ttylabs/sigil` as
// external -- which is the one thing the launcher must not do.
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { join, resolve } from 'node:path';
import { rolldown } from 'rolldown';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const bin = join(dist, 'sigil.mjs');
const toolchain = join(dist, 'toolchain.mjs');

if (!existsSync(bin)) {
  throw new Error(`${bin} is missing: run \`sigil build\` first`);
}

if (existsSync(toolchain)) {
  throw new Error(`${toolchain} already exists: \`sigil build\` empties dist, so this ran twice`);
}

renameSync(bin, toolchain);

const builtins = new Set([...builtinModules, ...builtinModules.map((name) => `node:${name}`)]);
const bundle = await rolldown({
  cwd: root,
  external: (id) => builtins.has(id),
  input: join(root, 'src/launcher.ts'),
  platform: 'node',
  tsconfig: join(root, 'tsconfig.build.json'),
});

const { output } = await bundle.generate({ format: 'esm', minify: false });
await bundle.close();

if (output.length !== 1 || output[0].type !== 'chunk') {
  throw new Error(`expected one chunk, got ${output.map((file) => file.fileName).join(', ')}`);
}

const [chunk] = output;
// nothing the launcher imports may be anything but a builtin, and it is the whole of what it is
// for: an import of the runtime, or of a package that is not installed, is the failure it guards
// against. An unresolved import is only a warning to the bundler, which leaves it external, so
// this is where it is found
const stray = [...chunk.imports, ...chunk.dynamicImports].filter((id) => !builtins.has(id));
if (stray.length > 0) {
  throw new Error(`the launcher imports ${stray.join(', ')}, and may import only node builtins`);
}

const code = chunk.code.startsWith('#!') ? chunk.code : `#!/usr/bin/env node\n${chunk.code}`;
writeFileSync(bin, code);
// what npm keeps from the pack: a bin that lost it cannot be run after an install
chmodSync(bin, 0o755);
chmodSync(toolchain, 0o755);
console.log(
  `Wrote dist/sigil.mjs (${readFileSync(bin).length} bytes) and moved the toolchain to dist/toolchain.mjs`
);

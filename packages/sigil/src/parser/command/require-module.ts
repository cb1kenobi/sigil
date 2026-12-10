import { CLIError, isCLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { markAsyncModuleError } from './import-module.js';
import { fileURLToPath } from 'node:url';

/**
 * Loading a module the way a Node single executable can (SIG-998).
 *
 * Its own file, imported by `importModule()` only inside one: the default import
 * is on every app's path, and this is what a single executable needs and no other
 * process does. See "`importModule`" in the parser's AGENTS.md.
 */

/**
 * Loads a module the way a single executable can, and answers the way `import()`
 * does.
 *
 * `import()` hands back a namespace whose `default` is what a CommonJS module
 * exported, and `require()` of CommonJS hands back the exports themselves, so
 * the latter is wrapped: every caller reads `default`. A `require()` of ESM is
 * already a namespace and is returned as it is.
 *
 * @param url - The module's `file:` URL.
 * @returns The module, in the shape `import()` gives.
 * @throws {CLIError} If the module has a top-level `await`, which `require()`
 *   cannot wait for.
 */
export async function requireModule(url: string): Promise<unknown> {
  const { createRequire } = process.getBuiltinModule('node:module');
  const { types } = process.getBuiltinModule('node:util');
  const file = fileURLToPath(url);

  let exported: unknown;
  try {
    exported = createRequire(process.execPath)(file);
  } catch (cause) {
    // a `CLIError` is never Node's: it is one the module threw, with whatever `code` it chose
    if (
      !isCLIError(cause) &&
      (cause as { code?: unknown } | null)?.code === 'ERR_REQUIRE_ASYNC_MODULE'
    ) {
      throw markAsyncModuleError(
        new CLIError(
          `Cannot load ${escapeControls(file)}: it, or a module it imports, has a top-level \`await\`, and a packaged binary cannot load a module that has one`,
          { cause }
        )
      );
    }
    throw cause;
  }

  if (types.isModuleNamespaceObject(exported)) {
    return exported;
  }

  return {
    ...(exported !== null && (typeof exported === 'object' || typeof exported === 'function')
      ? exported
      : {}),
    default: exported,
  };
}

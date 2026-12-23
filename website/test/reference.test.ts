import { referenceDoc, referenceDocs } from '../src/lib/reference.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

/** The toolchain, run from its source, which needs `@ttylabs/sigil` built. */
const CLI = fileURLToPath(new URL('../../packages/cli/src/sigil.ts', import.meta.url));

/**
 * The command names `sigil --help` lists.
 *
 * @returns The names.
 */
function listed(): string[] {
  const help = execFileSync(process.execPath, [CLI, '--help'], {
    encoding: 'utf-8',
    env: { ...process.env, COLUMNS: '80', FORCE_COLOR: '0' },
  });
  const rows = help.replaceAll('\r\n', '\n').split('Commands:\n')[1]?.split('\n\n')[0] ?? '';
  return rows.split('\n').map((row) => row.trim().split(/\s+/u)[0]!);
}

describe('the command reference index', () => {
  it('should name every command sigil --help lists and the generator gives no page', () => {
    const paged = new Set(referenceDocs().map((doc) => doc.path[0]));
    const builtIns = listed()
      .filter((name) => !paged.has(name))
      .sort();
    const section = referenceDoc('index')!.body.split('## Built-in commands')[1] ?? '';
    const named = [...section.matchAll(/^\| `sigil (\S+)` \|/gmu)].map((match) => match[1]!);

    assert.ok(builtIns.length > 0);
    assert.deepEqual(named, builtIns);
  });
});

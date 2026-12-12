import { spawnSync } from 'node:child_process';
import { basename } from 'node:path';

/**
 * The files `pnpm pack` would put in a package's tarball, by their path inside it.
 *
 * pnpm rather than npm, because `pnpm -r publish` is what the publish workflow
 * runs and the two do not agree: npm packs a LICENSE only when it sits in the
 * package directory, while pnpm packs the workspace root's when the package has
 * none of its own. The publisher's own answer is the one worth asserting.
 *
 * `npm_execpath` is pnpm itself whenever pnpm started the run, which is how
 * `pnpm test` reaches vitest; it is a native binary on pnpm 12 and a script on
 * older ones. Failing that, `pnpm` off the `PATH`, through a shell on Windows,
 * where it is a `.cmd` or an `.exe` and only a shell finds both.
 *
 * This is `packList()` in `cli.test.ts`, which `shipped-links.test.ts` needed
 * and could not import from a test file that runs its own suites on import.
 * That copy is a follow-up to delete once `cli.test.ts` is free to import this.
 *
 * @param dir - The package's directory.
 * @returns Each file's path inside the tarball, `/`-separated.
 */
export function packList(dir: string): string[] {
  const execpath = process.env.npm_execpath;
  const args = ['pack', '--dry-run', '--json'];
  const result =
    execpath !== undefined && /^pnpm/i.test(basename(execpath))
      ? /\.[cm]?js$/.test(execpath)
        ? spawnSync(process.execPath, [execpath, ...args], { cwd: dir, encoding: 'utf-8' })
        : spawnSync(execpath, args, { cwd: dir, encoding: 'utf-8' })
      : process.platform === 'win32'
        ? spawnSync(`pnpm ${args.join(' ')}`, { cwd: dir, encoding: 'utf-8', shell: true })
        : spawnSync('pnpm', args, { cwd: dir, encoding: 'utf-8' });

  if (result.status !== 0) {
    throw new Error(`pnpm pack failed in ${dir}: ${result.stderr || result.stdout}`);
  }
  // anything printed ahead of the JSON is not the answer. pnpm prints one
  // object and npm an array of them, so either opening bracket starts it
  const start = result.stdout.search(/[[{]/);
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout.slice(start));
  } catch {
    throw new Error(`pnpm pack in ${dir} printed no JSON: ${result.stdout || result.stderr}`);
  }
  const pack = (Array.isArray(parsed) ? parsed[0] : parsed) as
    | { files?: { path: string }[] }
    | undefined;
  if (!Array.isArray(pack?.files)) {
    throw new Error(`pnpm pack in ${dir} listed no files: ${result.stdout}`);
  }
  return pack.files.map((file) => file.path.replaceAll('\\', '/'));
}

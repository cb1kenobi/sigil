import { tempDir } from '../temp.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * A directory the recording of an example reads, made for it.
 *
 * The recording shows what is on screen, so what is on screen has to be what the
 * script made and nothing that belongs to the machine it ran on: not the working
 * directory, not the home directory, not a path under the temp directory. The
 * directory is one level inside a fresh temporary one and is called `name`, so
 * the one thing of it an app shows by name is the same on every machine -- and
 * what shows a full path is given `HOME` as the directory above it, which
 * `home()` puts a `~` over.
 *
 * Files are written with `\n` line endings on every platform, which is what a
 * byte-for-byte recording needs.
 *
 * @param name - The directory's name.
 * @param files - Relative paths and what is in them.
 * @returns The directory, and the one above it.
 */
export function fixture(
  name: string,
  files: Readonly<Record<string, string | Uint8Array>>
): { dir: string; home: string } {
  const home = tempDir('sigil-recording-');
  const dir = join(home, name);
  mkdirSync(dir, { recursive: true });
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return { dir, home };
}

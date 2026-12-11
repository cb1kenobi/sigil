import { gzipSync } from 'node:zlib';

/**
 * A tar writer for tests: the archive a test hands the code under test is built
 * in this process, with no `tar` spawn (SIG-1083).
 *
 * It is in `test/` beside `executable.ts` rather than with the installer's helpers
 * because `@ttylabs/cli`'s tests import it too, by relative path, and its only
 * import is a `node:` module -- which is what lets a package whose tsconfig
 * refuses a `.ts` specifier read it. That is a build input in
 * `packages/cli/turbo.json` for the reason `executable.ts` is.
 */

/** One thing to write into a test archive. */
export interface Member {
  /** File bytes, or a link's target. */
  readonly data?: string | Buffer;
  /** Written as the pax `path` record, so the name is not the header's own 100 bytes. */
  readonly long?: 'gnu' | 'pax';
  readonly mode?: number;
  readonly path: string;
  /** The ustar type flag. */
  readonly type?: '0' | '1' | '2' | '3' | '5' | '6' | 'S';
}

function octal(value: number, width: number): string {
  return `${value.toString(8).padStart(width - 1, '0')}\0`;
}

/** One 512-byte ustar header and what follows it, padded. */
function block(name: string, type: string, data: Buffer, mode: number, link = ''): Buffer {
  const header = Buffer.alloc(512);

  header.write(name.slice(0, 100), 0, 'utf8');
  header.write(octal(mode, 8), 100, 'latin1');
  header.write(octal(0, 8), 108, 'latin1');
  header.write(octal(0, 8), 116, 'latin1');
  header.write(octal(data.length, 12), 124, 'latin1');
  header.write(octal(0, 12), 136, 'latin1');
  header.write('        ', 148, 'latin1');
  header.write(type, 156, 'latin1');
  header.write(link, 157, 'utf8');
  header.write('ustar\0', 257, 'latin1');
  header.write('00', 263, 'latin1');

  const sum = header.reduce((total, byte) => total + byte, 0);

  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'latin1');

  return Buffer.concat([header, data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
}

/** A pax record: its length counts the digits it starts with. */
function pax(key: string, value: string): Buffer {
  const rest = Buffer.from(` ${key}=${value}\n`);
  let length = rest.length + 1;

  while (String(length).length + rest.length !== length) {
    length = String(length).length + rest.length;
  }

  return Buffer.concat([Buffer.from(String(length)), rest]);
}

/** A tar archive, uncompressed. */
export function tar(members: readonly Member[]): Buffer {
  const parts: Buffer[] = [];

  for (const member of members) {
    const type = member.type ?? (member.path.endsWith('/') ? '5' : '0');
    const data = member.data === undefined ? Buffer.alloc(0) : Buffer.from(member.data);
    const isLink = type === '1' || type === '2';

    if (member.long === 'pax') {
      parts.push(block('PaxHeader', 'x', pax('path', member.path), 0o644));
    } else if (member.long === 'gnu') {
      parts.push(block('././@LongLink', 'L', Buffer.from(`${member.path}\0`), 0o644));
    }

    parts.push(
      block(
        member.long ? member.path.slice(0, 50) : member.path,
        type,
        isLink || type === '5' ? Buffer.alloc(0) : data,
        member.mode ?? (type === '5' ? 0o755 : 0o644),
        isLink ? String(member.data ?? '') : ''
      )
    );
  }

  return Buffer.concat([...parts, Buffer.alloc(1024)]);
}

/** A `.tgz`. */
export function tgz(members: readonly Member[]): Buffer {
  return gzipSync(tar(members));
}

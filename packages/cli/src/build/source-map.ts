/**
 * Reading a position back through a source map (SIG-1368).
 *
 * A transform is handed what the transforms before it wrote, so a diagnostic it locates in that
 * text names a line the author never wrote: the declarations fold deletes a command's lines before
 * the reads fold parses what is left, and the template compile runs before both. Rolldown hands a
 * transform the map from its input back to the file on disk, and this reads it.
 *
 * Only a lookup, and written here rather than taken from a package: the toolchain decodes a map
 * only when a build has already failed, and a decoder is the few dozen lines below.
 */

/** A position, one-based in both halves, the way a diagnostic carries it. */
export interface MappedPosition {
  readonly column: number;
  readonly line: number;
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const DIGIT = new Map([...BASE64].map((char, index) => [char, index]));

/**
 * Decodes one line's segments of a `mappings` string, carrying the running source fields across
 * lines as the format requires.
 *
 * @param mappings - The map's `mappings`.
 * @param upTo - The zero-based generated line to stop after.
 * @returns The segments of that line, each `[generatedColumn, source, line, column]`, absolute.
 */
function segmentsOf(mappings: string, upTo: number): number[][] {
  // source, original line, original column and name are relative to the previous segment
  // anywhere in the map; the generated column starts again at 0 on every line
  const running = [0, 0, 0, 0];
  let line = 0;
  let current: number[][] = [];

  for (const text of mappings.split(';')) {
    current = [];
    let column = 0;

    for (const segment of text.split(',')) {
      if (!segment) {
        continue;
      }

      const fields: number[] = [];
      let value = 0;
      let shift = 0;
      for (const char of segment) {
        const digit = DIGIT.get(char);
        if (digit === undefined) {
          return [];
        }
        value += (digit & 31) << shift;
        if (digit & 32) {
          shift += 5;
          continue;
        }
        fields.push(value & 1 ? -(value >>> 1) : value >>> 1);
        value = 0;
        shift = 0;
      }

      column += fields[0] ?? 0;
      if (fields.length >= 4) {
        for (let i = 0; i < 4; i++) {
          running[i]! += fields[i + 1] ?? 0;
        }
        current.push([column, running[0]!, running[1]!, running[2]!]);
      }
    }

    if (line === upTo) {
      return current;
    }
    line++;
  }

  return [];
}

/**
 * Where a position in a transform's input was in the file the author wrote.
 *
 * The nearest segment at or before the column decides it, and the distance past that segment is
 * carried over, which is exact over text no transform touched: a fold's map is `hires`, so every
 * character it kept has a segment of its own.
 *
 * @param map - The combined map from the transform's input back to the original.
 * @param at - The position in the transform's input, one-based.
 * @returns The position in the original, or `undefined` where the map says nothing about that
 * line: a line a transform wrote, which has no place in the file to name.
 */
export function originalPosition(
  map: { readonly mappings: string },
  at: MappedPosition
): MappedPosition | undefined {
  const segments = segmentsOf(map.mappings, at.line - 1);
  const column = at.column - 1;

  let nearest: number[] | undefined;
  for (const segment of segments) {
    if (segment[0]! > column) {
      break;
    }
    nearest = segment;
  }

  if (!nearest) {
    return undefined;
  }

  return { column: nearest[3]! + (column - nearest[0]!) + 1, line: nearest[2]! + 1 };
}

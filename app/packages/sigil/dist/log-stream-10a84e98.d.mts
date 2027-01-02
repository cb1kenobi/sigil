interface StreamWrapper {
  /**
   * Finishes the stream: whatever was held back is wrapped and returned.
   *
   * @returns The remaining lines.
   */
  end(): string[];
  /**
   * Takes the next chunk.
   *
   * @param chunk - Text, cut anywhere: between words, inside one, inside a
   *   sequence.
   * @returns The lines that are now final, in order. Often none.
   */
  push(chunk: string): string[];
}
/**
 * A wrapper for chunks.
 *
 * @param width - The column to wrap at, or `Infinity` for no wrapping, in which
 *   case a line ends where the text says it does.
 * @returns The wrapper.
 */
declare function createStreamWrapper(width: number): StreamWrapper;
export { createStreamWrapper as n, StreamWrapper as t };
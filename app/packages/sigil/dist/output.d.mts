/**
 * Whether an error from writing to a stream is the reader having gone away.
 *
 * The one answer to that question, so that a program which writes to
 * `process.stdout` itself and one that writes through a terminal agree on which
 * errors are the far end leaving and which are a real fault. The terminal's own
 * listener swallows every error, as best-effort output should; a program whose
 * output matters attaches one that returns when this says `true` and rethrows
 * when it says `false`, which is how `mycli > file` on a full disk (`ENOSPC`)
 * stays a failure while `mycli | head -1` does not.
 *
 * `EIO` is the one code that depends on **what was written to**, which is why the
 * stream is an argument. A terminal that hung up -- an ssh connection dropped, a
 * window closed -- fails the next write `EIO`, and that is the reader leaving as
 * much as `EPIPE` is. On a file `EIO` is the disk failing, and on a pipe it is not
 * a thing a reader leaving produces, so for those it stays a real fault and is
 * thrown. With no stream to ask about it is thrown too.
 *
 * @param err - Whatever a write threw or a stream emitted.
 * @param stream - The stream it came from, when the caller has it.
 * @returns `true` for `EPIPE` and its relatives, and for `EIO` on a TTY.
 */
export declare function isStreamGone(err: unknown, stream?: {
  readonly isTTY?: boolean;
}): boolean;
/** Only what a guard asks of a stream. */
export interface GuardableStream {
  readonly isTTY?: boolean;
  listeners?(event: "error"): readonly unknown[];
  on?(event: "error", listener: (err: unknown) => void): unknown;
}
/**
 * Lets a reader that has gone away end a program's output quietly.
 *
 * One listener on each stream, attached once however many times this is called
 * and however many copies of the runtime call it, which is what lets a nested
 * `main()` ask again without stacking. It returns when `isStreamGone()` says the
 * reader left, and **throws anything else** from the listener -- which is the
 * uncaught exception it was before the guard existed, so a real fault
 * (`ENOSPC`, `EFBIG`) still fails the program rather than exiting 0 over a
 * cut-off file. That is the difference from the terminal's listener, which
 * swallows every error because its output is best-effort.
 *
 * The listener is never taken off: a program's lifetime is the guard's, and the
 * `EPIPE` for the last write arrives after `main()` has resolved. What it does
 * not touch is the exit code: later writes land nowhere, nothing is printed, and
 * the code is whatever the command's own result was.
 *
 * @param streams - What to guard. Defaults to `process.stdout` and
 * `process.stderr`.
 */
export declare function guardOutput(streams?: readonly GuardableStream[]): void;
/** Writes some bytes from an offset, and says how many were taken: `fs.writeSync()`'s shape. */
export type WriteBytes = (bytes: Uint8Array, offset: number) => number;
/**
 * Writes every byte, or throws.
 *
 * @param text - What to write.
 * @param write - The sink, which may take fewer bytes than it was offered.
 * @throws When the sink refuses a write, or takes none of it.
 */
export declare function writeFully(text: string, write: WriteBytes): void;
/**
 * Writes to a stream, and throws if the stream is the process's own output, is a
 * file, and not all of it landed.
 *
 * Only `process.stdout` and `process.stderr` take the checked path. Any other
 * stream -- a pipe, a terminal, a stream whose `write` was replaced, a stream with
 * no descriptor, and a stream the caller opened, an `fs.WriteStream` included --
 * is `stream.write()`, unchanged: it owns its queue and its position, so the text
 * lands in order and where the stream says. What such a stream does about a short
 * write is its own, and arrives as its `error` event rather than as a throw here.
 * For the process's own file the text goes through the descriptor, whole.
 *
 * @param stream - Where to write: `process.stdout` for a document, and
 * `process.stderr` for a diagnostic, since `2> log` is a file as much as `> out`.
 * @param text - What to write.
 * @throws When part of the text did not land.
 */
export declare function writeTo(stream: {
  readonly fd?: unknown;
  write(text: string): unknown;
}, text: string): void;
/**
 * Writes to stdout, and throws if all of it did not land.
 *
 * What `main()` writes its help, its `--version` and a command's serialized
 * output through, and what a program that prints a document of its own should
 * use in place of `process.stdout.write()` when the document is data -- a
 * cut-off JSON file that exited 0 fails somewhere else, later.
 *
 * Inside a `main()` call that was handed a `stdout`, it writes there instead, so a
 * command that prints its result through this is captured with the rest of the
 * run by a host that asked for it (SIG-745). A bare `process.stdout.write()` is
 * not, which is the reason to prefer this.
 *
 * @param text - The text.
 * @throws When part of the text did not land.
 */
export declare function writeOut(text: string): void;
/**
 * What a piece of long-running work says about itself (SIG-722).
 *
 * A progress bar reports where it is and of how much; a spinner has no measure,
 * so it reports its message and a count of its updates as the progress. Nothing
 * here draws: this is for a reader that is not a terminal -- an MCP server
 * forwarding a tool call's progress to its client -- and it is told whatever the
 * terminal is, quiet runs included, because a report is not output.
 */
export interface ProgressUpdate {
  /** What the work is doing, where it says. */
  readonly message?: string;
  /** How far along, in units of `total`, or a count of updates where there is none. */
  readonly progress: number;
  /** What `progress` is counting towards, where the work knows. */
  readonly total?: number;
}
/** A reader of {@link ProgressUpdate}s. */
export type ProgressObserver = (update: ProgressUpdate) => void;
/**
 * Hears every progress report in this process until the returned function is
 * called.
 *
 * @param observer - Told each report.
 * @returns What stops it hearing them.
 */
export declare function observeProgress(observer: ProgressObserver): () => void;
/**
 * Tells every observer about a piece of work's progress.
 *
 * An observer that throws is skipped and the rest are still told: the report is
 * a side channel of the work, and a reader failing must not fail the work it was
 * reading about.
 *
 * @param update - The report.
 */
export declare function reportProgress(update: ProgressUpdate): void;
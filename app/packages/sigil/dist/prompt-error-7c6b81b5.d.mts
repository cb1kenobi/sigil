import { t as CLIError } from "./cli-error-30545554.mjs";
/**
 * Thrown when a prompt cannot be answered, rather than returning a value that
 * looks like an answer.
 *
 * The two ways that happens are different in kind and both matter:
 * `aborted` is somebody pressing Ctrl-C, and not aborted is a prompt reached
 * where there is nobody to ask -- a pipeline, a CI job, a `cron` entry. The
 * second is the one worth failing loudly for: a prompt that waits forever on a
 * stdin that will never produce a keystroke is a hung build with no explanation.
 */
declare class PromptError extends CLIError {
  /** `true` when the person pressed Ctrl-C or Ctrl-D. */
  aborted: boolean;
  constructor(message: string, aborted?: boolean);
}
export { PromptError as t };
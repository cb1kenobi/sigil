/**
 * Types off, nothing compiled: `node:module`'s `stripTypeScriptTypes()`.
 *
 * It is experimental in every Node this repository supports, and says so on its first
 * use -- see `quiet.ts` for why that one message is not shown here. What the stripper
 * replaces a type with is spaces, so a character is where it was.
 */

import { quietExperimental } from './quiet.ts';
import { stripTypeScriptTypes } from 'node:module';

/** What a TypeScript line did wrong, said the way this REPL says it. */
export class TypeScriptError extends Error {
  override name = 'TypeScriptError';
}

/**
 * Takes the types out of some TypeScript.
 *
 * @param code - TypeScript.
 * @returns JavaScript, the same length, with every character where it was.
 * @throws {TypeScriptError} For syntax the stripper cannot erase -- an `enum`, a
 *   namespace with a body, a parameter property.
 * @throws {SyntaxError} For a line that is not TypeScript, with the stripper's error as its `cause`.
 */
export function strip(code: string): string {
  quietExperimental();
  try {
    return stripTypeScriptTypes(code);
  } catch (error) {
    const { code: name, message } = error as { code?: string; message: string };
    if (name === 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX') {
      throw new TypeScriptError(
        `${message.replace(/ in strip-only mode$/, '')}. Types are stripped here and nothing is compiled, ` +
          `so syntax that has to emit code (an enum, a namespace with a body, a parameter ` +
          `property) cannot run: a const object does for an enum.`
      );
    }
    if (name === 'ERR_INVALID_TYPESCRIPT_SYNTAX') {
      // the stripper's own error is kept: its stack is the one place it says where
      throw new SyntaxError(message, { cause: error });
    }
    throw error;
  }
}

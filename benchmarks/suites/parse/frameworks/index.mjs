import * as cac from './cac.mjs';
import * as citty from './citty.mjs';
import * as clipanion from './clipanion.mjs';
import * as commander from './commander.mjs';
import { tokenizers } from './floor.mjs';
import * as parseargs from './parseargs.mjs';
import * as sigil from './sigil.mjs';
import * as yargs from './yargs.mjs';

/**
 * The frameworks, in the order a result lists them: Commander first, because it
 * is the headline comparison, then sigil, then the others.
 */
export const frameworks = [commander, sigil, yargs, cac, citty, clipanion, parseargs];

/** The tokenizers that make the floor: minimist, mri and yargs-parser. */
export { tokenizers };

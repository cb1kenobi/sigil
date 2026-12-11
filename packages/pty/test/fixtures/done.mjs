// A host that runs a child under a pty to its end and then has nothing left to do, so
// it exits only if the pty let go of everything it held. It prints the exit first.
import { spawn } from '@ttylabs/pty';
import { fileURLToPath } from 'node:url';

const pty = spawn(process.execPath, [fileURLToPath(new URL('flood.mjs', import.meta.url)), '1']);
const exit = await pty.exited;
process.stdout.write(`${JSON.stringify(exit)}\n`);

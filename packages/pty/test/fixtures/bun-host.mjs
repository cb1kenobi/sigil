// Run by `bun`: what `spawn()` does under Bun, measured and printed as one JSON object for
// the test to read. The children are run by the node named in the first argument, so the
// only thing under Bun is the host -- which is what decides the backend.
import { spawn } from '@ttylabs/pty';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const node = process.argv[2];
const fixture = (name) => fileURLToPath(new URL(name, import.meta.url));
const windows = process.platform === 'win32';

/** Reads a pty's output as text, and waits for a word in it. */
function read(pty) {
  const decoder = new TextDecoder();
  const state = { chunks: [], text: '' };
  pty.onData((data) => {
    state.chunks.push(data);
    state.text += decoder.decode(data, { stream: true });
  });
  state.until = async (words) => {
    const deadline = Date.now() + 10_000;
    while (!state.text.includes(words)) {
      if (Date.now() > deadline) {
        throw new Error(`Never saw ${JSON.stringify(words)} in ${JSON.stringify(state.text)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };
  return state;
}

const result = {};

const report = spawn(node, [fixture('report.mjs')], { cols: 70, rows: 20 });
const out = read(report);
await out.until('"term"');
report.resize(100, 40);
await out.until('"resized"');
report.write('hé');
await out.until('"read"');
report.write(new TextEncoder().encode('q'));
result.report = {
  bytes: out.chunks.every((chunk) => chunk instanceof Uint8Array),
  exit: await report.exited,
  text: out.text,
};

// TERM cannot be removed or emptied, which node-pty does on its own and Bun does not
result.term = [];
for (const term of [undefined, '']) {
  const pty = spawn(node, [fixture('report.mjs')], { env: { TERM: term } });
  const text = read(pty);
  await text.until('"term"');
  pty.write('q');
  await pty.exited;
  result.term.push(/"term":("[^"]*"|null)/.exec(text.text)?.[1]);
}

const flood = spawn(node, [fixture('flood.mjs'), '300000']);
let bytes = 0;
flood.onData((data) => {
  bytes += data.length;
});
const floodExit = await flood.exited;
result.flood = { atExit: bytes, exit: floodExit };

const waiting = spawn(node, [fixture('wait.mjs')]);
// Bun has the pid when the spawn returns, so there is nothing to wait for
const pidAtSpawn = waiting.pid;
await read(waiting).until('ready');
result.pid = { at: pidAtSpawn, started: await waiting.started };
waiting.kill();
result.kill = await waiting.exited;
try {
  waiting.write('x');
  waiting.resize(10, 10);
  waiting.kill();
  result.afterExit = 'ignored';
} catch (e) {
  result.afterExit = String(e);
}

if (windows) {
  // a line for cmd.exe reaches it with its quotes, rather than each with a backslash before it
  const verbatim = spawn('cmd.exe', ['/d', '/s', '/c', '"echo "C:\\My Dir\\pkg" & echo second"'], {
    windowsVerbatimArguments: true,
  });
  const text = read(verbatim);
  await text.until('second');
  await verbatim.exited;
  result.verbatim = text.text;
}

try {
  spawn('sigil-pty-no-such-command');
  result.refused = null;
} catch (e) {
  result.refused = { code: e.code, syscall: e.syscall };
}

// a write and a resize on every turn of the loop while a child exits, and a kill on every
// other run, which Bun can answer with `Terminal is closed` before `exited` resolves. On
// Windows at the pace of keys and for a while, as spawn.test.ts says why
result.exiting = [];
for (let run = 0; run < (windows ? 4 : 10); run++) {
  const pty = spawn(node, [fixture('flood.mjs'), '10']);
  let done = false;
  const exited = pty.exited.then(() => {
    done = true;
  });
  const until = Date.now() + 1500;
  try {
    while (!done && Date.now() < until) {
      pty.write('x');
      pty.resize(81, 25);
      if (run % 2 === 1) {
        pty.kill();
      }
      await new Promise((resolve) => (windows ? setTimeout(resolve, 20) : setImmediate(resolve)));
    }
  } catch (e) {
    result.exiting.push(String(e));
  }
  await exited;
}

// node-pty has no business being loaded under Bun, and the require cache says whether it was
result.nodePty = Object.keys(createRequire(import.meta.url).cache).filter((path) =>
  path.includes('node-pty')
);
result.windows = windows;

process.stdout.write(`${JSON.stringify(result)}\n`);

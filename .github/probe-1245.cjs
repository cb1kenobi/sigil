// Temporary probe for SIG-1245: when after the child's pid is gone does a write stop being echoed?
const pty = require('/home/runner/work/sigil/sigil/packages/pty/node_modules/@lydell/node-pty');
const pause = new Int32Array(new SharedArrayBuffer(4));
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; } };
async function trial(delayMs, mode) {
  const p = pty.spawn(process.execPath, ['/home/runner/work/sigil/sigil/packages/pty/test/fixtures/flood.mjs', '10'], { name: 'xterm', cols: 80, rows: 24, env: process.env, encoding: null });
  let text = '';
  p.onData((d) => { text += Buffer.from(d).toString(); });
  const exited = new Promise((r) => p.onExit(r));
  const start = Date.now();
  while (!gone(p.pid) && Date.now() < start + 10000) Atomics.wait(pause, 0, 0, 1);
  if (delayMs > 0) Atomics.wait(pause, 0, 0, delayMs);
  if (mode === 'sync') { p.write('zz\r'); }
  else { await new Promise((r) => setImmediate(r)); p.write('zz\r'); }
  await exited;
  await new Promise((r) => setTimeout(r, 100));
  return text.includes('zz');
}
(async () => {
  for (const mode of ['sync', 'afterTick']) {
    for (const delay of [0, 1, 3, 10, 50]) {
      let echoed = 0; const n = 100;
      for (let i = 0; i < n; i++) if (await trial(delay, mode)) echoed++;
      console.log(`mode=${mode} delay=${delay}ms echoed=${echoed}/${n}`);
    }
  }
})();

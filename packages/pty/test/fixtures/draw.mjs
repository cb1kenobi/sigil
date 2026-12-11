// A child that draws the way a full-screen program does: it clears the screen, asks
// the terminal where the cursor is and waits for the answer, writes a word whose
// multi-byte character is split across two writes, and redraws a line in place.
process.stdin.setRawMode(true);
const out = (s) => process.stdout.write(s);
out('\x1b[2J\x1b[H');
process.stdin.once('data', (reply) => {
  out(`answered ${JSON.stringify(String(reply))}\r\n`);
  const e = Buffer.from('é');
  out(Buffer.concat([Buffer.from('caf'), e.subarray(0, 1)]));
  setTimeout(() => {
    out(e.subarray(1));
    out('\r\nprogress 10%\x1b[2K\rprogress 100%\r\n');
    process.stdin.once('data', () => process.exit(0));
  }, 50);
});
out('\x1b[6n');

/**
 * A program that draws its first screen, asks the terminal where its cursor is, and draws the rest
 * of its first screen a moment after the answer -- as `08-scroll.js` does, for an inline canvas
 * cannot lay out a mouse report until it has been told. A canvas gives up on the question after a
 * while, as this does after a tenth of a second, and says so. `test/demo-sessions.test.ts` records it.
 */
process.stdout.write('first screen\n\u001b[6n');
let answered = false;
const gaveUp = setTimeout(() => process.stdout.write('timed out\n'), 100);
process.stdin.on('data', (chunk) => {
  // the answer is a cursor position report, which ends in an `R`
  if (!answered && String(chunk).endsWith('R')) {
    answered = true;
    clearTimeout(gaveUp);
    setTimeout(() => process.stdout.write('located\n'), 80);
  }
});

// A program that animates: a counter redrawn every 20 ms, so its output is never
// quiet, with a line of text that is on the screen from the first frame.
let n = 0;
process.stdout.write('loaded ok\r\n');
setInterval(() => process.stdout.write(`\x1b[2;1Htick ${n++}`), 20);
setTimeout(() => process.exit(0), 60_000);

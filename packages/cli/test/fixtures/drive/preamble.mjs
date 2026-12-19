// What ConPTY writes before a program has drawn anything -- a clear, the cursor
// homed and a title -- and then, 800 ms later, the program's own screen. Written
// out here so the rule it tests is checked on every platform, not only Windows.
process.stdout.write('\x1b[2J\x1b[H\x1b]0;preamble\x07');
setTimeout(() => process.stdout.write('drawn at last\r\n'), 800);
setTimeout(() => process.exit(0), 60_000);

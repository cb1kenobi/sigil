// One frame in two writes, marked as one with synchronized output: the second half
// is 300 ms behind, far past the quiet a wait for text asks for.
process.stdout.write('\x1b[?2026htop half\r\n');
setTimeout(() => process.stdout.write('bottom half\x1b[?2026l'), 300);
setTimeout(() => process.exit(0), 60_000);

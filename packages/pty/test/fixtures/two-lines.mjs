// Writes a line, and another a moment later, so that they arrive as two reads at the least
process.stdout.write('one\r\n');
setTimeout(() => process.stdout.write('two\r\n'), 300);

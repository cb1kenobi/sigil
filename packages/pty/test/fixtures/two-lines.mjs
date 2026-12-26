// Writes a line, and another once it has read one, so that the two are never read as one
process.stdout.write('one\r\n');
process.stdin.once('data', () => process.stdout.write('two\r\n', () => process.exit(0)));

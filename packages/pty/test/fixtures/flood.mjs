// Writes a lot and exits at once, so that an exit reported before the output has
// all been read loses the end of it. The count is the first argument.
const count = Number(process.argv[2] ?? 300000);
process.stdout.write(`${'x'.repeat(count)}END`);
process.exit(3);

// A child that reports what its terminal looks like from the inside, as one JSON line
// per event: how it started, each resize, and each key. `q` ends it with code 7.
const say = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);

// raw before the report, which is what a test waits for before it types: a key that
// arrived first would be echoed by the line discipline into the middle of a report
process.stdin.setRawMode(true);

say({
  colorterm: process.env.COLORTERM ?? null,
  columns: process.env.COLUMNS ?? null,
  rows: process.stdout.rows,
  cols: process.stdout.columns,
  stdin: process.stdin.isTTY === true,
  stdout: process.stdout.isTTY === true,
  term: process.env.TERM ?? null,
});
process.stdout.on('resize', () => say({ resized: [process.stdout.columns, process.stdout.rows] }));
process.stdin.on('data', (data) => {
  const text = String(data);
  say({ read: text });
  if (text.includes('q')) {
    process.exit(7);
  }
});

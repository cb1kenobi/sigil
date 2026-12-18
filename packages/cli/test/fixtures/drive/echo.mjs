// A program for `sigil mcp` to drive. It reads its terminal raw, so what a test
// types is what it sees and nothing is echoed back by the line discipline, and
// it says what it learns on a line of its own: the size it started at, each
// resize, each line typed, and what ends it.
//
//   <text> Enter   ->  got:<text>
//   quit <n> Enter ->  exits with code n
//   Ctrl-C         ->  ^C seen, and exits with code 7
process.stdin.setRawMode(true);

const say = (text) => process.stdout.write(`${text}\r\n`);
say(`ready ${process.stdout.columns}x${process.stdout.rows}`);
process.stdout.on('resize', () => say(`size ${process.stdout.columns}x${process.stdout.rows}`));

let line = '';
process.stdin.on('data', (data) => {
  for (const char of String(data)) {
    if (char === '\x03') {
      say('^C seen');
      process.exit(7);
    } else if (char === '\r') {
      const quit = /^quit (\d+)$/.exec(line);
      if (quit) {
        process.exit(Number(quit[1]));
      }
      say(`got:${line}`);
      line = '';
    } else if (char >= ' ') {
      line += char;
    }
  }
});

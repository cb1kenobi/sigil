/**
 * The inputs every primitive is timed on, and the one place they are written.
 *
 * Committed, not generated at run time from anything that can move: the short
 * and the long text are literals, the styled ones are built from escapes that
 * are written out by hand here (a corpus made with sigil's own styler would
 * measure sigil on sigil's output), and the log is made by a seeded generator
 * whose output `primitives.test.mjs` pins by hash, so a change to it is a
 * decision and not a drift.
 *
 * A character a diff cannot show is always an escape: `\u200d` between the
 * emoji it joins, `\ufe0f` after the one it selects, `\u001b` for the
 * terminal's own.
 */

const ESC = '\u001b';
/** One SGR sequence. */
const sgr = (/** @type {string} */ codes) => `${ESC}[${codes}m`;
/** An OSC 8 hyperlink, closed with ST as `ansi.link()`-style writers do. */
const link = (/** @type {string} */ uri, /** @type {string} */ text) =>
  `${ESC}]8;;${uri}${ESC}\\${text}${ESC}]8;;${ESC}\\`;

/** Plain ASCII, one line: a usage line, which is most of what a help screen holds. */
export const short = 'Usage: mycli build [options] <entry> [--out <dir>] [--watch]';

const sentences = [
  'Builds the app described by the manifest in the current directory and writes the result to',
  'the output directory. Every command module is read without being run, so a build never',
  'executes the code it is about to ship, and a module that cannot be read is reported with its',
  'path and the reason rather than skipped. The type check uses the same tsconfig the app uses,',
  'which means a build agrees with the check run in CI by construction and not by coincidence.',
  'Pass --watch to build again whenever a source file changes, and --minify to shrink the bundle;',
  'a sourcemap is written beside it unless sigil.json says otherwise. Options may come before or',
  'after the command, and a value that starts with a dash is taken as a value when the option',
  'before it expects one. Run the command with --help for the full list, or read the reference',
  'generated from the schema, which is checked in beside the code and rebuilt on every release.',
];

/** Plain ASCII, one long line: a description as a help screen has it. */
export const paragraph = sentences.join(' ');

/** The same text as ten lines, which is how a file or a pasted block holds it. */
export const multiline = sentences.join('\n');

/**
 * Nested SGR, the way a program that composes styles writes it: bold inside
 * color, a 256-color and a truecolor, a background, a reset in the middle and a
 * close that ends one attribute and not the rest.
 */
export const nested = [
  sgr('1;38;2;255;100;0'),
  'error',
  sgr('22;39'),
  ': ',
  sgr('38;5;39'),
  'the ',
  sgr('4'),
  'build',
  sgr('24'),
  ' could not read ',
  sgr('48;2;40;40;40;38;2;200;200;200'),
  ' ./commands/deploy.ts ',
  sgr('0'),
  ' and went on with ',
  sgr('1'),
  sgr('3'),
  sgr('33'),
  'the other ',
  sgr('4'),
  'fifty-nine',
  sgr('0'),
  ' commands, which ',
  sgr('2'),
  'is',
  sgr('22'),
  ' what ',
  sgr('7'),
  '--keep-going',
  sgr('27'),
  ' means.',
].join('');

/** OSC 8 hyperlinks: one bare, one inside color, in a line that has to wrap. */
export const hyperlinks = [
  'See ',
  link('https://example.com/docs/reference/commands', 'the command reference'),
  ' for every option, or ',
  sgr('34;4'),
  link('https://example.com/docs/guides/getting-started', 'the getting started guide'),
  sgr('0'),
  ' if this is your first app. Both are generated from the schema, so they are never out of date.',
].join('');

/** Chinese, Japanese and Korean, with ASCII among it: every column of it is a decision. */
export const cjk = [
  '构建应用程序并将结果写入输出目录。',
  'アプリケーションをビルドして、結果を出力ディレクトリに書き込みます。',
  '애플리케이션을 빌드하고 결과를 출력 디렉터리에 씁니다.',
  ' Pass --watch to rebuild: 変更を監視する (watch) / 监视更改 / 변경 사항 감시.',
].join(' ');

/**
 * Emoji that are one glyph made of several code points: a ZWJ family, a
 * profession, flags, a keycap, a skin tone, and a heart and a sun that need
 * their variation selector to be emoji at all.
 */
export const emoji = [
  'Team \u{1F468}\u200d\u{1F469}\u200d\u{1F467}\u200d\u{1F466} shipped',
  '\u{1F469}\u{1F3FD}\u200d\u{1F4BB} fixed it,',
  '\u{1F1EF}\u{1F1F5}\u{1F1FA}\u{1F1F8}\u{1F1E9}\u{1F1EA} flags,',
  '1\ufe0f\u20e3 keycap,',
  '\u{1F44D}\u{1F3FD} approved,',
  '❤\ufe0f and ☀\ufe0f stay, ❤ and ☀ are text',
  'until selected.',
].join(' ');

/**
 * A small seeded generator, so the log is the same on every machine and every run.
 *
 * @param {number} seed
 * @returns {() => number} Numbers in `[0, 1)`.
 */
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LEVELS = [
  ['INFO', '32'],
  ['INFO', '32'],
  ['INFO', '32'],
  ['DEBUG', '90'],
  ['WARN', '33'],
  ['ERROR', '1;31'],
];
const METHODS = ['GET', 'GET', 'GET', 'POST', 'PUT', 'DELETE'];
const PATHS = ['/api/items', '/api/users', '/api/orders', '/healthz', '/static/app.js', '/login'];
const STATUSES = [200, 200, 200, 201, 204, 301, 404, 500];
/** Now and then a name that is not ASCII, as a real log has. */
const NAMES = ['alice', 'bob', '山田太郎', '김민수', 'Zoë', 'carol'];

/**
 * A server log: timestamp, a colored level, a worker, a request and a duration.
 *
 * @param {number} [lines] - How many lines. Ten thousand by default.
 * @returns {string[]} The lines, without their newlines.
 */
export function makeLog(lines = 10_000) {
  const random = mulberry32(0x5167);
  const pick = (/** @type {readonly any[]} */ list) => list[Math.floor(random() * list.length)];
  const start = Date.UTC(2026, 11, 18, 9, 0, 0);
  const out = [];
  for (let i = 0; i < lines; i++) {
    const [level, color] = pick(LEVELS);
    const at = new Date(start + i * 137).toISOString();
    const path = `${pick(PATHS)}/${Math.floor(random() * 5000)}`;
    out.push(
      `${at} ${sgr(color)}${level.padEnd(5)}${sgr('39;22')} [worker-${Math.floor(random() * 8)}] ` +
        `${pick(METHODS)} ${path} ${pick(STATUSES)} ${Math.floor(random() * 900)}ms user=${pick(NAMES)}`
    );
  }
  return out;
}

/** The log, one line per element. */
export const logLines = makeLog();

/** The log as one string, as a file read from disk would be. */
export const log = logLines.join('\n');

/** Every input by name, which is what a scenario's name refers to. */
export const inputs = { short, paragraph, multiline, nested, hyperlinks, cjk, emoji, log };

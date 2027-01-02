2:"$Sreact.fragment"
3:"/_next/static/chunks/048-r9k50-o2v.js"
4:I[75682,["$3"],"default"]
5:I[84733,["$3"],"default"]
e:"/_next/static/chunks/361lmbk68xtso.js"
f:"/_next/static/chunks/166nq1_isl17h.js"
10:I[9577,["$e","$f"],"Halftone"]
11:I[91002,["$e","$f"],""]
1a:"ViewportBoundary"
1b:I[48291,["$3"],"$1a"]
1c:"MetadataBoundary"
1d:I[48291,["$3"],"$1c"]
1e:"$Sreact.suspense"
1f:I[25165,["$3"],"IconMark"]
7:X
7:C
8:X
d:[["children",{"s":"__PAGE__","h":160,"d":{"r":["$","$2","c",{"children":[["$","div",null,{"className":"flex flex-1 flex-col","children":[["$","div",null,{"className":"relative overflow-hidden border-b border-line ","children":[["$","$L10",null,{"variant":"sweep"}],["$","div",null,{"className":"layout-page relative flex flex-col gap-4 pt-9 pb-10 sm:pt-12 sm:pb-12","children":[["$","nav",null,{"aria-label":"Breadcrumb","children":["$","ol",null,{"className":"flex flex-wrap items-center gap-x-1.5 font-mono text-[13px] text-fg-body","children":[["$","li","Examples",{"className":"flex items-center gap-x-1.5","children":[null,["$","$L11",null,{"href":"/examples","className":"hover:text-brand","children":"Examples"}]]}],["$","li","Components",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","$L11",null,{"href":"/examples#demos-components","className":"hover:text-brand","children":"Components"}]]}],["$","li","log",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","span",null,{"aria-current":"page","children":"log"}]]}]]}]}],[["$","h1",null,{"className":"font-mono text-[30px] leading-[1.1] font-bold tracking-[-0.02em] break-words text-fg-strong sm:text-[44px]","children":"log"}],["$","p",null,{"className":"lede-docs max-w-[40em]","children":[["$","$2","0",{"children":"Leveled status lines: a glyph, a colour and a message, written to stderr."}]]}],["$","p",null,{"className":"flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-fg-body","children":[["$","code",null,{"className":"font-mono","children":"demos/components/16-log.js"}],["$","a",null,{"className":"text-link hover:text-brand","href":"https://github.com/ttylabs/sigil/blob/main/demos/components/16-log.js","rel":"noreferrer","target":"_blank","children":"Source on GitHub"}]]}]]]}]]}],["$","div",null,{"className":"layout-page pb-24","children":["$","div",null,{"className":"max-w-[820px]","children":[["$","section",null,{"aria-labelledby":"what","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"what","children":"What it shows"}],["$","div",null,{"className":"mt-4","children":["$","div",null,{"className":"prose-sigil min-w-0 max-w-[44rem]","children":[["$","p","p-0",{"children":["This is not the ",["$","code","code-0",{"children":"DEBUG"}]," logger. That one says nothing unless asked; this is\nwhat a command tells the person running it, so it speaks by default -- and it\nspeaks on ",["$","strong","strong-0",{"children":"stderr"}],", because a command's ",["$","code","code-1",{"children":"run()"}]," returns data for a serializer\nto print on stdout and a status line there would land in the middle of\n",["$","code","code-2",{"children":"mycli --format json | jq"}],"."]}],"\n",["$","p","p-1",{"children":["A line takes fields after its message -- ",["$","code","code-0",{"children":"log.info('Deployed', { host, ms })"}],"\nis ",["$","code","code-1",{"children":"Deployed host=a.example.com ms=412"}]," -- so it can be grepped and read by a\ntool. A value with a blank in it is quoted, and one with a line break or a\ncontrol character has it escaped, so a field cannot start a second line.\n",["$","code","code-2",{"children":"createLog({ timestamp: true })"}]," puts the time in front of every line."]}],"\n",["$","p","p-2",{"children":[["$","code","code-0",{"children":"log.stream.info()"}]," and its siblings take text that has not all arrived -- a\nmodel's tokens, a subprocess's pipe -- and wrap it as it comes: each line is\nwritten once it is final, and the last one waits for the word still growing."]}],"\n",["$","p","p-3",{"children":"A line printed while a spinner is running lands above it rather than through\nit. Needs a terminal on both ends to be live; piped, it replays the same calls\nagainst a screen model and prints what the screen would have shown."}]]}]}]]}],"$L12","$L13","$L14","$L15"]}]}]]}],["$L16","$L17"],"$L18"]}],"p":"$@19","v":null,"s":"$8"}}]]
b:[["children",{"s":{"n":"name","t":"d","k":"16-log","s":[]},"h":131168,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@c","v":"$7","s":"$8"},"c":"$Qd"}]]
9:[["children",{"s":{"n":"folder","t":"d","k":"components","s":[]},"h":393312,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@a","v":"$7","s":"$8"},"c":"$Qb"}]]
1:[["children",{"s":"examples","h":262208,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@6","v":"$7","s":"$8"},"c":"$Q9"}]]
0:{"t":{"t":{"s":"","h":262160,"c":"$Q1"},"h":{"r":["$","$2","h",{"children":[null,["$","$L1b",null,{"children":[["$","meta","0",{"charSet":"utf-8"}],["$","meta","1",{"name":"viewport","content":"width=device-width, initial-scale=1"}],["$","meta","2",{"name":"theme-color","content":"#0d0915"}]]}],["$","$L1d",null,{"children":[["$","div",null,{"hidden":true,"children":["$","$1e",null,{"name":"Next.Metadata","children":[["$","title","0",{"children":"log · Components · sigil"}],["$","meta","1",{"name":"description","content":"Leveled status lines: a glyph, a colour and a message, written to stderr."}],["$","meta","2",{"name":"application-name","content":"sigil"}],["$","link","3",{"rel":"manifest","href":"/manifest.webmanifest"}],["$","link","4",{"rel":"canonical","href":"https://sigil.ttylabs.dev/examples/components/16-log"}],["$","meta","5",{"property":"og:title","content":"log · Components · sigil"}],["$","meta","6",{"property":"og:description","content":"Leveled status lines: a glyph, a colour and a message, written to stderr."}],["$","meta","7",{"property":"og:url","content":"https://sigil.ttylabs.dev/examples/components/16-log"}],["$","meta","8",{"property":"og:site_name","content":"sigil"}],["$","meta","9",{"property":"og:locale","content":"en_US"}],["$","meta","10",{"property":"og:image","content":"https://sigil.ttylabs.dev/examples/components/16-log/opengraph-image?31478c84f20f030b"}],["$","meta","11",{"property":"og:image:type","content":"image/png"}],["$","meta","12",{"property":"og:image:width","content":"1200"}],["$","meta","13",{"property":"og:image:height","content":"630"}],["$","meta","14",{"property":"og:image:alt","content":"A sigil demo"}],["$","meta","15",{"property":"og:type","content":"website"}],["$","meta","16",{"name":"twitter:card","content":"summary_large_image"}],["$","meta","17",{"name":"twitter:title","content":"log · Components · sigil"}],["$","meta","18",{"name":"twitter:description","content":"Leveled status lines: a glyph, a colour and a message, written to stderr."}],["$","meta","19",{"name":"twitter:image","content":"https://sigil.ttylabs.dev/examples/components/16-log/opengraph-image?31478c84f20f030b"}],["$","meta","20",{"name":"twitter:image:alt","content":"A sigil demo"}],["$","meta","21",{"name":"twitter:image:type","content":"image/png"}],["$","meta","22",{"name":"twitter:image:width","content":"1200"}],["$","meta","23",{"name":"twitter:image:height","content":"630"}],["$","link","24",{"rel":"icon","href":"/favicon.ico?favicon.3s0lmfzjpnuz8.ico","sizes":"48x48","type":"image/x-icon"}],["$","link","25",{"rel":"icon","href":"/icon.svg?icon.043tsn8hmhm1z.svg","sizes":"any","type":"image/svg+xml"}],["$","link","26",{"rel":"apple-touch-icon","href":"/apple-icon.png?apple-icon.1o1i67hvsz906.png","sizes":"180x180","type":"image/png"}],["$","$L1f","27",{}]]}]}],null]}],["$","meta",null,{"name":"next-size-adjust","content":""}]]}],"p":"$@20","v":null,"s":"$8"}},"u":"$@21","b":"upoWMmG-Z4YikkNjvXUfe"}
22:I[32959,["$e","$f"],"CopyButton"]
59:I[48291,["$3"],"OutletBoundary"]
:HL["/_next/static/chunks/21zegx2_b0hd1.css","style"]
12:["$","section",null,{"aria-labelledby":"run","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"run","children":"Run it"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"The demos import the built package, so build once from a clone of the repository."}],["$","figure",null,{"aria-label":"How to run demos/components/16-log.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L22",null,{"label":"Copy the commands","text":"pnpm build\nnode demos/components/16-log.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"pnpm build"]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/components/16-log.js"]}]]}]]}],[["$","p",null,{"className":"mt-5 text-[15px] leading-[1.6] text-fg-body","children":"The header of the file lists these as well:"}],["$","figure",null,{"aria-label":"More ways to run demos/components/16-log.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L22",null,{"label":"Copy the commands","text":"node demos/components/16-log.js 2>/dev/null\nnode demos/components/16-log.js | cat"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/components/16-log.js 2>/dev/null",["$","span","2",{"className":"text-dim","children":"     <- nothing: it is all stderr"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/components/16-log.js | cat",["$","span","2",{"className":"text-dim","children":"           <- the same lines, replayed"}]]}]]}]]}]]]]}]
13:["$","section",null,{"aria-labelledby":"output","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"output","children":"What it prints"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"What the demo wrote when it was run with its output piped, which is how the demos are tested."}],["$","figure",null,{"aria-label":"What node demos/components/16-log.js printed","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L22",null,{"label":"Copy the commands","text":"node demos/components/16-log.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],["$","span","1",{"className":"text-dim","children":"node demos/components/16-log.js"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":["No terminal, so here is the screen those calls produced:"]}],["$","div","2",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","3",{"className":"min-h-[1lh] whitespace-pre ","children":["  | ❯ Installing dependencies"]}],["$","div","4",{"className":"min-h-[1lh] whitespace-pre ","children":["  | ℹ Using the lockfile from the last run"]}],["$","div","5",{"className":"min-h-[1lh] whitespace-pre ","children":["  | ⚠ left-pad is deprecated"]}],["$","div","6",{"className":"min-h-[1lh] whitespace-pre ","children":["  | ✔ Resolved 42 packages"]}],["$","div","7",{"className":"min-h-[1lh] whitespace-pre ","children":["  | ✔ Installed"]}],["$","div","8",{"className":"min-h-[1lh] whitespace-pre ","children":["  | ✖ Could not write the cache:"]}],["$","div","9",{"className":"min-h-[1lh] whitespace-pre ","children":["  |   permission denied"]}],["$","div","10",{"className":"min-h-[1lh] whitespace-pre ","children":["  |"]}],["$","div","11",{"className":"min-h-[1lh] whitespace-pre ","children":["  |   try running with --no-cache"]}],["$","div","12",{"className":"min-h-[1lh] whitespace-pre ","children":["  | A line with no level, and one with a symbol"]}],["$","div","13",{"className":"min-h-[1lh] whitespace-pre ","children":["  | of its own:"]}],["$","div","14",{"className":"min-h-[1lh] whitespace-pre ","children":["  | → see https://example.com/docs"]}],["$","div","15",{"className":"min-h-[1lh] whitespace-pre ","children":["  | ✔ Deployed host=a.example.com ms=412"]}],["$","div","16",{"className":"min-h-[1lh] whitespace-pre ","children":["  | ⚠ Rejected reason=\"bad input\\n✖ forged line\""]}],["$","div","17",{"className":"min-h-[1lh] whitespace-pre ","children":["  | ℹ Streams wrap as they go: a line leaves"]}],["$","div","18",{"className":"min-h-[1lh] whitespace-pre ","children":["  |   once the next word proves it is full, and"]}],["$","div","19",{"className":"min-h-[1lh] whitespace-pre ","children":["  |   a colour like this one is closed and"]}],["$","div","20",{"className":"min-h-[1lh] whitespace-pre ","children":["  |   reopened on each line it spans. Naïve"]}],["$","div","21",{"className":"min-h-[1lh] whitespace-pre ","children":["  |   日本語 text is measured by columns."]}],["$","div","22",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","23",{"className":"min-h-[1lh] whitespace-pre ","children":["The same four with ascii: true:"]}],["$","div","24",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","25",{"className":"min-h-[1lh] whitespace-pre ","children":["  | i info"]}],["$","div","26",{"className":"min-h-[1lh] whitespace-pre ","children":["  | + success"]}],["$","div","27",{"className":"min-h-[1lh] whitespace-pre ","children":["  | ! warn"]}],["$","div","28",{"className":"min-h-[1lh] whitespace-pre ","children":["  | x error"]}],"$L23","$L24","$L25","$L26","$L27","$L28"]}]]}]]]}]
29:T142c,/**
 * Leveled status lines: a glyph, a colour and a message, written to stderr.
 *
 *   node demos/components/16-log.js
 *   node demos/components/16-log.js 2>/dev/null     <- nothing: it is all stderr
 *   node demos/components/16-log.js | cat           <- the same lines, replayed
 *
 * This is not the `DEBUG` logger. That one says nothing unless asked; this is
 * what a command tells the person running it, so it speaks by default -- and it
 * speaks on **stderr**, because a command's `run()` returns data for a serializer
 * to print on stdout and a status line there would land in the middle of
 * `mycli --format json | jq`.
 *
 * A line takes fields after its message -- `log.info('Deployed', { host, ms })`
 * is `Deployed host=a.example.com ms=412` -- so it can be grepped and read by a
 * tool. A value with a blank in it is quoted, and one with a line break or a
 * control character has it escaped, so a field cannot start a second line.
 * `createLog({ timestamp: true })` puts the time in front of every line.
 *
 * `log.stream.info()` and its siblings take text that has not all arrived -- a
 * model's tokens, a subprocess's pipe -- and wrap it as it comes: each line is
 * written once it is final, and the last one waits for the word still growing.
 *
 * A line printed while a spinner is running lands above it rather than through
 * it. Needs a terminal on both ends to be live; piped, it replays the same calls
 * against a screen model and prints what the screen would have shown.
 */
import { createLog, createSpinner, log } from '@ttylabs/sigil/components';
import { createTestTerminal } from '@ttylabs/sigil/testing';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ESC = String.fromCharCode(0x1b);

// cut every four characters, so words, a colour and a multi-byte character are
// all split across chunks -- which is how an answer actually arrives
const ANSWER =
  `Streams wrap as they ${ESC}[1mgo${ESC}[22m: a line leaves once the next word ` +
  `proves it is full, and a colour like ${ESC}[36mthis one${ESC}[39m is closed and ` +
  'reopened on each line it spans. Naïve 日本語 text is measured by columns.';

/**
 * The answer, arriving in pieces.
 *
 * @param pause - How long to wait between pieces.
 */
async function* arriving(pause) {
  const bytes = new TextEncoder().encode(ANSWER);
  for (let at = 0; at < bytes.length; at += 4) {
    await pause(40);
    yield bytes.subarray(at, at + 4);
  }
}

/**
 * The calls, against whichever logger and spinner it is handed.
 *
 * @param logger - The logger.
 * @param spinner - A spinner on the same terminal.
 * @param pause - How long to stay on each step.
 */
async function scene(logger, spinner, pause) {
  logger.step('Installing dependencies');
  spinner.start('Resolving');
  await pause(500);

  // above the spinner, which keeps spinning underneath
  logger.info('Using the lockfile from the last run');
  await pause(300);
  logger.warn('left-pad is deprecated');
  await pause(300);
  spinner.succeed('Resolved 42 packages');

  logger.success('Installed');
  logger.error('Could not write the cache:\npermission denied\n\ntry running with --no-cache');
  logger.message('A line with no level, and one with a symbol of its own:');
  logger.message('see https://example.com/docs', { symbol: '→' });

  // fields follow the message, dimmed; a value cannot forge a line of its own
  logger.success('Deployed', { host: 'a.example.com', ms: 412 });
  logger.warn('Rejected', { reason: 'bad input\n✖ forged line' });

  // bytes, cut mid-character: the stream puts them back together
  await logger.stream.info(arriving(pause));
}

if (process.stdout.isTTY && process.stderr.isTTY) {
  await scene(log, createSpinner(), sleep);
  createLog({ timestamp: true }).info('Done', { stamped: 'with the local time' });
} else {
  const ui = createTestTerminal({ columns: 44, rows: 20 });
  const logger = createLog({ terminal: ui.terminal });
  const spinner = createSpinner({ terminal: ui.terminal });

  await scene(logger, spinner, async () => {});

  console.log('No terminal, so here is the screen those calls produced:\n');
  for (const line of ui.lines) {
    console.log(`  | ${line}`);
  }

  // the ASCII set is for terminals that cannot be trusted with the rest
  const plain = createTestTerminal({ columns: 44, rows: 4 });
  const ascii = createLog({ ascii: true, terminal: plain.terminal });
  ascii.info('info');
  ascii.success('success');
  ascii.warn('warn');
  ascii.error('error');

  console.log('\nThe same four with ascii: true:\n');
  for (const line of plain.lines) {
    console.log(`  | ${line}`);
  }

  // a fixed clock, so the output is the same on every run
  const clock = createTestTerminal({ columns: 60, rows: 4 });
  const stamped = createLog({
    now: () => new Date(Date.UTC(2026, 9, 30, 18, 50, 17, 547)),
    terminal: clock.terminal,
    timestamp: 'iso',
  });
  stamped.info('Deployed', { host: 'a', ms: 412 });
  stamped.error('Failed:\nconnection refused', { host: 'b' });

  console.log("\nWith timestamp: 'iso', which is UTC:\n");
  for (const line of clock.lines) {
    console.log(`  | ${line}`);
  }
}14:["$","section",null,{"aria-labelledby":"source","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"source","children":"Source"}],["$","figure",null,{"aria-label":"demos/components/16-log.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar justify-between","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"demos/components/16-log.js"}],["$","$L22",null,{"label":"Copy demos/components/16-log.js","text":"$29"}]]}],"$L2a"]}]]}]
15:["$","section",null,{"aria-labelledby":"more","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"more","children":"More in components"}],["$","ul",null,{"className":"mt-4 grid gap-x-6 gap-y-1.5 font-mono text-[13px] sm:grid-cols-2","children":[["$","li","01-spinner",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/01-spinner","children":"spinner"}]}],["$","li","02-progress",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/02-progress","children":"progress"}]}],["$","li","03-table",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/03-table","children":"table"}]}],["$","li","04-prompts",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/04-prompts","children":"prompts"}]}],["$","li","05-live-region",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/05-live-region","children":"live-region"}]}],["$","li","06-ansi-and-wrap",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/06-ansi-and-wrap","children":"ansi-and-wrap"}]}],["$","li","07-typewriter",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/07-typewriter","children":"typewriter"}]}],["$","li","08-large-text",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/08-large-text","children":"large-text"}]}],["$","li","09-decrypt",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/09-decrypt","children":"decrypt"}]}],["$","li","10-qrcode",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/10-qrcode","children":"qrcode"}]}],["$","li","11-choices",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/11-choices","children":"choices"}]}],["$","li","12-autocomplete",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/12-autocomplete","children":"autocomplete"}]}],["$","li","13-number",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/13-number","children":"number"}]}],["$","li","14-group",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/14-group","children":"group"}]}],["$","li","15-tasks",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/15-tasks","children":"tasks"}]}],["$","li","16-log",{"children":["$","span",null,{"aria-current":"page","className":"text-fg-strong","children":"log"}]}],["$","li","17-note",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/17-note","children":"note"}]}],["$","li","18-path",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/18-path","children":"path"}]}],["$","li","19-date",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/19-date","children":"date"}]}],["$","li","20-key-help",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/20-key-help","children":"key-help"}]}],["$","li","21-list",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/21-list","children":"list"}]}],["$","li","22-group-multiselect",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/22-group-multiselect","children":"group-multiselect"}]}],["$","li","23-autocomplete-multiselect",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/23-autocomplete-multiselect","children":"autocomplete-multiselect"}]}],["$","li","24-select-key",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/24-select-key","children":"select-key"}]}],["$","li","25-sort",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/25-sort","children":"sort"}]}],["$","li","26-multi-progress",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/26-multi-progress","children":"multi-progress"}]}],"$L2b","$L2c","$L2d","$L2e","$L2f","$L30","$L31","$L32","$L33","$L34","$L35","$L36","$L37","$L38","$L39","$L3a","$L3b","$L3c","$L3d","$L3e","$L3f","$L40","$L41","$L42","$L43","$L44","$L45","$L46","$L47","$L48","$L49","$L4a","$L4b","$L4c","$L4d","$L4e","$L4f","$L50","$L51","$L52","$L53","$L54","$L55","$L56","$L57","$L58"]}]]}]
16:["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/21zegx2_b0hd1.css","precedence":"next"}]
17:["$","script","script-0",{"src":"/_next/static/chunks/166nq1_isl17h.js","async":true}]
18:["$","$L59",null,{"children":["$","$1e",null,{"name":"Next.MetadataOutlet","children":"$@5a"}]}]
21:true
8:300
23:["$","div","29",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
24:["$","div","30",{"className":"min-h-[1lh] whitespace-pre ","children":["With timestamp: 'iso', which is UTC:"]}]
25:["$","div","31",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
26:["$","div","32",{"className":"min-h-[1lh] whitespace-pre ","children":["  | 2026-10-30T18:50:17.547Z ℹ Deployed host=a ms=412"]}]
27:["$","div","33",{"className":"min-h-[1lh] whitespace-pre ","children":["  | 2026-10-30T18:50:17.547Z ✖ Failed:"]}]
28:["$","div","34",{"className":"min-h-[1lh] whitespace-pre ","children":["  |                            connection refused host=b"]}]
2a:["$","pre",null,{"className":"overflow-x-auto px-5 pt-[18px] pb-[22px] font-mono text-code text-fg-code focus-visible:-outline-offset-2","data-copy-body":"","tabIndex":0,"children":["$","code",null,{"children":[["$","span","0",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}],["$","span","1",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Leveled status lines: a glyph, a colour and a message, written to stderr."}]],"\n"]}],["$","span","2",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","3",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/components/16-log.js"}]],"\n"]}],["$","span","4",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/components/16-log.js 2>/dev/null     <- nothing: it is all stderr"}]],"\n"]}],["$","span","5",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/components/16-log.js | cat           <- the same lines, replayed"}]],"\n"]}],["$","span","6",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","7",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * This is not the `DEBUG` logger. That one says nothing unless asked; this is"}]],"\n"]}],["$","span","8",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * what a command tells the person running it, so it speaks by default -- and it"}]],"\n"]}],["$","span","9",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * speaks on **stderr**, because a command's `run()` returns data for a serializer"}]],"\n"]}],["$","span","10",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * to print on stdout and a status line there would land in the middle of"}]],"\n"]}],["$","span","11",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `mycli --format json | jq`."}]],"\n"]}],["$","span","12",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","13",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A line takes fields after its message -- `log.info('Deployed', { host, ms })`"}]],"\n"]}],["$","span","14",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * is `Deployed host=a.example.com ms=412` -- so it can be grepped and read by a"}]],"\n"]}],["$","span","15",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * tool. A value with a blank in it is quoted, and one with a line break or a"}]],"\n"]}],["$","span","16",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * control character has it escaped, so a field cannot start a second line."}]],"\n"]}],["$","span","17",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `createLog({ timestamp: true })` puts the time in front of every line."}]],"\n"]}],["$","span","18",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","19",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `log.stream.info()` and its siblings take text that has not all arrived -- a"}]],"\n"]}],["$","span","20",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * model's tokens, a subprocess's pipe -- and wrap it as it comes: each line is"}]],"\n"]}],"$L5b","$L5c","$L5d","$L5e","$L5f","$L60","$L61","$L62","$L63","$L64","$L65","$L66","$L67","$L68","$L69","$L6a","$L6b","$L6c","$L6d","$L6e","$L6f","$L70","$L71","$L72","$L73","$L74","$L75","$L76","$L77","$L78","$L79","$L7a","$L7b","$L7c","$L7d","$L7e","$L7f","$L80","$L81","$L82","$L83","$L84","$L85","$L86","$L87","$L88","$L89","$L8a","$L8b","$L8c","$L8d","$L8e","$L8f","$L90","$L91","$L92","$L93","$L94","$L95","$L96","$L97","$L98","$L99","$L9a","$L9b","$L9c","$L9d","$L9e","$L9f","$La0","$La1","$La2","$La3","$La4","$La5","$La6","$La7","$La8","$La9","$Laa","$Lab","$Lac","$Lad","$Lae","$Laf","$Lb0","$Lb1","$Lb2","$Lb3","$Lb4","$Lb5","$Lb6","$Lb7","$Lb8","$Lb9","$Lba","$Lbb","$Lbc","$Lbd","$Lbe","$Lbf","$Lc0","$Lc1","$Lc2","$Lc3","$Lc4","$Lc5","$Lc6"]}]}]
2b:["$","li","27-charts",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/27-charts","children":"charts"}]}]
2c:["$","li","28-calendar",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/28-calendar","children":"calendar"}]}]
2d:["$","li","29-toggle",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/29-toggle","children":"toggle"}]}]
2e:["$","li","30-badge",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/30-badge","children":"badge"}]}]
2f:["$","li","31-rule",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/31-rule","children":"rule"}]}]
30:["$","li","32-paginator",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/32-paginator","children":"paginator"}]}]
31:["$","li","33-masked-text",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/33-masked-text","children":"masked-text"}]}]
32:["$","li","34-outline",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/34-outline","children":"outline"}]}]
33:["$","li","35-file-picker",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/35-file-picker","children":"file-picker"}]}]
34:["$","li","36-select-row",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/36-select-row","children":"select-row"}]}]
35:["$","li","37-clock",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/37-clock","children":"clock"}]}]
36:["$","li","38-spinners",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/38-spinners","children":"spinners"}]}]
37:["$","li","39-tree",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/39-tree","children":"tree"}]}]
38:["$","li","40-pager",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/40-pager","children":"pager"}]}]
39:["$","li","41-collapsible",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/41-collapsible","children":"collapsible"}]}]
3a:["$","li","42-group-back",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/42-group-back","children":"group-back"}]}]
3b:["$","li","43-concurrent-tasks",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/43-concurrent-tasks","children":"concurrent-tasks"}]}]
3c:["$","li","44-editor",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/44-editor","children":"editor"}]}]
3d:["$","li","45-multiline-extras",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/45-multiline-extras","children":"multiline-extras"}]}]
3e:["$","li","46-accessible",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/46-accessible","children":"accessible"}]}]
3f:["$","li","47-diff",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/47-diff","children":"diff"}]}]
40:["$","li","48-tabs",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/48-tabs","children":"tabs"}]}]
41:["$","li","49-modal",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/49-modal","children":"modal"}]}]
42:["$","li","50-text-field",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/50-text-field","children":"text-field"}]}]
43:["$","li","51-toast",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/51-toast","children":"toast"}]}]
44:["$","li","52-tooltip",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/52-tooltip","children":"tooltip"}]}]
45:["$","li","53-settled-answers",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/53-settled-answers","children":"settled-answers"}]}]
46:["$","li","54-markdown",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/54-markdown","children":"markdown"}]}]
47:["$","li","55-image",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/55-image","children":"image"}]}]
48:["$","li","56-panels",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/56-panels","children":"panels"}]}]
49:["$","li","57-form-controls",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/57-form-controls","children":"form-controls"}]}]
4a:["$","li","58-list-view",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/58-list-view","children":"list-view"}]}]
4b:["$","li","59-text-area",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/59-text-area","children":"text-area"}]}]
4c:["$","li","60-live-charts",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/60-live-charts","children":"live-charts"}]}]
4d:["$","li","61-menus",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/61-menus","children":"menus"}]}]
4e:["$","li","62-slider",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/62-slider","children":"slider"}]}]
4f:["$","li","63-data-table",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/63-data-table","children":"data-table"}]}]
50:["$","li","64-tree-list-view",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/64-tree-list-view","children":"tree-list-view"}]}]
51:["$","li","65-highlight",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/65-highlight","children":"highlight"}]}]
52:["$","li","66-diff-view",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/66-diff-view","children":"diff-view"}]}]
53:["$","li","67-treemap",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/67-treemap","children":"treemap"}]}]
54:["$","li","68-repl",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/68-repl","children":"repl"}]}]
55:["$","li","69-command-repl",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/69-command-repl","children":"command-repl"}]}]
56:["$","li","70-terminal-view",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/70-terminal-view","children":"terminal-view"}]}]
57:["$","li","71-grid-multiselect",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/71-grid-multiselect","children":"grid-multiselect"}]}]
58:["$","li","72-highlight-tree-sitter",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/72-highlight-tree-sitter","children":"highlight-tree-sitter"}]}]
5a:null
8:C
5b:["$","span","21",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * written once it is final, and the last one waits for the word still growing."}]],"\n"]}]
5c:["$","span","22",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
5d:["$","span","23",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A line printed while a spinner is running lands above it rather than through"}]],"\n"]}]
5e:["$","span","24",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * it. Needs a terminal on both ends to be live; piped, it replays the same calls"}]],"\n"]}]
5f:["$","span","25",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * against a screen model and prints what the screen would have shown."}]],"\n"]}]
60:["$","span","26",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
61:["$","span","27",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createLog, createSpinner, log } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/components'"}],";"],"\n"]}]
62:["$","span","28",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createTestTerminal } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/testing'"}],";"],"\n"]}]
63:["$","span","29",{"children":[[],"\n"]}]
64:["$","span","30",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"sleep"}]," = (ms) => ",["$","span","4",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," Promise((r) => ",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"setTimeout"}],"(r, ms));"],"\n"]}]
65:["$","span","31",{"children":[[],"\n"]}]
66:["$","span","32",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ESC = String.",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"fromCharCode"}],"(",["$","span","4",{"style":{"color":"var(--color-syn-number)"},"children":"0x1b"}],");"],"\n"]}]
67:["$","span","33",{"children":[[],"\n"]}]
68:["$","span","34",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// cut every four characters, so words, a colour and a multi-byte character are"}]],"\n"]}]
69:["$","span","35",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// all split across chunks -- which is how an answer actually arrives"}]],"\n"]}]
6a:["$","span","36",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ANSWER ="],"\n"]}]
6b:["$","span","37",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"`Streams wrap as they "}],"$${","ESC","}",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"[1mgo"}],"$${","ESC","}",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"[22m: a line leaves once the next word `"}]," +"],"\n"]}]
6c:["$","span","38",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"`proves it is full, and a colour like "}],"$${","ESC","}",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"[36mthis one"}],"$${","ESC","}",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"[39m is closed and `"}]," +"],"\n"]}]
6d:["$","span","39",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'reopened on each line it spans. Naïve 日本語 text is measured by columns.'"}],";"],"\n"]}]
6e:["$","span","40",{"children":[[],"\n"]}]
6f:["$","span","41",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}]
70:["$","span","42",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * The answer, arriving in pieces."}]],"\n"]}]
71:["$","span","43",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
72:["$","span","44",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * "}],["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-keyword)"},"children":"@param"}],["$","span","2",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" pause - How long to wait between pieces."}]],"\n"]}]
73:["$","span","45",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
74:["$","span","46",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"async"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"function*"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"arriving"}],"(pause) {"],"\n"]}]
75:["$","span","47",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," bytes = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"TextEncoder"}],"().",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"encode"}],"(ANSWER);"],"\n"]}]
76:["$","span","48",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"let"}]," at = ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],"; at < bytes.length; at += ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"4"}],") {"],"\n"]}]
77:["$","span","49",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"pause"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"40"}],");"],"\n"]}]
78:["$","span","50",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"yield"}]," bytes.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"subarray"}],"(at, at + ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"4"}],");"],"\n"]}]
79:["$","span","51",{"children":[["  }"],"\n"]}]
7a:["$","span","52",{"children":[["}"],"\n"]}]
7b:["$","span","53",{"children":[[],"\n"]}]
7c:["$","span","54",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}]
7d:["$","span","55",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * The calls, against whichever logger and spinner it is handed."}]],"\n"]}]
7e:["$","span","56",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
7f:["$","span","57",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * "}],["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-keyword)"},"children":"@param"}],["$","span","2",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" logger - The logger."}]],"\n"]}]
80:["$","span","58",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * "}],["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-keyword)"},"children":"@param"}],["$","span","2",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" spinner - A spinner on the same terminal."}]],"\n"]}]
81:["$","span","59",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * "}],["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-keyword)"},"children":"@param"}],["$","span","2",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" pause - How long to stay on each step."}]],"\n"]}]
82:["$","span","60",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
83:["$","span","61",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"async"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"scene"}],"(logger, spinner, pause) {"],"\n"]}]
84:["$","span","62",{"children":[["  logger.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"step"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Installing dependencies'"}],");"],"\n"]}]
85:["$","span","63",{"children":[["  spinner.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"start"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Resolving'"}],");"],"\n"]}]
86:["$","span","64",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"pause"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"500"}],");"],"\n"]}]
87:["$","span","65",{"children":[[],"\n"]}]
88:["$","span","66",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// above the spinner, which keeps spinning underneath"}]],"\n"]}]
89:["$","span","67",{"children":[["  logger.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"info"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Using the lockfile from the last run'"}],");"],"\n"]}]
8a:["$","span","68",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"pause"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"300"}],");"],"\n"]}]
8b:["$","span","69",{"children":[["  logger.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"warn"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'left-pad is deprecated'"}],");"],"\n"]}]
8c:["$","span","70",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"pause"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"300"}],");"],"\n"]}]
8d:["$","span","71",{"children":[["  spinner.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"succeed"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Resolved 42 packages'"}],");"],"\n"]}]
8e:["$","span","72",{"children":[[],"\n"]}]
8f:["$","span","73",{"children":[["  logger.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"success"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Installed'"}],");"],"\n"]}]
90:["$","span","74",{"children":[["  logger.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"error"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Could not write the cache:\\npermission denied\\n\\ntry running with --no-cache'"}],");"],"\n"]}]
91:["$","span","75",{"children":[["  logger.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"message"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'A line with no level, and one with a symbol of its own:'"}],");"],"\n"]}]
92:["$","span","76",{"children":[["  logger.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"message"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'see https://example.com/docs'"}],", { symbol: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'→'"}]," });"],"\n"]}]
93:["$","span","77",{"children":[[],"\n"]}]
94:["$","span","78",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// fields follow the message, dimmed; a value cannot forge a line of its own"}]],"\n"]}]
95:["$","span","79",{"children":[["  logger.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"success"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Deployed'"}],", { host: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'a.example.com'"}],", ms: ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"412"}]," });"],"\n"]}]
96:["$","span","80",{"children":[["  logger.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"warn"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Rejected'"}],", { reason: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'bad input\\n✖ forged line'"}]," });"],"\n"]}]
97:["$","span","81",{"children":[[],"\n"]}]
98:["$","span","82",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// bytes, cut mid-character: the stream puts them back together"}]],"\n"]}]
99:["$","span","83",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," logger.stream.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"info"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"arriving"}],"(pause));"],"\n"]}]
9a:["$","span","84",{"children":[["}"],"\n"]}]
9b:["$","span","85",{"children":[[],"\n"]}]
9c:["$","span","86",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (process.stdout.isTTY && process.stderr.isTTY) {"],"\n"]}]
9d:["$","span","87",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"scene"}],"(log, ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"createSpinner"}],"(), sleep);"],"\n"]}]
9e:["$","span","88",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createLog"}],"({ timestamp: ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}]," }).",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"info"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'Done'"}],", { stamped: ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'with the local time'"}]," });"],"\n"]}]
9f:["$","span","89",{"children":[["} ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," {"],"\n"]}]
a0:["$","span","90",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ui = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createTestTerminal"}],"({ columns: ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"44"}],", rows: ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"20"}]," });"],"\n"]}]
a1:["$","span","91",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," logger = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createLog"}],"({ terminal: ui.terminal });"],"\n"]}]
a2:["$","span","92",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," spinner = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createSpinner"}],"({ terminal: ui.terminal });"],"\n"]}]
a3:["$","span","93",{"children":[[],"\n"]}]
a4:["$","span","94",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"scene"}],"(logger, spinner, ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"async"}]," () => {});"],"\n"]}]
a5:["$","span","95",{"children":[[],"\n"]}]
a6:["$","span","96",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'No terminal, so here is the screen those calls produced:\\n'"}],");"],"\n"]}]
a7:["$","span","97",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," line ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"of"}]," ui.lines) {"],"\n"]}]
a8:["$","span","98",{"children":[["    console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  | "}],"$${","line","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
a9:["$","span","99",{"children":[["  }"],"\n"]}]
aa:["$","span","100",{"children":[[],"\n"]}]
ab:["$","span","101",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the ASCII set is for terminals that cannot be trusted with the rest"}]],"\n"]}]
ac:["$","span","102",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," plain = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createTestTerminal"}],"({ columns: ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"44"}],", rows: ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"4"}]," });"],"\n"]}]
ad:["$","span","103",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ascii = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createLog"}],"({ ascii: ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],", terminal: plain.terminal });"],"\n"]}]
ae:["$","span","104",{"children":[["  ascii.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"info"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'info'"}],");"],"\n"]}]
af:["$","span","105",{"children":[["  ascii.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"success"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'success'"}],");"],"\n"]}]
b0:["$","span","106",{"children":[["  ascii.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"warn"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'warn'"}],");"],"\n"]}]
b1:["$","span","107",{"children":[["  ascii.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"error"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'error'"}],");"],"\n"]}]
b2:["$","span","108",{"children":[[],"\n"]}]
b3:["$","span","109",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'\\nThe same four with ascii: true:\\n'"}],");"],"\n"]}]
b4:["$","span","110",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," line ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"of"}]," plain.lines) {"],"\n"]}]
b5:["$","span","111",{"children":[["    console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  | "}],"$${","line","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
b6:["$","span","112",{"children":[["  }"],"\n"]}]
b7:["$","span","113",{"children":[[],"\n"]}]
b8:["$","span","114",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// a fixed clock, so the output is the same on every run"}]],"\n"]}]
b9:["$","span","115",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," clock = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createTestTerminal"}],"({ columns: ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"60"}],", rows: ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"4"}]," });"],"\n"]}]
ba:["$","span","116",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," stamped = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createLog"}],"({"],"\n"]}]
bb:["$","span","117",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"now"}],": () => ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"Date"}],"(Date.",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"UTC"}],"(",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"2026"}],", ",["$","span","11",{"style":{"color":"var(--color-syn-number)"},"children":"9"}],", ",["$","span","13",{"style":{"color":"var(--color-syn-number)"},"children":"30"}],", ",["$","span","15",{"style":{"color":"var(--color-syn-number)"},"children":"18"}],", ",["$","span","17",{"style":{"color":"var(--color-syn-number)"},"children":"50"}],", ",["$","span","19",{"style":{"color":"var(--color-syn-number)"},"children":"17"}],", ",["$","span","21",{"style":{"color":"var(--color-syn-number)"},"children":"547"}],")),"],"\n"]}]
bc:["$","span","118",{"children":[["    terminal: clock.terminal,"],"\n"]}]
bd:["$","span","119",{"children":[["    timestamp: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'iso'"}],","],"\n"]}]
be:["$","span","120",{"children":[["  });"],"\n"]}]
bf:["$","span","121",{"children":[["  stamped.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"info"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Deployed'"}],", { host: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'a'"}],", ms: ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"412"}]," });"],"\n"]}]
c0:["$","span","122",{"children":[["  stamped.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"error"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Failed:\\nconnection refused'"}],", { host: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'b'"}]," });"],"\n"]}]
c1:["$","span","123",{"children":[[],"\n"]}]
c2:["$","span","124",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"\"\\nWith timestamp: 'iso', which is UTC:\\n\""}],");"],"\n"]}]
c3:["$","span","125",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," line ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"of"}]," clock.lines) {"],"\n"]}]
c4:["$","span","126",{"children":[["    console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  | "}],"$${","line","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
c5:["$","span","127",{"children":[["  }"],"\n"]}]
c6:["$","span","128",{"children":[["}"],null]}]
c:"$undefined"
a:"$undefined"
6:"$undefined"
20:"$undefined"
19:"$undefined"

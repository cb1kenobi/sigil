2:"$Sreact.fragment"
3:"/_next/static/chunks/048-r9k50-o2v.js"
4:I[75682,["$3"],"default"]
5:I[84733,["$3"],"default"]
e:"/_next/static/chunks/361lmbk68xtso.js"
f:"/_next/static/chunks/166nq1_isl17h.js"
10:I[9577,["$e","$f"],"Halftone"]
11:I[91002,["$e","$f"],""]
1c:"ViewportBoundary"
1d:I[48291,["$3"],"$1c"]
1e:"MetadataBoundary"
1f:I[48291,["$3"],"$1e"]
20:"$Sreact.suspense"
21:I[25165,["$3"],"IconMark"]
7:X
7:C
8:X
d:[["children",{"s":"__PAGE__","h":160,"d":{"r":["$","$2","c",{"children":[["$","div",null,{"className":"flex flex-1 flex-col","children":[["$","div",null,{"className":"relative overflow-hidden border-b border-line ","children":[["$","$L10",null,{"variant":"sweep"}],["$","div",null,{"className":"layout-page relative flex flex-col gap-4 pt-9 pb-10 sm:pt-12 sm:pb-12","children":[["$","nav",null,{"aria-label":"Breadcrumb","children":["$","ol",null,{"className":"flex flex-wrap items-center gap-x-1.5 font-mono text-[13px] text-fg-body","children":[["$","li","Examples",{"className":"flex items-center gap-x-1.5","children":[null,["$","$L11",null,{"href":"/examples","className":"hover:text-brand","children":"Examples"}]]}],["$","li","A pty",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","$L11",null,{"href":"/examples#demos-pty","className":"hover:text-brand","children":"A pty"}]]}],["$","li","terminal",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","span",null,{"aria-current":"page","children":"terminal"}]]}]]}]}],[["$","h1",null,{"className":"font-mono text-[30px] leading-[1.1] font-bold tracking-[-0.02em] break-words text-fg-strong sm:text-[44px]","children":"terminal"}],["$","p",null,{"className":"lede-docs max-w-[40em]","children":[["$","$2","0",{"children":"A shell in a box: "}],["$","code","1",{"className":"bg-surface-2 px-1 font-mono text-[0.88em]","children":"TerminalView()"}],["$","$2","2",{"children":" over a child that has a terminal of its own."}]]}],["$","p",null,{"className":"flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-fg-body","children":[["$","code",null,{"className":"font-mono","children":"demos/pty/01-terminal.js"}],["$","a",null,{"className":"text-link hover:text-brand","href":"https://github.com/ttylabs/sigil/blob/main/demos/pty/01-terminal.js","rel":"noreferrer","target":"_blank","children":"Source on GitHub"}]]}]]]}]]}],["$","div",null,{"className":"layout-page pb-24","children":["$","div",null,{"className":"max-w-[820px]","children":[["$","section",null,{"aria-labelledby":"what","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"what","children":"What it shows"}],["$","div",null,{"className":"mt-4","children":["$","div",null,{"className":"prose-sigil min-w-0 max-w-[44rem]","children":[["$","p","p-0",{"children":[["$","code","code-0",{"children":"spawnInEmulator()"}]," from ",["$","code","code-1",{"children":"@ttylabs/pty"}]," takes the place of the one in\n",["$","code","code-2",{"children":"@ttylabs/sigil/vt"}],", which runs a child over pipes. Here the child reads ",["$","code","code-3",{"children":"isTTY"}]," as\ntrue, learns its size from the terminal and hears a resize, and the terminal's line\ndiscipline does what a pipe cannot: it echoes what is typed and hands the child a\nline when Enter is pressed. So it runs the programs that refuse pipes -- a shell, an\neditor, ",["$","code","code-4",{"children":"top"}],". The box has the focus from the start, so typing goes to the child.\nCtrl-C is the child's too: the app's own Ctrl-C quit is turned off, because a\nterminal hands Ctrl-C to whatever runs in it -- so ",["$","code","code-5",{"children":"node"}]," in the box is interrupted\nand the shell carries on. Ctrl-Q ends the demo, being a binding, which is consulted\nbefore the focused box."]}],"\n",["$","p","p-1",{"children":["Piped there is nobody to type, so the demo runs a child that refuses to start without\na terminal, plays keys to it through ",["$","code","code-0",{"children":"createTestTerminal()"}],", and prints the screen\nafter each step."]}]]}]}]]}],["$","section",null,{"aria-labelledby":"run","className":"mt-12","children":["$L12",["$L13","$L14","$L15"]]}],"$L16","$L17",null]}]}]]}],["$L18","$L19"],"$L1a"]}],"p":"$@1b","v":null,"s":"$8"}}]]
b:[["children",{"s":{"n":"name","t":"d","k":"01-terminal","s":[]},"h":131168,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@c","v":"$7","s":"$8"},"c":"$Qd"}]]
9:[["children",{"s":{"n":"folder","t":"d","k":"pty","s":[]},"h":393312,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@a","v":"$7","s":"$8"},"c":"$Qb"}]]
1:[["children",{"s":"examples","h":262208,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@6","v":"$7","s":"$8"},"c":"$Q9"}]]
0:{"t":{"t":{"s":"","h":262160,"c":"$Q1"},"h":{"r":["$","$2","h",{"children":[null,["$","$L1d",null,{"children":[["$","meta","0",{"charSet":"utf-8"}],["$","meta","1",{"name":"viewport","content":"width=device-width, initial-scale=1"}],["$","meta","2",{"name":"theme-color","content":"#0d0915"}]]}],["$","$L1f",null,{"children":[["$","div",null,{"hidden":true,"children":["$","$20",null,{"name":"Next.Metadata","children":[["$","title","0",{"children":"terminal · A pty · sigil"}],["$","meta","1",{"name":"description","content":"A shell in a box: TerminalView() over a child that has a terminal of its own."}],["$","meta","2",{"name":"application-name","content":"sigil"}],["$","link","3",{"rel":"manifest","href":"/manifest.webmanifest"}],["$","link","4",{"rel":"canonical","href":"https://sigil.ttylabs.dev/examples/pty/01-terminal"}],["$","meta","5",{"property":"og:title","content":"terminal · A pty · sigil"}],["$","meta","6",{"property":"og:description","content":"A shell in a box: TerminalView() over a child that has a terminal of its own."}],["$","meta","7",{"property":"og:url","content":"https://sigil.ttylabs.dev/examples/pty/01-terminal"}],["$","meta","8",{"property":"og:site_name","content":"sigil"}],["$","meta","9",{"property":"og:locale","content":"en_US"}],["$","meta","10",{"property":"og:image","content":"https://sigil.ttylabs.dev/examples/pty/01-terminal/opengraph-image?31478c84f20f030b"}],["$","meta","11",{"property":"og:image:type","content":"image/png"}],["$","meta","12",{"property":"og:image:width","content":"1200"}],["$","meta","13",{"property":"og:image:height","content":"630"}],["$","meta","14",{"property":"og:image:alt","content":"A sigil demo"}],["$","meta","15",{"property":"og:type","content":"website"}],["$","meta","16",{"name":"twitter:card","content":"summary_large_image"}],["$","meta","17",{"name":"twitter:title","content":"terminal · A pty · sigil"}],["$","meta","18",{"name":"twitter:description","content":"A shell in a box: TerminalView() over a child that has a terminal of its own."}],["$","meta","19",{"name":"twitter:image","content":"https://sigil.ttylabs.dev/examples/pty/01-terminal/opengraph-image?31478c84f20f030b"}],["$","meta","20",{"name":"twitter:image:alt","content":"A sigil demo"}],["$","meta","21",{"name":"twitter:image:type","content":"image/png"}],["$","meta","22",{"name":"twitter:image:width","content":"1200"}],["$","meta","23",{"name":"twitter:image:height","content":"630"}],["$","link","24",{"rel":"icon","href":"/favicon.ico?favicon.3s0lmfzjpnuz8.ico","sizes":"48x48","type":"image/x-icon"}],["$","link","25",{"rel":"icon","href":"/icon.svg?icon.043tsn8hmhm1z.svg","sizes":"any","type":"image/svg+xml"}],["$","link","26",{"rel":"apple-touch-icon","href":"/apple-icon.png?apple-icon.1o1i67hvsz906.png","sizes":"180x180","type":"image/png"}],["$","$L21","27",{}]]}]}],null]}],["$","meta",null,{"name":"next-size-adjust","content":""}]]}],"p":"$@22","v":null,"s":"$8"}},"u":"$@23","b":"upoWMmG-Z4YikkNjvXUfe"}
24:I[32959,["$e","$f"],"CopyButton"]
4a:I[48291,["$3"],"OutletBoundary"]
:HL["/_next/static/chunks/21zegx2_b0hd1.css","style"]
12:["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"run","children":"Run it"}]
13:["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"The demos import the built package, so build once from a clone of the repository."}]
14:["$","figure",null,{"aria-label":"How to run demos/pty/01-terminal.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L24",null,{"label":"Copy the commands","text":"pnpm build\nnode demos/pty/01-terminal.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"pnpm build"]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/pty/01-terminal.js"]}]]}]]}]
15:[["$","p",null,{"className":"mt-5 text-[15px] leading-[1.6] text-fg-body","children":"The header of the file lists these as well:"}],["$","figure",null,{"aria-label":"More ways to run demos/pty/01-terminal.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L24",null,{"label":"Copy the commands","text":"node demos/pty/01-terminal.js\nnode demos/pty/01-terminal.js | cat"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/pty/01-terminal.js",["$","span","2",{"className":"text-dim","children":"          <- your shell, in a box, in a terminal"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/pty/01-terminal.js | cat",["$","span","2",{"className":"text-dim","children":"    <- a child that needs a terminal, typed to"}]]}]]}]]}]]
16:["$","section",null,{"aria-labelledby":"output","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"output","children":"What it prints"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"What the demo wrote when it was run with its output piped, which is how the demos are tested."}],["$","figure",null,{"aria-label":"What node demos/pty/01-terminal.js printed","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L24",null,{"label":"Copy the commands","text":"node demos/pty/01-terminal.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],["$","span","1",{"className":"text-dim","children":"node demos/pty/01-terminal.js"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":["-- it started, because it has a terminal, and knows the size of the box"]}],["$","div","2",{"className":"min-h-[1lh] whitespace-pre ","children":["node, under a pty  ·  Ctrl-Q quits"]}],["$","div","3",{"className":"min-h-[1lh] whitespace-pre ","children":["┌──────────────────────────────────────────┐"]}],["$","div","4",{"className":"min-h-[1lh] whitespace-pre ","children":["│a terminal, 42x7, TERM=xterm-256color     │"]}],["$","div","5",{"className":"min-h-[1lh] whitespace-pre ","children":["│>                                         │"]}],["$","div","6",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                          │"]}],["$","div","7",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                          │"]}],["$","div","8",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                          │"]}],["$","div","9",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                          │"]}],["$","div","10",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                          │"]}],["$","div","11",{"className":"min-h-[1lh] whitespace-pre ","children":["└──────────────────────────────────────────┘"]}],["$","div","12",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","13",{"className":"min-h-[1lh] whitespace-pre ","children":["-- typed: the terminal echoed it, and the child has not read anything yet"]}],["$","div","14",{"className":"min-h-[1lh] whitespace-pre ","children":["node, under a pty  ·  Ctrl-Q quits"]}],["$","div","15",{"className":"min-h-[1lh] whitespace-pre ","children":["┌──────────────────────────────────────────┐"]}],["$","div","16",{"className":"min-h-[1lh] whitespace-pre ","children":["│a terminal, 42x7, TERM=xterm-256color     │"]}],["$","div","17",{"className":"min-h-[1lh] whitespace-pre ","children":["│> hi                                      │"]}],["$","div","18",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                          │"]}],["$","div","19",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                          │"]}],["$","div","20",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                          │"]}],["$","div","21",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                          │"]}],["$","div","22",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                          │"]}],["$","div","23",{"className":"min-h-[1lh] whitespace-pre ","children":["└──────────────────────────────────────────┘"]}],["$","div","24",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],"$L25","$L26","$L27","$L28","$L29","$L2a","$L2b","$L2c","$L2d","$L2e","$L2f","$L30","$L31","$L32","$L33","$L34","$L35","$L36","$L37","$L38","$L39","$L3a","$L3b","$L3c","$L3d","$L3e","$L3f","$L40","$L41","$L42","$L43","$L44","$L45","$L46","$L47"]}]]}]]]}]
48:T17df,/**
 * A shell in a box: `TerminalView()` over a child that has a terminal of its own.
 *
 *   node demos/pty/01-terminal.js          <- your shell, in a box, in a terminal
 *   node demos/pty/01-terminal.js | cat    <- a child that needs a terminal, typed to
 *
 * `spawnInEmulator()` from `@ttylabs/pty` takes the place of the one in
 * `@ttylabs/sigil/vt`, which runs a child over pipes. Here the child reads `isTTY` as
 * true, learns its size from the terminal and hears a resize, and the terminal's line
 * discipline does what a pipe cannot: it echoes what is typed and hands the child a
 * line when Enter is pressed. So it runs the programs that refuse pipes -- a shell, an
 * editor, `top`. The box has the focus from the start, so typing goes to the child.
 * Ctrl-C is the child's too: the app's own Ctrl-C quit is turned off, because a
 * terminal hands Ctrl-C to whatever runs in it -- so `node` in the box is interrupted
 * and the shell carries on. Ctrl-Q ends the demo, being a binding, which is consulted
 * before the focused box.
 *
 * Piped there is nobody to type, so the demo runs a child that refuses to start without
 * a terminal, plays keys to it through `createTestTerminal()`, and prints the screen
 * after each step.
 */
import { spawnInEmulator } from '@ttylabs/pty';
import { runApp, useApp } from '@ttylabs/sigil/app';
import { TerminalView } from '@ttylabs/sigil/components/terminal-view';
import { box, text } from '@ttylabs/sigil/element';
import { onMount } from '@ttylabs/sigil/renderer';
import { createTestTerminal, frame, KEYS } from '@ttylabs/sigil/testing';
import { createEmulator } from '@ttylabs/sigil/vt';

const live = process.stdin.isTTY && process.stdout.isTTY;

/**
 * The child for the piped run: it will not start over pipes, says what its terminal
 * is, and reads lines the way a program that never touches raw mode does -- the
 * terminal echoes them and hands each one over on Enter.
 */
const CHILD = String.raw`
if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error('not a terminal');
  process.exit(1);
}
const size = () => process.stdout.columns + 'x' + process.stdout.rows;
console.log('a terminal, ' + size() + ', TERM=' + process.env.TERM);
process.stdout.on('resize', () => console.log('resized to ' + size()));
process.stdout.write('> ');
process.stdin.on('data', (data) => {
  const line = String(data).trim();
  if (line === 'exit') {
    console.log('bye');
    process.exit(0);
  }
  console.log('read a line: ' + line);
  process.stdout.write('> ');
});
`;

/** The app: a heading and the child, filling what is left. */
function TerminalDemo(vt, child, title) {
  const app = useApp();
  // a binding, so the child cannot swallow the one key that leaves the demo
  app.input.bind('ctrl+q', () => app.exit(0));
  const view = TerminalView({
    emulator: vt,
    onInput: (data) => child.write(data),
    onResize: ({ cols, rows }) => child.resize(cols, rows),
    props: { 'border-style': 'single', 'flex-grow': 1 },
  });
  // the box is the whole point of the app, so it starts with the focus rather than
  // waiting for a Tab -- which, once it is focused, is the child's key anyway
  onMount(() => app.input.focus.focus(view));
  return box(
    { 'flex-direction': 'column', 'flex-grow': 1 },
    text(`${title}  ·  Ctrl-Q quits`, { class: 'sigil-muted', height: 1 }),
    view
  );
}

if (live) {
  // the box is two cells narrower and three rows shorter than the screen: its border and the heading
  const vt = createEmulator({
    cols: (process.stdout.columns ?? 80) - 2,
    rows: (process.stdout.rows ?? 24) - 3,
  });
  const shell =
    process.platform === 'win32'
      ? (process.env.COMSPEC ?? 'cmd.exe')
      : (process.env.SHELL ?? '/bin/sh');
  const child = spawnInEmulator(vt, shell);
  const app = runApp(() => TerminalDemo(vt, child, `${shell}, under a pty, in a TerminalView`), {
    mouse: true,
    // Ctrl-C belongs to the child, as in any terminal: Ctrl-Q is the way out
    quit: false,
  });
  child.exited.then(() => app.exit(0));
  process.exitCode = await app.exited;
  child.kill();
} else {
  const term = createTestTerminal({ colorLevel: 0, columns: 44, rows: 10 });
  const vt = createEmulator({ cols: 42, rows: 7 });
  const child = spawnInEmulator(vt, process.execPath, ['-e', CHILD]);
  const app = runApp(() => TerminalDemo(vt, child, 'node, under a pty'), {
    console: false,
    detect: false,
    quit: false,
    terminal: term.terminal,
  });
  await frame(app);

  /** Waits for the child to have drawn something, which is the only thing it can be waited on for. */
  const until = async (words) => {
    const deadline = Date.now() + 10_000;
    while (!vt.text().join('\n').includes(words)) {
      if (Date.now() > deadline) {
        throw new Error(`The child never drew "${words}": ${JSON.stringify(vt.text())}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await frame(app);
  };

  /** Prints the screen under a heading. */
  const show = async (label) => {
    await frame(app);
    const screen = term.viewport.map((line) => line.trimEnd()).join('\n');
    console.log(`-- ${label}\n${screen}\n`);
  };

  await until('TERM=');
  await show('it started, because it has a terminal, and knows the size of the box');

  await term.press('h', 'i');
  await until('> hi');
  await show('typed: the terminal echoed it, and the child has not read anything yet');

  await term.press(KEYS.enter);
  await until('read a line: hi');
  await show('Enter: the terminal handed the child the line');

  term.resize(40, 10);
  if (process.platform === 'win32') {
    // ConPTY tells a Node child about a resize only while it reads its input raw
    await show('the box narrowed; on Windows a child reading lines is not told');
  } else {
    await until('resized to 38x');
    await show('the box narrowed, and the child heard about it');
  }

  await term.press('e', 'x', 'i', 't', KEYS.enter);
  await until('bye');
  const exit = await child.exited;
  await show(`it exited with code ${exit.code}`);
  app.exit(0);
  await app.exited;
}17:["$","section",null,{"aria-labelledby":"source","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"source","children":"Source"}],["$","figure",null,{"aria-label":"demos/pty/01-terminal.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar justify-between","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"demos/pty/01-terminal.js"}],["$","$L24",null,{"label":"Copy demos/pty/01-terminal.js","text":"$48"}]]}],"$L49"]}]]}]
18:["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/21zegx2_b0hd1.css","precedence":"next"}]
19:["$","script","script-0",{"src":"/_next/static/chunks/166nq1_isl17h.js","async":true}]
1a:["$","$L4a",null,{"children":["$","$20",null,{"name":"Next.MetadataOutlet","children":"$@4b"}]}]
23:true
8:300
25:["$","div","25",{"className":"min-h-[1lh] whitespace-pre ","children":["-- Enter: the terminal handed the child the line"]}]
26:["$","div","26",{"className":"min-h-[1lh] whitespace-pre ","children":["node, under a pty  ·  Ctrl-Q quits"]}]
27:["$","div","27",{"className":"min-h-[1lh] whitespace-pre ","children":["┌──────────────────────────────────────────┐"]}]
28:["$","div","28",{"className":"min-h-[1lh] whitespace-pre ","children":["│a terminal, 42x7, TERM=xterm-256color     │"]}]
29:["$","div","29",{"className":"min-h-[1lh] whitespace-pre ","children":["│> hi                                      │"]}]
2a:["$","div","30",{"className":"min-h-[1lh] whitespace-pre ","children":["│read a line: hi                           │"]}]
2b:["$","div","31",{"className":"min-h-[1lh] whitespace-pre ","children":["│>                                         │"]}]
2c:["$","div","32",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                          │"]}]
2d:["$","div","33",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                          │"]}]
2e:["$","div","34",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                          │"]}]
2f:["$","div","35",{"className":"min-h-[1lh] whitespace-pre ","children":["└──────────────────────────────────────────┘"]}]
30:["$","div","36",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
31:["$","div","37",{"className":"min-h-[1lh] whitespace-pre ","children":["-- the box narrowed, and the child heard about it"]}]
32:["$","div","38",{"className":"min-h-[1lh] whitespace-pre ","children":["node, under a pty  ·  Ctrl-Q quits"]}]
33:["$","div","39",{"className":"min-h-[1lh] whitespace-pre ","children":["┌──────────────────────────────────────┐"]}]
34:["$","div","40",{"className":"min-h-[1lh] whitespace-pre ","children":["│a terminal, 42x7, TERM=xterm-256color │"]}]
35:["$","div","41",{"className":"min-h-[1lh] whitespace-pre ","children":["│> hi                                  │"]}]
36:["$","div","42",{"className":"min-h-[1lh] whitespace-pre ","children":["│read a line: hi                       │"]}]
37:["$","div","43",{"className":"min-h-[1lh] whitespace-pre ","children":["│> resized to 38x7                     │"]}]
38:["$","div","44",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}]
39:["$","div","45",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}]
3a:["$","div","46",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}]
3b:["$","div","47",{"className":"min-h-[1lh] whitespace-pre ","children":["└──────────────────────────────────────┘"]}]
3c:["$","div","48",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
3d:["$","div","49",{"className":"min-h-[1lh] whitespace-pre ","children":["-- it exited with code 0"]}]
3e:["$","div","50",{"className":"min-h-[1lh] whitespace-pre ","children":["node, under a pty  ·  Ctrl-Q quits"]}]
3f:["$","div","51",{"className":"min-h-[1lh] whitespace-pre ","children":["┌──────────────────────────────────────┐"]}]
40:["$","div","52",{"className":"min-h-[1lh] whitespace-pre ","children":["│a terminal, 42x7, TERM=xterm-256color │"]}]
41:["$","div","53",{"className":"min-h-[1lh] whitespace-pre ","children":["│> hi                                  │"]}]
42:["$","div","54",{"className":"min-h-[1lh] whitespace-pre ","children":["│read a line: hi                       │"]}]
43:["$","div","55",{"className":"min-h-[1lh] whitespace-pre ","children":["│> resized to 38x7                     │"]}]
44:["$","div","56",{"className":"min-h-[1lh] whitespace-pre ","children":["│exit                                  │"]}]
45:["$","div","57",{"className":"min-h-[1lh] whitespace-pre ","children":["│bye                                   │"]}]
46:["$","div","58",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}]
47:["$","div","59",{"className":"min-h-[1lh] whitespace-pre ","children":["└──────────────────────────────────────┘"]}]
49:["$","pre",null,{"className":"overflow-x-auto px-5 pt-[18px] pb-[22px] font-mono text-code text-fg-code focus-visible:-outline-offset-2","data-copy-body":"","tabIndex":0,"children":["$","code",null,{"children":[["$","span","0",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}],["$","span","1",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A shell in a box: `TerminalView()` over a child that has a terminal of its own."}]],"\n"]}],["$","span","2",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","3",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/pty/01-terminal.js          <- your shell, in a box, in a terminal"}]],"\n"]}],["$","span","4",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/pty/01-terminal.js | cat    <- a child that needs a terminal, typed to"}]],"\n"]}],["$","span","5",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","6",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `spawnInEmulator()` from `@ttylabs/pty` takes the place of the one in"}]],"\n"]}],["$","span","7",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `@ttylabs/sigil/vt`, which runs a child over pipes. Here the child reads `isTTY` as"}]],"\n"]}],["$","span","8",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * true, learns its size from the terminal and hears a resize, and the terminal's line"}]],"\n"]}],["$","span","9",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * discipline does what a pipe cannot: it echoes what is typed and hands the child a"}]],"\n"]}],["$","span","10",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * line when Enter is pressed. So it runs the programs that refuse pipes -- a shell, an"}]],"\n"]}],["$","span","11",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * editor, `top`. The box has the focus from the start, so typing goes to the child."}]],"\n"]}],["$","span","12",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Ctrl-C is the child's too: the app's own Ctrl-C quit is turned off, because a"}]],"\n"]}],["$","span","13",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * terminal hands Ctrl-C to whatever runs in it -- so `node` in the box is interrupted"}]],"\n"]}],["$","span","14",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * and the shell carries on. Ctrl-Q ends the demo, being a binding, which is consulted"}]],"\n"]}],["$","span","15",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * before the focused box."}]],"\n"]}],["$","span","16",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","17",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Piped there is nobody to type, so the demo runs a child that refuses to start without"}]],"\n"]}],["$","span","18",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * a terminal, plays keys to it through `createTestTerminal()`, and prints the screen"}]],"\n"]}],["$","span","19",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * after each step."}]],"\n"]}],["$","span","20",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}],"$L4c","$L4d","$L4e","$L4f","$L50","$L51","$L52","$L53","$L54","$L55","$L56","$L57","$L58","$L59","$L5a","$L5b","$L5c","$L5d","$L5e","$L5f","$L60","$L61","$L62","$L63","$L64","$L65","$L66","$L67","$L68","$L69","$L6a","$L6b","$L6c","$L6d","$L6e","$L6f","$L70","$L71","$L72","$L73","$L74","$L75","$L76","$L77","$L78","$L79","$L7a","$L7b","$L7c","$L7d","$L7e","$L7f","$L80","$L81","$L82","$L83","$L84","$L85","$L86","$L87","$L88","$L89","$L8a","$L8b","$L8c","$L8d","$L8e","$L8f","$L90","$L91","$L92","$L93","$L94","$L95","$L96","$L97","$L98","$L99","$L9a","$L9b","$L9c","$L9d","$L9e","$L9f","$La0","$La1","$La2","$La3","$La4","$La5","$La6","$La7","$La8","$La9","$Laa","$Lab","$Lac","$Lad","$Lae","$Laf","$Lb0","$Lb1","$Lb2","$Lb3","$Lb4","$Lb5","$Lb6","$Lb7","$Lb8","$Lb9","$Lba","$Lbb","$Lbc","$Lbd","$Lbe","$Lbf","$Lc0","$Lc1","$Lc2","$Lc3","$Lc4","$Lc5","$Lc6","$Lc7","$Lc8","$Lc9","$Lca","$Lcb","$Lcc","$Lcd","$Lce","$Lcf","$Ld0"]}]}]
4b:null
8:C
4c:["$","span","21",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { spawnInEmulator } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/pty'"}],";"],"\n"]}]
4d:["$","span","22",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { runApp, useApp } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/app'"}],";"],"\n"]}]
4e:["$","span","23",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { TerminalView } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/components/terminal-view'"}],";"],"\n"]}]
4f:["$","span","24",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { box, text } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/element'"}],";"],"\n"]}]
50:["$","span","25",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { onMount } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/renderer'"}],";"],"\n"]}]
51:["$","span","26",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createTestTerminal, frame, KEYS } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/testing'"}],";"],"\n"]}]
52:["$","span","27",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createEmulator } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/vt'"}],";"],"\n"]}]
53:["$","span","28",{"children":[[],"\n"]}]
54:["$","span","29",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," live = process.stdin.isTTY && process.stdout.isTTY;"],"\n"]}]
55:["$","span","30",{"children":[[],"\n"]}]
56:["$","span","31",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}]
57:["$","span","32",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * The child for the piped run: it will not start over pipes, says what its terminal"}]],"\n"]}]
58:["$","span","33",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * is, and reads lines the way a program that never touches raw mode does -- the"}]],"\n"]}]
59:["$","span","34",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * terminal echoes them and hands each one over on Enter."}]],"\n"]}]
5a:["$","span","35",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
5b:["$","span","36",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," CHILD = String.",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"raw"}],["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]],"\n"]}]
5c:["$","span","37",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"if (!process.stdin.isTTY || !process.stdout.isTTY) {"}]],"\n"]}]
5d:["$","span","38",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  console.error('not a terminal');"}]],"\n"]}]
5e:["$","span","39",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  process.exit(1);"}]],"\n"]}]
5f:["$","span","40",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"}"}]],"\n"]}]
60:["$","span","41",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"const size = () => process.stdout.columns + 'x' + process.stdout.rows;"}]],"\n"]}]
61:["$","span","42",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"console.log('a terminal, ' + size() + ', TERM=' + process.env.TERM);"}]],"\n"]}]
62:["$","span","43",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"process.stdout.on('resize', () => console.log('resized to ' + size()));"}]],"\n"]}]
63:["$","span","44",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"process.stdout.write('> ');"}]],"\n"]}]
64:["$","span","45",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"process.stdin.on('data', (data) => {"}]],"\n"]}]
65:["$","span","46",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  const line = String(data).trim();"}]],"\n"]}]
66:["$","span","47",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  if (line === 'exit') {"}]],"\n"]}]
67:["$","span","48",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    console.log('bye');"}]],"\n"]}]
68:["$","span","49",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    process.exit(0);"}]],"\n"]}]
69:["$","span","50",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  }"}]],"\n"]}]
6a:["$","span","51",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  console.log('read a line: ' + line);"}]],"\n"]}]
6b:["$","span","52",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  process.stdout.write('> ');"}]],"\n"]}]
6c:["$","span","53",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"});"}]],"\n"]}]
6d:["$","span","54",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],";"],"\n"]}]
6e:["$","span","55",{"children":[[],"\n"]}]
6f:["$","span","56",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** The app: a heading and the child, filling what is left. */"}]],"\n"]}]
70:["$","span","57",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"TerminalDemo"}],"(vt, child, title) {"],"\n"]}]
71:["$","span","58",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," app = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"useApp"}],"();"],"\n"]}]
72:["$","span","59",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// a binding, so the child cannot swallow the one key that leaves the demo"}]],"\n"]}]
73:["$","span","60",{"children":[["  app.input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"bind"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'ctrl+q'"}],", () => app.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"exit"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],"));"],"\n"]}]
74:["$","span","61",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," view = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"TerminalView"}],"({"],"\n"]}]
75:["$","span","62",{"children":[["    emulator: vt,"],"\n"]}]
76:["$","span","63",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"onInput"}],": (data) => child.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"write"}],"(data),"],"\n"]}]
77:["$","span","64",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"onResize"}],": ({ cols, rows }) => child.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"resize"}],"(cols, rows),"],"\n"]}]
78:["$","span","65",{"children":[["    props: { ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'border-style'"}],": ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'single'"}],", ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'flex-grow'"}],": ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"1"}]," },"],"\n"]}]
79:["$","span","66",{"children":[["  });"],"\n"]}]
7a:["$","span","67",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the box is the whole point of the app, so it starts with the focus rather than"}]],"\n"]}]
7b:["$","span","68",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// waiting for a Tab -- which, once it is focused, is the child's key anyway"}]],"\n"]}]
7c:["$","span","69",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"onMount"}],"(() => app.input.focus.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"focus"}],"(view));"],"\n"]}]
7d:["$","span","70",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"("],"\n"]}]
7e:["$","span","71",{"children":[["    { ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'flex-direction'"}],": ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'column'"}],", ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'flex-grow'"}],": ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"1"}]," },"],"\n"]}]
7f:["$","span","72",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${","title","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"  ·  Ctrl-Q quits`"}],", { class: ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'sigil-muted'"}],", height: ",["$","span","11",{"style":{"color":"var(--color-syn-number)"},"children":"1"}]," }),"],"\n"]}]
80:["$","span","73",{"children":[["    view"],"\n"]}]
81:["$","span","74",{"children":[["  );"],"\n"]}]
82:["$","span","75",{"children":[["}"],"\n"]}]
83:["$","span","76",{"children":[[],"\n"]}]
84:["$","span","77",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (live) {"],"\n"]}]
85:["$","span","78",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the box is two cells narrower and three rows shorter than the screen: its border and the heading"}]],"\n"]}]
86:["$","span","79",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," vt = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createEmulator"}],"({"],"\n"]}]
87:["$","span","80",{"children":[["    cols: (process.stdout.columns ?? ",["$","span","1",{"style":{"color":"var(--color-syn-number)"},"children":"80"}],") - ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"2"}],","],"\n"]}]
88:["$","span","81",{"children":[["    rows: (process.stdout.rows ?? ",["$","span","1",{"style":{"color":"var(--color-syn-number)"},"children":"24"}],") - ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"3"}],","],"\n"]}]
89:["$","span","82",{"children":[["  });"],"\n"]}]
8a:["$","span","83",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," shell ="],"\n"]}]
8b:["$","span","84",{"children":[["    process.platform === ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'win32'"}]],"\n"]}]
8c:["$","span","85",{"children":[["      ? (process.env.COMSPEC ?? ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'cmd.exe'"}],")"],"\n"]}]
8d:["$","span","86",{"children":[["      : (process.env.SHELL ?? ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'/bin/sh'"}],");"],"\n"]}]
8e:["$","span","87",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," child = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"spawnInEmulator"}],"(vt, shell);"],"\n"]}]
8f:["$","span","88",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," app = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"runApp"}],"(() => ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"TerminalDemo"}],"(vt, child, ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${","shell","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":", under a pty, in a TerminalView`"}],"), {"],"\n"]}]
90:["$","span","89",{"children":[["    mouse: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],","],"\n"]}]
91:["$","span","90",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// Ctrl-C belongs to the child, as in any terminal: Ctrl-Q is the way out"}]],"\n"]}]
92:["$","span","91",{"children":[["    quit: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],","],"\n"]}]
93:["$","span","92",{"children":[["  });"],"\n"]}]
94:["$","span","93",{"children":[["  child.exited.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"then"}],"(() => app.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"exit"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],"));"],"\n"]}]
95:["$","span","94",{"children":[["  process.exitCode = ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," app.exited;"],"\n"]}]
96:["$","span","95",{"children":[["  child.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"kill"}],"();"],"\n"]}]
97:["$","span","96",{"children":[["} ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," {"],"\n"]}]
98:["$","span","97",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," term = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createTestTerminal"}],"({ colorLevel: ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],", columns: ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"44"}],", rows: ",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"10"}]," });"],"\n"]}]
99:["$","span","98",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," vt = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createEmulator"}],"({ cols: ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"42"}],", rows: ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"7"}]," });"],"\n"]}]
9a:["$","span","99",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," child = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"spawnInEmulator"}],"(vt, process.execPath, [",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'-e'"}],", CHILD]);"],"\n"]}]
9b:["$","span","100",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," app = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"runApp"}],"(() => ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"TerminalDemo"}],"(vt, child, ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'node, under a pty'"}],"), {"],"\n"]}]
9c:["$","span","101",{"children":[["    console: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],","],"\n"]}]
9d:["$","span","102",{"children":[["    detect: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],","],"\n"]}]
9e:["$","span","103",{"children":[["    quit: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],","],"\n"]}]
9f:["$","span","104",{"children":[["    terminal: term.terminal,"],"\n"]}]
a0:["$","span","105",{"children":[["  });"],"\n"]}]
a1:["$","span","106",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"frame"}],"(app);"],"\n"]}]
a2:["$","span","107",{"children":[[],"\n"]}]
a3:["$","span","108",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Waits for the child to have drawn something, which is the only thing it can be waited on for. */"}]],"\n"]}]
a4:["$","span","109",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"until"}]," = ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"async"}]," (words) => {"],"\n"]}]
a5:["$","span","110",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," deadline = Date.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"now"}],"() + ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"10_000"}],";"],"\n"]}]
a6:["$","span","111",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"while"}]," (!vt.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"().",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"join"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'\\n'"}],").",["$","span","9",{"style":{"color":"var(--color-syn-function)"},"children":"includes"}],"(words)) {"],"\n"]}]
a7:["$","span","112",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (Date.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"now"}],"() > deadline) {"],"\n"]}]
a8:["$","span","113",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"throw"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"Error"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"`The child never drew \""}],"$${","words","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"\": "}],"$${","JSON.",["$","span","14",{"style":{"color":"var(--color-syn-function)"},"children":"stringify"}],"(vt.",["$","span","16",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"())","}",["$","span","19",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
a9:["$","span","114",{"children":[["      }"],"\n"]}]
aa:["$","span","115",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," Promise((resolve) => ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"setTimeout"}],"(resolve, ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"10"}],"));"],"\n"]}]
ab:["$","span","116",{"children":[["    }"],"\n"]}]
ac:["$","span","117",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"frame"}],"(app);"],"\n"]}]
ad:["$","span","118",{"children":[["  };"],"\n"]}]
ae:["$","span","119",{"children":[[],"\n"]}]
af:["$","span","120",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Prints the screen under a heading. */"}]],"\n"]}]
b0:["$","span","121",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}]," = ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"async"}]," (label) => {"],"\n"]}]
b1:["$","span","122",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"frame"}],"(app);"],"\n"]}]
b2:["$","span","123",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," screen = term.viewport.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"map"}],"((line) => line.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"trimEnd"}],"()).",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"join"}],"(",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'\\n'"}],");"],"\n"]}]
b3:["$","span","124",{"children":[["    console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`-- "}],"$${","label","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"\\n"}],"$${","screen","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"\\n`"}],");"],"\n"]}]
b4:["$","span","125",{"children":[["  };"],"\n"]}]
b5:["$","span","126",{"children":[[],"\n"]}]
b6:["$","span","127",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"until"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'TERM='"}],");"],"\n"]}]
b7:["$","span","128",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'it started, because it has a terminal, and knows the size of the box'"}],");"],"\n"]}]
b8:["$","span","129",{"children":[[],"\n"]}]
b9:["$","span","130",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"press"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'h'"}],", ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'i'"}],");"],"\n"]}]
ba:["$","span","131",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"until"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'> hi'"}],");"],"\n"]}]
bb:["$","span","132",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'typed: the terminal echoed it, and the child has not read anything yet'"}],");"],"\n"]}]
bc:["$","span","133",{"children":[[],"\n"]}]
bd:["$","span","134",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"press"}],"(KEYS.enter);"],"\n"]}]
be:["$","span","135",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"until"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'read a line: hi'"}],");"],"\n"]}]
bf:["$","span","136",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'Enter: the terminal handed the child the line'"}],");"],"\n"]}]
c0:["$","span","137",{"children":[[],"\n"]}]
c1:["$","span","138",{"children":[["  term.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"resize"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"40"}],", ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"10"}],");"],"\n"]}]
c2:["$","span","139",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (process.platform === ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'win32'"}],") {"],"\n"]}]
c3:["$","span","140",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// ConPTY tells a Node child about a resize only while it reads its input raw"}]],"\n"]}]
c4:["$","span","141",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'the box narrowed; on Windows a child reading lines is not told'"}],");"],"\n"]}]
c5:["$","span","142",{"children":[["  } ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," {"],"\n"]}]
c6:["$","span","143",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"until"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'resized to 38x'"}],");"],"\n"]}]
c7:["$","span","144",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'the box narrowed, and the child heard about it'"}],");"],"\n"]}]
c8:["$","span","145",{"children":[["  }"],"\n"]}]
c9:["$","span","146",{"children":[[],"\n"]}]
ca:["$","span","147",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"press"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'e'"}],", ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'x'"}],", ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'i'"}],", ",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"'t'"}],", KEYS.enter);"],"\n"]}]
cb:["$","span","148",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"until"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'bye'"}],");"],"\n"]}]
cc:["$","span","149",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," exit = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," child.exited;"],"\n"]}]
cd:["$","span","150",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`it exited with code "}],"$${","exit.code","}",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
ce:["$","span","151",{"children":[["  app.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"exit"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],");"],"\n"]}]
cf:["$","span","152",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," app.exited;"],"\n"]}]
d0:["$","span","153",{"children":[["}"],null]}]
c:"$undefined"
a:"$undefined"
6:"$undefined"
22:"$undefined"
1b:"$undefined"

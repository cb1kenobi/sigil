2:"$Sreact.fragment"
3:"/_next/static/chunks/048-r9k50-o2v.js"
4:I[75682,["$3"],"default"]
5:I[84733,["$3"],"default"]
e:"/_next/static/chunks/361lmbk68xtso.js"
f:"/_next/static/chunks/166nq1_isl17h.js"
10:I[9577,["$e","$f"],"Halftone"]
11:I[91002,["$e","$f"],""]
1b:"ViewportBoundary"
1c:I[48291,["$3"],"$1b"]
1d:"MetadataBoundary"
1e:I[48291,["$3"],"$1d"]
1f:"$Sreact.suspense"
20:I[25165,["$3"],"IconMark"]
7:X
7:C
8:X
d:[["children",{"s":"__PAGE__","h":160,"d":{"r":["$","$2","c",{"children":[["$","div",null,{"className":"flex flex-1 flex-col","children":[["$","div",null,{"className":"relative overflow-hidden border-b border-line ","children":[["$","$L10",null,{"variant":"sweep"}],["$","div",null,{"className":"layout-page relative flex flex-col gap-4 pt-9 pb-10 sm:pt-12 sm:pb-12","children":[["$","nav",null,{"aria-label":"Breadcrumb","children":["$","ol",null,{"className":"flex flex-wrap items-center gap-x-1.5 font-mono text-[13px] text-fg-body","children":[["$","li","Examples",{"className":"flex items-center gap-x-1.5","children":[null,["$","$L11",null,{"href":"/examples","className":"hover:text-brand","children":"Examples"}]]}],["$","li","Components",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","$L11",null,{"href":"/examples#demos-components","className":"hover:text-brand","children":"Components"}]]}],["$","li","terminal-view",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","span",null,{"aria-current":"page","children":"terminal-view"}]]}]]}]}],[["$","h1",null,{"className":"font-mono text-[30px] leading-[1.1] font-bold tracking-[-0.02em] break-words text-fg-strong sm:text-[44px]","children":"terminal-view"}],["$","p",null,{"className":"lede-docs max-w-[40em]","children":[["$","$2","0",{"children":"Another program's screen in a box: "}],["$","code","1",{"className":"bg-surface-2 px-1 font-mono text-[0.88em]","children":"TerminalView()"}],["$","$2","2",{"children":" over a real child process."}]]}],["$","p",null,{"className":"flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-fg-body","children":[["$","code",null,{"className":"font-mono","children":"demos/components/70-terminal-view.js"}],["$","a",null,{"className":"text-link hover:text-brand","href":"https://github.com/ttylabs/sigil/blob/main/demos/components/70-terminal-view.js","rel":"noreferrer","target":"_blank","children":"Source on GitHub"}]]}]]]}]]}],["$","div",null,{"className":"layout-page pb-24","children":["$","div",null,{"className":"max-w-[820px]","children":[["$","section",null,{"aria-labelledby":"what","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"what","children":"What it shows"}],["$","div",null,{"className":"mt-4","children":["$","div",null,{"className":"prose-sigil min-w-0 max-w-[44rem]","children":[["$","p","p-0",{"children":["The child is a few lines of Node that draw the way a full-screen program does:\nclear the screen, put a title at the top, redraw a progress bar in place with\nthe cursor moved to it and the line erased, and echo what is typed at a prompt\nit keeps on row five. ",["$","code","code-0",{"children":"taskLog"}]," would show every one of those redraws as another\nline; the emulator applies them, so the box shows what a terminal would."]}],"\n",["$","p","p-1",{"children":["It runs over pipes, which is all Node has -- so it is a program that draws\nwithout a terminal, and the demo asks it to with the environment\n",["$","code","code-0",{"children":"spawnInEmulator()"}]," sets. Keys the box is given are encoded and written to its\nstdin, so what is typed arrives at the child as it would at a terminal; Ctrl-D\nends it, and Ctrl-Q ends the demo, being a binding, which is consulted before\nthe focused box and so is not the child's to swallow. The box has the focus from\nthe start, and Ctrl-C is the child's as well: the app's own Ctrl-C quit is turned\noff, as a terminal hands Ctrl-C to what runs in it. Over pipes there is no line\ndiscipline to turn it into a signal, so the child reads the byte and drops the line\nit was typing, as a shell does."]}],"\n","$L12"]}]}]]}],"$L13","$L14","$L15","$L16"]}]}]]}],["$L17","$L18"],"$L19"]}],"p":"$@1a","v":null,"s":"$8"}}]]
b:[["children",{"s":{"n":"name","t":"d","k":"70-terminal-view","s":[]},"h":131168,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@c","v":"$7","s":"$8"},"c":"$Qd"}]]
9:[["children",{"s":{"n":"folder","t":"d","k":"components","s":[]},"h":393312,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@a","v":"$7","s":"$8"},"c":"$Qb"}]]
1:[["children",{"s":"examples","h":262208,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@6","v":"$7","s":"$8"},"c":"$Q9"}]]
0:{"t":{"t":{"s":"","h":262160,"c":"$Q1"},"h":{"r":["$","$2","h",{"children":[null,["$","$L1c",null,{"children":[["$","meta","0",{"charSet":"utf-8"}],["$","meta","1",{"name":"viewport","content":"width=device-width, initial-scale=1"}],["$","meta","2",{"name":"theme-color","content":"#0d0915"}]]}],["$","$L1e",null,{"children":[["$","div",null,{"hidden":true,"children":["$","$1f",null,{"name":"Next.Metadata","children":[["$","title","0",{"children":"terminal-view · Components · sigil"}],["$","meta","1",{"name":"description","content":"Another program's screen in a box: TerminalView() over a real child process."}],["$","meta","2",{"name":"application-name","content":"sigil"}],["$","link","3",{"rel":"manifest","href":"/manifest.webmanifest"}],["$","link","4",{"rel":"canonical","href":"https://sigil.ttylabs.dev/examples/components/70-terminal-view"}],["$","meta","5",{"property":"og:title","content":"terminal-view · Components · sigil"}],["$","meta","6",{"property":"og:description","content":"Another program's screen in a box: TerminalView() over a real child process."}],["$","meta","7",{"property":"og:url","content":"https://sigil.ttylabs.dev/examples/components/70-terminal-view"}],["$","meta","8",{"property":"og:site_name","content":"sigil"}],["$","meta","9",{"property":"og:locale","content":"en_US"}],["$","meta","10",{"property":"og:image","content":"https://sigil.ttylabs.dev/examples/components/70-terminal-view/opengraph-image?31478c84f20f030b"}],["$","meta","11",{"property":"og:image:type","content":"image/png"}],["$","meta","12",{"property":"og:image:width","content":"1200"}],["$","meta","13",{"property":"og:image:height","content":"630"}],["$","meta","14",{"property":"og:image:alt","content":"A sigil demo"}],["$","meta","15",{"property":"og:type","content":"website"}],["$","meta","16",{"name":"twitter:card","content":"summary_large_image"}],["$","meta","17",{"name":"twitter:title","content":"terminal-view · Components · sigil"}],["$","meta","18",{"name":"twitter:description","content":"Another program's screen in a box: TerminalView() over a real child process."}],["$","meta","19",{"name":"twitter:image","content":"https://sigil.ttylabs.dev/examples/components/70-terminal-view/opengraph-image?31478c84f20f030b"}],["$","meta","20",{"name":"twitter:image:alt","content":"A sigil demo"}],["$","meta","21",{"name":"twitter:image:type","content":"image/png"}],["$","meta","22",{"name":"twitter:image:width","content":"1200"}],["$","meta","23",{"name":"twitter:image:height","content":"630"}],["$","link","24",{"rel":"icon","href":"/favicon.ico?favicon.3s0lmfzjpnuz8.ico","sizes":"48x48","type":"image/x-icon"}],["$","link","25",{"rel":"icon","href":"/icon.svg?icon.043tsn8hmhm1z.svg","sizes":"any","type":"image/svg+xml"}],["$","link","26",{"rel":"apple-touch-icon","href":"/apple-icon.png?apple-icon.1o1i67hvsz906.png","sizes":"180x180","type":"image/png"}],["$","$L20","27",{}]]}]}],null]}],["$","meta",null,{"name":"next-size-adjust","content":""}]]}],"p":"$@21","v":null,"s":"$8"}},"u":"$@22","b":"upoWMmG-Z4YikkNjvXUfe"}
23:I[32959,["$e","$f"],"CopyButton"]
80:I[48291,["$3"],"OutletBoundary"]
:HL["/_next/static/chunks/21zegx2_b0hd1.css","style"]
12:["$","p","p-2",{"children":["Piped there is nobody to type, so the demo plays the keys through\n",["$","code","code-0",{"children":"createTestTerminal()"}]," and prints the screen after each step."]}]
13:["$","section",null,{"aria-labelledby":"run","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"run","children":"Run it"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"The demos import the built package, so build once from a clone of the repository."}],["$","figure",null,{"aria-label":"How to run demos/components/70-terminal-view.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L23",null,{"label":"Copy the commands","text":"pnpm build\nnode demos/components/70-terminal-view.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"pnpm build"]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/components/70-terminal-view.js"]}]]}]]}],[["$","p",null,{"className":"mt-5 text-[15px] leading-[1.6] text-fg-body","children":"The header of the file lists these as well:"}],["$","figure",null,{"aria-label":"More ways to run demos/components/70-terminal-view.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L23",null,{"label":"Copy the commands","text":"node demos/components/70-terminal-view.js\nnode demos/components/70-terminal-view.js | cat"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/components/70-terminal-view.js",["$","span","2",{"className":"text-dim","children":"          <- the child in a box, in a terminal"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/components/70-terminal-view.js | cat",["$","span","2",{"className":"text-dim","children":"    <- types to it itself, and prints the screen"}]]}]]}]]}]]]]}]
14:["$","section",null,{"aria-labelledby":"output","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"output","children":"What it prints"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"What the demo wrote when it was run with its output piped, which is how the demos are tested."}],["$","figure",null,{"aria-label":"What node demos/components/70-terminal-view.js printed","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L23",null,{"label":"Copy the commands","text":"node demos/components/70-terminal-view.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],["$","span","1",{"className":"text-dim","children":"node demos/components/70-terminal-view.js"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":["-- the child redrew its bar in place, and the box shows the result, not the redr"]}],["$","div","2",{"className":"min-h-[1lh] whitespace-pre ","children":["aws"]}],["$","div","3",{"className":"min-h-[1lh] whitespace-pre ","children":["node, run over pipes, in a TerminalView"]}],["$","div","4",{"className":"min-h-[1lh] whitespace-pre ","children":["┌──────────────────────────────────────┐"]}],["$","div","5",{"className":"min-h-[1lh] whitespace-pre ","children":["│build watcher   Ctrl-D quits          │"]}],["$","div","6",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}],["$","div","7",{"className":"min-h-[1lh] whitespace-pre ","children":["│########## 100%                       │"]}],["$","div","8",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}],["$","div","9",{"className":"min-h-[1lh] whitespace-pre ","children":["│>                                     │"]}],["$","div","10",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}],["$","div","11",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}],["$","div","12",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}],["$","div","13",{"className":"min-h-[1lh] whitespace-pre ","children":["└──────────────────────────────────────┘"]}],["$","div","14",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","15",{"className":"min-h-[1lh] whitespace-pre ","children":["-- typed: each key was encoded and written to the child, which echoed it"]}],["$","div","16",{"className":"min-h-[1lh] whitespace-pre ","children":["node, run over pipes, in a TerminalView"]}],["$","div","17",{"className":"min-h-[1lh] whitespace-pre ","children":["┌──────────────────────────────────────┐"]}],["$","div","18",{"className":"min-h-[1lh] whitespace-pre ","children":["│build watcher   Ctrl-D quits          │"]}],["$","div","19",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}],["$","div","20",{"className":"min-h-[1lh] whitespace-pre ","children":["│########## 100%                       │"]}],["$","div","21",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}],["$","div","22",{"className":"min-h-[1lh] whitespace-pre ","children":["│> hello                               │"]}],["$","div","23",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}],["$","div","24",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}],"$L24","$L25","$L26","$L27","$L28","$L29","$L2a","$L2b","$L2c","$L2d","$L2e","$L2f","$L30","$L31","$L32","$L33","$L34","$L35","$L36","$L37","$L38","$L39","$L3a","$L3b","$L3c","$L3d","$L3e","$L3f","$L40","$L41","$L42","$L43","$L44","$L45","$L46","$L47","$L48","$L49","$L4a","$L4b","$L4c","$L4d","$L4e"]}]]}]]]}]
4f:T1aaa,/**
 * Another program's screen in a box: `TerminalView()` over a real child process.
 *
 *   node demos/components/70-terminal-view.js          <- the child in a box, in a terminal
 *   node demos/components/70-terminal-view.js | cat    <- types to it itself, and prints the screen
 *
 * The child is a few lines of Node that draw the way a full-screen program does:
 * clear the screen, put a title at the top, redraw a progress bar in place with
 * the cursor moved to it and the line erased, and echo what is typed at a prompt
 * it keeps on row five. `taskLog` would show every one of those redraws as another
 * line; the emulator applies them, so the box shows what a terminal would.
 *
 * It runs over pipes, which is all Node has -- so it is a program that draws
 * without a terminal, and the demo asks it to with the environment
 * `spawnInEmulator()` sets. Keys the box is given are encoded and written to its
 * stdin, so what is typed arrives at the child as it would at a terminal; Ctrl-D
 * ends it, and Ctrl-Q ends the demo, being a binding, which is consulted before
 * the focused box and so is not the child's to swallow. The box has the focus from
 * the start, and Ctrl-C is the child's as well: the app's own Ctrl-C quit is turned
 * off, as a terminal hands Ctrl-C to what runs in it. Over pipes there is no line
 * discipline to turn it into a signal, so the child reads the byte and drops the line
 * it was typing, as a shell does.
 *
 * Piped there is nobody to type, so the demo plays the keys through
 * `createTestTerminal()` and prints the screen after each step.
 */
import { runApp, useApp } from '@ttylabs/sigil/app';
import { TerminalView } from '@ttylabs/sigil/components/terminal-view';
import { box, text } from '@ttylabs/sigil/element';
import { onMount } from '@ttylabs/sigil/renderer';
import { createTestTerminal, ctrl, frame, KEYS } from '@ttylabs/sigil/testing';
import { createEmulator, spawnInEmulator } from '@ttylabs/sigil/vt';

const live = process.stdin.isTTY && process.stdout.isTTY;

/** The child: a program that draws with the cursor, written as the one line it is run with. */
const CHILD = String.raw`
const out = (s) => process.stdout.write(s);
let typed = '';
let percent = 0;
out('\x1b[2J\x1b[H\x1b[1;36mbuild watcher\x1b[0m   Ctrl-D quits\r\n');
const draw = () => {
  const filled = Math.round(percent / 10);
  out('\x1b[3;1H\x1b[2K\x1b[32m' + '#'.repeat(filled) + '\x1b[90m' + '.'.repeat(10 - filled) + '\x1b[0m ' + percent + '%');
  out('\x1b[5;1H\x1b[2K> ' + typed);
};
draw();
const timer = setInterval(() => {
  percent = Math.min(100, percent + 25);
  draw();
  if (percent === 100) clearInterval(timer);
}, 30);
process.stdin.on('data', (data) => {
  for (const ch of String(data)) {
    if (ch === '\x03') {
      typed = '';
      out('\x1b[6;1H\x1b[2K^C, the line dropped');
    } else if (ch === '\x04') {
      out('\x1b[7;1H\x1b[33mbye\x1b[0m\r\n');
      process.exit(0);
    } else if (ch === '\r') {
      out('\x1b[6;1H\x1b[2Kyou sent: ' + typed);
      typed = '';
    } else if (ch === '\x7f') {
      typed = typed.slice(0, -1);
    } else {
      typed += ch;
    }
  }
  draw();
});
`;

/** The app: a heading and the child, filling what is left. */
function TerminalDemo(vt, child) {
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
    text('node, run over pipes, in a TerminalView  ·  Ctrl-D ends the child, Ctrl-Q the demo', {
      class: 'sigil-muted',
      height: 1,
    }),
    view
  );
}

/** Starts the child, with the screen it will draw on already the size it is shown at. */
function start(columns, rows) {
  // the box is two cells narrower and three rows shorter than the screen: its border and the heading
  const vt = createEmulator({ cols: columns - 2, rows: rows - 3 });
  const child = spawnInEmulator(vt, process.execPath, ['-e', CHILD]);
  return { child, vt };
}

if (live) {
  const { child, vt } = start(process.stdout.columns ?? 80, process.stdout.rows ?? 24);
  // Ctrl-C belongs to the child, as in any terminal: Ctrl-Q is the way out
  const app = runApp(() => TerminalDemo(vt, child), { mouse: true, quit: false });
  child.exited.then(() => {
    // leave the last screen up for a moment, which is the time to read "bye"
    setTimeout(() => app.exit(0), 700);
  });
  process.exitCode = await app.exited;
  child.kill();
} else {
  const term = createTestTerminal({ colorLevel: 0, columns: 40, rows: 11 });
  const { child, vt } = start(40, 11);
  const app = runApp(() => TerminalDemo(vt, child), {
    console: false,
    detect: false,
    mouse: true,
    quit: false,
    terminal: term.terminal,
  });
  await frame(app);

  /** Waits for the child to have drawn something, which is the only thing it can be waited on for. */
  const until = async (words) => {
    const deadline = Date.now() + 5000;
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

  await until('100%');
  await show('the child redrew its bar in place, and the box shows the result, not the redraws');

  await term.press('h', 'e', 'l', 'l', 'o');
  await until('> hello');
  await show('typed: each key was encoded and written to the child, which echoed it');

  await term.press(KEYS.backspace, KEYS.enter);
  await until('you sent: hell');
  await show('Backspace and Enter reached it too: the child answered on its own row');

  await term.press('o', 'o', 'p', 's', ctrl('c'));
  await until('^C, the line dropped');
  await show('Ctrl-C went to the child rather than ending the demo, and it dropped the line');

  await term.press(ctrl('d'));
  await until('bye');
  await show('Ctrl-D ended it: what a program prints as it exits is on the screen');

  const exit = await child.exited;
  console.log(`the child exited with code ${exit.code}`);
  app.exit(0);
  await app.exited;
}15:["$","section",null,{"aria-labelledby":"source","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"source","children":"Source"}],["$","figure",null,{"aria-label":"demos/components/70-terminal-view.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar justify-between","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"demos/components/70-terminal-view.js"}],["$","$L23",null,{"label":"Copy demos/components/70-terminal-view.js","text":"$4f"}]]}],"$L50"]}]]}]
16:["$","section",null,{"aria-labelledby":"more","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"more","children":"More in components"}],["$","ul",null,{"className":"mt-4 grid gap-x-6 gap-y-1.5 font-mono text-[13px] sm:grid-cols-2","children":[["$","li","01-spinner",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/01-spinner","children":"spinner"}]}],["$","li","02-progress",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/02-progress","children":"progress"}]}],["$","li","03-table",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/03-table","children":"table"}]}],["$","li","04-prompts",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/04-prompts","children":"prompts"}]}],["$","li","05-live-region",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/05-live-region","children":"live-region"}]}],["$","li","06-ansi-and-wrap",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/06-ansi-and-wrap","children":"ansi-and-wrap"}]}],["$","li","07-typewriter",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/07-typewriter","children":"typewriter"}]}],["$","li","08-large-text",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/08-large-text","children":"large-text"}]}],["$","li","09-decrypt",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/09-decrypt","children":"decrypt"}]}],["$","li","10-qrcode",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/10-qrcode","children":"qrcode"}]}],["$","li","11-choices",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/11-choices","children":"choices"}]}],["$","li","12-autocomplete",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/12-autocomplete","children":"autocomplete"}]}],["$","li","13-number",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/13-number","children":"number"}]}],["$","li","14-group",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/14-group","children":"group"}]}],["$","li","15-tasks",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/15-tasks","children":"tasks"}]}],["$","li","16-log",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/16-log","children":"log"}]}],["$","li","17-note",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/17-note","children":"note"}]}],["$","li","18-path",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/18-path","children":"path"}]}],["$","li","19-date",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/19-date","children":"date"}]}],["$","li","20-key-help",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/20-key-help","children":"key-help"}]}],["$","li","21-list",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/21-list","children":"list"}]}],["$","li","22-group-multiselect",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/22-group-multiselect","children":"group-multiselect"}]}],["$","li","23-autocomplete-multiselect",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/23-autocomplete-multiselect","children":"autocomplete-multiselect"}]}],["$","li","24-select-key",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/24-select-key","children":"select-key"}]}],["$","li","25-sort",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/25-sort","children":"sort"}]}],["$","li","26-multi-progress",{"children":"$L51"}],"$L52","$L53","$L54","$L55","$L56","$L57","$L58","$L59","$L5a","$L5b","$L5c","$L5d","$L5e","$L5f","$L60","$L61","$L62","$L63","$L64","$L65","$L66","$L67","$L68","$L69","$L6a","$L6b","$L6c","$L6d","$L6e","$L6f","$L70","$L71","$L72","$L73","$L74","$L75","$L76","$L77","$L78","$L79","$L7a","$L7b","$L7c","$L7d","$L7e","$L7f"]}]]}]
17:["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/21zegx2_b0hd1.css","precedence":"next"}]
18:["$","script","script-0",{"src":"/_next/static/chunks/166nq1_isl17h.js","async":true}]
19:["$","$L80",null,{"children":["$","$1f",null,{"name":"Next.MetadataOutlet","children":"$@81"}]}]
22:true
8:300
24:["$","div","25",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}]
25:["$","div","26",{"className":"min-h-[1lh] whitespace-pre ","children":["└──────────────────────────────────────┘"]}]
26:["$","div","27",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
27:["$","div","28",{"className":"min-h-[1lh] whitespace-pre ","children":["-- Backspace and Enter reached it too: the child answered on its own row"]}]
28:["$","div","29",{"className":"min-h-[1lh] whitespace-pre ","children":["node, run over pipes, in a TerminalView"]}]
29:["$","div","30",{"className":"min-h-[1lh] whitespace-pre ","children":["┌──────────────────────────────────────┐"]}]
2a:["$","div","31",{"className":"min-h-[1lh] whitespace-pre ","children":["│build watcher   Ctrl-D quits          │"]}]
2b:["$","div","32",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}]
2c:["$","div","33",{"className":"min-h-[1lh] whitespace-pre ","children":["│########## 100%                       │"]}]
2d:["$","div","34",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}]
2e:["$","div","35",{"className":"min-h-[1lh] whitespace-pre ","children":["│>                                     │"]}]
2f:["$","div","36",{"className":"min-h-[1lh] whitespace-pre ","children":["│you sent: hell                        │"]}]
30:["$","div","37",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}]
31:["$","div","38",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}]
32:["$","div","39",{"className":"min-h-[1lh] whitespace-pre ","children":["└──────────────────────────────────────┘"]}]
33:["$","div","40",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
34:["$","div","41",{"className":"min-h-[1lh] whitespace-pre ","children":["-- Ctrl-C went to the child rather than ending the demo, and it dropped the line"]}]
35:["$","div","42",{"className":"min-h-[1lh] whitespace-pre ","children":["node, run over pipes, in a TerminalView"]}]
36:["$","div","43",{"className":"min-h-[1lh] whitespace-pre ","children":["┌──────────────────────────────────────┐"]}]
37:["$","div","44",{"className":"min-h-[1lh] whitespace-pre ","children":["│build watcher   Ctrl-D quits          │"]}]
38:["$","div","45",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}]
39:["$","div","46",{"className":"min-h-[1lh] whitespace-pre ","children":["│########## 100%                       │"]}]
3a:["$","div","47",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}]
3b:["$","div","48",{"className":"min-h-[1lh] whitespace-pre ","children":["│>                                     │"]}]
3c:["$","div","49",{"className":"min-h-[1lh] whitespace-pre ","children":["│^C, the line dropped                  │"]}]
3d:["$","div","50",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}]
3e:["$","div","51",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}]
3f:["$","div","52",{"className":"min-h-[1lh] whitespace-pre ","children":["└──────────────────────────────────────┘"]}]
40:["$","div","53",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
41:["$","div","54",{"className":"min-h-[1lh] whitespace-pre ","children":["-- Ctrl-D ended it: what a program prints as it exits is on the screen"]}]
42:["$","div","55",{"className":"min-h-[1lh] whitespace-pre ","children":["node, run over pipes, in a TerminalView"]}]
43:["$","div","56",{"className":"min-h-[1lh] whitespace-pre ","children":["┌──────────────────────────────────────┐"]}]
44:["$","div","57",{"className":"min-h-[1lh] whitespace-pre ","children":["│build watcher   Ctrl-D quits          │"]}]
45:["$","div","58",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}]
46:["$","div","59",{"className":"min-h-[1lh] whitespace-pre ","children":["│########## 100%                       │"]}]
47:["$","div","60",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}]
48:["$","div","61",{"className":"min-h-[1lh] whitespace-pre ","children":["│>                                     │"]}]
49:["$","div","62",{"className":"min-h-[1lh] whitespace-pre ","children":["│^C, the line dropped                  │"]}]
4a:["$","div","63",{"className":"min-h-[1lh] whitespace-pre ","children":["│bye                                   │"]}]
4b:["$","div","64",{"className":"min-h-[1lh] whitespace-pre ","children":["│                                      │"]}]
4c:["$","div","65",{"className":"min-h-[1lh] whitespace-pre ","children":["└──────────────────────────────────────┘"]}]
4d:["$","div","66",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
4e:["$","div","67",{"className":"min-h-[1lh] whitespace-pre ","children":["the child exited with code 0"]}]
50:["$","pre",null,{"className":"overflow-x-auto px-5 pt-[18px] pb-[22px] font-mono text-code text-fg-code focus-visible:-outline-offset-2","data-copy-body":"","tabIndex":0,"children":["$","code",null,{"children":[["$","span","0",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}],["$","span","1",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Another program's screen in a box: `TerminalView()` over a real child process."}]],"\n"]}],["$","span","2",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","3",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/components/70-terminal-view.js          <- the child in a box, in a terminal"}]],"\n"]}],["$","span","4",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/components/70-terminal-view.js | cat    <- types to it itself, and prints the screen"}]],"\n"]}],["$","span","5",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","6",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * The child is a few lines of Node that draw the way a full-screen program does:"}]],"\n"]}],["$","span","7",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * clear the screen, put a title at the top, redraw a progress bar in place with"}]],"\n"]}],["$","span","8",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * the cursor moved to it and the line erased, and echo what is typed at a prompt"}]],"\n"]}],["$","span","9",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * it keeps on row five. `taskLog` would show every one of those redraws as another"}]],"\n"]}],["$","span","10",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * line; the emulator applies them, so the box shows what a terminal would."}]],"\n"]}],["$","span","11",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","12",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * It runs over pipes, which is all Node has -- so it is a program that draws"}]],"\n"]}],["$","span","13",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * without a terminal, and the demo asks it to with the environment"}]],"\n"]}],["$","span","14",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `spawnInEmulator()` sets. Keys the box is given are encoded and written to its"}]],"\n"]}],["$","span","15",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * stdin, so what is typed arrives at the child as it would at a terminal; Ctrl-D"}]],"\n"]}],["$","span","16",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * ends it, and Ctrl-Q ends the demo, being a binding, which is consulted before"}]],"\n"]}],["$","span","17",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * the focused box and so is not the child's to swallow. The box has the focus from"}]],"\n"]}],["$","span","18",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * the start, and Ctrl-C is the child's as well: the app's own Ctrl-C quit is turned"}]],"\n"]}],["$","span","19",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * off, as a terminal hands Ctrl-C to what runs in it. Over pipes there is no line"}]],"\n"]}],"$L82","$L83","$L84","$L85","$L86","$L87","$L88","$L89","$L8a","$L8b","$L8c","$L8d","$L8e","$L8f","$L90","$L91","$L92","$L93","$L94","$L95","$L96","$L97","$L98","$L99","$L9a","$L9b","$L9c","$L9d","$L9e","$L9f","$La0","$La1","$La2","$La3","$La4","$La5","$La6","$La7","$La8","$La9","$Laa","$Lab","$Lac","$Lad","$Lae","$Laf","$Lb0","$Lb1","$Lb2","$Lb3","$Lb4","$Lb5","$Lb6","$Lb7","$Lb8","$Lb9","$Lba","$Lbb","$Lbc","$Lbd","$Lbe","$Lbf","$Lc0","$Lc1","$Lc2","$Lc3","$Lc4","$Lc5","$Lc6","$Lc7","$Lc8","$Lc9","$Lca","$Lcb","$Lcc","$Lcd","$Lce","$Lcf","$Ld0","$Ld1","$Ld2","$Ld3","$Ld4","$Ld5","$Ld6","$Ld7","$Ld8","$Ld9","$Lda","$Ldb","$Ldc","$Ldd","$Lde","$Ldf","$Le0","$Le1","$Le2","$Le3","$Le4","$Le5","$Le6","$Le7","$Le8","$Le9","$Lea","$Leb","$Lec","$Led","$Lee","$Lef","$Lf0","$Lf1","$Lf2","$Lf3","$Lf4","$Lf5","$Lf6","$Lf7","$Lf8","$Lf9","$Lfa","$Lfb","$Lfc","$Lfd","$Lfe","$Lff","$L100","$L101","$L102","$L103","$L104","$L105","$L106","$L107","$L108","$L109","$L10a","$L10b","$L10c","$L10d","$L10e","$L10f","$L110","$L111","$L112","$L113","$L114","$L115","$L116","$L117"]}]}]
51:["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/26-multi-progress","children":"multi-progress"}]
52:["$","li","27-charts",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/27-charts","children":"charts"}]}]
53:["$","li","28-calendar",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/28-calendar","children":"calendar"}]}]
54:["$","li","29-toggle",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/29-toggle","children":"toggle"}]}]
55:["$","li","30-badge",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/30-badge","children":"badge"}]}]
56:["$","li","31-rule",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/31-rule","children":"rule"}]}]
57:["$","li","32-paginator",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/32-paginator","children":"paginator"}]}]
58:["$","li","33-masked-text",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/33-masked-text","children":"masked-text"}]}]
59:["$","li","34-outline",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/34-outline","children":"outline"}]}]
5a:["$","li","35-file-picker",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/35-file-picker","children":"file-picker"}]}]
5b:["$","li","36-select-row",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/36-select-row","children":"select-row"}]}]
5c:["$","li","37-clock",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/37-clock","children":"clock"}]}]
5d:["$","li","38-spinners",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/38-spinners","children":"spinners"}]}]
5e:["$","li","39-tree",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/39-tree","children":"tree"}]}]
5f:["$","li","40-pager",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/40-pager","children":"pager"}]}]
60:["$","li","41-collapsible",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/41-collapsible","children":"collapsible"}]}]
61:["$","li","42-group-back",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/42-group-back","children":"group-back"}]}]
62:["$","li","43-concurrent-tasks",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/43-concurrent-tasks","children":"concurrent-tasks"}]}]
63:["$","li","44-editor",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/44-editor","children":"editor"}]}]
64:["$","li","45-multiline-extras",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/45-multiline-extras","children":"multiline-extras"}]}]
65:["$","li","46-accessible",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/46-accessible","children":"accessible"}]}]
66:["$","li","47-diff",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/47-diff","children":"diff"}]}]
67:["$","li","48-tabs",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/48-tabs","children":"tabs"}]}]
68:["$","li","49-modal",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/49-modal","children":"modal"}]}]
69:["$","li","50-text-field",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/50-text-field","children":"text-field"}]}]
6a:["$","li","51-toast",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/51-toast","children":"toast"}]}]
6b:["$","li","52-tooltip",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/52-tooltip","children":"tooltip"}]}]
6c:["$","li","53-settled-answers",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/53-settled-answers","children":"settled-answers"}]}]
6d:["$","li","54-markdown",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/54-markdown","children":"markdown"}]}]
6e:["$","li","55-image",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/55-image","children":"image"}]}]
6f:["$","li","56-panels",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/56-panels","children":"panels"}]}]
70:["$","li","57-form-controls",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/57-form-controls","children":"form-controls"}]}]
71:["$","li","58-list-view",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/58-list-view","children":"list-view"}]}]
72:["$","li","59-text-area",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/59-text-area","children":"text-area"}]}]
73:["$","li","60-live-charts",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/60-live-charts","children":"live-charts"}]}]
74:["$","li","61-menus",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/61-menus","children":"menus"}]}]
75:["$","li","62-slider",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/62-slider","children":"slider"}]}]
76:["$","li","63-data-table",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/63-data-table","children":"data-table"}]}]
77:["$","li","64-tree-list-view",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/64-tree-list-view","children":"tree-list-view"}]}]
78:["$","li","65-highlight",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/65-highlight","children":"highlight"}]}]
79:["$","li","66-diff-view",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/66-diff-view","children":"diff-view"}]}]
7a:["$","li","67-treemap",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/67-treemap","children":"treemap"}]}]
7b:["$","li","68-repl",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/68-repl","children":"repl"}]}]
7c:["$","li","69-command-repl",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/69-command-repl","children":"command-repl"}]}]
7d:["$","li","70-terminal-view",{"children":["$","span",null,{"aria-current":"page","className":"text-fg-strong","children":"terminal-view"}]}]
7e:["$","li","71-grid-multiselect",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/71-grid-multiselect","children":"grid-multiselect"}]}]
7f:["$","li","72-highlight-tree-sitter",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/72-highlight-tree-sitter","children":"highlight-tree-sitter"}]}]
81:null
8:C
82:["$","span","20",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * discipline to turn it into a signal, so the child reads the byte and drops the line"}]],"\n"]}]
83:["$","span","21",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * it was typing, as a shell does."}]],"\n"]}]
84:["$","span","22",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
85:["$","span","23",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Piped there is nobody to type, so the demo plays the keys through"}]],"\n"]}]
86:["$","span","24",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `createTestTerminal()` and prints the screen after each step."}]],"\n"]}]
87:["$","span","25",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
88:["$","span","26",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { runApp, useApp } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/app'"}],";"],"\n"]}]
89:["$","span","27",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { TerminalView } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/components/terminal-view'"}],";"],"\n"]}]
8a:["$","span","28",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { box, text } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/element'"}],";"],"\n"]}]
8b:["$","span","29",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { onMount } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/renderer'"}],";"],"\n"]}]
8c:["$","span","30",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createTestTerminal, ctrl, frame, KEYS } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/testing'"}],";"],"\n"]}]
8d:["$","span","31",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createEmulator, spawnInEmulator } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/vt'"}],";"],"\n"]}]
8e:["$","span","32",{"children":[[],"\n"]}]
8f:["$","span","33",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," live = process.stdin.isTTY && process.stdout.isTTY;"],"\n"]}]
90:["$","span","34",{"children":[[],"\n"]}]
91:["$","span","35",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** The child: a program that draws with the cursor, written as the one line it is run with. */"}]],"\n"]}]
92:["$","span","36",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," CHILD = String.",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"raw"}],["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]],"\n"]}]
93:["$","span","37",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"const out = (s) => process.stdout.write(s);"}]],"\n"]}]
94:["$","span","38",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"let typed = '';"}]],"\n"]}]
95:["$","span","39",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"let percent = 0;"}]],"\n"]}]
96:["$","span","40",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"out('\\x1b[2J\\x1b[H\\x1b[1;36mbuild watcher\\x1b[0m   Ctrl-D quits\\r\\n');"}]],"\n"]}]
97:["$","span","41",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"const draw = () => {"}]],"\n"]}]
98:["$","span","42",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  const filled = Math.round(percent / 10);"}]],"\n"]}]
99:["$","span","43",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  out('\\x1b[3;1H\\x1b[2K\\x1b[32m' + '#'.repeat(filled) + '\\x1b[90m' + '.'.repeat(10 - filled) + '\\x1b[0m ' + percent + '%');"}]],"\n"]}]
9a:["$","span","44",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  out('\\x1b[5;1H\\x1b[2K> ' + typed);"}]],"\n"]}]
9b:["$","span","45",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"};"}]],"\n"]}]
9c:["$","span","46",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"draw();"}]],"\n"]}]
9d:["$","span","47",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"const timer = setInterval(() => {"}]],"\n"]}]
9e:["$","span","48",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  percent = Math.min(100, percent + 25);"}]],"\n"]}]
9f:["$","span","49",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  draw();"}]],"\n"]}]
a0:["$","span","50",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  if (percent === 100) clearInterval(timer);"}]],"\n"]}]
a1:["$","span","51",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"}, 30);"}]],"\n"]}]
a2:["$","span","52",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"process.stdin.on('data', (data) => {"}]],"\n"]}]
a3:["$","span","53",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  for (const ch of String(data)) {"}]],"\n"]}]
a4:["$","span","54",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    if (ch === '\\x03') {"}]],"\n"]}]
a5:["$","span","55",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"      typed = '';"}]],"\n"]}]
a6:["$","span","56",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"      out('\\x1b[6;1H\\x1b[2K^C, the line dropped');"}]],"\n"]}]
a7:["$","span","57",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    } else if (ch === '\\x04') {"}]],"\n"]}]
a8:["$","span","58",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"      out('\\x1b[7;1H\\x1b[33mbye\\x1b[0m\\r\\n');"}]],"\n"]}]
a9:["$","span","59",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"      process.exit(0);"}]],"\n"]}]
aa:["$","span","60",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    } else if (ch === '\\r') {"}]],"\n"]}]
ab:["$","span","61",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"      out('\\x1b[6;1H\\x1b[2Kyou sent: ' + typed);"}]],"\n"]}]
ac:["$","span","62",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"      typed = '';"}]],"\n"]}]
ad:["$","span","63",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    } else if (ch === '\\x7f') {"}]],"\n"]}]
ae:["$","span","64",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"      typed = typed.slice(0, -1);"}]],"\n"]}]
af:["$","span","65",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    } else {"}]],"\n"]}]
b0:["$","span","66",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"      typed += ch;"}]],"\n"]}]
b1:["$","span","67",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    }"}]],"\n"]}]
b2:["$","span","68",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  }"}]],"\n"]}]
b3:["$","span","69",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  draw();"}]],"\n"]}]
b4:["$","span","70",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"});"}]],"\n"]}]
b5:["$","span","71",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],";"],"\n"]}]
b6:["$","span","72",{"children":[[],"\n"]}]
b7:["$","span","73",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** The app: a heading and the child, filling what is left. */"}]],"\n"]}]
b8:["$","span","74",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"TerminalDemo"}],"(vt, child) {"],"\n"]}]
b9:["$","span","75",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," app = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"useApp"}],"();"],"\n"]}]
ba:["$","span","76",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// a binding, so the child cannot swallow the one key that leaves the demo"}]],"\n"]}]
bb:["$","span","77",{"children":[["  app.input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"bind"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'ctrl+q'"}],", () => app.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"exit"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],"));"],"\n"]}]
bc:["$","span","78",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," view = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"TerminalView"}],"({"],"\n"]}]
bd:["$","span","79",{"children":[["    emulator: vt,"],"\n"]}]
be:["$","span","80",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"onInput"}],": (data) => child.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"write"}],"(data),"],"\n"]}]
bf:["$","span","81",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"onResize"}],": ({ cols, rows }) => child.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"resize"}],"(cols, rows),"],"\n"]}]
c0:["$","span","82",{"children":[["    props: { ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'border-style'"}],": ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'single'"}],", ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'flex-grow'"}],": ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"1"}]," },"],"\n"]}]
c1:["$","span","83",{"children":[["  });"],"\n"]}]
c2:["$","span","84",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the box is the whole point of the app, so it starts with the focus rather than"}]],"\n"]}]
c3:["$","span","85",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// waiting for a Tab -- which, once it is focused, is the child's key anyway"}]],"\n"]}]
c4:["$","span","86",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"onMount"}],"(() => app.input.focus.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"focus"}],"(view));"],"\n"]}]
c5:["$","span","87",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"("],"\n"]}]
c6:["$","span","88",{"children":[["    { ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'flex-direction'"}],": ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'column'"}],", ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'flex-grow'"}],": ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"1"}]," },"],"\n"]}]
c7:["$","span","89",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'node, run over pipes, in a TerminalView  ·  Ctrl-D ends the child, Ctrl-Q the demo'"}],", {"],"\n"]}]
c8:["$","span","90",{"children":[["      class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'sigil-muted'"}],","],"\n"]}]
c9:["$","span","91",{"children":[["      height: ",["$","span","1",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],","],"\n"]}]
ca:["$","span","92",{"children":[["    }),"],"\n"]}]
cb:["$","span","93",{"children":[["    view"],"\n"]}]
cc:["$","span","94",{"children":[["  );"],"\n"]}]
cd:["$","span","95",{"children":[["}"],"\n"]}]
ce:["$","span","96",{"children":[[],"\n"]}]
cf:["$","span","97",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Starts the child, with the screen it will draw on already the size it is shown at. */"}]],"\n"]}]
d0:["$","span","98",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"start"}],"(columns, rows) {"],"\n"]}]
d1:["$","span","99",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the box is two cells narrower and three rows shorter than the screen: its border and the heading"}]],"\n"]}]
d2:["$","span","100",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," vt = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createEmulator"}],"({ cols: columns - ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"2"}],", rows: rows - ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"3"}]," });"],"\n"]}]
d3:["$","span","101",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," child = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"spawnInEmulator"}],"(vt, process.execPath, [",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'-e'"}],", CHILD]);"],"\n"]}]
d4:["$","span","102",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," { child, vt };"],"\n"]}]
d5:["$","span","103",{"children":[["}"],"\n"]}]
d6:["$","span","104",{"children":[[],"\n"]}]
d7:["$","span","105",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (live) {"],"\n"]}]
d8:["$","span","106",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," { child, vt } = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"start"}],"(process.stdout.columns ?? ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"80"}],", process.stdout.rows ?? ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"24"}],");"],"\n"]}]
d9:["$","span","107",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// Ctrl-C belongs to the child, as in any terminal: Ctrl-Q is the way out"}]],"\n"]}]
da:["$","span","108",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," app = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"runApp"}],"(() => ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"TerminalDemo"}],"(vt, child), { mouse: ",["$","span","7",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],", quit: ",["$","span","9",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}]," });"],"\n"]}]
db:["$","span","109",{"children":[["  child.exited.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"then"}],"(() => {"],"\n"]}]
dc:["$","span","110",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// leave the last screen up for a moment, which is the time to read \"bye\""}]],"\n"]}]
dd:["$","span","111",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setTimeout"}],"(() => app.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"exit"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],"), ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"700"}],");"],"\n"]}]
de:["$","span","112",{"children":[["  });"],"\n"]}]
df:["$","span","113",{"children":[["  process.exitCode = ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," app.exited;"],"\n"]}]
e0:["$","span","114",{"children":[["  child.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"kill"}],"();"],"\n"]}]
e1:["$","span","115",{"children":[["} ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," {"],"\n"]}]
e2:["$","span","116",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," term = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createTestTerminal"}],"({ colorLevel: ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],", columns: ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"40"}],", rows: ",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"11"}]," });"],"\n"]}]
e3:["$","span","117",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," { child, vt } = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"start"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"40"}],", ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"11"}],");"],"\n"]}]
e4:["$","span","118",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," app = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"runApp"}],"(() => ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"TerminalDemo"}],"(vt, child), {"],"\n"]}]
e5:["$","span","119",{"children":[["    console: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],","],"\n"]}]
e6:["$","span","120",{"children":[["    detect: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],","],"\n"]}]
e7:["$","span","121",{"children":[["    mouse: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],","],"\n"]}]
e8:["$","span","122",{"children":[["    quit: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],","],"\n"]}]
e9:["$","span","123",{"children":[["    terminal: term.terminal,"],"\n"]}]
ea:["$","span","124",{"children":[["  });"],"\n"]}]
eb:["$","span","125",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"frame"}],"(app);"],"\n"]}]
ec:["$","span","126",{"children":[[],"\n"]}]
ed:["$","span","127",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Waits for the child to have drawn something, which is the only thing it can be waited on for. */"}]],"\n"]}]
ee:["$","span","128",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"until"}]," = ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"async"}]," (words) => {"],"\n"]}]
ef:["$","span","129",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," deadline = Date.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"now"}],"() + ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"5000"}],";"],"\n"]}]
f0:["$","span","130",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"while"}]," (!vt.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"().",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"join"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'\\n'"}],").",["$","span","9",{"style":{"color":"var(--color-syn-function)"},"children":"includes"}],"(words)) {"],"\n"]}]
f1:["$","span","131",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (Date.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"now"}],"() > deadline) {"],"\n"]}]
f2:["$","span","132",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"throw"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"Error"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"`The child never drew \""}],"$${","words","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"\": "}],"$${","JSON.",["$","span","14",{"style":{"color":"var(--color-syn-function)"},"children":"stringify"}],"(vt.",["$","span","16",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"())","}",["$","span","19",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
f3:["$","span","133",{"children":[["      }"],"\n"]}]
f4:["$","span","134",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," Promise((resolve) => ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"setTimeout"}],"(resolve, ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"10"}],"));"],"\n"]}]
f5:["$","span","135",{"children":[["    }"],"\n"]}]
f6:["$","span","136",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"frame"}],"(app);"],"\n"]}]
f7:["$","span","137",{"children":[["  };"],"\n"]}]
f8:["$","span","138",{"children":[[],"\n"]}]
f9:["$","span","139",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Prints the screen under a heading. */"}]],"\n"]}]
fa:["$","span","140",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}]," = ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"async"}]," (label) => {"],"\n"]}]
fb:["$","span","141",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"frame"}],"(app);"],"\n"]}]
fc:["$","span","142",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," screen = term.viewport.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"map"}],"((line) => line.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"trimEnd"}],"()).",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"join"}],"(",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'\\n'"}],");"],"\n"]}]
fd:["$","span","143",{"children":[["    console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`-- "}],"$${","label","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"\\n"}],"$${","screen","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"\\n`"}],");"],"\n"]}]
fe:["$","span","144",{"children":[["  };"],"\n"]}]
ff:["$","span","145",{"children":[[],"\n"]}]
100:["$","span","146",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"until"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'100%'"}],");"],"\n"]}]
101:["$","span","147",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'the child redrew its bar in place, and the box shows the result, not the redraws'"}],");"],"\n"]}]
102:["$","span","148",{"children":[[],"\n"]}]
103:["$","span","149",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"press"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'h'"}],", ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'e'"}],", ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'l'"}],", ",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"'l'"}],", ",["$","span","13",{"style":{"color":"var(--color-syn-string)"},"children":"'o'"}],");"],"\n"]}]
104:["$","span","150",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"until"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'> hello'"}],");"],"\n"]}]
105:["$","span","151",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'typed: each key was encoded and written to the child, which echoed it'"}],");"],"\n"]}]
106:["$","span","152",{"children":[[],"\n"]}]
107:["$","span","153",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"press"}],"(KEYS.backspace, KEYS.enter);"],"\n"]}]
108:["$","span","154",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"until"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'you sent: hell'"}],");"],"\n"]}]
109:["$","span","155",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'Backspace and Enter reached it too: the child answered on its own row'"}],");"],"\n"]}]
10a:["$","span","156",{"children":[[],"\n"]}]
10b:["$","span","157",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"press"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'o'"}],", ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'o'"}],", ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'p'"}],", ",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"'s'"}],", ",["$","span","13",{"style":{"color":"var(--color-syn-function)"},"children":"ctrl"}],"(",["$","span","15",{"style":{"color":"var(--color-syn-string)"},"children":"'c'"}],"));"],"\n"]}]
10c:["$","span","158",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"until"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'^C, the line dropped'"}],");"],"\n"]}]
10d:["$","span","159",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'Ctrl-C went to the child rather than ending the demo, and it dropped the line'"}],");"],"\n"]}]
10e:["$","span","160",{"children":[[],"\n"]}]
10f:["$","span","161",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"press"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"ctrl"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'d'"}],"));"],"\n"]}]
110:["$","span","162",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"until"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'bye'"}],");"],"\n"]}]
111:["$","span","163",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'Ctrl-D ended it: what a program prints as it exits is on the screen'"}],");"],"\n"]}]
112:["$","span","164",{"children":[[],"\n"]}]
113:["$","span","165",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," exit = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," child.exited;"],"\n"]}]
114:["$","span","166",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`the child exited with code "}],"$${","exit.code","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
115:["$","span","167",{"children":[["  app.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"exit"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],");"],"\n"]}]
116:["$","span","168",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," app.exited;"],"\n"]}]
117:["$","span","169",{"children":[["}"],null]}]
c:"$undefined"
a:"$undefined"
6:"$undefined"
21:"$undefined"
1a:"$undefined"

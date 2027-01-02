2:"$Sreact.fragment"
3:"/_next/static/chunks/048-r9k50-o2v.js"
4:I[75682,["$3"],"default"]
5:I[84733,["$3"],"default"]
e:"/_next/static/chunks/361lmbk68xtso.js"
f:"/_next/static/chunks/166nq1_isl17h.js"
10:I[9577,["$e","$f"],"Halftone"]
11:I[91002,["$e","$f"],""]
1d:"ViewportBoundary"
1e:I[48291,["$3"],"$1d"]
1f:"MetadataBoundary"
20:I[48291,["$3"],"$1f"]
21:"$Sreact.suspense"
22:I[25165,["$3"],"IconMark"]
7:X
7:C
8:X
d:[["children",{"s":"__PAGE__","h":160,"d":{"r":["$","$2","c",{"children":[["$","div",null,{"className":"flex flex-1 flex-col","children":[["$","div",null,{"className":"relative overflow-hidden border-b border-line ","children":[["$","$L10",null,{"variant":"sweep"}],["$","div",null,{"className":"layout-page relative flex flex-col gap-4 pt-9 pb-10 sm:pt-12 sm:pb-12","children":[["$","nav",null,{"aria-label":"Breadcrumb","children":["$","ol",null,{"className":"flex flex-wrap items-center gap-x-1.5 font-mono text-[13px] text-fg-body","children":[["$","li","Examples",{"className":"flex items-center gap-x-1.5","children":[null,["$","$L11",null,{"href":"/examples","className":"hover:text-brand","children":"Examples"}]]}],["$","li","The element tree",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","$L11",null,{"href":"/examples#demos-element","className":"hover:text-brand","children":"The element tree"}]]}],["$","li","panes",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","span",null,{"aria-current":"page","children":"panes"}]]}]]}]}],[["$","h1",null,{"className":"font-mono text-[30px] leading-[1.1] font-bold tracking-[-0.02em] break-words text-fg-strong sm:text-[44px]","children":"panes"}],["$","p",null,{"className":"lede-docs max-w-[40em]","children":[["$","$2","0",{"children":"The hit test made visible: two scrolling panes, an overlay, and a full screen."}]]}],["$","p",null,{"className":"flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-fg-body","children":[["$","code",null,{"className":"font-mono","children":"demos/element/06-panes.js"}],["$","a",null,{"className":"text-link hover:text-brand","href":"https://github.com/ttylabs/sigil/blob/main/demos/element/06-panes.js","rel":"noreferrer","target":"_blank","children":"Source on GitHub"}]]}]]]}]]}],["$","div",null,{"className":"layout-page pb-24","children":["$","div",null,{"className":"max-w-[820px]","children":[["$","section",null,{"aria-labelledby":"what","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"what","children":"What it shows"}],["$","div",null,{"className":"mt-4","children":["$","div",null,{"className":"prose-sigil min-w-0 max-w-[44rem]","children":[["$","p","p-0",{"children":["The other two mouse demos are inline canvases, which is where the hard part of\ntranslating a report lives: an inline canvas does not know which screen row it is\non, because the log above it moves, so it has to ask. ",["$","strong","strong-0",{"children":"This one is full screen,\nwhere that is free"}]," -- the alternate buffer starts at the top-left of the screen,\nso a report's coordinates are the canvas's coordinates minus one and there is no\nround trip to pay and nothing to re-learn on a resize."]}],"\n",["$","p","p-1",{"children":"What it spends that on is the three things the hit test claims:"}],"\n",["$","ul","ul-0",{"children":["\n",["$","li","li-0",{"children":[["$","strong","strong-0",{"children":"A box is where it is drawn."}]," Scrolling moves the boxes rather than the\ndrawing -- deliberately, so that everything above can match a box back to an\nelement -- so hovering a row of a scrolled pane needs no correction pass. Wheel\na pane down and keep hovering: the highlight follows the rows, not the screen."]}],"\n",["$","li","li-1",{"children":[["$","strong","strong-0",{"children":"A clipped box is not hittable where it is clipped."}]," The rows scrolled out of\na pane are still elements with boxes, and their boxes are outside the rectangle\nthe pane clips to, so the pointer goes straight through them. That rectangle is\nthe same one paint drew inside, because ","$L12"," writes it onto the tree\nrather than each walk working it out."]}],"\n","$L13","\n"]}],"\n","$L14"]}]}]]}],"$L15","$L16","$L17","$L18"]}]}]]}],["$L19","$L1a"],"$L1b"]}],"p":"$@1c","v":null,"s":"$8"}}]]
b:[["children",{"s":{"n":"name","t":"d","k":"06-panes","s":[]},"h":131168,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@c","v":"$7","s":"$8"},"c":"$Qd"}]]
9:[["children",{"s":{"n":"folder","t":"d","k":"element","s":[]},"h":393312,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@a","v":"$7","s":"$8"},"c":"$Qb"}]]
1:[["children",{"s":"examples","h":262208,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@6","v":"$7","s":"$8"},"c":"$Q9"}]]
0:{"t":{"t":{"s":"","h":262160,"c":"$Q1"},"h":{"r":["$","$2","h",{"children":[null,["$","$L1e",null,{"children":[["$","meta","0",{"charSet":"utf-8"}],["$","meta","1",{"name":"viewport","content":"width=device-width, initial-scale=1"}],["$","meta","2",{"name":"theme-color","content":"#0d0915"}]]}],["$","$L20",null,{"children":[["$","div",null,{"hidden":true,"children":["$","$21",null,{"name":"Next.Metadata","children":[["$","title","0",{"children":"panes · The element tree · sigil"}],["$","meta","1",{"name":"description","content":"The hit test made visible: two scrolling panes, an overlay, and a full screen."}],["$","meta","2",{"name":"application-name","content":"sigil"}],["$","link","3",{"rel":"manifest","href":"/manifest.webmanifest"}],["$","link","4",{"rel":"canonical","href":"https://sigil.ttylabs.dev/examples/element/06-panes"}],["$","meta","5",{"property":"og:title","content":"panes · The element tree · sigil"}],["$","meta","6",{"property":"og:description","content":"The hit test made visible: two scrolling panes, an overlay, and a full screen."}],["$","meta","7",{"property":"og:url","content":"https://sigil.ttylabs.dev/examples/element/06-panes"}],["$","meta","8",{"property":"og:site_name","content":"sigil"}],["$","meta","9",{"property":"og:locale","content":"en_US"}],["$","meta","10",{"property":"og:image","content":"https://sigil.ttylabs.dev/examples/element/06-panes/opengraph-image?31478c84f20f030b"}],["$","meta","11",{"property":"og:image:type","content":"image/png"}],["$","meta","12",{"property":"og:image:width","content":"1200"}],["$","meta","13",{"property":"og:image:height","content":"630"}],["$","meta","14",{"property":"og:image:alt","content":"A sigil demo"}],["$","meta","15",{"property":"og:type","content":"website"}],["$","meta","16",{"name":"twitter:card","content":"summary_large_image"}],["$","meta","17",{"name":"twitter:title","content":"panes · The element tree · sigil"}],["$","meta","18",{"name":"twitter:description","content":"The hit test made visible: two scrolling panes, an overlay, and a full screen."}],["$","meta","19",{"name":"twitter:image","content":"https://sigil.ttylabs.dev/examples/element/06-panes/opengraph-image?31478c84f20f030b"}],["$","meta","20",{"name":"twitter:image:alt","content":"A sigil demo"}],["$","meta","21",{"name":"twitter:image:type","content":"image/png"}],["$","meta","22",{"name":"twitter:image:width","content":"1200"}],["$","meta","23",{"name":"twitter:image:height","content":"630"}],["$","link","24",{"rel":"icon","href":"/favicon.ico?favicon.3s0lmfzjpnuz8.ico","sizes":"48x48","type":"image/x-icon"}],["$","link","25",{"rel":"icon","href":"/icon.svg?icon.043tsn8hmhm1z.svg","sizes":"any","type":"image/svg+xml"}],["$","link","26",{"rel":"apple-touch-icon","href":"/apple-icon.png?apple-icon.1o1i67hvsz906.png","sizes":"180x180","type":"image/png"}],["$","$L22","27",{}]]}]}],null]}],["$","meta",null,{"name":"next-size-adjust","content":""}]]}],"p":"$@23","v":null,"s":"$8"}},"u":"$@24","b":"upoWMmG-Z4YikkNjvXUfe"}
25:I[32959,["$e","$f"],"CopyButton"]
26:I[35970,["$e","$f"],"RecordingPlayer"]
29:I[48291,["$3"],"OutletBoundary"]
:HL["/_next/static/chunks/21zegx2_b0hd1.css","style"]
12:["$","code","code-0",{"children":"arrange()"}]
13:["$","li","li-2",{"children":[["$","strong","strong-0",{"children":["Reverse paint order, ",["$","code","code-0",{"children":"z-index"}]," first."]}]," The overlay is written ",["$","em","em-0",{"children":"before"}]," both\npanes and lifted over them, so it is painted last and hit first. Hover it where\nit covers a pane: the pane underneath does not light up, because the hit test\nwalks the list paint walks, backwards."]}]
14:["$","p","p-2",{"children":["The wheel needs no motion tracking to know what it is over, which is worth saying\nbecause it is easy to assume otherwise: a report ",["$","em","em-0",{"children":"is"}]," a position, so a turn\ncarries its own coordinates. Motion is on here for ",["$","code","code-0",{"children":":hover"}],", and for that alone."]}]
15:["$","section",null,{"aria-labelledby":"run","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"run","children":"Run it"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"The demos import the built package, so build once from a clone of the repository."}],["$","figure",null,{"aria-label":"How to run demos/element/06-panes.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L25",null,{"label":"Copy the commands","text":"pnpm build\nnode demos/element/06-panes.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"pnpm build"]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/element/06-panes.js"]}]]}]]}],[["$","p",null,{"className":"mt-5 text-[15px] leading-[1.6] text-fg-body","children":"The header of the file lists these as well:"}],["$","figure",null,{"aria-label":"More ways to run demos/element/06-panes.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L25",null,{"label":"Copy the commands","text":"node demos/element/06-panes.js\nnode demos/element/06-panes.js | cat"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/element/06-panes.js",["$","span","2",{"className":"text-dim","children":"        <- hover, scroll, click, q"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/element/06-panes.js | cat",["$","span","2",{"className":"text-dim","children":"  <- refuses: one line on stderr, exit 1"}]]}]]}]]}]]]]}]
16:["$","section",null,{"aria-labelledby":"output","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"output","children":"In a terminal"}],[[["$","p",null,{"className":"mt-3 mb-4 text-[15px] leading-[1.6] text-fg-body","children":"This one needs a terminal: it reads keys or the mouse. The recording is the real demo, driven by a script and played back; the screens in it are the ones it drew."}],["$","$L26",null,{"columns":80,"label":"A recording of demos/element/06-panes.js","poster":7.65,"rows":24,"src":"/demo-sessions/element/06-panes.cast"}],["$","p",null,{"className":"mt-6 text-[15px] leading-[1.6] text-fg-body","children":"Without a terminal it says so and stops:"}]],["$","figure",null,{"aria-label":"What node demos/element/06-panes.js printed","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L25",null,{"label":"Copy the commands","text":"node demos/element/06-panes.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],["$","span","1",{"className":"text-dim","children":"node demos/element/06-panes.js"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"# stderr"}]]}],["$","div","2",{"className":"min-h-[1lh] whitespace-pre ","children":["Error: Cannot run an app because stdin or the output is not a terminal: it needs"]}],["$","div","3",{"className":"min-h-[1lh] whitespace-pre ","children":[" somebody to type and a screen to draw on"]}],["$","div","4",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"# exit code 1"}]]}]]}]]}]]]}]
27:T2005,/**
 * The hit test made visible: two scrolling panes, an overlay, and a full screen.
 *
 *   node demos/element/06-panes.js        <- hover, scroll, click, q
 *   node demos/element/06-panes.js | cat  <- refuses: one line on stderr, exit 1
 *
 * The other two mouse demos are inline canvases, which is where the hard part of
 * translating a report lives: an inline canvas does not know which screen row it is
 * on, because the log above it moves, so it has to ask. **This one is full screen,
 * where that is free** -- the alternate buffer starts at the top-left of the screen,
 * so a report's coordinates are the canvas's coordinates minus one and there is no
 * round trip to pay and nothing to re-learn on a resize.
 *
 * What it spends that on is the three things the hit test claims:
 *
 * - **A box is where it is drawn.** Scrolling moves the boxes rather than the
 *   drawing -- deliberately, so that everything above can match a box back to an
 *   element -- so hovering a row of a scrolled pane needs no correction pass. Wheel
 *   a pane down and keep hovering: the highlight follows the rows, not the screen.
 * - **A clipped box is not hittable where it is clipped.** The rows scrolled out of
 *   a pane are still elements with boxes, and their boxes are outside the rectangle
 *   the pane clips to, so the pointer goes straight through them. That rectangle is
 *   the same one paint drew inside, because `arrange()` writes it onto the tree
 *   rather than each walk working it out.
 * - **Reverse paint order, `z-index` first.** The overlay is written *before* both
 *   panes and lifted over them, so it is painted last and hit first. Hover it where
 *   it covers a pane: the pane underneath does not light up, because the hit test
 *   walks the list paint walks, backwards.
 *
 * The wheel needs no motion tracking to know what it is over, which is worth saying
 * because it is easy to assume otherwise: a report *is* a position, so a turn
 * carries its own coordinates. Motion is on here for `:hover`, and for that alone.
 */
import { runApp, useApp } from '@ttylabs/sigil/app';
import { box, text } from '@ttylabs/sigil/element';
import { createEffect } from '@ttylabs/sigil/renderer';
import { State } from '@ttylabs/sigil/signals';

/** How many rows each pane holds, which is more than it can show. */
const ROWS = 40;
/** How tall a pane is drawn, border included. */
const PANE = 14;

const sheet = `
  .app { flex-direction: column; padding: 1 }
  .panes { height: ${PANE} }
  .pane { border: round; border-color: gray; flex-grow: 1; overflow: hidden; margin-right: 2 }
  .pane:hover { border-color: cyan }
  .row { height: 1; padding-left: 1; padding-right: 1 }
  .row:hover { background-color: blue; color: white }
  .row.picked { color: yellow; font-weight: bold }
  .overlay {
    background-color: magenta; border: double; border-color: white; color: white;
    flex-direction: column; height: 5; left: 24; position: absolute; top: 4;
    width: 26; z-index: 10
  }
  .overlay:hover { border-color: yellow }
  /* the lines fill the interior, so the overlay reads as opaque even where its
     background was degraded away -- which is what a terminal with no colour does
     to it, correctly */
  .overlay text { white-space: nowrap }
  .title { color: gray; font-weight: bold }
  .readout { color: gray; margin-top: 1 }
  .hint { color: gray }
`;

/** What the hit test picked last, which is the whole point of the readout. */
const under = new State('nothing');
const picked = new State('nothing yet');
const scrolled = new State('0 / 0');

const App = () => {
  // `hovered` is the innermost element under the pointer, and it is `undefined`
  // wherever the pointer is over nothing -- including over a row that has been
  // scrolled out of its pane, which is the clip doing its job
  const app = useApp();
  const { input } = app;
  input.bind((event) => {
    if (event.key.name === 'q') {
      event.stop();
      app.exit();
    }
  });
  input.onMouse(() => {
    const it = input.hovered;
    under.set(it ? (it.id ?? `a ${it.type} inside ${it.parent?.id ?? 'the tree'}`) : 'nothing');
  });

  /** One pane: a clipping box holding more rows than it can show. */
  const pane = (name) => {
    const rows = Array.from({ length: ROWS }, (_, i) =>
      box(
        { class: 'row', id: `${name}-${i}` },
        text(`${name} row ${String(i + 1).padStart(2, '0')}`)
      )
    );
    const it = box({ class: 'pane', id: name }, box({ 'flex-direction': 'column' }, ...rows));

    /** How far down it may go: the rows it holds, less the rows it shows. */
    let offset = 0;
    const limit = () => Math.max(0, ROWS - Math.max(1, (it.box?.height ?? PANE) - 2));

    // the pane is the scroller, so the wheel is its business
    it.onMouse = (event) => {
      if (event.kind !== 'wheel') {
        return;
      }
      // the wheel carries its own coordinates, so this fires for the pane the
      // pointer is over whether or not anything is tracking motion
      const by = event.wheel === 'up' ? -3 : event.wheel === 'down' ? 3 : 0;
      offset = Math.min(limit(), Math.max(0, offset + by));
      // `scrollTo()` marks layout rather than paint, which is the difference
      // that matters: a scroll that only repainted would leave every row
      // claiming a box it is no longer drawn at, and the hit test reads boxes
      it.scrollTo(0, offset);
      scrolled.set(`${name} at ${offset} / ${limit()}`);
      event.stop();
    };

    // and each row is what a click is about, so the handler goes on the row.
    // Putting it on the pane and reading `event.target` is the mistake worth
    // knowing about: a click lands on the nearest box containing the press and
    // the release, and for a row with a text inside it that is the *text* --
    // so the pane would have been handed something with no `id` and no class to
    // toggle. The event bubbles, so a handler on the row is handed the row
    for (const row of rows) {
      row.onMouse = (event) => {
        if (event.kind !== 'click') {
          return;
        }
        for (const other of rows) {
          other.toggleClass('picked', other === row);
        }
        picked.set(row.id ?? '');
        event.stop();
      };
    }
    return it;
  };

  const readout = text('', { class: 'readout' });
  createEffect(() => readout.setText(`under the pointer: ${under.get()}`));

  const chosen = text('', { class: 'hint' });
  createEffect(() => chosen.setText(`picked: ${picked.get()}`));

  const where = text('', { class: 'hint' });
  createEffect(() => where.setText(`scrolled: ${scrolled.get()}`));

  return box(
    { class: 'app' },
    text('two panes, an overlay lifted over them, and one hit test', { class: 'title' }),
    box(
      { class: 'panes', position: 'relative' },
      // written *first* and lifted by `z-index`, so paint order is not document
      // order here -- which is exactly what the hit test has to agree with
      box(
        { class: 'overlay', id: 'overlay' },
        text('overlay, z-index 10'),
        text('hit before both panes'),
        text('nothing under it lights')
      ),
      pane('left'),
      pane('right')
    ),
    readout,
    chosen,
    where,
    text('hover, scroll a pane, click a row; q quits', { class: 'hint' })
  );
};

// full screen and the mouse with motion, which is the whole of what the old
// hand-wiring asked for: `runApp()` builds the router before the renderer, over
// a surface that reads the renderer's backend once there is one -- a report
// that arrives first finds no canvas and the next one asks again -- and puts the
// screen back on the way out -- before the summary is printed, which is what leaving the alternate
// buffer is for. `q` is the app choosing to go and exits 0, Ctrl-C is 130, and
// piped it refuses with 1, because there is no mouse and no screen to own
const app = runApp(App, { mouse: { motion: true }, sheets: [sheet] });
process.exitCode = await app.exited;
if (app.interactive) {
  console.log(`  picked: ${picked.get()}`);
  console.log(`  ${scrolled.get()}`);
  console.log('  one hit test for a clip, a scroll offset and a stacking order');
}17:["$","section",null,{"aria-labelledby":"source","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"source","children":"Source"}],["$","figure",null,{"aria-label":"demos/element/06-panes.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar justify-between","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"demos/element/06-panes.js"}],["$","$L25",null,{"label":"Copy demos/element/06-panes.js","text":"$27"}]]}],"$L28"]}]]}]
18:["$","section",null,{"aria-labelledby":"more","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"more","children":"More in the element tree"}],["$","ul",null,{"className":"mt-4 grid gap-x-6 gap-y-1.5 font-mono text-[13px] sm:grid-cols-2","children":[["$","li","01-tree",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/01-tree","children":"tree"}]}],["$","li","02-overlay",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/02-overlay","children":"overlay"}]}],["$","li","03-focus",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/03-focus","children":"focus"}]}],["$","li","04-mouse",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/04-mouse","children":"mouse"}]}],["$","li","05-drag",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/05-drag","children":"drag"}]}],["$","li","06-panes",{"children":["$","span",null,{"aria-current":"page","className":"text-fg-strong","children":"panes"}]}],["$","li","07-selection",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/07-selection","children":"selection"}]}],["$","li","08-scroll",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/08-scroll","children":"scroll"}]}],["$","li","09-virtual",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/09-virtual","children":"virtual"}]}],["$","li","10-sequences",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/10-sequences","children":"sequences"}]}]]}]]}]
19:["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/21zegx2_b0hd1.css","precedence":"next"}]
1a:["$","script","script-0",{"src":"/_next/static/chunks/166nq1_isl17h.js","async":true}]
1b:["$","$L29",null,{"children":["$","$21",null,{"name":"Next.MetadataOutlet","children":"$@2a"}]}]
24:true
8:300
28:["$","pre",null,{"className":"overflow-x-auto px-5 pt-[18px] pb-[22px] font-mono text-code text-fg-code focus-visible:-outline-offset-2","data-copy-body":"","tabIndex":0,"children":["$","code",null,{"children":[["$","span","0",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}],["$","span","1",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * The hit test made visible: two scrolling panes, an overlay, and a full screen."}]],"\n"]}],["$","span","2",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","3",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/element/06-panes.js        <- hover, scroll, click, q"}]],"\n"]}],["$","span","4",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/element/06-panes.js | cat  <- refuses: one line on stderr, exit 1"}]],"\n"]}],["$","span","5",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","6",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * The other two mouse demos are inline canvases, which is where the hard part of"}]],"\n"]}],["$","span","7",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * translating a report lives: an inline canvas does not know which screen row it is"}]],"\n"]}],["$","span","8",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * on, because the log above it moves, so it has to ask. **This one is full screen,"}]],"\n"]}],["$","span","9",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * where that is free** -- the alternate buffer starts at the top-left of the screen,"}]],"\n"]}],["$","span","10",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * so a report's coordinates are the canvas's coordinates minus one and there is no"}]],"\n"]}],["$","span","11",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * round trip to pay and nothing to re-learn on a resize."}]],"\n"]}],["$","span","12",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","13",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * What it spends that on is the three things the hit test claims:"}]],"\n"]}],["$","span","14",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","15",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * - **A box is where it is drawn.** Scrolling moves the boxes rather than the"}]],"\n"]}],["$","span","16",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   drawing -- deliberately, so that everything above can match a box back to an"}]],"\n"]}],["$","span","17",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   element -- so hovering a row of a scrolled pane needs no correction pass. Wheel"}]],"\n"]}],["$","span","18",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   a pane down and keep hovering: the highlight follows the rows, not the screen."}]],"\n"]}],["$","span","19",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * - **A clipped box is not hittable where it is clipped.** The rows scrolled out of"}]],"\n"]}],["$","span","20",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   a pane are still elements with boxes, and their boxes are outside the rectangle"}]],"\n"]}],"$L2b","$L2c","$L2d","$L2e","$L2f","$L30","$L31","$L32","$L33","$L34","$L35","$L36","$L37","$L38","$L39","$L3a","$L3b","$L3c","$L3d","$L3e","$L3f","$L40","$L41","$L42","$L43","$L44","$L45","$L46","$L47","$L48","$L49","$L4a","$L4b","$L4c","$L4d","$L4e","$L4f","$L50","$L51","$L52","$L53","$L54","$L55","$L56","$L57","$L58","$L59","$L5a","$L5b","$L5c","$L5d","$L5e","$L5f","$L60","$L61","$L62","$L63","$L64","$L65","$L66","$L67","$L68","$L69","$L6a","$L6b","$L6c","$L6d","$L6e","$L6f","$L70","$L71","$L72","$L73","$L74","$L75","$L76","$L77","$L78","$L79","$L7a","$L7b","$L7c","$L7d","$L7e","$L7f","$L80","$L81","$L82","$L83","$L84","$L85","$L86","$L87","$L88","$L89","$L8a","$L8b","$L8c","$L8d","$L8e","$L8f","$L90","$L91","$L92","$L93","$L94","$L95","$L96","$L97","$L98","$L99","$L9a","$L9b","$L9c","$L9d","$L9e","$L9f","$La0","$La1","$La2","$La3","$La4","$La5","$La6","$La7","$La8","$La9","$Laa","$Lab","$Lac","$Lad","$Lae","$Laf","$Lb0","$Lb1","$Lb2","$Lb3","$Lb4","$Lb5","$Lb6","$Lb7","$Lb8","$Lb9","$Lba","$Lbb","$Lbc","$Lbd","$Lbe","$Lbf","$Lc0","$Lc1","$Lc2","$Lc3","$Lc4","$Lc5","$Lc6","$Lc7","$Lc8","$Lc9","$Lca","$Lcb","$Lcc","$Lcd","$Lce","$Lcf"]}]}]
2a:null
8:C
2b:["$","span","21",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   the pane clips to, so the pointer goes straight through them. That rectangle is"}]],"\n"]}]
2c:["$","span","22",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   the same one paint drew inside, because `arrange()` writes it onto the tree"}]],"\n"]}]
2d:["$","span","23",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   rather than each walk working it out."}]],"\n"]}]
2e:["$","span","24",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * - **Reverse paint order, `z-index` first.** The overlay is written *before* both"}]],"\n"]}]
2f:["$","span","25",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   panes and lifted over them, so it is painted last and hit first. Hover it where"}]],"\n"]}]
30:["$","span","26",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   it covers a pane: the pane underneath does not light up, because the hit test"}]],"\n"]}]
31:["$","span","27",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   walks the list paint walks, backwards."}]],"\n"]}]
32:["$","span","28",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
33:["$","span","29",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * The wheel needs no motion tracking to know what it is over, which is worth saying"}]],"\n"]}]
34:["$","span","30",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * because it is easy to assume otherwise: a report *is* a position, so a turn"}]],"\n"]}]
35:["$","span","31",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * carries its own coordinates. Motion is on here for `:hover`, and for that alone."}]],"\n"]}]
36:["$","span","32",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
37:["$","span","33",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { runApp, useApp } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/app'"}],";"],"\n"]}]
38:["$","span","34",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { box, text } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/element'"}],";"],"\n"]}]
39:["$","span","35",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createEffect } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/renderer'"}],";"],"\n"]}]
3a:["$","span","36",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { State } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/signals'"}],";"],"\n"]}]
3b:["$","span","37",{"children":[[],"\n"]}]
3c:["$","span","38",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** How many rows each pane holds, which is more than it can show. */"}]],"\n"]}]
3d:["$","span","39",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ROWS = ",["$","span","2",{"style":{"color":"var(--color-syn-number)"},"children":"40"}],";"],"\n"]}]
3e:["$","span","40",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** How tall a pane is drawn, border included. */"}]],"\n"]}]
3f:["$","span","41",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," PANE = ",["$","span","2",{"style":{"color":"var(--color-syn-number)"},"children":"14"}],";"],"\n"]}]
40:["$","span","42",{"children":[[],"\n"]}]
41:["$","span","43",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," sheet = ",["$","span","2",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]],"\n"]}]
42:["$","span","44",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .app { flex-direction: column; padding: 1 }"}]],"\n"]}]
43:["$","span","45",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .panes { height: "}],"$${","PANE","}",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":" }"}]],"\n"]}]
44:["$","span","46",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .pane { border: round; border-color: gray; flex-grow: 1; overflow: hidden; margin-right: 2 }"}]],"\n"]}]
45:["$","span","47",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .pane:hover { border-color: cyan }"}]],"\n"]}]
46:["$","span","48",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .row { height: 1; padding-left: 1; padding-right: 1 }"}]],"\n"]}]
47:["$","span","49",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .row:hover { background-color: blue; color: white }"}]],"\n"]}]
48:["$","span","50",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .row.picked { color: yellow; font-weight: bold }"}]],"\n"]}]
49:["$","span","51",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .overlay {"}]],"\n"]}]
4a:["$","span","52",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    background-color: magenta; border: double; border-color: white; color: white;"}]],"\n"]}]
4b:["$","span","53",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    flex-direction: column; height: 5; left: 24; position: absolute; top: 4;"}]],"\n"]}]
4c:["$","span","54",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    width: 26; z-index: 10"}]],"\n"]}]
4d:["$","span","55",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  }"}]],"\n"]}]
4e:["$","span","56",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .overlay:hover { border-color: yellow }"}]],"\n"]}]
4f:["$","span","57",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  /* the lines fill the interior, so the overlay reads as opaque even where its"}]],"\n"]}]
50:["$","span","58",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"     background was degraded away -- which is what a terminal with no colour does"}]],"\n"]}]
51:["$","span","59",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"     to it, correctly */"}]],"\n"]}]
52:["$","span","60",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .overlay text { white-space: nowrap }"}]],"\n"]}]
53:["$","span","61",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .title { color: gray; font-weight: bold }"}]],"\n"]}]
54:["$","span","62",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .readout { color: gray; margin-top: 1 }"}]],"\n"]}]
55:["$","span","63",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .hint { color: gray }"}]],"\n"]}]
56:["$","span","64",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],";"],"\n"]}]
57:["$","span","65",{"children":[[],"\n"]}]
58:["$","span","66",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** What the hit test picked last, which is the whole point of the readout. */"}]],"\n"]}]
59:["$","span","67",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," under = ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","6",{"style":{"color":"var(--color-syn-string)"},"children":"'nothing'"}],");"],"\n"]}]
5a:["$","span","68",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," picked = ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","6",{"style":{"color":"var(--color-syn-string)"},"children":"'nothing yet'"}],");"],"\n"]}]
5b:["$","span","69",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," scrolled = ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","6",{"style":{"color":"var(--color-syn-string)"},"children":"'0 / 0'"}],");"],"\n"]}]
5c:["$","span","70",{"children":[[],"\n"]}]
5d:["$","span","71",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"App"}]," = () => {"],"\n"]}]
5e:["$","span","72",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// `hovered` is the innermost element under the pointer, and it is `undefined`"}]],"\n"]}]
5f:["$","span","73",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// wherever the pointer is over nothing -- including over a row that has been"}]],"\n"]}]
60:["$","span","74",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// scrolled out of its pane, which is the clip doing its job"}]],"\n"]}]
61:["$","span","75",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," app = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"useApp"}],"();"],"\n"]}]
62:["$","span","76",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," { input } = app;"],"\n"]}]
63:["$","span","77",{"children":[["  input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"bind"}],"((event) => {"],"\n"]}]
64:["$","span","78",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (event.key.name === ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'q'"}],") {"],"\n"]}]
65:["$","span","79",{"children":[["      event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
66:["$","span","80",{"children":[["      app.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"exit"}],"();"],"\n"]}]
67:["$","span","81",{"children":[["    }"],"\n"]}]
68:["$","span","82",{"children":[["  });"],"\n"]}]
69:["$","span","83",{"children":[["  input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"onMouse"}],"(() => {"],"\n"]}]
6a:["$","span","84",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," it = input.hovered;"],"\n"]}]
6b:["$","span","85",{"children":[["    under.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(it ? (it.id ?? ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`a "}],"$${","it.type","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":" inside "}],"$${","it.parent?.id ?? ",["$","span","10",{"style":{"color":"var(--color-syn-string)"},"children":"'the tree'"}],"}",["$","span","12",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],") : ",["$","span","14",{"style":{"color":"var(--color-syn-string)"},"children":"'nothing'"}],");"],"\n"]}]
6c:["$","span","86",{"children":[["  });"],"\n"]}]
6d:["$","span","87",{"children":[[],"\n"]}]
6e:["$","span","88",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** One pane: a clipping box holding more rows than it can show. */"}]],"\n"]}]
6f:["$","span","89",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"pane"}]," = (name) => {"],"\n"]}]
70:["$","span","90",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," rows = Array.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"from"}],"({ length: ROWS }, (_, i) =>"],"\n"]}]
71:["$","span","91",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"("],"\n"]}]
72:["$","span","92",{"children":[["        { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'row'"}],", id: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${","name","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"-"}],"$${","i","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]," },"],"\n"]}]
73:["$","span","93",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${","name","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":" row "}],"$${",["$","span","9",{"style":{"color":"var(--color-syn-function)"},"children":"String"}],"(i + ",["$","span","11",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],").",["$","span","13",{"style":{"color":"var(--color-syn-function)"},"children":"padStart"}],"(",["$","span","15",{"style":{"color":"var(--color-syn-number)"},"children":"2"}],", ",["$","span","17",{"style":{"color":"var(--color-syn-string)"},"children":"'0'"}],")","}",["$","span","20",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],")"],"\n"]}]
74:["$","span","94",{"children":[["      )"],"\n"]}]
75:["$","span","95",{"children":[["    );"],"\n"]}]
76:["$","span","96",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," it = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"({ class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'pane'"}],", id: name }, ",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"({ ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'flex-direction'"}],": ",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"'column'"}]," }, ...rows));"],"\n"]}]
77:["$","span","97",{"children":[[],"\n"]}]
78:["$","span","98",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** How far down it may go: the rows it holds, less the rows it shows. */"}]],"\n"]}]
79:["$","span","99",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"let"}]," offset = ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],";"],"\n"]}]
7a:["$","span","100",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"limit"}]," = () => Math.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"max"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],", ROWS - Math.",["$","span","9",{"style":{"color":"var(--color-syn-function)"},"children":"max"}],"(",["$","span","11",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],", (it.box?.height ?? PANE) - ",["$","span","13",{"style":{"color":"var(--color-syn-number)"},"children":"2"}],"));"],"\n"]}]
7b:["$","span","101",{"children":[[],"\n"]}]
7c:["$","span","102",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the pane is the scroller, so the wheel is its business"}]],"\n"]}]
7d:["$","span","103",{"children":[["    it.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"onMouse"}]," = (event) => {"],"\n"]}]
7e:["$","span","104",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (event.kind !== ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'wheel'"}],") {"],"\n"]}]
7f:["$","span","105",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}],";"],"\n"]}]
80:["$","span","106",{"children":[["      }"],"\n"]}]
81:["$","span","107",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the wheel carries its own coordinates, so this fires for the pane the"}]],"\n"]}]
82:["$","span","108",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// pointer is over whether or not anything is tracking motion"}]],"\n"]}]
83:["$","span","109",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," by = event.wheel === ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'up'"}]," ? -",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"3"}]," : event.wheel === ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'down'"}]," ? ",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"3"}]," : ",["$","span","11",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],";"],"\n"]}]
84:["$","span","110",{"children":[["      offset = Math.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"min"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"limit"}],"(), Math.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"max"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],", offset + by));"],"\n"]}]
85:["$","span","111",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// `scrollTo()` marks layout rather than paint, which is the difference"}]],"\n"]}]
86:["$","span","112",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// that matters: a scroll that only repainted would leave every row"}]],"\n"]}]
87:["$","span","113",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// claiming a box it is no longer drawn at, and the hit test reads boxes"}]],"\n"]}]
88:["$","span","114",{"children":[["      it.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"scrollTo"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],", offset);"],"\n"]}]
89:["$","span","115",{"children":[["      scrolled.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${","name","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":" at "}],"$${","offset","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":" / "}],"$${",["$","span","13",{"style":{"color":"var(--color-syn-function)"},"children":"limit"}],"()","}",["$","span","16",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
8a:["$","span","116",{"children":[["      event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
8b:["$","span","117",{"children":[["    };"],"\n"]}]
8c:["$","span","118",{"children":[[],"\n"]}]
8d:["$","span","119",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// and each row is what a click is about, so the handler goes on the row."}]],"\n"]}]
8e:["$","span","120",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// Putting it on the pane and reading `event.target` is the mistake worth"}]],"\n"]}]
8f:["$","span","121",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// knowing about: a click lands on the nearest box containing the press and"}]],"\n"]}]
90:["$","span","122",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the release, and for a row with a text inside it that is the *text* --"}]],"\n"]}]
91:["$","span","123",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// so the pane would have been handed something with no `id` and no class to"}]],"\n"]}]
92:["$","span","124",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// toggle. The event bubbles, so a handler on the row is handed the row"}]],"\n"]}]
93:["$","span","125",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," row ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"of"}]," rows) {"],"\n"]}]
94:["$","span","126",{"children":[["      row.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"onMouse"}]," = (event) => {"],"\n"]}]
95:["$","span","127",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (event.kind !== ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'click'"}],") {"],"\n"]}]
96:["$","span","128",{"children":[["          ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}],";"],"\n"]}]
97:["$","span","129",{"children":[["        }"],"\n"]}]
98:["$","span","130",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," other ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"of"}]," rows) {"],"\n"]}]
99:["$","span","131",{"children":[["          other.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"toggleClass"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'picked'"}],", other === row);"],"\n"]}]
9a:["$","span","132",{"children":[["        }"],"\n"]}]
9b:["$","span","133",{"children":[["        picked.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(row.id ?? ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],");"],"\n"]}]
9c:["$","span","134",{"children":[["        event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
9d:["$","span","135",{"children":[["      };"],"\n"]}]
9e:["$","span","136",{"children":[["    }"],"\n"]}]
9f:["$","span","137",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," it;"],"\n"]}]
a0:["$","span","138",{"children":[["  };"],"\n"]}]
a1:["$","span","139",{"children":[[],"\n"]}]
a2:["$","span","140",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," readout = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'readout'"}]," });"],"\n"]}]
a3:["$","span","141",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => readout.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`under the pointer: "}],"$${","under.",["$","span","8",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"));"],"\n"]}]
a4:["$","span","142",{"children":[[],"\n"]}]
a5:["$","span","143",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," chosen = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'hint'"}]," });"],"\n"]}]
a6:["$","span","144",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => chosen.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`picked: "}],"$${","picked.",["$","span","8",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"));"],"\n"]}]
a7:["$","span","145",{"children":[[],"\n"]}]
a8:["$","span","146",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," where = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'hint'"}]," });"],"\n"]}]
a9:["$","span","147",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => where.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`scrolled: "}],"$${","scrolled.",["$","span","8",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"));"],"\n"]}]
aa:["$","span","148",{"children":[[],"\n"]}]
ab:["$","span","149",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"("],"\n"]}]
ac:["$","span","150",{"children":[["    { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'app'"}]," },"],"\n"]}]
ad:["$","span","151",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'two panes, an overlay lifted over them, and one hit test'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'title'"}]," }),"],"\n"]}]
ae:["$","span","152",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"("],"\n"]}]
af:["$","span","153",{"children":[["      { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'panes'"}],", position: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'relative'"}]," },"],"\n"]}]
b0:["$","span","154",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// written *first* and lifted by `z-index`, so paint order is not document"}]],"\n"]}]
b1:["$","span","155",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// order here -- which is exactly what the hit test has to agree with"}]],"\n"]}]
b2:["$","span","156",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"("],"\n"]}]
b3:["$","span","157",{"children":[["        { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'overlay'"}],", id: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'overlay'"}]," },"],"\n"]}]
b4:["$","span","158",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'overlay, z-index 10'"}],"),"],"\n"]}]
b5:["$","span","159",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'hit before both panes'"}],"),"],"\n"]}]
b6:["$","span","160",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'nothing under it lights'"}],")"],"\n"]}]
b7:["$","span","161",{"children":[["      ),"],"\n"]}]
b8:["$","span","162",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"pane"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'left'"}],"),"],"\n"]}]
b9:["$","span","163",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"pane"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'right'"}],")"],"\n"]}]
ba:["$","span","164",{"children":[["    ),"],"\n"]}]
bb:["$","span","165",{"children":[["    readout,"],"\n"]}]
bc:["$","span","166",{"children":[["    chosen,"],"\n"]}]
bd:["$","span","167",{"children":[["    where,"],"\n"]}]
be:["$","span","168",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'hover, scroll a pane, click a row; q quits'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'hint'"}]," })"],"\n"]}]
bf:["$","span","169",{"children":[["  );"],"\n"]}]
c0:["$","span","170",{"children":[["};"],"\n"]}]
c1:["$","span","171",{"children":[[],"\n"]}]
c2:["$","span","172",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// full screen and the mouse with motion, which is the whole of what the old"}]],"\n"]}]
c3:["$","span","173",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// hand-wiring asked for: `runApp()` builds the router before the renderer, over"}]],"\n"]}]
c4:["$","span","174",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// a surface that reads the renderer's backend once there is one -- a report"}]],"\n"]}]
c5:["$","span","175",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// that arrives first finds no canvas and the next one asks again -- and puts the"}]],"\n"]}]
c6:["$","span","176",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// screen back on the way out -- before the summary is printed, which is what leaving the alternate"}]],"\n"]}]
c7:["$","span","177",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// buffer is for. `q` is the app choosing to go and exits 0, Ctrl-C is 130, and"}]],"\n"]}]
c8:["$","span","178",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// piped it refuses with 1, because there is no mouse and no screen to own"}]],"\n"]}]
c9:["$","span","179",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," app = ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"runApp"}],"(App, { mouse: { motion: ",["$","span","4",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}]," }, sheets: [sheet] });"],"\n"]}]
ca:["$","span","180",{"children":[["process.exitCode = ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," app.exited;"],"\n"]}]
cb:["$","span","181",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (app.interactive) {"],"\n"]}]
cc:["$","span","182",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  picked: "}],"$${","picked.",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()","}",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
cd:["$","span","183",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  "}],"$${","scrolled.",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()","}",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
ce:["$","span","184",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'  one hit test for a clip, a scroll offset and a stacking order'"}],");"],"\n"]}]
cf:["$","span","185",{"children":[["}"],null]}]
c:"$undefined"
a:"$undefined"
6:"$undefined"
23:"$undefined"
1c:"$undefined"

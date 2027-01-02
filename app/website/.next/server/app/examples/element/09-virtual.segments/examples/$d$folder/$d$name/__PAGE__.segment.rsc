2:"$Sreact.fragment"
3:"/_next/static/chunks/048-r9k50-o2v.js"
4:I[75682,["$3"],"default"]
5:I[84733,["$3"],"default"]
e:"/_next/static/chunks/361lmbk68xtso.js"
f:"/_next/static/chunks/166nq1_isl17h.js"
10:I[9577,["$e","$f"],"Halftone"]
11:I[91002,["$e","$f"],""]
1f:"ViewportBoundary"
20:I[48291,["$3"],"$1f"]
21:"MetadataBoundary"
22:I[48291,["$3"],"$21"]
23:"$Sreact.suspense"
24:I[25165,["$3"],"IconMark"]
7:X
7:C
8:X
d:[["children",{"s":"__PAGE__","h":160,"d":{"r":["$","$2","c",{"children":[["$","div",null,{"className":"flex flex-1 flex-col","children":[["$","div",null,{"className":"relative overflow-hidden border-b border-line ","children":[["$","$L10",null,{"variant":"sweep"}],["$","div",null,{"className":"layout-page relative flex flex-col gap-4 pt-9 pb-10 sm:pt-12 sm:pb-12","children":[["$","nav",null,{"aria-label":"Breadcrumb","children":["$","ol",null,{"className":"flex flex-wrap items-center gap-x-1.5 font-mono text-[13px] text-fg-body","children":[["$","li","Examples",{"className":"flex items-center gap-x-1.5","children":[null,["$","$L11",null,{"href":"/examples","className":"hover:text-brand","children":"Examples"}]]}],["$","li","The element tree",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","$L11",null,{"href":"/examples#demos-element","className":"hover:text-brand","children":"The element tree"}]]}],["$","li","virtual",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","span",null,{"aria-current":"page","children":"virtual"}]]}]]}]}],[["$","h1",null,{"className":"font-mono text-[30px] leading-[1.1] font-bold tracking-[-0.02em] break-words text-fg-strong sm:text-[44px]","children":"virtual"}],["$","p",null,{"className":"lede-docs max-w-[40em]","children":[["$","$2","0",{"children":"The same ten thousand rows, windowed: only the ones on screen are built."}]]}],["$","p",null,{"className":"flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-fg-body","children":[["$","code",null,{"className":"font-mono","children":"demos/element/09-virtual.js"}],["$","a",null,{"className":"text-link hover:text-brand","href":"https://github.com/ttylabs/sigil/blob/main/demos/element/09-virtual.js","rel":"noreferrer","target":"_blank","children":"Source on GitHub"}]]}]]]}]]}],["$","div",null,{"className":"layout-page pb-24","children":["$","div",null,{"className":"max-w-[820px]","children":[["$","section",null,{"aria-labelledby":"what","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"what","children":"What it shows"}],["$","div",null,{"className":"mt-4","children":["$","div",null,{"className":"prose-sigil min-w-0 max-w-[44rem]","children":[["$","p","p-0",{"children":[["$","code","code-0",{"children":"08-scroll.js"}]," is this list with every row in the tree, and the two are meant\nto be run one after the other: they look the same, scroll the same, report the\nsame range and draw the thumb in the same place. What differs is the line at\nthe bottom, which counts the elements that exist: ",["$","strong","strong-0",{"children":"49"}],", against the ",["$","strong","strong-1",{"children":"10,008"}],"\nthe same list comes to with every row built. Measured, and 08 prints no count\nof its own -- one text per row plus eight nodes of chrome -- so the comparison\nis this number against that one rather than two numbers on two screens."]}],"\n",["$","p","p-1",{"children":["It reads ",["$","strong","strong-0",{"children":"45"}]," at the very bottom, and that is the arithmetic rather than a\nleak: the window is the rows the viewport can see, and at the end of the list\nthere are only eighteen left to see."]}],"\n",["$","p","p-2",{"children":["Paint culling (SIG-110) already meant the frame drew the twenty rows on screen\nrather than the ten thousand that existed, which took the paint from 35ms to\nthree tenths of a millisecond and left the ",["$","strong","strong-0",{"children":"arrange"}]," as the whole frame at\n72ms. An element that does not exist is not measured, not re-resolved and not\npainted, so this is the other half: ","$L12"," asserts the two frames are\nidentical and then reports 81ms against 0.61ms for one wheel notch."]}],"\n","$L13","\n","$L14","\n","$L15","\n","$L16"]}]}]]}],"$L17","$L18","$L19","$L1a"]}]}]]}],["$L1b","$L1c"],"$L1d"]}],"p":"$@1e","v":null,"s":"$8"}}]]
b:[["children",{"s":{"n":"name","t":"d","k":"09-virtual","s":[]},"h":131168,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@c","v":"$7","s":"$8"},"c":"$Qd"}]]
9:[["children",{"s":{"n":"folder","t":"d","k":"element","s":[]},"h":393312,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@a","v":"$7","s":"$8"},"c":"$Qb"}]]
1:[["children",{"s":"examples","h":262208,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@6","v":"$7","s":"$8"},"c":"$Q9"}]]
0:{"t":{"t":{"s":"","h":262160,"c":"$Q1"},"h":{"r":["$","$2","h",{"children":[null,["$","$L20",null,{"children":[["$","meta","0",{"charSet":"utf-8"}],["$","meta","1",{"name":"viewport","content":"width=device-width, initial-scale=1"}],["$","meta","2",{"name":"theme-color","content":"#0d0915"}]]}],["$","$L22",null,{"children":[["$","div",null,{"hidden":true,"children":["$","$23",null,{"name":"Next.Metadata","children":[["$","title","0",{"children":"virtual · The element tree · sigil"}],["$","meta","1",{"name":"description","content":"The same ten thousand rows, windowed: only the ones on screen are built."}],["$","meta","2",{"name":"application-name","content":"sigil"}],["$","link","3",{"rel":"manifest","href":"/manifest.webmanifest"}],["$","link","4",{"rel":"canonical","href":"https://sigil.ttylabs.dev/examples/element/09-virtual"}],["$","meta","5",{"property":"og:title","content":"virtual · The element tree · sigil"}],["$","meta","6",{"property":"og:description","content":"The same ten thousand rows, windowed: only the ones on screen are built."}],["$","meta","7",{"property":"og:url","content":"https://sigil.ttylabs.dev/examples/element/09-virtual"}],["$","meta","8",{"property":"og:site_name","content":"sigil"}],["$","meta","9",{"property":"og:locale","content":"en_US"}],["$","meta","10",{"property":"og:image","content":"https://sigil.ttylabs.dev/examples/element/09-virtual/opengraph-image?31478c84f20f030b"}],["$","meta","11",{"property":"og:image:type","content":"image/png"}],["$","meta","12",{"property":"og:image:width","content":"1200"}],["$","meta","13",{"property":"og:image:height","content":"630"}],["$","meta","14",{"property":"og:image:alt","content":"A sigil demo"}],["$","meta","15",{"property":"og:type","content":"website"}],["$","meta","16",{"name":"twitter:card","content":"summary_large_image"}],["$","meta","17",{"name":"twitter:title","content":"virtual · The element tree · sigil"}],["$","meta","18",{"name":"twitter:description","content":"The same ten thousand rows, windowed: only the ones on screen are built."}],["$","meta","19",{"name":"twitter:image","content":"https://sigil.ttylabs.dev/examples/element/09-virtual/opengraph-image?31478c84f20f030b"}],["$","meta","20",{"name":"twitter:image:alt","content":"A sigil demo"}],["$","meta","21",{"name":"twitter:image:type","content":"image/png"}],["$","meta","22",{"name":"twitter:image:width","content":"1200"}],["$","meta","23",{"name":"twitter:image:height","content":"630"}],["$","link","24",{"rel":"icon","href":"/favicon.ico?favicon.3s0lmfzjpnuz8.ico","sizes":"48x48","type":"image/x-icon"}],["$","link","25",{"rel":"icon","href":"/icon.svg?icon.043tsn8hmhm1z.svg","sizes":"any","type":"image/svg+xml"}],["$","link","26",{"rel":"apple-touch-icon","href":"/apple-icon.png?apple-icon.1o1i67hvsz906.png","sizes":"180x180","type":"image/png"}],["$","$L24","27",{}]]}]}],null]}],["$","meta",null,{"name":"next-size-adjust","content":""}]]}],"p":"$@25","v":null,"s":"$8"}},"u":"$@26","b":"upoWMmG-Z4YikkNjvXUfe"}
27:I[32959,["$e","$f"],"CopyButton"]
28:I[35970,["$e","$f"],"RecordingPlayer"]
2b:I[48291,["$3"],"OutletBoundary"]
:HL["/_next/static/chunks/21zegx2_b0hd1.css","style"]
12:["$","code","code-0",{"children":"node packages/sigil/scripts/benchmark-virtual-list.mjs"}]
13:["$","p","p-3",{"children":["What makes it cheap is that it is ",["$","strong","strong-0",{"children":"only a component"}],". Nothing in the layout\nengine, the cascade, the paint walk or ",["$","code","code-0",{"children":"scrollRange()"}]," knows a window is in\nplay: a spacer above and below is an ordinary box with a declared height, so\nthe content box's extent spans the whole list and the range, the clamp and the\nthumb are the answers they would be over every row."]}]
14:["$","p","p-4",{"children":"Three things to try, and the last one is this tier's honest edge:"}]
15:["$","ul","ul-0",{"children":["\n",["$","li","li-0",{"children":[["$","strong","strong-0",{"children":"Scroll it, every way."}]," Arrows, PageUp/PageDown, Home/End, the wheel with\nits acceleration curve, and dragging the thumb. Watch the element count stay\nin the forties and the thumb describe ten thousand rows rather than the\nwindow. Home\nand End are the sharpest: the thumb goes to the very top and the very bottom,\nwhich it could not do if the range came from what was built."]}],"\n",["$","li","li-1",{"children":[["$","strong","strong-0",{"children":["Press ",["$","code","code-0",{"children":"+"}],"."]}]," A thousand more rows arrive while nobody is scrolling, which\nis a log growing -- and the thumb shrinks and End reaches the new last row at\nonce. Nothing moved the offset or the viewport, so nothing told the window;\n",["$","code","code-0",{"children":"scrollControl(log).resync()"}]," is how the app says the count moved. Before it\nexisted the spacer below went on measuring the old list until the next scroll."]}],"\n",["$","li","li-2",{"children":[["$","strong","strong-0",{"children":"Tab."}]," The rows are focusable and Tab walks the ones that ",["$","strong","strong-1",{"children":"exist"}],", which\nwith a window is the ones on screen. So the focus can never end up somewhere\nyou cannot see -- which is the failure ",["$","code","code-0",{"children":"scrollIntoView()"}]," is wired to the\nfocus ring to prevent, and a window makes it unreachable rather than fixed.\nWhat it costs is the other direction: tabbing past the last visible row wraps\ninstead of scrolling on, because a row nobody built is not in the ring. That\nis written down as left for a later tier rather than hidden here."]}],"\n"]}]
16:["$","p","p-5",{"children":[["$","code","code-0",{"children":"scrollIntoView()"}]," itself does work, and it is the writer the component does\nnot own -- the keys, the wheel and the thumb all go through handlers it wired,\nand the focus ring calls ",["$","code","code-1",{"children":"scrollIntoView()"}]," with nothing in between. One hook\non the element, ",["$","code","code-2",{"children":"onScroll"}],", is what covers all four: ",["$","code","code-3",{"children":"scrollTo()"}]," is the only\nwriter of the offset there is."]}]
17:["$","section",null,{"aria-labelledby":"run","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"run","children":"Run it"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"The demos import the built package, so build once from a clone of the repository."}],["$","figure",null,{"aria-label":"How to run demos/element/09-virtual.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L27",null,{"label":"Copy the commands","text":"pnpm build\nnode demos/element/09-virtual.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"pnpm build"]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/element/09-virtual.js"]}]]}]]}],[["$","p",null,{"className":"mt-5 text-[15px] leading-[1.6] text-fg-body","children":"The header of the file lists these as well:"}],["$","figure",null,{"aria-label":"More ways to run demos/element/09-virtual.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L27",null,{"label":"Copy the commands","text":"node demos/element/09-virtual.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/element/09-virtual.js",["$","span","2",{"className":"text-dim","children":"    <- needs a terminal; arrows, wheel, drag, Tab, q"}]]}]]}]]}]]]]}]
18:["$","section",null,{"aria-labelledby":"output","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"output","children":"In a terminal"}],[[["$","p",null,{"className":"mt-3 mb-4 text-[15px] leading-[1.6] text-fg-body","children":"This one needs a terminal: it reads keys or the mouse. The recording is the real demo, driven by a script and played back; the screens in it are the ones it drew."}],["$","$L28",null,{"columns":80,"label":"A recording of demos/element/09-virtual.js","poster":8.21,"rows":24,"src":"/demo-sessions/element/09-virtual.cast"}],["$","p",null,{"className":"mt-6 text-[15px] leading-[1.6] text-fg-body","children":"Without a terminal it says so and stops:"}]],["$","figure",null,{"aria-label":"What node demos/element/09-virtual.js printed","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L27",null,{"label":"Copy the commands","text":"node demos/element/09-virtual.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],["$","span","1",{"className":"text-dim","children":"node demos/element/09-virtual.js"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":["This demo reads keys and the mouse, so it needs a terminal."]}],["$","div","2",{"className":"min-h-[1lh] whitespace-pre ","children":["Run it without a pipe: node demos/element/09-virtual.js"]}]]}]]}]]]}]
29:T257e,/**
 * The same ten thousand rows, windowed: only the ones on screen are built.
 *
 *   node demos/element/09-virtual.js    <- needs a terminal; arrows, wheel, drag, Tab, q
 *
 * `08-scroll.js` is this list with every row in the tree, and the two are meant
 * to be run one after the other: they look the same, scroll the same, report the
 * same range and draw the thumb in the same place. What differs is the line at
 * the bottom, which counts the elements that exist: **49**, against the **10,008**
 * the same list comes to with every row built. Measured, and 08 prints no count
 * of its own -- one text per row plus eight nodes of chrome -- so the comparison
 * is this number against that one rather than two numbers on two screens.
 *
 * It reads **45** at the very bottom, and that is the arithmetic rather than a
 * leak: the window is the rows the viewport can see, and at the end of the list
 * there are only eighteen left to see.
 *
 * Paint culling (SIG-110) already meant the frame drew the twenty rows on screen
 * rather than the ten thousand that existed, which took the paint from 35ms to
 * three tenths of a millisecond and left the **arrange** as the whole frame at
 * 72ms. An element that does not exist is not measured, not re-resolved and not
 * painted, so this is the other half: `node
 * packages/sigil/scripts/benchmark-virtual-list.mjs` asserts the two frames are
 * identical and then reports 81ms against 0.61ms for one wheel notch.
 *
 * What makes it cheap is that it is **only a component**. Nothing in the layout
 * engine, the cascade, the paint walk or `scrollRange()` knows a window is in
 * play: a spacer above and below is an ordinary box with a declared height, so
 * the content box's extent spans the whole list and the range, the clamp and the
 * thumb are the answers they would be over every row.
 *
 * Three things to try, and the last one is this tier's honest edge:
 *
 * - **Scroll it, every way.** Arrows, PageUp/PageDown, Home/End, the wheel with
 *   its acceleration curve, and dragging the thumb. Watch the element count stay
 *   in the forties and the thumb describe ten thousand rows rather than the
 *   window. Home
 *   and End are the sharpest: the thumb goes to the very top and the very bottom,
 *   which it could not do if the range came from what was built.
 * - **Press `+`.** A thousand more rows arrive while nobody is scrolling, which
 *   is a log growing -- and the thumb shrinks and End reaches the new last row at
 *   once. Nothing moved the offset or the viewport, so nothing told the window;
 *   `scrollControl(log).resync()` is how the app says the count moved. Before it
 *   existed the spacer below went on measuring the old list until the next scroll.
 * - **Tab.** The rows are focusable and Tab walks the ones that **exist**, which
 *   with a window is the ones on screen. So the focus can never end up somewhere
 *   you cannot see -- which is the failure `scrollIntoView()` is wired to the
 *   focus ring to prevent, and a window makes it unreachable rather than fixed.
 *   What it costs is the other direction: tabbing past the last visible row wraps
 *   instead of scrolling on, because a row nobody built is not in the ring. That
 *   is written down as left for a later tier rather than hidden here.
 *
 * `scrollIntoView()` itself does work, and it is the writer the component does
 * not own -- the keys, the wheel and the thumb all go through handlers it wired,
 * and the focus ring calls `scrollIntoView()` with nothing in between. One hook
 * on the element, `onScroll`, is what covers all four: `scrollTo()` is the only
 * writer of the offset there is.
 */
import { createInlineCanvas } from '@ttylabs/sigil/canvas';
import { ScrollBox, scrollControl } from '@ttylabs/sigil/components';
import { box, cellStyle, raw, text } from '@ttylabs/sigil/element';
import { createInput, isAbort } from '@ttylabs/sigil/input';
import { createEffect, render } from '@ttylabs/sigil/renderer';
import { State } from '@ttylabs/sigil/signals';
import { Cascade, parseStylesheet } from '@ttylabs/sigil/style';
import { frameworkSheet } from '@ttylabs/sigil/theme';

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.log('This demo reads keys and the mouse, so it needs a terminal.');
  console.log('Run it without a pipe: node demos/element/09-virtual.js');
}

if (process.stdin.isTTY && process.stdout.isTTY) {
  /** Ten thousand, which is the number both benchmarks are written for. */
  const ROWS = 10_000;
  /** How many rows `+` adds. */
  const MORE = 1_000;
  /** How tall the window is, border included. */
  const WINDOW = 20;

  const sheet = parseStylesheet(`
    .app { flex-direction: column }
    .log { border: round; border-color: gray }
    .row { padding-left: 1 }
    .row:focus { background-color: blue; color: white }
    .row:hover { color: cyan }
    .odd { color: gray }
    .readout { color: gray; margin-top: 1 }
    .key { color: yellow }
    .count { color: magenta }
  `);

  /** The focus ring, once there is one: `createInput()` needs the root first. */
  const ring = new State(undefined);

  /**
   * One row, built when it enters the window and kept while it stays in one.
   *
   * No `height` here: the component gives each row a slot of exactly the
   * declared height that cannot shrink, so "every row is one cell" is true of
   * the tree rather than of the intention -- which is what makes the range exact
   * rather than estimated.
   */
  const row = (i) =>
    text(`${String(i).padStart(5, ' ')}  event ${i} arrived on the queue`, {
      class: i % 2 === 0 ? 'row' : 'row odd',
      focusable: true,
      id: `row-${i}`,
      'white-space': 'nowrap',
    });

  /** How many elements the tree is holding, which is what this demo is about. */
  function countElements(element) {
    let n = 1;
    for (const child of element.children) {
      n += countElements(child);
    }
    return n;
  }

  /**
   * The rows, held so that `+` can grow them: `count` is read on every window,
   * and `resync()` is what asks for one when nothing else would.
   */
  const rows = { count: ROWS, height: 1, row };

  /** The scroll box, once `App()` has built it. */
  let log;

  function App() {
    log = ScrollBox({
      // the height is in **props** and not in the sheet, deliberately: a declared
      // height in cells is a floor under the first window, so `wireRows()` builds
      // it before anything has arranged anything and this frame takes **one**
      // layout. Written as `.log { height: 20 }` instead there is no floor to read,
      // so the first layout builds no rows and the frame's second pass is what
      // fills the window in -- correct either way since SIG-132, and two layouts
      // rather than one. Recorded under "Windowing a long list" in
      // packages/sigil/src/components/AGENTS.md.
      //
      // It is a floor rather than a bound, which is the same entry: a host that can
      // grow makes a declared height no ceiling at all, and the arranged height
      // wins wherever the two disagree. This demo's host is exactly `WINDOW` tall,
      // so here they agree
      props: { class: 'log', height: WINDOW },
      rows,
    });

    const readout = text('');
    createEffect(() => {
      const at = ring.get()?.current.get();
      readout.setText(
        at === undefined ? 'nothing focused' : `focus: ${at.id ?? 'the scroll box itself'}`
      );
    });

    /**
     * The element count, painted rather than placed.
     *
     * It is a question about the tree as it is *now*, and the window changes
     * inside `scrollTo()` -- so a signal beside it would be a second copy of a
     * number the tree already holds, and an effect would need something to
     * depend on that a wheel notch moves. A `raw` element paints from the frame
     * it is in, which is the same reason the scrollbar's thumb is one.
     */
    const count = raw(
      {
        measure: () => ({ height: 1, width: 40 }),
        paint: (painter, area, element) => {
          painter.text(
            area.x,
            area.y,
            `${countElements(log)} elements for ${rows.count} rows`,
            cellStyle(element.style)
          );
        },
      },
      { class: 'count' }
    );

    return box(
      { class: 'app' },
      log,
      box(
        { class: 'readout', 'column-gap': 1, 'flex-direction': 'row' },
        text('arrows / pgup / home', { class: 'key' }),
        text('wheel', { class: 'key' }),
        text('drag the thumb', { class: 'key' }),
        text('tab', { class: 'key' }),
        text('+', { class: 'key' }),
        text('q', { class: 'key' }),
        readout
      ),
      count
    );
  }

  const canvas = createInlineCanvas({ height: WINDOW + 3 });
  const view = render(App, {
    backend: canvas,
    cascade: new Cascade([frameworkSheet(), sheet]),
    height: WINDOW + 3,
    width: 'auto',
  });

  const input = createInput({
    root: view.root,
    mouse: { motion: true, surface: canvas },
  });

  // `q` quits whatever is focused, for the reason `08-scroll.js` records: nothing
  // here reads a character, and the box has to be focused from the start or the
  // first arrow key goes to the bindings and nowhere else
  input.bind((event) => {
    if (isAbort(event.key) || event.key.name === 'q') {
      event.stop();
      view.dispose();
      input.stop();
    } else if (event.key.name === '+') {
      event.stop();
      rows.count += MORE;
      scrollControl(log).resync();
    }
  });

  ring.set(input.focus);
  input.focus.next();
}19:["$","section",null,{"aria-labelledby":"source","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"source","children":"Source"}],["$","figure",null,{"aria-label":"demos/element/09-virtual.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar justify-between","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"demos/element/09-virtual.js"}],["$","$L27",null,{"label":"Copy demos/element/09-virtual.js","text":"$29"}]]}],"$L2a"]}]]}]
1a:["$","section",null,{"aria-labelledby":"more","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"more","children":"More in the element tree"}],["$","ul",null,{"className":"mt-4 grid gap-x-6 gap-y-1.5 font-mono text-[13px] sm:grid-cols-2","children":[["$","li","01-tree",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/01-tree","children":"tree"}]}],["$","li","02-overlay",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/02-overlay","children":"overlay"}]}],["$","li","03-focus",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/03-focus","children":"focus"}]}],["$","li","04-mouse",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/04-mouse","children":"mouse"}]}],["$","li","05-drag",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/05-drag","children":"drag"}]}],["$","li","06-panes",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/06-panes","children":"panes"}]}],["$","li","07-selection",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/07-selection","children":"selection"}]}],["$","li","08-scroll",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/08-scroll","children":"scroll"}]}],["$","li","09-virtual",{"children":["$","span",null,{"aria-current":"page","className":"text-fg-strong","children":"virtual"}]}],["$","li","10-sequences",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/10-sequences","children":"sequences"}]}]]}]]}]
1b:["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/21zegx2_b0hd1.css","precedence":"next"}]
1c:["$","script","script-0",{"src":"/_next/static/chunks/166nq1_isl17h.js","async":true}]
1d:["$","$L2b",null,{"children":["$","$23",null,{"name":"Next.MetadataOutlet","children":"$@2c"}]}]
26:true
8:300
2a:["$","pre",null,{"className":"overflow-x-auto px-5 pt-[18px] pb-[22px] font-mono text-code text-fg-code focus-visible:-outline-offset-2","data-copy-body":"","tabIndex":0,"children":["$","code",null,{"children":[["$","span","0",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}],["$","span","1",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * The same ten thousand rows, windowed: only the ones on screen are built."}]],"\n"]}],["$","span","2",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","3",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/element/09-virtual.js    <- needs a terminal; arrows, wheel, drag, Tab, q"}]],"\n"]}],["$","span","4",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","5",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `08-scroll.js` is this list with every row in the tree, and the two are meant"}]],"\n"]}],["$","span","6",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * to be run one after the other: they look the same, scroll the same, report the"}]],"\n"]}],["$","span","7",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * same range and draw the thumb in the same place. What differs is the line at"}]],"\n"]}],["$","span","8",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * the bottom, which counts the elements that exist: **49**, against the **10,008**"}]],"\n"]}],["$","span","9",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * the same list comes to with every row built. Measured, and 08 prints no count"}]],"\n"]}],["$","span","10",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * of its own -- one text per row plus eight nodes of chrome -- so the comparison"}]],"\n"]}],["$","span","11",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * is this number against that one rather than two numbers on two screens."}]],"\n"]}],["$","span","12",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","13",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * It reads **45** at the very bottom, and that is the arithmetic rather than a"}]],"\n"]}],["$","span","14",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * leak: the window is the rows the viewport can see, and at the end of the list"}]],"\n"]}],["$","span","15",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * there are only eighteen left to see."}]],"\n"]}],["$","span","16",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","17",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Paint culling (SIG-110) already meant the frame drew the twenty rows on screen"}]],"\n"]}],["$","span","18",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * rather than the ten thousand that existed, which took the paint from 35ms to"}]],"\n"]}],["$","span","19",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * three tenths of a millisecond and left the **arrange** as the whole frame at"}]],"\n"]}],["$","span","20",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * 72ms. An element that does not exist is not measured, not re-resolved and not"}]],"\n"]}],"$L2d","$L2e","$L2f","$L30","$L31","$L32","$L33","$L34","$L35","$L36","$L37","$L38","$L39","$L3a","$L3b","$L3c","$L3d","$L3e","$L3f","$L40","$L41","$L42","$L43","$L44","$L45","$L46","$L47","$L48","$L49","$L4a","$L4b","$L4c","$L4d","$L4e","$L4f","$L50","$L51","$L52","$L53","$L54","$L55","$L56","$L57","$L58","$L59","$L5a","$L5b","$L5c","$L5d","$L5e","$L5f","$L60","$L61","$L62","$L63","$L64","$L65","$L66","$L67","$L68","$L69","$L6a","$L6b","$L6c","$L6d","$L6e","$L6f","$L70","$L71","$L72","$L73","$L74","$L75","$L76","$L77","$L78","$L79","$L7a","$L7b","$L7c","$L7d","$L7e","$L7f","$L80","$L81","$L82","$L83","$L84","$L85","$L86","$L87","$L88","$L89","$L8a","$L8b","$L8c","$L8d","$L8e","$L8f","$L90","$L91","$L92","$L93","$L94","$L95","$L96","$L97","$L98","$L99","$L9a","$L9b","$L9c","$L9d","$L9e","$L9f","$La0","$La1","$La2","$La3","$La4","$La5","$La6","$La7","$La8","$La9","$Laa","$Lab","$Lac","$Lad","$Lae","$Laf","$Lb0","$Lb1","$Lb2","$Lb3","$Lb4","$Lb5","$Lb6","$Lb7","$Lb8","$Lb9","$Lba","$Lbb","$Lbc","$Lbd","$Lbe","$Lbf","$Lc0","$Lc1","$Lc2","$Lc3","$Lc4","$Lc5","$Lc6","$Lc7","$Lc8","$Lc9","$Lca","$Lcb","$Lcc","$Lcd","$Lce","$Lcf","$Ld0","$Ld1","$Ld2","$Ld3","$Ld4","$Ld5","$Ld6","$Ld7","$Ld8","$Ld9","$Lda","$Ldb","$Ldc","$Ldd","$Lde","$Ldf","$Le0","$Le1","$Le2","$Le3","$Le4","$Le5","$Le6","$Le7","$Le8","$Le9","$Lea","$Leb","$Lec","$Led","$Lee","$Lef","$Lf0","$Lf1","$Lf2","$Lf3","$Lf4","$Lf5","$Lf6","$Lf7","$Lf8","$Lf9","$Lfa","$Lfb"]}]}]
2c:null
8:C
2d:["$","span","21",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * painted, so this is the other half: `node"}]],"\n"]}]
2e:["$","span","22",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * packages/sigil/scripts/benchmark-virtual-list.mjs` asserts the two frames are"}]],"\n"]}]
2f:["$","span","23",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * identical and then reports 81ms against 0.61ms for one wheel notch."}]],"\n"]}]
30:["$","span","24",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
31:["$","span","25",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * What makes it cheap is that it is **only a component**. Nothing in the layout"}]],"\n"]}]
32:["$","span","26",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * engine, the cascade, the paint walk or `scrollRange()` knows a window is in"}]],"\n"]}]
33:["$","span","27",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * play: a spacer above and below is an ordinary box with a declared height, so"}]],"\n"]}]
34:["$","span","28",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * the content box's extent spans the whole list and the range, the clamp and the"}]],"\n"]}]
35:["$","span","29",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * thumb are the answers they would be over every row."}]],"\n"]}]
36:["$","span","30",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
37:["$","span","31",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Three things to try, and the last one is this tier's honest edge:"}]],"\n"]}]
38:["$","span","32",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
39:["$","span","33",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * - **Scroll it, every way.** Arrows, PageUp/PageDown, Home/End, the wheel with"}]],"\n"]}]
3a:["$","span","34",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   its acceleration curve, and dragging the thumb. Watch the element count stay"}]],"\n"]}]
3b:["$","span","35",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   in the forties and the thumb describe ten thousand rows rather than the"}]],"\n"]}]
3c:["$","span","36",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   window. Home"}]],"\n"]}]
3d:["$","span","37",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   and End are the sharpest: the thumb goes to the very top and the very bottom,"}]],"\n"]}]
3e:["$","span","38",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   which it could not do if the range came from what was built."}]],"\n"]}]
3f:["$","span","39",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * - **Press `+`.** A thousand more rows arrive while nobody is scrolling, which"}]],"\n"]}]
40:["$","span","40",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   is a log growing -- and the thumb shrinks and End reaches the new last row at"}]],"\n"]}]
41:["$","span","41",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   once. Nothing moved the offset or the viewport, so nothing told the window;"}]],"\n"]}]
42:["$","span","42",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   `scrollControl(log).resync()` is how the app says the count moved. Before it"}]],"\n"]}]
43:["$","span","43",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   existed the spacer below went on measuring the old list until the next scroll."}]],"\n"]}]
44:["$","span","44",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * - **Tab.** The rows are focusable and Tab walks the ones that **exist**, which"}]],"\n"]}]
45:["$","span","45",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   with a window is the ones on screen. So the focus can never end up somewhere"}]],"\n"]}]
46:["$","span","46",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   you cannot see -- which is the failure `scrollIntoView()` is wired to the"}]],"\n"]}]
47:["$","span","47",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   focus ring to prevent, and a window makes it unreachable rather than fixed."}]],"\n"]}]
48:["$","span","48",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   What it costs is the other direction: tabbing past the last visible row wraps"}]],"\n"]}]
49:["$","span","49",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   instead of scrolling on, because a row nobody built is not in the ring. That"}]],"\n"]}]
4a:["$","span","50",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   is written down as left for a later tier rather than hidden here."}]],"\n"]}]
4b:["$","span","51",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
4c:["$","span","52",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `scrollIntoView()` itself does work, and it is the writer the component does"}]],"\n"]}]
4d:["$","span","53",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * not own -- the keys, the wheel and the thumb all go through handlers it wired,"}]],"\n"]}]
4e:["$","span","54",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * and the focus ring calls `scrollIntoView()` with nothing in between. One hook"}]],"\n"]}]
4f:["$","span","55",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * on the element, `onScroll`, is what covers all four: `scrollTo()` is the only"}]],"\n"]}]
50:["$","span","56",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * writer of the offset there is."}]],"\n"]}]
51:["$","span","57",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
52:["$","span","58",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createInlineCanvas } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/canvas'"}],";"],"\n"]}]
53:["$","span","59",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { ScrollBox, scrollControl } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/components'"}],";"],"\n"]}]
54:["$","span","60",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { box, cellStyle, raw, text } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/element'"}],";"],"\n"]}]
55:["$","span","61",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createInput, isAbort } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/input'"}],";"],"\n"]}]
56:["$","span","62",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createEffect, render } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/renderer'"}],";"],"\n"]}]
57:["$","span","63",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { State } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/signals'"}],";"],"\n"]}]
58:["$","span","64",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { Cascade, parseStylesheet } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/style'"}],";"],"\n"]}]
59:["$","span","65",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { frameworkSheet } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/theme'"}],";"],"\n"]}]
5a:["$","span","66",{"children":[[],"\n"]}]
5b:["$","span","67",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (!process.stdin.isTTY || !process.stdout.isTTY) {"],"\n"]}]
5c:["$","span","68",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'This demo reads keys and the mouse, so it needs a terminal.'"}],");"],"\n"]}]
5d:["$","span","69",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Run it without a pipe: node demos/element/09-virtual.js'"}],");"],"\n"]}]
5e:["$","span","70",{"children":[["}"],"\n"]}]
5f:["$","span","71",{"children":[[],"\n"]}]
60:["$","span","72",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (process.stdin.isTTY && process.stdout.isTTY) {"],"\n"]}]
61:["$","span","73",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Ten thousand, which is the number both benchmarks are written for. */"}]],"\n"]}]
62:["$","span","74",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ROWS = ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"10_000"}],";"],"\n"]}]
63:["$","span","75",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** How many rows `+` adds. */"}]],"\n"]}]
64:["$","span","76",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," MORE = ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"1_000"}],";"],"\n"]}]
65:["$","span","77",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** How tall the window is, border included. */"}]],"\n"]}]
66:["$","span","78",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," WINDOW = ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"20"}],";"],"\n"]}]
67:["$","span","79",{"children":[[],"\n"]}]
68:["$","span","80",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," sheet = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"parseStylesheet"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]],"\n"]}]
69:["$","span","81",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .app { flex-direction: column }"}]],"\n"]}]
6a:["$","span","82",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .log { border: round; border-color: gray }"}]],"\n"]}]
6b:["$","span","83",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .row { padding-left: 1 }"}]],"\n"]}]
6c:["$","span","84",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .row:focus { background-color: blue; color: white }"}]],"\n"]}]
6d:["$","span","85",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .row:hover { color: cyan }"}]],"\n"]}]
6e:["$","span","86",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .odd { color: gray }"}]],"\n"]}]
6f:["$","span","87",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .readout { color: gray; margin-top: 1 }"}]],"\n"]}]
70:["$","span","88",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .key { color: yellow }"}]],"\n"]}]
71:["$","span","89",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .count { color: magenta }"}]],"\n"]}]
72:["$","span","90",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  `"}],");"],"\n"]}]
73:["$","span","91",{"children":[[],"\n"]}]
74:["$","span","92",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** The focus ring, once there is one: `createInput()` needs the root first. */"}]],"\n"]}]
75:["$","span","93",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ring = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-keyword)"},"children":"undefined"}],");"],"\n"]}]
76:["$","span","94",{"children":[[],"\n"]}]
77:["$","span","95",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}]
78:["$","span","96",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * One row, built when it enters the window and kept while it stays in one."}]],"\n"]}]
79:["$","span","97",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   *"}]],"\n"]}]
7a:["$","span","98",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * No `height` here: the component gives each row a slot of exactly the"}]],"\n"]}]
7b:["$","span","99",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * declared height that cannot shrink, so \"every row is one cell\" is true of"}]],"\n"]}]
7c:["$","span","100",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * the tree rather than of the intention -- which is what makes the range exact"}]],"\n"]}]
7d:["$","span","101",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * rather than estimated."}]],"\n"]}]
7e:["$","span","102",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   */"}]],"\n"]}]
7f:["$","span","103",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"row"}]," = (i) =>"],"\n"]}]
80:["$","span","104",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"String"}],"(i).",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"padStart"}],"(",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"5"}],", ",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"' '"}],")","}",["$","span","14",{"style":{"color":"var(--color-syn-string)"},"children":"  event "}],"$${","i","}",["$","span","18",{"style":{"color":"var(--color-syn-string)"},"children":" arrived on the queue`"}],", {"],"\n"]}]
81:["$","span","105",{"children":[["      class: i % ",["$","span","1",{"style":{"color":"var(--color-syn-number)"},"children":"2"}]," === ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"0"}]," ? ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'row'"}]," : ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'row odd'"}],","],"\n"]}]
82:["$","span","106",{"children":[["      focusable: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],","],"\n"]}]
83:["$","span","107",{"children":[["      id: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"`row-"}],"$${","i","}",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],","],"\n"]}]
84:["$","span","108",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'white-space'"}],": ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'nowrap'"}],","],"\n"]}]
85:["$","span","109",{"children":[["    });"],"\n"]}]
86:["$","span","110",{"children":[[],"\n"]}]
87:["$","span","111",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** How many elements the tree is holding, which is what this demo is about. */"}]],"\n"]}]
88:["$","span","112",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"countElements"}],"(element) {"],"\n"]}]
89:["$","span","113",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"let"}]," n = ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],";"],"\n"]}]
8a:["$","span","114",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," child ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"of"}]," element.children) {"],"\n"]}]
8b:["$","span","115",{"children":[["      n += ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"countElements"}],"(child);"],"\n"]}]
8c:["$","span","116",{"children":[["    }"],"\n"]}]
8d:["$","span","117",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," n;"],"\n"]}]
8e:["$","span","118",{"children":[["  }"],"\n"]}]
8f:["$","span","119",{"children":[[],"\n"]}]
90:["$","span","120",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}]
91:["$","span","121",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * The rows, held so that `+` can grow them: `count` is read on every window,"}]],"\n"]}]
92:["$","span","122",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * and `resync()` is what asks for one when nothing else would."}]],"\n"]}]
93:["$","span","123",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   */"}]],"\n"]}]
94:["$","span","124",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," rows = { count: ROWS, height: ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],", row };"],"\n"]}]
95:["$","span","125",{"children":[[],"\n"]}]
96:["$","span","126",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** The scroll box, once `App()` has built it. */"}]],"\n"]}]
97:["$","span","127",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"let"}]," log;"],"\n"]}]
98:["$","span","128",{"children":[[],"\n"]}]
99:["$","span","129",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"App"}],"() {"],"\n"]}]
9a:["$","span","130",{"children":[["    log = ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"ScrollBox"}],"({"],"\n"]}]
9b:["$","span","131",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the height is in **props** and not in the sheet, deliberately: a declared"}]],"\n"]}]
9c:["$","span","132",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// height in cells is a floor under the first window, so `wireRows()` builds"}]],"\n"]}]
9d:["$","span","133",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// it before anything has arranged anything and this frame takes **one**"}]],"\n"]}]
9e:["$","span","134",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// layout. Written as `.log { height: 20 }` instead there is no floor to read,"}]],"\n"]}]
9f:["$","span","135",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// so the first layout builds no rows and the frame's second pass is what"}]],"\n"]}]
a0:["$","span","136",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// fills the window in -- correct either way since SIG-132, and two layouts"}]],"\n"]}]
a1:["$","span","137",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// rather than one. Recorded under \"Windowing a long list\" in"}]],"\n"]}]
a2:["$","span","138",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// packages/sigil/src/components/AGENTS.md."}]],"\n"]}]
a3:["$","span","139",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"//"}]],"\n"]}]
a4:["$","span","140",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// It is a floor rather than a bound, which is the same entry: a host that can"}]],"\n"]}]
a5:["$","span","141",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// grow makes a declared height no ceiling at all, and the arranged height"}]],"\n"]}]
a6:["$","span","142",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// wins wherever the two disagree. This demo's host is exactly `WINDOW` tall,"}]],"\n"]}]
a7:["$","span","143",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// so here they agree"}]],"\n"]}]
a8:["$","span","144",{"children":[["      props: { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'log'"}],", height: WINDOW },"],"\n"]}]
a9:["$","span","145",{"children":[["      rows,"],"\n"]}]
aa:["$","span","146",{"children":[["    });"],"\n"]}]
ab:["$","span","147",{"children":[[],"\n"]}]
ac:["$","span","148",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," readout = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],");"],"\n"]}]
ad:["$","span","149",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => {"],"\n"]}]
ae:["$","span","150",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," at = ring.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()?.current.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"();"],"\n"]}]
af:["$","span","151",{"children":[["      readout.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"("],"\n"]}]
b0:["$","span","152",{"children":[["        at === ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"undefined"}]," ? ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'nothing focused'"}]," : ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`focus: "}],"$${","at.id ?? ",["$","span","8",{"style":{"color":"var(--color-syn-string)"},"children":"'the scroll box itself'"}],"}",["$","span","10",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]],"\n"]}]
b1:["$","span","153",{"children":[["      );"],"\n"]}]
b2:["$","span","154",{"children":[["    });"],"\n"]}]
b3:["$","span","155",{"children":[[],"\n"]}]
b4:["$","span","156",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}]
b5:["$","span","157",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"     * The element count, painted rather than placed."}]],"\n"]}]
b6:["$","span","158",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"     *"}]],"\n"]}]
b7:["$","span","159",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"     * It is a question about the tree as it is *now*, and the window changes"}]],"\n"]}]
b8:["$","span","160",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"     * inside `scrollTo()` -- so a signal beside it would be a second copy of a"}]],"\n"]}]
b9:["$","span","161",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"     * number the tree already holds, and an effect would need something to"}]],"\n"]}]
ba:["$","span","162",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"     * depend on that a wheel notch moves. A `raw` element paints from the frame"}]],"\n"]}]
bb:["$","span","163",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"     * it is in, which is the same reason the scrollbar's thumb is one."}]],"\n"]}]
bc:["$","span","164",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"     */"}]],"\n"]}]
bd:["$","span","165",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," count = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"raw"}],"("],"\n"]}]
be:["$","span","166",{"children":[["      {"],"\n"]}]
bf:["$","span","167",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"measure"}],": () => ({ height: ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],", width: ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"40"}]," }),"],"\n"]}]
c0:["$","span","168",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"paint"}],": (painter, area, element) => {"],"\n"]}]
c1:["$","span","169",{"children":[["          painter.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"("],"\n"]}]
c2:["$","span","170",{"children":[["            area.x,"],"\n"]}]
c3:["$","span","171",{"children":[["            area.y,"],"\n"]}]
c4:["$","span","172",{"children":[["            ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"countElements"}],"(log)","}",["$","span","6",{"style":{"color":"var(--color-syn-string)"},"children":" elements for "}],"$${","rows.count","}",["$","span","10",{"style":{"color":"var(--color-syn-string)"},"children":" rows`"}],","],"\n"]}]
c5:["$","span","173",{"children":[["            ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"cellStyle"}],"(element.style)"],"\n"]}]
c6:["$","span","174",{"children":[["          );"],"\n"]}]
c7:["$","span","175",{"children":[["        },"],"\n"]}]
c8:["$","span","176",{"children":[["      },"],"\n"]}]
c9:["$","span","177",{"children":[["      { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'count'"}]," }"],"\n"]}]
ca:["$","span","178",{"children":[["    );"],"\n"]}]
cb:["$","span","179",{"children":[[],"\n"]}]
cc:["$","span","180",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"("],"\n"]}]
cd:["$","span","181",{"children":[["      { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'app'"}]," },"],"\n"]}]
ce:["$","span","182",{"children":[["      log,"],"\n"]}]
cf:["$","span","183",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"("],"\n"]}]
d0:["$","span","184",{"children":[["        { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'readout'"}],", ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'column-gap'"}],": ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],", ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'flex-direction'"}],": ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'row'"}]," },"],"\n"]}]
d1:["$","span","185",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'arrows / pgup / home'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'key'"}]," }),"],"\n"]}]
d2:["$","span","186",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'wheel'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'key'"}]," }),"],"\n"]}]
d3:["$","span","187",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'drag the thumb'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'key'"}]," }),"],"\n"]}]
d4:["$","span","188",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'tab'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'key'"}]," }),"],"\n"]}]
d5:["$","span","189",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'+'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'key'"}]," }),"],"\n"]}]
d6:["$","span","190",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'q'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'key'"}]," }),"],"\n"]}]
d7:["$","span","191",{"children":[["        readout"],"\n"]}]
d8:["$","span","192",{"children":[["      ),"],"\n"]}]
d9:["$","span","193",{"children":[["      count"],"\n"]}]
da:["$","span","194",{"children":[["    );"],"\n"]}]
db:["$","span","195",{"children":[["  }"],"\n"]}]
dc:["$","span","196",{"children":[[],"\n"]}]
dd:["$","span","197",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," canvas = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createInlineCanvas"}],"({ height: WINDOW + ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"3"}]," });"],"\n"]}]
de:["$","span","198",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," view = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"render"}],"(App, {"],"\n"]}]
df:["$","span","199",{"children":[["    backend: canvas,"],"\n"]}]
e0:["$","span","200",{"children":[["    cascade: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"Cascade"}],"([",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"frameworkSheet"}],"(), sheet]),"],"\n"]}]
e1:["$","span","201",{"children":[["    height: WINDOW + ",["$","span","1",{"style":{"color":"var(--color-syn-number)"},"children":"3"}],","],"\n"]}]
e2:["$","span","202",{"children":[["    width: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'auto'"}],","],"\n"]}]
e3:["$","span","203",{"children":[["  });"],"\n"]}]
e4:["$","span","204",{"children":[[],"\n"]}]
e5:["$","span","205",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," input = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createInput"}],"({"],"\n"]}]
e6:["$","span","206",{"children":[["    root: view.root,"],"\n"]}]
e7:["$","span","207",{"children":[["    mouse: { motion: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],", surface: canvas },"],"\n"]}]
e8:["$","span","208",{"children":[["  });"],"\n"]}]
e9:["$","span","209",{"children":[[],"\n"]}]
ea:["$","span","210",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// `q` quits whatever is focused, for the reason `08-scroll.js` records: nothing"}]],"\n"]}]
eb:["$","span","211",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// here reads a character, and the box has to be focused from the start or the"}]],"\n"]}]
ec:["$","span","212",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// first arrow key goes to the bindings and nowhere else"}]],"\n"]}]
ed:["$","span","213",{"children":[["  input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"bind"}],"((event) => {"],"\n"]}]
ee:["$","span","214",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"isAbort"}],"(event.key) || event.key.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'q'"}],") {"],"\n"]}]
ef:["$","span","215",{"children":[["      event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
f0:["$","span","216",{"children":[["      view.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"dispose"}],"();"],"\n"]}]
f1:["$","span","217",{"children":[["      input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
f2:["$","span","218",{"children":[["    } ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (event.key.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'+'"}],") {"],"\n"]}]
f3:["$","span","219",{"children":[["      event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
f4:["$","span","220",{"children":[["      rows.count += MORE;"],"\n"]}]
f5:["$","span","221",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"scrollControl"}],"(log).",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"resync"}],"();"],"\n"]}]
f6:["$","span","222",{"children":[["    }"],"\n"]}]
f7:["$","span","223",{"children":[["  });"],"\n"]}]
f8:["$","span","224",{"children":[[],"\n"]}]
f9:["$","span","225",{"children":[["  ring.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(input.focus);"],"\n"]}]
fa:["$","span","226",{"children":[["  input.focus.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"next"}],"();"],"\n"]}]
fb:["$","span","227",{"children":[["}"],null]}]
c:"$undefined"
a:"$undefined"
6:"$undefined"
25:"$undefined"
1e:"$undefined"

2:"$Sreact.fragment"
3:"/_next/static/chunks/048-r9k50-o2v.js"
4:I[75682,["$3"],"default"]
5:I[84733,["$3"],"default"]
e:"/_next/static/chunks/361lmbk68xtso.js"
f:"/_next/static/chunks/166nq1_isl17h.js"
10:I[9577,["$e","$f"],"Halftone"]
11:I[91002,["$e","$f"],""]
1e:"ViewportBoundary"
1f:I[48291,["$3"],"$1e"]
20:"MetadataBoundary"
21:I[48291,["$3"],"$20"]
22:"$Sreact.suspense"
23:I[25165,["$3"],"IconMark"]
7:X
7:C
8:X
d:[["children",{"s":"__PAGE__","h":160,"d":{"r":["$","$2","c",{"children":[["$","div",null,{"className":"flex flex-1 flex-col","children":[["$","div",null,{"className":"relative overflow-hidden border-b border-line ","children":[["$","$L10",null,{"variant":"sweep"}],["$","div",null,{"className":"layout-page relative flex flex-col gap-4 pt-9 pb-10 sm:pt-12 sm:pb-12","children":[["$","nav",null,{"aria-label":"Breadcrumb","children":["$","ol",null,{"className":"flex flex-wrap items-center gap-x-1.5 font-mono text-[13px] text-fg-body","children":[["$","li","Examples",{"className":"flex items-center gap-x-1.5","children":[null,["$","$L11",null,{"href":"/examples","className":"hover:text-brand","children":"Examples"}]]}],["$","li","The element tree",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","$L11",null,{"href":"/examples#demos-element","className":"hover:text-brand","children":"The element tree"}]]}],["$","li","scroll",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","span",null,{"aria-current":"page","children":"scroll"}]]}]]}]}],[["$","h1",null,{"className":"font-mono text-[30px] leading-[1.1] font-bold tracking-[-0.02em] break-words text-fg-strong sm:text-[44px]","children":"scroll"}],["$","p",null,{"className":"lede-docs max-w-[40em]","children":[["$","$2","0",{"children":"A scroll box: the bar, the three ways to move it, and the culling underneath."}]]}],["$","p",null,{"className":"flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-fg-body","children":[["$","code",null,{"className":"font-mono","children":"demos/element/08-scroll.js"}],["$","a",null,{"className":"text-link hover:text-brand","href":"https://github.com/ttylabs/sigil/blob/main/demos/element/08-scroll.js","rel":"noreferrer","target":"_blank","children":"Source on GitHub"}]]}]]]}]]}],["$","div",null,{"className":"layout-page pb-24","children":["$","div",null,{"className":"max-w-[820px]","children":[["$","section",null,{"aria-labelledby":"what","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"what","children":"What it shows"}],["$","div",null,{"className":"mt-4","children":["$","div",null,{"className":"prose-sigil min-w-0 max-w-[44rem]","children":[["$","p","p-0",{"children":["Ten thousand rows in a twenty-row window, which is the size at which the thing\nthis demo is really about becomes visible: ",["$","strong","strong-0",{"children":"paint culls a subtree whose extent\nmisses its clip"}],", so a frame draws the twenty rows on screen rather than the ten\nthousand that exist. Without it the same frame is 35ms of painting and the app is\na slideshow; with it the paint is three tenths of a millisecond and what is left\nis the layout, which is what windowing is for and is deliberately not here --\n",["$","code","code-0",{"children":"09-virtual.js"}]," is this list windowed, and the two are meant to be run one after\nthe other. This demo shows the culling rather than measuring it: the numbers come\nfrom ",["$","code","code-1",{"children":"node packages/sigil/scripts/benchmark-paint-cull.mjs"}],", which asserts the\ntwo frames are identical before it times either of them."]}],"\n",["$","p","p-1",{"children":"Four things to try, and each one is a claim:"}],"\n",["$","ul","ul-0",{"children":["\n",["$","li","li-0",{"children":[["$","strong","strong-0",{"children":"The arrows, PageUp/PageDown and Home/End"}],", which the box claims only where\nthe axis has somewhere to go -- so a box whose content ",["$","em","em-0",{"children":"fits"}]," hands the key on\nrather than swallowing it, which is what scroll chaining is here. A box at its\nend still claims it: it has a range, and Home in a list already at its top is\nstill that list's key rather than the outer pane's."]}],"\n","$L12","\n","$L13","\n","$L14","\n"]}],"\n","$L15"]}]}]]}],"$L16","$L17","$L18","$L19"]}]}]]}],["$L1a","$L1b"],"$L1c"]}],"p":"$@1d","v":null,"s":"$8"}}]]
b:[["children",{"s":{"n":"name","t":"d","k":"08-scroll","s":[]},"h":131168,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@c","v":"$7","s":"$8"},"c":"$Qd"}]]
9:[["children",{"s":{"n":"folder","t":"d","k":"element","s":[]},"h":393312,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@a","v":"$7","s":"$8"},"c":"$Qb"}]]
1:[["children",{"s":"examples","h":262208,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@6","v":"$7","s":"$8"},"c":"$Q9"}]]
0:{"t":{"t":{"s":"","h":262160,"c":"$Q1"},"h":{"r":["$","$2","h",{"children":[null,["$","$L1f",null,{"children":[["$","meta","0",{"charSet":"utf-8"}],["$","meta","1",{"name":"viewport","content":"width=device-width, initial-scale=1"}],["$","meta","2",{"name":"theme-color","content":"#0d0915"}]]}],["$","$L21",null,{"children":[["$","div",null,{"hidden":true,"children":["$","$22",null,{"name":"Next.Metadata","children":[["$","title","0",{"children":"scroll · The element tree · sigil"}],["$","meta","1",{"name":"description","content":"A scroll box: the bar, the three ways to move it, and the culling underneath."}],["$","meta","2",{"name":"application-name","content":"sigil"}],["$","link","3",{"rel":"manifest","href":"/manifest.webmanifest"}],["$","link","4",{"rel":"canonical","href":"https://sigil.ttylabs.dev/examples/element/08-scroll"}],["$","meta","5",{"property":"og:title","content":"scroll · The element tree · sigil"}],["$","meta","6",{"property":"og:description","content":"A scroll box: the bar, the three ways to move it, and the culling underneath."}],["$","meta","7",{"property":"og:url","content":"https://sigil.ttylabs.dev/examples/element/08-scroll"}],["$","meta","8",{"property":"og:site_name","content":"sigil"}],["$","meta","9",{"property":"og:locale","content":"en_US"}],["$","meta","10",{"property":"og:image","content":"https://sigil.ttylabs.dev/examples/element/08-scroll/opengraph-image?31478c84f20f030b"}],["$","meta","11",{"property":"og:image:type","content":"image/png"}],["$","meta","12",{"property":"og:image:width","content":"1200"}],["$","meta","13",{"property":"og:image:height","content":"630"}],["$","meta","14",{"property":"og:image:alt","content":"A sigil demo"}],["$","meta","15",{"property":"og:type","content":"website"}],["$","meta","16",{"name":"twitter:card","content":"summary_large_image"}],["$","meta","17",{"name":"twitter:title","content":"scroll · The element tree · sigil"}],["$","meta","18",{"name":"twitter:description","content":"A scroll box: the bar, the three ways to move it, and the culling underneath."}],["$","meta","19",{"name":"twitter:image","content":"https://sigil.ttylabs.dev/examples/element/08-scroll/opengraph-image?31478c84f20f030b"}],["$","meta","20",{"name":"twitter:image:alt","content":"A sigil demo"}],["$","meta","21",{"name":"twitter:image:type","content":"image/png"}],["$","meta","22",{"name":"twitter:image:width","content":"1200"}],["$","meta","23",{"name":"twitter:image:height","content":"630"}],["$","link","24",{"rel":"icon","href":"/favicon.ico?favicon.3s0lmfzjpnuz8.ico","sizes":"48x48","type":"image/x-icon"}],["$","link","25",{"rel":"icon","href":"/icon.svg?icon.043tsn8hmhm1z.svg","sizes":"any","type":"image/svg+xml"}],["$","link","26",{"rel":"apple-touch-icon","href":"/apple-icon.png?apple-icon.1o1i67hvsz906.png","sizes":"180x180","type":"image/png"}],["$","$L23","27",{}]]}]}],null]}],["$","meta",null,{"name":"next-size-adjust","content":""}]]}],"p":"$@24","v":null,"s":"$8"}},"u":"$@25","b":"upoWMmG-Z4YikkNjvXUfe"}
26:I[32959,["$e","$f"],"CopyButton"]
27:I[35970,["$e","$f"],"RecordingPlayer"]
2a:I[48291,["$3"],"OutletBoundary"]
:HL["/_next/static/chunks/21zegx2_b0hd1.css","style"]
12:["$","li","li-1",{"children":[["$","strong","strong-0",{"children":"The wheel, with an acceleration curve."}]," A deliberate turn is three lines, the\nconvention; a flick is up to four times that. Spin it and watch the thumb cover\nreal ground -- without the curve, crossing ten thousand rows is 3,333 notches."]}]
13:["$","li","li-2",{"children":[["$","strong","strong-0",{"children":"The thumb."}]," Press it and drag: the press captures the pointer, so a drag that\nwanders off the bar, or off the canvas, still reaches the thumb and still ends.\nClick the track above or below it to page."]}]
14:["$","li","li-3",{"children":[["$","strong","strong-0",{"children":"Tab."}]," The rows are focusable, so Tab walks them -- and ",["$","code","code-0",{"children":"scrollIntoView()"}]," is\nwired to the focus ring, so tabbing past the last visible row scrolls rather\nthan leaving the highlight somewhere you cannot see. That is the half of this\nticket that is about the ring knowing where the clip rect is."]}]
15:["$","p","p-2",{"children":["The gutter is ",["$","strong","strong-0",{"children":"reserved"}]," rather than overlaid, and it is reserved whether or not\nanything can scroll. A terminal cell holds one character, so an overlaid scrollbar\ndoes not sit translucently over the text underneath -- it erases it, a column of\nlast characters at a time. Reserving it always is what stops the content reflowing\nthe moment it grows past the window, which is the only thing overlaying was ever\nfor."]}]
16:["$","section",null,{"aria-labelledby":"run","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"run","children":"Run it"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"The demos import the built package, so build once from a clone of the repository."}],["$","figure",null,{"aria-label":"How to run demos/element/08-scroll.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L26",null,{"label":"Copy the commands","text":"pnpm build\nnode demos/element/08-scroll.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"pnpm build"]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/element/08-scroll.js"]}]]}]]}],[["$","p",null,{"className":"mt-5 text-[15px] leading-[1.6] text-fg-body","children":"The header of the file lists these as well:"}],["$","figure",null,{"aria-label":"More ways to run demos/element/08-scroll.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L26",null,{"label":"Copy the commands","text":"node demos/element/08-scroll.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/element/08-scroll.js",["$","span","2",{"className":"text-dim","children":"      <- needs a terminal; arrows, wheel, drag, Tab, q"}]]}]]}]]}]]]]}]
17:["$","section",null,{"aria-labelledby":"output","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"output","children":"In a terminal"}],[[["$","p",null,{"className":"mt-3 mb-4 text-[15px] leading-[1.6] text-fg-body","children":"This one needs a terminal: it reads keys or the mouse. The recording is the real demo, driven by a script and played back; the screens in it are the ones it drew."}],["$","$L27",null,{"columns":80,"label":"A recording of demos/element/08-scroll.js","poster":9,"rows":24,"src":"/demo-sessions/element/08-scroll.cast"}],["$","p",null,{"className":"mt-6 text-[15px] leading-[1.6] text-fg-body","children":"Without a terminal it says so and stops:"}]],["$","figure",null,{"aria-label":"What node demos/element/08-scroll.js printed","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L26",null,{"label":"Copy the commands","text":"node demos/element/08-scroll.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],["$","span","1",{"className":"text-dim","children":"node demos/element/08-scroll.js"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":["This demo reads keys and the mouse, so it needs a terminal."]}],["$","div","2",{"className":"min-h-[1lh] whitespace-pre ","children":["Run it without a pipe: node demos/element/08-scroll.js"]}]]}]]}]]]}]
28:T199c,/**
 * A scroll box: the bar, the three ways to move it, and the culling underneath.
 *
 *   node demos/element/08-scroll.js      <- needs a terminal; arrows, wheel, drag, Tab, q
 *
 * Ten thousand rows in a twenty-row window, which is the size at which the thing
 * this demo is really about becomes visible: **paint culls a subtree whose extent
 * misses its clip**, so a frame draws the twenty rows on screen rather than the ten
 * thousand that exist. Without it the same frame is 35ms of painting and the app is
 * a slideshow; with it the paint is three tenths of a millisecond and what is left
 * is the layout, which is what windowing is for and is deliberately not here --
 * `09-virtual.js` is this list windowed, and the two are meant to be run one after
 * the other. This demo shows the culling rather than measuring it: the numbers come
 * from `node packages/sigil/scripts/benchmark-paint-cull.mjs`, which asserts the
 * two frames are identical before it times either of them.
 *
 * Four things to try, and each one is a claim:
 *
 * - **The arrows, PageUp/PageDown and Home/End**, which the box claims only where
 *   the axis has somewhere to go -- so a box whose content *fits* hands the key on
 *   rather than swallowing it, which is what scroll chaining is here. A box at its
 *   end still claims it: it has a range, and Home in a list already at its top is
 *   still that list's key rather than the outer pane's.
 * - **The wheel, with an acceleration curve.** A deliberate turn is three lines, the
 *   convention; a flick is up to four times that. Spin it and watch the thumb cover
 *   real ground -- without the curve, crossing ten thousand rows is 3,333 notches.
 * - **The thumb.** Press it and drag: the press captures the pointer, so a drag that
 *   wanders off the bar, or off the canvas, still reaches the thumb and still ends.
 *   Click the track above or below it to page.
 * - **Tab.** The rows are focusable, so Tab walks them -- and `scrollIntoView()` is
 *   wired to the focus ring, so tabbing past the last visible row scrolls rather
 *   than leaving the highlight somewhere you cannot see. That is the half of this
 *   ticket that is about the ring knowing where the clip rect is.
 *
 * The gutter is **reserved** rather than overlaid, and it is reserved whether or not
 * anything can scroll. A terminal cell holds one character, so an overlaid scrollbar
 * does not sit translucently over the text underneath -- it erases it, a column of
 * last characters at a time. Reserving it always is what stops the content reflowing
 * the moment it grows past the window, which is the only thing overlaying was ever
 * for.
 */
import { createInlineCanvas } from '@ttylabs/sigil/canvas';
import { ScrollBox } from '@ttylabs/sigil/components';
import { box, text } from '@ttylabs/sigil/element';
import { createInput, isAbort } from '@ttylabs/sigil/input';
import { createEffect, render } from '@ttylabs/sigil/renderer';
import { State } from '@ttylabs/sigil/signals';
import { Cascade, parseStylesheet } from '@ttylabs/sigil/style';
import { frameworkSheet } from '@ttylabs/sigil/theme';

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.log('This demo reads keys and the mouse, so it needs a terminal.');
  console.log('Run it without a pipe: node demos/element/08-scroll.js');
}

if (process.stdin.isTTY && process.stdout.isTTY) {
  /** Ten thousand, which is the number the ticket's benchmark is written for. */
  const ROWS = 10_000;
  /** How tall the window is, border included. */
  const WINDOW = 20;

  const sheet = parseStylesheet(`
    .app { flex-direction: column }
    .log { border: round; border-color: gray; height: ${WINDOW} }
    .row { height: 1; padding-left: 1 }
    .row:focus { background-color: blue; color: white }
    .row:hover { color: cyan }
    .odd { color: gray }
    .readout { color: gray; margin-top: 1 }
    .key { color: yellow }
  `);

  /**
   * The focus ring, once there is one.
   *
   * A signal rather than a reference because of an ordering nobody can escape:
   * `createInput()` needs the root element, which `render()` produces, so the
   * ring does not exist while the component that reads it is being built. An
   * effect that reads a signal holding the ring tracks both -- the box and the
   * focus inside it -- and starts answering the moment it is filled in.
   */
  const ring = new State(undefined);

  const rows = [];
  for (let i = 0; i < ROWS; i++) {
    rows.push(
      text(`${String(i).padStart(5, ' ')}  event ${i} arrived on the queue`, {
        class: i % 2 === 0 ? 'row' : 'row odd',
        focusable: true,
        id: `row-${i}`,
        'white-space': 'nowrap',
      })
    );
  }

  function App() {
    const log = ScrollBox({
      children: () => box({ 'flex-direction': 'column' }, ...rows),
      props: { class: 'log' },
    });

    const readout = text('');
    createEffect(() => {
      const at = ring.get()?.current.get();
      readout.setText(
        at === undefined ? 'nothing focused' : `focus: ${at.id ?? 'the scroll box itself'}`
      );
    });

    return box(
      { class: 'app' },
      log,
      box(
        { class: 'readout', 'column-gap': 1, 'flex-direction': 'row' },
        text('arrows / pgup / home', { class: 'key' }),
        text('wheel', { class: 'key' }),
        text('drag the thumb', { class: 'key' }),
        text('tab', { class: 'key' }),
        text('q', { class: 'key' }),
        readout
      )
    );
  }

  const canvas = createInlineCanvas({ height: WINDOW + 2 });
  const view = render(App, {
    backend: canvas,
    cascade: new Cascade([frameworkSheet(), sheet]),
    height: WINDOW + 2,
    width: 'auto',
  });

  const input = createInput({
    root: view.root,
    mouse: { motion: true, surface: canvas },
  });

  // `q` quits whatever is focused, which `03-focus.js` could afford to guard and
  // this cannot: nothing here reads a character, and the box has to be focused
  // from the start or the first arrow key goes to the bindings and nowhere else
  // -- a demo that does nothing on the first thing anybody tries
  input.bind((event) => {
    if (isAbort(event.key) || event.key.name === 'q') {
      event.stop();
      view.dispose();
      input.stop();
    }
  });

  ring.set(input.focus);
  // the first focusable element, which is the scroll box itself: it is focusable
  // so that a box holding nothing focusable can still be scrolled, and here it
  // is what makes the arrows work before anybody has pressed Tab
  input.focus.next();
}18:["$","section",null,{"aria-labelledby":"source","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"source","children":"Source"}],["$","figure",null,{"aria-label":"demos/element/08-scroll.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar justify-between","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"demos/element/08-scroll.js"}],["$","$L26",null,{"label":"Copy demos/element/08-scroll.js","text":"$28"}]]}],"$L29"]}]]}]
19:["$","section",null,{"aria-labelledby":"more","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"more","children":"More in the element tree"}],["$","ul",null,{"className":"mt-4 grid gap-x-6 gap-y-1.5 font-mono text-[13px] sm:grid-cols-2","children":[["$","li","01-tree",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/01-tree","children":"tree"}]}],["$","li","02-overlay",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/02-overlay","children":"overlay"}]}],["$","li","03-focus",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/03-focus","children":"focus"}]}],["$","li","04-mouse",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/04-mouse","children":"mouse"}]}],["$","li","05-drag",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/05-drag","children":"drag"}]}],["$","li","06-panes",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/06-panes","children":"panes"}]}],["$","li","07-selection",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/07-selection","children":"selection"}]}],["$","li","08-scroll",{"children":["$","span",null,{"aria-current":"page","className":"text-fg-strong","children":"scroll"}]}],["$","li","09-virtual",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/09-virtual","children":"virtual"}]}],["$","li","10-sequences",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/10-sequences","children":"sequences"}]}]]}]]}]
1a:["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/21zegx2_b0hd1.css","precedence":"next"}]
1b:["$","script","script-0",{"src":"/_next/static/chunks/166nq1_isl17h.js","async":true}]
1c:["$","$L2a",null,{"children":["$","$22",null,{"name":"Next.MetadataOutlet","children":"$@2b"}]}]
25:true
8:300
29:["$","pre",null,{"className":"overflow-x-auto px-5 pt-[18px] pb-[22px] font-mono text-code text-fg-code focus-visible:-outline-offset-2","data-copy-body":"","tabIndex":0,"children":["$","code",null,{"children":[["$","span","0",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}],["$","span","1",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A scroll box: the bar, the three ways to move it, and the culling underneath."}]],"\n"]}],["$","span","2",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","3",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/element/08-scroll.js      <- needs a terminal; arrows, wheel, drag, Tab, q"}]],"\n"]}],["$","span","4",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","5",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Ten thousand rows in a twenty-row window, which is the size at which the thing"}]],"\n"]}],["$","span","6",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * this demo is really about becomes visible: **paint culls a subtree whose extent"}]],"\n"]}],["$","span","7",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * misses its clip**, so a frame draws the twenty rows on screen rather than the ten"}]],"\n"]}],["$","span","8",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * thousand that exist. Without it the same frame is 35ms of painting and the app is"}]],"\n"]}],["$","span","9",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * a slideshow; with it the paint is three tenths of a millisecond and what is left"}]],"\n"]}],["$","span","10",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * is the layout, which is what windowing is for and is deliberately not here --"}]],"\n"]}],["$","span","11",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `09-virtual.js` is this list windowed, and the two are meant to be run one after"}]],"\n"]}],["$","span","12",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * the other. This demo shows the culling rather than measuring it: the numbers come"}]],"\n"]}],["$","span","13",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * from `node packages/sigil/scripts/benchmark-paint-cull.mjs`, which asserts the"}]],"\n"]}],["$","span","14",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * two frames are identical before it times either of them."}]],"\n"]}],["$","span","15",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","16",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Four things to try, and each one is a claim:"}]],"\n"]}],["$","span","17",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","18",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * - **The arrows, PageUp/PageDown and Home/End**, which the box claims only where"}]],"\n"]}],["$","span","19",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   the axis has somewhere to go -- so a box whose content *fits* hands the key on"}]],"\n"]}],["$","span","20",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   rather than swallowing it, which is what scroll chaining is here. A box at its"}]],"\n"]}],"$L2c","$L2d","$L2e","$L2f","$L30","$L31","$L32","$L33","$L34","$L35","$L36","$L37","$L38","$L39","$L3a","$L3b","$L3c","$L3d","$L3e","$L3f","$L40","$L41","$L42","$L43","$L44","$L45","$L46","$L47","$L48","$L49","$L4a","$L4b","$L4c","$L4d","$L4e","$L4f","$L50","$L51","$L52","$L53","$L54","$L55","$L56","$L57","$L58","$L59","$L5a","$L5b","$L5c","$L5d","$L5e","$L5f","$L60","$L61","$L62","$L63","$L64","$L65","$L66","$L67","$L68","$L69","$L6a","$L6b","$L6c","$L6d","$L6e","$L6f","$L70","$L71","$L72","$L73","$L74","$L75","$L76","$L77","$L78","$L79","$L7a","$L7b","$L7c","$L7d","$L7e","$L7f","$L80","$L81","$L82","$L83","$L84","$L85","$L86","$L87","$L88","$L89","$L8a","$L8b","$L8c","$L8d","$L8e","$L8f","$L90","$L91","$L92","$L93","$L94","$L95","$L96","$L97","$L98","$L99","$L9a","$L9b","$L9c","$L9d","$L9e","$L9f","$La0","$La1","$La2","$La3","$La4","$La5","$La6","$La7","$La8","$La9","$Laa","$Lab","$Lac","$Lad","$Lae","$Laf","$Lb0","$Lb1"]}]}]
2b:null
8:C
2c:["$","span","21",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   end still claims it: it has a range, and Home in a list already at its top is"}]],"\n"]}]
2d:["$","span","22",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   still that list's key rather than the outer pane's."}]],"\n"]}]
2e:["$","span","23",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * - **The wheel, with an acceleration curve.** A deliberate turn is three lines, the"}]],"\n"]}]
2f:["$","span","24",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   convention; a flick is up to four times that. Spin it and watch the thumb cover"}]],"\n"]}]
30:["$","span","25",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   real ground -- without the curve, crossing ten thousand rows is 3,333 notches."}]],"\n"]}]
31:["$","span","26",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * - **The thumb.** Press it and drag: the press captures the pointer, so a drag that"}]],"\n"]}]
32:["$","span","27",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   wanders off the bar, or off the canvas, still reaches the thumb and still ends."}]],"\n"]}]
33:["$","span","28",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   Click the track above or below it to page."}]],"\n"]}]
34:["$","span","29",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * - **Tab.** The rows are focusable, so Tab walks them -- and `scrollIntoView()` is"}]],"\n"]}]
35:["$","span","30",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   wired to the focus ring, so tabbing past the last visible row scrolls rather"}]],"\n"]}]
36:["$","span","31",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   than leaving the highlight somewhere you cannot see. That is the half of this"}]],"\n"]}]
37:["$","span","32",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   ticket that is about the ring knowing where the clip rect is."}]],"\n"]}]
38:["$","span","33",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
39:["$","span","34",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * The gutter is **reserved** rather than overlaid, and it is reserved whether or not"}]],"\n"]}]
3a:["$","span","35",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * anything can scroll. A terminal cell holds one character, so an overlaid scrollbar"}]],"\n"]}]
3b:["$","span","36",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * does not sit translucently over the text underneath -- it erases it, a column of"}]],"\n"]}]
3c:["$","span","37",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * last characters at a time. Reserving it always is what stops the content reflowing"}]],"\n"]}]
3d:["$","span","38",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * the moment it grows past the window, which is the only thing overlaying was ever"}]],"\n"]}]
3e:["$","span","39",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * for."}]],"\n"]}]
3f:["$","span","40",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
40:["$","span","41",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createInlineCanvas } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/canvas'"}],";"],"\n"]}]
41:["$","span","42",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { ScrollBox } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/components'"}],";"],"\n"]}]
42:["$","span","43",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { box, text } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/element'"}],";"],"\n"]}]
43:["$","span","44",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createInput, isAbort } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/input'"}],";"],"\n"]}]
44:["$","span","45",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createEffect, render } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/renderer'"}],";"],"\n"]}]
45:["$","span","46",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { State } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/signals'"}],";"],"\n"]}]
46:["$","span","47",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { Cascade, parseStylesheet } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/style'"}],";"],"\n"]}]
47:["$","span","48",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { frameworkSheet } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/theme'"}],";"],"\n"]}]
48:["$","span","49",{"children":[[],"\n"]}]
49:["$","span","50",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (!process.stdin.isTTY || !process.stdout.isTTY) {"],"\n"]}]
4a:["$","span","51",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'This demo reads keys and the mouse, so it needs a terminal.'"}],");"],"\n"]}]
4b:["$","span","52",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Run it without a pipe: node demos/element/08-scroll.js'"}],");"],"\n"]}]
4c:["$","span","53",{"children":[["}"],"\n"]}]
4d:["$","span","54",{"children":[[],"\n"]}]
4e:["$","span","55",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (process.stdin.isTTY && process.stdout.isTTY) {"],"\n"]}]
4f:["$","span","56",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Ten thousand, which is the number the ticket's benchmark is written for. */"}]],"\n"]}]
50:["$","span","57",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ROWS = ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"10_000"}],";"],"\n"]}]
51:["$","span","58",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** How tall the window is, border included. */"}]],"\n"]}]
52:["$","span","59",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," WINDOW = ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"20"}],";"],"\n"]}]
53:["$","span","60",{"children":[[],"\n"]}]
54:["$","span","61",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," sheet = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"parseStylesheet"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]],"\n"]}]
55:["$","span","62",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .app { flex-direction: column }"}]],"\n"]}]
56:["$","span","63",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .log { border: round; border-color: gray; height: "}],"$${","WINDOW","}",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":" }"}]],"\n"]}]
57:["$","span","64",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .row { height: 1; padding-left: 1 }"}]],"\n"]}]
58:["$","span","65",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .row:focus { background-color: blue; color: white }"}]],"\n"]}]
59:["$","span","66",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .row:hover { color: cyan }"}]],"\n"]}]
5a:["$","span","67",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .odd { color: gray }"}]],"\n"]}]
5b:["$","span","68",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .readout { color: gray; margin-top: 1 }"}]],"\n"]}]
5c:["$","span","69",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .key { color: yellow }"}]],"\n"]}]
5d:["$","span","70",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  `"}],");"],"\n"]}]
5e:["$","span","71",{"children":[[],"\n"]}]
5f:["$","span","72",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}]
60:["$","span","73",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * The focus ring, once there is one."}]],"\n"]}]
61:["$","span","74",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   *"}]],"\n"]}]
62:["$","span","75",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * A signal rather than a reference because of an ordering nobody can escape:"}]],"\n"]}]
63:["$","span","76",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * `createInput()` needs the root element, which `render()` produces, so the"}]],"\n"]}]
64:["$","span","77",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * ring does not exist while the component that reads it is being built. An"}]],"\n"]}]
65:["$","span","78",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * effect that reads a signal holding the ring tracks both -- the box and the"}]],"\n"]}]
66:["$","span","79",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * focus inside it -- and starts answering the moment it is filled in."}]],"\n"]}]
67:["$","span","80",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   */"}]],"\n"]}]
68:["$","span","81",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ring = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-keyword)"},"children":"undefined"}],");"],"\n"]}]
69:["$","span","82",{"children":[[],"\n"]}]
6a:["$","span","83",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," rows = [];"],"\n"]}]
6b:["$","span","84",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"let"}]," i = ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],"; i < ROWS; i++) {"],"\n"]}]
6c:["$","span","85",{"children":[["    rows.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"push"}],"("],"\n"]}]
6d:["$","span","86",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"String"}],"(i).",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"padStart"}],"(",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"5"}],", ",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"' '"}],")","}",["$","span","14",{"style":{"color":"var(--color-syn-string)"},"children":"  event "}],"$${","i","}",["$","span","18",{"style":{"color":"var(--color-syn-string)"},"children":" arrived on the queue`"}],", {"],"\n"]}]
6e:["$","span","87",{"children":[["        class: i % ",["$","span","1",{"style":{"color":"var(--color-syn-number)"},"children":"2"}]," === ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"0"}]," ? ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'row'"}]," : ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'row odd'"}],","],"\n"]}]
6f:["$","span","88",{"children":[["        focusable: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],","],"\n"]}]
70:["$","span","89",{"children":[["        id: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"`row-"}],"$${","i","}",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],","],"\n"]}]
71:["$","span","90",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'white-space'"}],": ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'nowrap'"}],","],"\n"]}]
72:["$","span","91",{"children":[["      })"],"\n"]}]
73:["$","span","92",{"children":[["    );"],"\n"]}]
74:["$","span","93",{"children":[["  }"],"\n"]}]
75:["$","span","94",{"children":[[],"\n"]}]
76:["$","span","95",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"App"}],"() {"],"\n"]}]
77:["$","span","96",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," log = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"ScrollBox"}],"({"],"\n"]}]
78:["$","span","97",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"children"}],": () => ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"({ ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'flex-direction'"}],": ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'column'"}]," }, ...rows),"],"\n"]}]
79:["$","span","98",{"children":[["      props: { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'log'"}]," },"],"\n"]}]
7a:["$","span","99",{"children":[["    });"],"\n"]}]
7b:["$","span","100",{"children":[[],"\n"]}]
7c:["$","span","101",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," readout = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],");"],"\n"]}]
7d:["$","span","102",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => {"],"\n"]}]
7e:["$","span","103",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," at = ring.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()?.current.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"();"],"\n"]}]
7f:["$","span","104",{"children":[["      readout.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"("],"\n"]}]
80:["$","span","105",{"children":[["        at === ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"undefined"}]," ? ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'nothing focused'"}]," : ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`focus: "}],"$${","at.id ?? ",["$","span","8",{"style":{"color":"var(--color-syn-string)"},"children":"'the scroll box itself'"}],"}",["$","span","10",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]],"\n"]}]
81:["$","span","106",{"children":[["      );"],"\n"]}]
82:["$","span","107",{"children":[["    });"],"\n"]}]
83:["$","span","108",{"children":[[],"\n"]}]
84:["$","span","109",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"("],"\n"]}]
85:["$","span","110",{"children":[["      { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'app'"}]," },"],"\n"]}]
86:["$","span","111",{"children":[["      log,"],"\n"]}]
87:["$","span","112",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"("],"\n"]}]
88:["$","span","113",{"children":[["        { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'readout'"}],", ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'column-gap'"}],": ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],", ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'flex-direction'"}],": ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'row'"}]," },"],"\n"]}]
89:["$","span","114",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'arrows / pgup / home'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'key'"}]," }),"],"\n"]}]
8a:["$","span","115",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'wheel'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'key'"}]," }),"],"\n"]}]
8b:["$","span","116",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'drag the thumb'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'key'"}]," }),"],"\n"]}]
8c:["$","span","117",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'tab'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'key'"}]," }),"],"\n"]}]
8d:["$","span","118",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'q'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'key'"}]," }),"],"\n"]}]
8e:["$","span","119",{"children":[["        readout"],"\n"]}]
8f:["$","span","120",{"children":[["      )"],"\n"]}]
90:["$","span","121",{"children":[["    );"],"\n"]}]
91:["$","span","122",{"children":[["  }"],"\n"]}]
92:["$","span","123",{"children":[[],"\n"]}]
93:["$","span","124",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," canvas = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createInlineCanvas"}],"({ height: WINDOW + ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"2"}]," });"],"\n"]}]
94:["$","span","125",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," view = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"render"}],"(App, {"],"\n"]}]
95:["$","span","126",{"children":[["    backend: canvas,"],"\n"]}]
96:["$","span","127",{"children":[["    cascade: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"Cascade"}],"([",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"frameworkSheet"}],"(), sheet]),"],"\n"]}]
97:["$","span","128",{"children":[["    height: WINDOW + ",["$","span","1",{"style":{"color":"var(--color-syn-number)"},"children":"2"}],","],"\n"]}]
98:["$","span","129",{"children":[["    width: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'auto'"}],","],"\n"]}]
99:["$","span","130",{"children":[["  });"],"\n"]}]
9a:["$","span","131",{"children":[[],"\n"]}]
9b:["$","span","132",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," input = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createInput"}],"({"],"\n"]}]
9c:["$","span","133",{"children":[["    root: view.root,"],"\n"]}]
9d:["$","span","134",{"children":[["    mouse: { motion: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],", surface: canvas },"],"\n"]}]
9e:["$","span","135",{"children":[["  });"],"\n"]}]
9f:["$","span","136",{"children":[[],"\n"]}]
a0:["$","span","137",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// `q` quits whatever is focused, which `03-focus.js` could afford to guard and"}]],"\n"]}]
a1:["$","span","138",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// this cannot: nothing here reads a character, and the box has to be focused"}]],"\n"]}]
a2:["$","span","139",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// from the start or the first arrow key goes to the bindings and nowhere else"}]],"\n"]}]
a3:["$","span","140",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// -- a demo that does nothing on the first thing anybody tries"}]],"\n"]}]
a4:["$","span","141",{"children":[["  input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"bind"}],"((event) => {"],"\n"]}]
a5:["$","span","142",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"isAbort"}],"(event.key) || event.key.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'q'"}],") {"],"\n"]}]
a6:["$","span","143",{"children":[["      event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
a7:["$","span","144",{"children":[["      view.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"dispose"}],"();"],"\n"]}]
a8:["$","span","145",{"children":[["      input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
a9:["$","span","146",{"children":[["    }"],"\n"]}]
aa:["$","span","147",{"children":[["  });"],"\n"]}]
ab:["$","span","148",{"children":[[],"\n"]}]
ac:["$","span","149",{"children":[["  ring.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(input.focus);"],"\n"]}]
ad:["$","span","150",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the first focusable element, which is the scroll box itself: it is focusable"}]],"\n"]}]
ae:["$","span","151",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// so that a box holding nothing focusable can still be scrolled, and here it"}]],"\n"]}]
af:["$","span","152",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// is what makes the arrows work before anybody has pressed Tab"}]],"\n"]}]
b0:["$","span","153",{"children":[["  input.focus.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"next"}],"();"],"\n"]}]
b1:["$","span","154",{"children":[["}"],null]}]
c:"$undefined"
a:"$undefined"
6:"$undefined"
24:"$undefined"
1d:"$undefined"

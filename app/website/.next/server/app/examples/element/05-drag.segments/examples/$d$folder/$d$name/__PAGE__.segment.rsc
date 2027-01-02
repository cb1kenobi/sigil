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
d:[["children",{"s":"__PAGE__","h":160,"d":{"r":["$","$2","c",{"children":[["$","div",null,{"className":"flex flex-1 flex-col","children":[["$","div",null,{"className":"relative overflow-hidden border-b border-line ","children":[["$","$L10",null,{"variant":"sweep"}],["$","div",null,{"className":"layout-page relative flex flex-col gap-4 pt-9 pb-10 sm:pt-12 sm:pb-12","children":[["$","nav",null,{"aria-label":"Breadcrumb","children":["$","ol",null,{"className":"flex flex-wrap items-center gap-x-1.5 font-mono text-[13px] text-fg-body","children":[["$","li","Examples",{"className":"flex items-center gap-x-1.5","children":[null,["$","$L11",null,{"href":"/examples","className":"hover:text-brand","children":"Examples"}]]}],["$","li","The element tree",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","$L11",null,{"href":"/examples#demos-element","className":"hover:text-brand","children":"The element tree"}]]}],["$","li","drag",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","span",null,{"aria-current":"page","children":"drag"}]]}]]}]}],[["$","h1",null,{"className":"font-mono text-[30px] leading-[1.1] font-bold tracking-[-0.02em] break-words text-fg-strong sm:text-[44px]","children":"drag"}],["$","p",null,{"className":"lede-docs max-w-[40em]","children":[["$","$2","0",{"children":"A drag, which is the case the capture was written for."}]]}],["$","p",null,{"className":"flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-fg-body","children":[["$","code",null,{"className":"font-mono","children":"demos/element/05-drag.js"}],["$","a",null,{"className":"text-link hover:text-brand","href":"https://github.com/ttylabs/sigil/blob/main/demos/element/05-drag.js","rel":"noreferrer","target":"_blank","children":"Source on GitHub"}]]}]]]}]]}],["$","div",null,{"className":"layout-page pb-24","children":["$","div",null,{"className":"max-w-[820px]","children":[["$","section",null,{"aria-labelledby":"what","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"what","children":"What it shows"}],["$","div",null,{"className":"mt-4","children":["$","div",null,{"className":"prose-sigil min-w-0 max-w-[44rem]","children":[["$","p","p-0",{"children":[["$","code","code-0",{"children":"04-mouse.js"}]," shows hover, a click and the wheel. This shows the one rule that\nis invisible until you drag past the edge of the region: ",["$","strong","strong-0",{"children":"a press captures the\npointer."}]]}],"\n",["$","p","p-1",{"children":["A report arriving outside the canvas's rect is dropped, because a click on the\nlog above the region is not the app's. On its own that strands every component\nthat tracks a press -- the release lands outside, is dropped, and a slider being\ndragged waits for a ",["$","code","code-0",{"children":"mouseup"}]," that never comes, so the thumb sticks to the\npointer forever. So while a button is held, the motion and the release go to\nwhatever the press landed on, wherever the pointer has got to. That is the web's\nimplicit capture, and it is the difference between a draggable slider and a\ndecorative one."]}],"\n",["$","p","p-2",{"children":["Which is why ",["$","code","code-0",{"children":"event.x"}]," can be ",["$","strong","strong-0",{"children":"outside"}]," the canvas here, exactly as ",["$","code","code-1",{"children":"clientX"}],"\nis during a drag on a web page. Drag the thumb off the left or right edge and\nwatch the readout: the numbers keep coming, the slider clamps itself, and the\nrelease still ends the drag."]}],"\n",["$","p","p-3",{"children":["There is deliberately no ",["$","code","code-0",{"children":"drag"}]," event. Press, move and release are three events\na component already gets, and what a drag ","$L12"," -- a threshold, an axis lock,\na grabbed handle -- differs per component. What that comes to in practice is the\nfifteen lines under ","$L13"," below."]}],"\n","$L14","\n","$L15"]}]}]]}],"$L16","$L17","$L18","$L19"]}]}]]}],["$L1a","$L1b"],"$L1c"]}],"p":"$@1d","v":null,"s":"$8"}}]]
b:[["children",{"s":{"n":"name","t":"d","k":"05-drag","s":[]},"h":131168,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@c","v":"$7","s":"$8"},"c":"$Qd"}]]
9:[["children",{"s":{"n":"folder","t":"d","k":"element","s":[]},"h":393312,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@a","v":"$7","s":"$8"},"c":"$Qb"}]]
1:[["children",{"s":"examples","h":262208,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@6","v":"$7","s":"$8"},"c":"$Q9"}]]
0:{"t":{"t":{"s":"","h":262160,"c":"$Q1"},"h":{"r":["$","$2","h",{"children":[null,["$","$L1f",null,{"children":[["$","meta","0",{"charSet":"utf-8"}],["$","meta","1",{"name":"viewport","content":"width=device-width, initial-scale=1"}],["$","meta","2",{"name":"theme-color","content":"#0d0915"}]]}],["$","$L21",null,{"children":[["$","div",null,{"hidden":true,"children":["$","$22",null,{"name":"Next.Metadata","children":[["$","title","0",{"children":"drag · The element tree · sigil"}],["$","meta","1",{"name":"description","content":"A drag, which is the case the capture was written for."}],["$","meta","2",{"name":"application-name","content":"sigil"}],["$","link","3",{"rel":"manifest","href":"/manifest.webmanifest"}],["$","link","4",{"rel":"canonical","href":"https://sigil.ttylabs.dev/examples/element/05-drag"}],["$","meta","5",{"property":"og:title","content":"drag · The element tree · sigil"}],["$","meta","6",{"property":"og:description","content":"A drag, which is the case the capture was written for."}],["$","meta","7",{"property":"og:url","content":"https://sigil.ttylabs.dev/examples/element/05-drag"}],["$","meta","8",{"property":"og:site_name","content":"sigil"}],["$","meta","9",{"property":"og:locale","content":"en_US"}],["$","meta","10",{"property":"og:image","content":"https://sigil.ttylabs.dev/examples/element/05-drag/opengraph-image?31478c84f20f030b"}],["$","meta","11",{"property":"og:image:type","content":"image/png"}],["$","meta","12",{"property":"og:image:width","content":"1200"}],["$","meta","13",{"property":"og:image:height","content":"630"}],["$","meta","14",{"property":"og:image:alt","content":"A sigil demo"}],["$","meta","15",{"property":"og:type","content":"website"}],["$","meta","16",{"name":"twitter:card","content":"summary_large_image"}],["$","meta","17",{"name":"twitter:title","content":"drag · The element tree · sigil"}],["$","meta","18",{"name":"twitter:description","content":"A drag, which is the case the capture was written for."}],["$","meta","19",{"name":"twitter:image","content":"https://sigil.ttylabs.dev/examples/element/05-drag/opengraph-image?31478c84f20f030b"}],["$","meta","20",{"name":"twitter:image:alt","content":"A sigil demo"}],["$","meta","21",{"name":"twitter:image:type","content":"image/png"}],["$","meta","22",{"name":"twitter:image:width","content":"1200"}],["$","meta","23",{"name":"twitter:image:height","content":"630"}],["$","link","24",{"rel":"icon","href":"/favicon.ico?favicon.3s0lmfzjpnuz8.ico","sizes":"48x48","type":"image/x-icon"}],["$","link","25",{"rel":"icon","href":"/icon.svg?icon.043tsn8hmhm1z.svg","sizes":"any","type":"image/svg+xml"}],["$","link","26",{"rel":"apple-touch-icon","href":"/apple-icon.png?apple-icon.1o1i67hvsz906.png","sizes":"180x180","type":"image/png"}],["$","$L23","27",{}]]}]}],null]}],["$","meta",null,{"name":"next-size-adjust","content":""}]]}],"p":"$@24","v":null,"s":"$8"}},"u":"$@25","b":"upoWMmG-Z4YikkNjvXUfe"}
26:I[32959,["$e","$f"],"CopyButton"]
27:I[35970,["$e","$f"],"RecordingPlayer"]
2a:I[48291,["$3"],"OutletBoundary"]
:HL["/_next/static/chunks/21zegx2_b0hd1.css","style"]
12:["$","em","em-0",{"children":"means"}]
13:["$","code","code-1",{"children":"track.onMouse"}]
14:["$","p","p-4",{"children":["Those fifteen lines are what ",["$","code","code-0",{"children":"Slider"}]," (",["$","code","code-1",{"children":"demos/components/62-slider.js"}],") is built\non, and an app wanting a slider should use that. This one stays drawn by hand on\npurpose: its subject is the capture, and the element would hide the very lines\nthat show what a component does with it."]}]
15:["$","p","p-5",{"children":["The other thing worth watching is the two counters. A press and a release on the\nsame box is a ",["$","code","code-0",{"children":"click"}],"; a drag that wandered off and released out there is a\n",["$","code","code-1",{"children":"mouseup"}]," with no click after it, because a click is the nearest box containing\nboth ends and there is nothing out there to have anything in common with."]}]
16:["$","section",null,{"aria-labelledby":"run","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"run","children":"Run it"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"The demos import the built package, so build once from a clone of the repository."}],["$","figure",null,{"aria-label":"How to run demos/element/05-drag.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L26",null,{"label":"Copy the commands","text":"pnpm build\nnode demos/element/05-drag.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"pnpm build"]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/element/05-drag.js"]}]]}]]}],[["$","p",null,{"className":"mt-5 text-[15px] leading-[1.6] text-fg-body","children":"The header of the file lists these as well:"}],["$","figure",null,{"aria-label":"More ways to run demos/element/05-drag.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L26",null,{"label":"Copy the commands","text":"node demos/element/05-drag.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/element/05-drag.js",["$","span","2",{"className":"text-dim","children":"      <- needs a terminal; drag the slider, q"}]]}]]}]]}]]]]}]
17:["$","section",null,{"aria-labelledby":"output","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"output","children":"In a terminal"}],[[["$","p",null,{"className":"mt-3 mb-4 text-[15px] leading-[1.6] text-fg-body","children":"This one needs a terminal: it reads keys or the mouse. The recording is the real demo, driven by a script and played back; the screens in it are the ones it drew."}],["$","$L27",null,{"columns":80,"label":"A recording of demos/element/05-drag.js","poster":7.65,"rows":14,"src":"/demo-sessions/element/05-drag.cast"}],["$","p",null,{"className":"mt-6 text-[15px] leading-[1.6] text-fg-body","children":"Without a terminal it says so and stops:"}]],["$","figure",null,{"aria-label":"What node demos/element/05-drag.js printed","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L26",null,{"label":"Copy the commands","text":"node demos/element/05-drag.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],["$","span","1",{"className":"text-dim","children":"node demos/element/05-drag.js"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":["This demo reads the mouse, so it needs a terminal on both sides."]}],["$","div","2",{"className":"min-h-[1lh] whitespace-pre ","children":["Run it without a pipe: node demos/element/05-drag.js"]}]]}]]}]]]}]
28:T2028,/**
 * A drag, which is the case the capture was written for.
 *
 *   node demos/element/05-drag.js      <- needs a terminal; drag the slider, q
 *
 * `04-mouse.js` shows hover, a click and the wheel. This shows the one rule that
 * is invisible until you drag past the edge of the region: **a press captures the
 * pointer.**
 *
 * A report arriving outside the canvas's rect is dropped, because a click on the
 * log above the region is not the app's. On its own that strands every component
 * that tracks a press -- the release lands outside, is dropped, and a slider being
 * dragged waits for a `mouseup` that never comes, so the thumb sticks to the
 * pointer forever. So while a button is held, the motion and the release go to
 * whatever the press landed on, wherever the pointer has got to. That is the web's
 * implicit capture, and it is the difference between a draggable slider and a
 * decorative one.
 *
 * Which is why `event.x` can be **outside** the canvas here, exactly as `clientX`
 * is during a drag on a web page. Drag the thumb off the left or right edge and
 * watch the readout: the numbers keep coming, the slider clamps itself, and the
 * release still ends the drag.
 *
 * There is deliberately no `drag` event. Press, move and release are three events
 * a component already gets, and what a drag *means* -- a threshold, an axis lock,
 * a grabbed handle -- differs per component. What that comes to in practice is the
 * fifteen lines under `track.onMouse` below.
 *
 * Those fifteen lines are what `Slider` (`demos/components/62-slider.js`) is built
 * on, and an app wanting a slider should use that. This one stays drawn by hand on
 * purpose: its subject is the capture, and the element would hide the very lines
 * that show what a component does with it.
 *
 * The other thing worth watching is the two counters. A press and a release on the
 * same box is a `click`; a drag that wandered off and released out there is a
 * `mouseup` with no click after it, because a click is the nearest box containing
 * both ends and there is nothing out there to have anything in common with.
 */
import { box, text } from '@ttylabs/sigil/element';
import { createInput, isAbort } from '@ttylabs/sigil/input';
import { createEffect, render } from '@ttylabs/sigil/renderer';
import { State } from '@ttylabs/sigil/signals';
import { Cascade, parseStylesheet } from '@ttylabs/sigil/style';

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.log('This demo reads the mouse, so it needs a terminal on both sides.');
  console.log('Run it without a pipe: node demos/element/05-drag.js');
}

if (process.stdin.isTTY && process.stdout.isTTY) {
  /**
   * How many cells the track is, which is also its resolution.
   *
   * The three widths in the sheet below add up to **exactly** the app's content
   * box -- 44 wide, less a cell of border and a cell of padding on each side, is
   * 40, and `9 + 26 + 5` is 40. That is not tidiness: `flex-shrink` defaults to 1,
   * so an over-constrained row is squeezed rather than overflowing, and what it
   * squeezes moves when the *content* moves. The first version asked for 45 in 40,
   * and since a `nowrap` track cannot shrink below its own width the other two
   * absorbed all five columns -- so the value's minimum growing by one at `100%`,
   * where it had been three characters and became four, took a column out of the
   * label and shifted the whole bar one cell left at exactly 100% and nowhere else.
   */
  const TRACK = 26;

  const sheet = parseStylesheet(`
    .app { flex-direction: column; width: 44; border: round; border-color: gray; padding: 1 }
    .slider { height: 1 }
    .label { color: gray; width: 9 }
    .track { color: cyan; white-space: nowrap; width: ${TRACK} }
    /* five rather than four, so the widest value it ever holds still has a column
       of slack: a right-aligned number whose box is exactly its own width is one
       layout rounding away from moving what is beside it */
    /* the track is what you press, so it is what says so when the pointer is over
       it -- one rule, and the hit test is what makes it true */
    .slider:hover .track { color: magenta }
    .value { color: gray; width: 5; text-align: right }
    .readout { color: gray; margin-top: 1 }
    .outside { color: yellow }
    .hint { color: gray }
  `);

  const value = new State(0.38);
  /** Whether a drag is live, which is what the readout is really about. */
  const dragging = new State(false);
  /** The raw report position, which during a capture may be off the canvas. */
  const at = new State('');
  const clicks = new State(0);
  const drags = new State(0);

  const App = () => {
    const bar = text('', { class: 'track' });
    createEffect(() => {
      const filled = Math.round(value.get() * TRACK);
      bar.setText('█'.repeat(filled) + '░'.repeat(TRACK - filled));
    });

    const percent = text('', { class: 'value' });
    createEffect(() => percent.setText(`${Math.round(value.get() * 100)}%`));

    const slider = box({ class: 'slider' }, text('volume', { class: 'label' }), bar, percent);

    // a component reads a drag out of the three events it already gets. The press
    // is what captures, so every move after it arrives here whatever the pointer
    // is over -- including nothing at all
    bar.onMouse = (event) => {
      const track = bar.box;
      if (!track) {
        return;
      }

      if (event.kind === 'mousedown') {
        dragging.set(true);
      }
      if (event.kind === 'mouseup') {
        if (dragging.get()) {
          drags.set(drags.get() + 1);
        }
        dragging.set(false);
      }
      if (event.kind === 'click') {
        clicks.set(clicks.get() + 1);
        return;
      }

      if (event.kind === 'mousedown' || (event.kind === 'mousemove' && dragging.get())) {
        // `bar.box` is where this element was drawn, which is the guarantee the
        // whole hit test rests on -- so the fraction is the pointer's offset into
        // it. Clamped here rather than by the router, because a captured report
        // really is outside and pretending otherwise would be the lie that
        // dropping it avoids
        const offset = event.x - track.x;
        const span = Math.max(1, track.width - 1);
        value.set(Math.min(1, Math.max(0, offset / span)));
      }

      // the slider owns the press, so nothing above it gets to act on the drag
      event.stop();
    };

    const line = text('', { class: 'readout' });
    createEffect(() =>
      line.setText(dragging.get() ? `dragging  ${at.get()}` : `idle  ${at.get()}`)
    );

    const escaped = text('', { class: 'outside' });
    const tally = text('', { class: 'hint' });
    createEffect(() => tally.setText(`${clicks.get()} clicks, ${drags.get()} drags finished`));

    return box(
      { class: 'app' },
      slider,
      line,
      escaped,
      tally,
      text('press the bar and drag past the edge; q quits', { class: 'hint' })
    );
  };

  const view = render(App, { cascade: new Cascade([sheet]), height: 9, width: 44 });

  const input = createInput({
    mouse: { motion: true, surface: view.backend },
    root: view.root,
  });

  // after the tree, so this sees what the slider did not stop -- and it is the only
  // thing that can see a report which landed on no element at all
  input.onMouse((event) => {
    const off =
      event.x < 0 || event.y < 0 || event.x >= view.backend.width || event.y >= view.backend.height;
    at.set(`${event.kind} (${event.x}, ${event.y})${off ? '  <- off the canvas' : ''}`);
  });

  const quit = () => {
    input.stop();
    view.dispose();
    console.log(`  volume ended at ${Math.round(value.get() * 100)}%`);
    console.log(
      `  ${clicks.get()} clicks and ${drags.get()} drags, and every drag was told it ended`
    );
    // stdin was resumed to read keys, and a paused handle is not the same as one
    // let go of. `unref()` rather than `process.exit()`, which would truncate the
    // lines above on their way to a pipe
    process.stdin.unref();
  };

  input.bind((event) => {
    if (isAbort(event.key) || event.key.name === 'q') {
      event.stop();
      quit();
    }
  });
}18:["$","section",null,{"aria-labelledby":"source","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"source","children":"Source"}],["$","figure",null,{"aria-label":"demos/element/05-drag.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar justify-between","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"demos/element/05-drag.js"}],["$","$L26",null,{"label":"Copy demos/element/05-drag.js","text":"$28"}]]}],"$L29"]}]]}]
19:["$","section",null,{"aria-labelledby":"more","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"more","children":"More in the element tree"}],["$","ul",null,{"className":"mt-4 grid gap-x-6 gap-y-1.5 font-mono text-[13px] sm:grid-cols-2","children":[["$","li","01-tree",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/01-tree","children":"tree"}]}],["$","li","02-overlay",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/02-overlay","children":"overlay"}]}],["$","li","03-focus",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/03-focus","children":"focus"}]}],["$","li","04-mouse",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/04-mouse","children":"mouse"}]}],["$","li","05-drag",{"children":["$","span",null,{"aria-current":"page","className":"text-fg-strong","children":"drag"}]}],["$","li","06-panes",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/06-panes","children":"panes"}]}],["$","li","07-selection",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/07-selection","children":"selection"}]}],["$","li","08-scroll",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/08-scroll","children":"scroll"}]}],["$","li","09-virtual",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/09-virtual","children":"virtual"}]}],["$","li","10-sequences",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/10-sequences","children":"sequences"}]}]]}]]}]
1a:["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/21zegx2_b0hd1.css","precedence":"next"}]
1b:["$","script","script-0",{"src":"/_next/static/chunks/166nq1_isl17h.js","async":true}]
1c:["$","$L2a",null,{"children":["$","$22",null,{"name":"Next.MetadataOutlet","children":"$@2b"}]}]
25:true
8:300
29:["$","pre",null,{"className":"overflow-x-auto px-5 pt-[18px] pb-[22px] font-mono text-code text-fg-code focus-visible:-outline-offset-2","data-copy-body":"","tabIndex":0,"children":["$","code",null,{"children":[["$","span","0",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}],["$","span","1",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A drag, which is the case the capture was written for."}]],"\n"]}],["$","span","2",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","3",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/element/05-drag.js      <- needs a terminal; drag the slider, q"}]],"\n"]}],["$","span","4",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","5",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `04-mouse.js` shows hover, a click and the wheel. This shows the one rule that"}]],"\n"]}],["$","span","6",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * is invisible until you drag past the edge of the region: **a press captures the"}]],"\n"]}],["$","span","7",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * pointer.**"}]],"\n"]}],["$","span","8",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","9",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A report arriving outside the canvas's rect is dropped, because a click on the"}]],"\n"]}],["$","span","10",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * log above the region is not the app's. On its own that strands every component"}]],"\n"]}],["$","span","11",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * that tracks a press -- the release lands outside, is dropped, and a slider being"}]],"\n"]}],["$","span","12",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * dragged waits for a `mouseup` that never comes, so the thumb sticks to the"}]],"\n"]}],["$","span","13",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * pointer forever. So while a button is held, the motion and the release go to"}]],"\n"]}],["$","span","14",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * whatever the press landed on, wherever the pointer has got to. That is the web's"}]],"\n"]}],["$","span","15",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * implicit capture, and it is the difference between a draggable slider and a"}]],"\n"]}],["$","span","16",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * decorative one."}]],"\n"]}],["$","span","17",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","18",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Which is why `event.x` can be **outside** the canvas here, exactly as `clientX`"}]],"\n"]}],["$","span","19",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * is during a drag on a web page. Drag the thumb off the left or right edge and"}]],"\n"]}],["$","span","20",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * watch the readout: the numbers keep coming, the slider clamps itself, and the"}]],"\n"]}],["$","span","21",{"children":[["$L2c"],"\n"]}],"$L2d","$L2e","$L2f","$L30","$L31","$L32","$L33","$L34","$L35","$L36","$L37","$L38","$L39","$L3a","$L3b","$L3c","$L3d","$L3e","$L3f","$L40","$L41","$L42","$L43","$L44","$L45","$L46","$L47","$L48","$L49","$L4a","$L4b","$L4c","$L4d","$L4e","$L4f","$L50","$L51","$L52","$L53","$L54","$L55","$L56","$L57","$L58","$L59","$L5a","$L5b","$L5c","$L5d","$L5e","$L5f","$L60","$L61","$L62","$L63","$L64","$L65","$L66","$L67","$L68","$L69","$L6a","$L6b","$L6c","$L6d","$L6e","$L6f","$L70","$L71","$L72","$L73","$L74","$L75","$L76","$L77","$L78","$L79","$L7a","$L7b","$L7c","$L7d","$L7e","$L7f","$L80","$L81","$L82","$L83","$L84","$L85","$L86","$L87","$L88","$L89","$L8a","$L8b","$L8c","$L8d","$L8e","$L8f","$L90","$L91","$L92","$L93","$L94","$L95","$L96","$L97","$L98","$L99","$L9a","$L9b","$L9c","$L9d","$L9e","$L9f","$La0","$La1","$La2","$La3","$La4","$La5","$La6","$La7","$La8","$La9","$Laa","$Lab","$Lac","$Lad","$Lae","$Laf","$Lb0","$Lb1","$Lb2","$Lb3","$Lb4","$Lb5","$Lb6","$Lb7","$Lb8","$Lb9","$Lba","$Lbb","$Lbc","$Lbd","$Lbe","$Lbf","$Lc0","$Lc1","$Lc2","$Lc3","$Lc4","$Lc5","$Lc6","$Lc7","$Lc8","$Lc9","$Lca","$Lcb","$Lcc","$Lcd","$Lce","$Lcf","$Ld0","$Ld1","$Ld2","$Ld3","$Ld4","$Ld5","$Ld6","$Ld7","$Ld8"]}]}]
2b:null
8:C
2c:["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * release still ends the drag."}]
2d:["$","span","22",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
2e:["$","span","23",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * There is deliberately no `drag` event. Press, move and release are three events"}]],"\n"]}]
2f:["$","span","24",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * a component already gets, and what a drag *means* -- a threshold, an axis lock,"}]],"\n"]}]
30:["$","span","25",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * a grabbed handle -- differs per component. What that comes to in practice is the"}]],"\n"]}]
31:["$","span","26",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * fifteen lines under `track.onMouse` below."}]],"\n"]}]
32:["$","span","27",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
33:["$","span","28",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Those fifteen lines are what `Slider` (`demos/components/62-slider.js`) is built"}]],"\n"]}]
34:["$","span","29",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * on, and an app wanting a slider should use that. This one stays drawn by hand on"}]],"\n"]}]
35:["$","span","30",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * purpose: its subject is the capture, and the element would hide the very lines"}]],"\n"]}]
36:["$","span","31",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * that show what a component does with it."}]],"\n"]}]
37:["$","span","32",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
38:["$","span","33",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * The other thing worth watching is the two counters. A press and a release on the"}]],"\n"]}]
39:["$","span","34",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * same box is a `click`; a drag that wandered off and released out there is a"}]],"\n"]}]
3a:["$","span","35",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `mouseup` with no click after it, because a click is the nearest box containing"}]],"\n"]}]
3b:["$","span","36",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * both ends and there is nothing out there to have anything in common with."}]],"\n"]}]
3c:["$","span","37",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
3d:["$","span","38",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { box, text } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/element'"}],";"],"\n"]}]
3e:["$","span","39",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createInput, isAbort } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/input'"}],";"],"\n"]}]
3f:["$","span","40",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createEffect, render } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/renderer'"}],";"],"\n"]}]
40:["$","span","41",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { State } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/signals'"}],";"],"\n"]}]
41:["$","span","42",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { Cascade, parseStylesheet } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/style'"}],";"],"\n"]}]
42:["$","span","43",{"children":[[],"\n"]}]
43:["$","span","44",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (!process.stdin.isTTY || !process.stdout.isTTY) {"],"\n"]}]
44:["$","span","45",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'This demo reads the mouse, so it needs a terminal on both sides.'"}],");"],"\n"]}]
45:["$","span","46",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Run it without a pipe: node demos/element/05-drag.js'"}],");"],"\n"]}]
46:["$","span","47",{"children":[["}"],"\n"]}]
47:["$","span","48",{"children":[[],"\n"]}]
48:["$","span","49",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (process.stdin.isTTY && process.stdout.isTTY) {"],"\n"]}]
49:["$","span","50",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}]
4a:["$","span","51",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * How many cells the track is, which is also its resolution."}]],"\n"]}]
4b:["$","span","52",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   *"}]],"\n"]}]
4c:["$","span","53",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * The three widths in the sheet below add up to **exactly** the app's content"}]],"\n"]}]
4d:["$","span","54",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * box -- 44 wide, less a cell of border and a cell of padding on each side, is"}]],"\n"]}]
4e:["$","span","55",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * 40, and `9 + 26 + 5` is 40. That is not tidiness: `flex-shrink` defaults to 1,"}]],"\n"]}]
4f:["$","span","56",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * so an over-constrained row is squeezed rather than overflowing, and what it"}]],"\n"]}]
50:["$","span","57",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * squeezes moves when the *content* moves. The first version asked for 45 in 40,"}]],"\n"]}]
51:["$","span","58",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * and since a `nowrap` track cannot shrink below its own width the other two"}]],"\n"]}]
52:["$","span","59",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * absorbed all five columns -- so the value's minimum growing by one at `100%`,"}]],"\n"]}]
53:["$","span","60",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * where it had been three characters and became four, took a column out of the"}]],"\n"]}]
54:["$","span","61",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   * label and shifted the whole bar one cell left at exactly 100% and nowhere else."}]],"\n"]}]
55:["$","span","62",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"   */"}]],"\n"]}]
56:["$","span","63",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," TRACK = ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"26"}],";"],"\n"]}]
57:["$","span","64",{"children":[[],"\n"]}]
58:["$","span","65",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," sheet = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"parseStylesheet"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]],"\n"]}]
59:["$","span","66",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .app { flex-direction: column; width: 44; border: round; border-color: gray; padding: 1 }"}]],"\n"]}]
5a:["$","span","67",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .slider { height: 1 }"}]],"\n"]}]
5b:["$","span","68",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .label { color: gray; width: 9 }"}]],"\n"]}]
5c:["$","span","69",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .track { color: cyan; white-space: nowrap; width: "}],"$${","TRACK","}",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":" }"}]],"\n"]}]
5d:["$","span","70",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    /* five rather than four, so the widest value it ever holds still has a column"}]],"\n"]}]
5e:["$","span","71",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"       of slack: a right-aligned number whose box is exactly its own width is one"}]],"\n"]}]
5f:["$","span","72",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"       layout rounding away from moving what is beside it */"}]],"\n"]}]
60:["$","span","73",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    /* the track is what you press, so it is what says so when the pointer is over"}]],"\n"]}]
61:["$","span","74",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"       it -- one rule, and the hit test is what makes it true */"}]],"\n"]}]
62:["$","span","75",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .slider:hover .track { color: magenta }"}]],"\n"]}]
63:["$","span","76",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .value { color: gray; width: 5; text-align: right }"}]],"\n"]}]
64:["$","span","77",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .readout { color: gray; margin-top: 1 }"}]],"\n"]}]
65:["$","span","78",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .outside { color: yellow }"}]],"\n"]}]
66:["$","span","79",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"    .hint { color: gray }"}]],"\n"]}]
67:["$","span","80",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  `"}],");"],"\n"]}]
68:["$","span","81",{"children":[[],"\n"]}]
69:["$","span","82",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," value = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"0.38"}],");"],"\n"]}]
6a:["$","span","83",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Whether a drag is live, which is what the readout is really about. */"}]],"\n"]}]
6b:["$","span","84",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," dragging = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],");"],"\n"]}]
6c:["$","span","85",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** The raw report position, which during a capture may be off the canvas. */"}]],"\n"]}]
6d:["$","span","86",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," at = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],");"],"\n"]}]
6e:["$","span","87",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," clicks = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],");"],"\n"]}]
6f:["$","span","88",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," drags = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],");"],"\n"]}]
70:["$","span","89",{"children":[[],"\n"]}]
71:["$","span","90",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"App"}]," = () => {"],"\n"]}]
72:["$","span","91",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," bar = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'track'"}]," });"],"\n"]}]
73:["$","span","92",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => {"],"\n"]}]
74:["$","span","93",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," filled = Math.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"round"}],"(value.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"() * TRACK);"],"\n"]}]
75:["$","span","94",{"children":[["      bar.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'█'"}],".",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"repeat"}],"(filled) + ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'░'"}],".",["$","span","9",{"style":{"color":"var(--color-syn-function)"},"children":"repeat"}],"(TRACK - filled));"],"\n"]}]
76:["$","span","95",{"children":[["    });"],"\n"]}]
77:["$","span","96",{"children":[[],"\n"]}]
78:["$","span","97",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," percent = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'value'"}]," });"],"\n"]}]
79:["$","span","98",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => percent.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${","Math.",["$","span","8",{"style":{"color":"var(--color-syn-function)"},"children":"round"}],"(value.",["$","span","10",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"() * ",["$","span","12",{"style":{"color":"var(--color-syn-number)"},"children":"100"}],")","}",["$","span","15",{"style":{"color":"var(--color-syn-string)"},"children":"%`"}],"));"],"\n"]}]
7a:["$","span","99",{"children":[[],"\n"]}]
7b:["$","span","100",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," slider = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"({ class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'slider'"}]," }, ",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'volume'"}],", { class: ",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"'label'"}]," }), bar, percent);"],"\n"]}]
7c:["$","span","101",{"children":[[],"\n"]}]
7d:["$","span","102",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// a component reads a drag out of the three events it already gets. The press"}]],"\n"]}]
7e:["$","span","103",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// is what captures, so every move after it arrives here whatever the pointer"}]],"\n"]}]
7f:["$","span","104",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// is over -- including nothing at all"}]],"\n"]}]
80:["$","span","105",{"children":[["    bar.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"onMouse"}]," = (event) => {"],"\n"]}]
81:["$","span","106",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," track = bar.box;"],"\n"]}]
82:["$","span","107",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (!track) {"],"\n"]}]
83:["$","span","108",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}],";"],"\n"]}]
84:["$","span","109",{"children":[["      }"],"\n"]}]
85:["$","span","110",{"children":[[],"\n"]}]
86:["$","span","111",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (event.kind === ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'mousedown'"}],") {"],"\n"]}]
87:["$","span","112",{"children":[["        dragging.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],");"],"\n"]}]
88:["$","span","113",{"children":[["      }"],"\n"]}]
89:["$","span","114",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (event.kind === ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'mouseup'"}],") {"],"\n"]}]
8a:["$","span","115",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (dragging.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()) {"],"\n"]}]
8b:["$","span","116",{"children":[["          drags.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(drags.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"() + ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],");"],"\n"]}]
8c:["$","span","117",{"children":[["        }"],"\n"]}]
8d:["$","span","118",{"children":[["        dragging.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],");"],"\n"]}]
8e:["$","span","119",{"children":[["      }"],"\n"]}]
8f:["$","span","120",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (event.kind === ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'click'"}],") {"],"\n"]}]
90:["$","span","121",{"children":[["        clicks.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(clicks.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"() + ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],");"],"\n"]}]
91:["$","span","122",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}],";"],"\n"]}]
92:["$","span","123",{"children":[["      }"],"\n"]}]
93:["$","span","124",{"children":[[],"\n"]}]
94:["$","span","125",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (event.kind === ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'mousedown'"}]," || (event.kind === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'mousemove'"}]," && dragging.",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"())) {"],"\n"]}]
95:["$","span","126",{"children":[["        ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// `bar.box` is where this element was drawn, which is the guarantee the"}]],"\n"]}]
96:["$","span","127",{"children":[["        ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// whole hit test rests on -- so the fraction is the pointer's offset into"}]],"\n"]}]
97:["$","span","128",{"children":[["        ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// it. Clamped here rather than by the router, because a captured report"}]],"\n"]}]
98:["$","span","129",{"children":[["        ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// really is outside and pretending otherwise would be the lie that"}]],"\n"]}]
99:["$","span","130",{"children":[["        ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// dropping it avoids"}]],"\n"]}]
9a:["$","span","131",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," offset = event.x - track.x;"],"\n"]}]
9b:["$","span","132",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," span = Math.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"max"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],", track.width - ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],");"],"\n"]}]
9c:["$","span","133",{"children":[["        value.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(Math.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"min"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],", Math.",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"max"}],"(",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],", offset / span)));"],"\n"]}]
9d:["$","span","134",{"children":[["      }"],"\n"]}]
9e:["$","span","135",{"children":[[],"\n"]}]
9f:["$","span","136",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the slider owns the press, so nothing above it gets to act on the drag"}]],"\n"]}]
a0:["$","span","137",{"children":[["      event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
a1:["$","span","138",{"children":[["    };"],"\n"]}]
a2:["$","span","139",{"children":[[],"\n"]}]
a3:["$","span","140",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," line = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'readout'"}]," });"],"\n"]}]
a4:["$","span","141",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() =>"],"\n"]}]
a5:["$","span","142",{"children":[["      line.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(dragging.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"() ? ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`dragging  "}],"$${","at.",["$","span","8",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]," : ",["$","span","13",{"style":{"color":"var(--color-syn-string)"},"children":"`idle  "}],"$${","at.",["$","span","16",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()","}",["$","span","19",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],")"],"\n"]}]
a6:["$","span","143",{"children":[["    );"],"\n"]}]
a7:["$","span","144",{"children":[[],"\n"]}]
a8:["$","span","145",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," escaped = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'outside'"}]," });"],"\n"]}]
a9:["$","span","146",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," tally = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'hint'"}]," });"],"\n"]}]
aa:["$","span","147",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => tally.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${","clicks.",["$","span","8",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":" clicks, "}],"$${","drags.",["$","span","14",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()","}",["$","span","17",{"style":{"color":"var(--color-syn-string)"},"children":" drags finished`"}],"));"],"\n"]}]
ab:["$","span","148",{"children":[[],"\n"]}]
ac:["$","span","149",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"("],"\n"]}]
ad:["$","span","150",{"children":[["      { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'app'"}]," },"],"\n"]}]
ae:["$","span","151",{"children":[["      slider,"],"\n"]}]
af:["$","span","152",{"children":[["      line,"],"\n"]}]
b0:["$","span","153",{"children":[["      escaped,"],"\n"]}]
b1:["$","span","154",{"children":[["      tally,"],"\n"]}]
b2:["$","span","155",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'press the bar and drag past the edge; q quits'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'hint'"}]," })"],"\n"]}]
b3:["$","span","156",{"children":[["    );"],"\n"]}]
b4:["$","span","157",{"children":[["  };"],"\n"]}]
b5:["$","span","158",{"children":[[],"\n"]}]
b6:["$","span","159",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," view = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"render"}],"(App, { cascade: ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"Cascade"}],"([sheet]), height: ",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"9"}],", width: ",["$","span","11",{"style":{"color":"var(--color-syn-number)"},"children":"44"}]," });"],"\n"]}]
b7:["$","span","160",{"children":[[],"\n"]}]
b8:["$","span","161",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," input = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createInput"}],"({"],"\n"]}]
b9:["$","span","162",{"children":[["    mouse: { motion: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],", surface: view.backend },"],"\n"]}]
ba:["$","span","163",{"children":[["    root: view.root,"],"\n"]}]
bb:["$","span","164",{"children":[["  });"],"\n"]}]
bc:["$","span","165",{"children":[[],"\n"]}]
bd:["$","span","166",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// after the tree, so this sees what the slider did not stop -- and it is the only"}]],"\n"]}]
be:["$","span","167",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// thing that can see a report which landed on no element at all"}]],"\n"]}]
bf:["$","span","168",{"children":[["  input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"onMouse"}],"((event) => {"],"\n"]}]
c0:["$","span","169",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," off ="],"\n"]}]
c1:["$","span","170",{"children":[["      event.x < ",["$","span","1",{"style":{"color":"var(--color-syn-number)"},"children":"0"}]," || event.y < ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"0"}]," || event.x >= view.backend.width || event.y >= view.backend.height;"],"\n"]}]
c2:["$","span","171",{"children":[["    at.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${","event.kind","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":" ("}],"$${","event.x","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":", "}],"$${","event.y","}",["$","span","15",{"style":{"color":"var(--color-syn-string)"},"children":")"}],"$${","off ? ",["$","span","18",{"style":{"color":"var(--color-syn-string)"},"children":"'  <- off the canvas'"}]," : ",["$","span","20",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],"}",["$","span","22",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
c3:["$","span","172",{"children":[["  });"],"\n"]}]
c4:["$","span","173",{"children":[[],"\n"]}]
c5:["$","span","174",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"quit"}]," = () => {"],"\n"]}]
c6:["$","span","175",{"children":[["    input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
c7:["$","span","176",{"children":[["    view.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"dispose"}],"();"],"\n"]}]
c8:["$","span","177",{"children":[["    console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  volume ended at "}],"$${","Math.",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"round"}],"(value.",["$","span","8",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"() * ",["$","span","10",{"style":{"color":"var(--color-syn-number)"},"children":"100"}],")","}",["$","span","13",{"style":{"color":"var(--color-syn-string)"},"children":"%`"}],");"],"\n"]}]
c9:["$","span","178",{"children":[["    console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"("],"\n"]}]
ca:["$","span","179",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"`  "}],"$${","clicks.",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":" clicks and "}],"$${","drags.",["$","span","10",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()","}",["$","span","13",{"style":{"color":"var(--color-syn-string)"},"children":" drags, and every drag was told it ended`"}]],"\n"]}]
cb:["$","span","180",{"children":[["    );"],"\n"]}]
cc:["$","span","181",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// stdin was resumed to read keys, and a paused handle is not the same as one"}]],"\n"]}]
cd:["$","span","182",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// let go of. `unref()` rather than `process.exit()`, which would truncate the"}]],"\n"]}]
ce:["$","span","183",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// lines above on their way to a pipe"}]],"\n"]}]
cf:["$","span","184",{"children":[["    process.stdin.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"unref"}],"();"],"\n"]}]
d0:["$","span","185",{"children":[["  };"],"\n"]}]
d1:["$","span","186",{"children":[[],"\n"]}]
d2:["$","span","187",{"children":[["  input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"bind"}],"((event) => {"],"\n"]}]
d3:["$","span","188",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"isAbort"}],"(event.key) || event.key.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'q'"}],") {"],"\n"]}]
d4:["$","span","189",{"children":[["      event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
d5:["$","span","190",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"quit"}],"();"],"\n"]}]
d6:["$","span","191",{"children":[["    }"],"\n"]}]
d7:["$","span","192",{"children":[["  });"],"\n"]}]
d8:["$","span","193",{"children":[["}"],null]}]
c:"$undefined"
a:"$undefined"
6:"$undefined"
24:"$undefined"
1d:"$undefined"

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
d:[["children",{"s":"__PAGE__","h":160,"d":{"r":["$","$2","c",{"children":[["$","div",null,{"className":"flex flex-1 flex-col","children":[["$","div",null,{"className":"relative overflow-hidden border-b border-line ","children":[["$","$L10",null,{"variant":"sweep"}],["$","div",null,{"className":"layout-page relative flex flex-col gap-4 pt-9 pb-10 sm:pt-12 sm:pb-12","children":[["$","nav",null,{"aria-label":"Breadcrumb","children":["$","ol",null,{"className":"flex flex-wrap items-center gap-x-1.5 font-mono text-[13px] text-fg-body","children":[["$","li","Examples",{"className":"flex items-center gap-x-1.5","children":[null,["$","$L11",null,{"href":"/examples","className":"hover:text-brand","children":"Examples"}]]}],["$","li","The canvas",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","$L11",null,{"href":"/examples#demos-canvas","className":"hover:text-brand","children":"The canvas"}]]}],["$","li","transitions",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","span",null,{"aria-current":"page","children":"transitions"}]]}]]}]}],[["$","h1",null,{"className":"font-mono text-[30px] leading-[1.1] font-bold tracking-[-0.02em] break-words text-fg-strong sm:text-[44px]","children":"transitions"}],["$","p",null,{"className":"lede-docs max-w-[40em]","children":[["$","$2","0",{"children":"Layers and masks: a dissolve, a wipe and an iris over the frame that was already on screen."}]]}],["$","p",null,{"className":"flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-fg-body","children":[["$","code",null,{"className":"font-mono","children":"demos/canvas/06-transitions.js"}],["$","a",null,{"className":"text-link hover:text-brand","href":"https://github.com/ttylabs/sigil/blob/main/demos/canvas/06-transitions.js","rel":"noreferrer","target":"_blank","children":"Source on GitHub"}]]}]]]}]]}],["$","div",null,{"className":"layout-page pb-24","children":["$","div",null,{"className":"max-w-[820px]","children":[["$","section",null,{"aria-labelledby":"what","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"what","children":"What it shows"}],["$","div",null,{"className":"mt-4","children":["$","div",null,{"className":"prose-sigil min-w-0 max-w-[44rem]","children":[["$","p","p-0",{"children":["A canvas paints one grid. A layer is a second one plus where its top-left sits\nrelative to the canvas's, and a mask is one byte per cell saying ",["$","em","em-0",{"children":"when"}]," that\ncell shows -- so what makes a dissolve differ from a wipe is only which\ngenerator filled the field."]}],"\n",["$","p","p-1",{"children":["The thing worth watching is why this needs the framework at all. A dissolve\ncan be faked inside the ",["$","code","code-0",{"children":"paint()"}]," callback by painting conditionally; what\ncannot be faked is that a transition needs the ",["$","strong","strong-0",{"children":"previous screen's content"}],",\nand by the time anybody wants one the state that produced it is gone.\n",["$","code","code-1",{"children":"snapshot()"}]," is that content, and it is the only thing here a caller could not\nwrite for themselves."]}],"\n",["$","p","p-2",{"children":"So each transition is the same six lines: snapshot the screen, push it as a\nlayer with a mask, ramp the threshold down to -1 across the frames, drop the\nlayer. The new state is painted underneath on every frame and the snapshot\ngives way over it."}]]}]}]]}],["$","section",null,{"aria-labelledby":"run","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"run","children":"Run it"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"The demos import the built package, so build once from a clone of the repository."}],"$L12","$L13"]]}],"$L14","$L15","$L16"]}]}]]}],["$L17","$L18"],"$L19"]}],"p":"$@1a","v":null,"s":"$8"}}]]
b:[["children",{"s":{"n":"name","t":"d","k":"06-transitions","s":[]},"h":131168,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@c","v":"$7","s":"$8"},"c":"$Qd"}]]
9:[["children",{"s":{"n":"folder","t":"d","k":"canvas","s":[]},"h":393312,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@a","v":"$7","s":"$8"},"c":"$Qb"}]]
1:[["children",{"s":"examples","h":262208,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@6","v":"$7","s":"$8"},"c":"$Q9"}]]
0:{"t":{"t":{"s":"","h":262160,"c":"$Q1"},"h":{"r":["$","$2","h",{"children":[null,["$","$L1c",null,{"children":[["$","meta","0",{"charSet":"utf-8"}],["$","meta","1",{"name":"viewport","content":"width=device-width, initial-scale=1"}],["$","meta","2",{"name":"theme-color","content":"#0d0915"}]]}],["$","$L1e",null,{"children":[["$","div",null,{"hidden":true,"children":["$","$1f",null,{"name":"Next.Metadata","children":[["$","title","0",{"children":"transitions · The canvas · sigil"}],["$","meta","1",{"name":"description","content":"Layers and masks: a dissolve, a wipe and an iris over the frame that was already on screen."}],["$","meta","2",{"name":"application-name","content":"sigil"}],["$","link","3",{"rel":"manifest","href":"/manifest.webmanifest"}],["$","link","4",{"rel":"canonical","href":"https://sigil.ttylabs.dev/examples/canvas/06-transitions"}],["$","meta","5",{"property":"og:title","content":"transitions · The canvas · sigil"}],["$","meta","6",{"property":"og:description","content":"Layers and masks: a dissolve, a wipe and an iris over the frame that was already on screen."}],["$","meta","7",{"property":"og:url","content":"https://sigil.ttylabs.dev/examples/canvas/06-transitions"}],["$","meta","8",{"property":"og:site_name","content":"sigil"}],["$","meta","9",{"property":"og:locale","content":"en_US"}],["$","meta","10",{"property":"og:image","content":"https://sigil.ttylabs.dev/examples/canvas/06-transitions/opengraph-image?31478c84f20f030b"}],["$","meta","11",{"property":"og:image:type","content":"image/png"}],["$","meta","12",{"property":"og:image:width","content":"1200"}],["$","meta","13",{"property":"og:image:height","content":"630"}],["$","meta","14",{"property":"og:image:alt","content":"A sigil demo"}],["$","meta","15",{"property":"og:type","content":"website"}],["$","meta","16",{"name":"twitter:card","content":"summary_large_image"}],["$","meta","17",{"name":"twitter:title","content":"transitions · The canvas · sigil"}],["$","meta","18",{"name":"twitter:description","content":"Layers and masks: a dissolve, a wipe and an iris over the frame that was already on screen."}],["$","meta","19",{"name":"twitter:image","content":"https://sigil.ttylabs.dev/examples/canvas/06-transitions/opengraph-image?31478c84f20f030b"}],["$","meta","20",{"name":"twitter:image:alt","content":"A sigil demo"}],["$","meta","21",{"name":"twitter:image:type","content":"image/png"}],["$","meta","22",{"name":"twitter:image:width","content":"1200"}],["$","meta","23",{"name":"twitter:image:height","content":"630"}],["$","link","24",{"rel":"icon","href":"/favicon.ico?favicon.3s0lmfzjpnuz8.ico","sizes":"48x48","type":"image/x-icon"}],["$","link","25",{"rel":"icon","href":"/icon.svg?icon.043tsn8hmhm1z.svg","sizes":"any","type":"image/svg+xml"}],["$","link","26",{"rel":"apple-touch-icon","href":"/apple-icon.png?apple-icon.1o1i67hvsz906.png","sizes":"180x180","type":"image/png"}],["$","$L20","27",{}]]}]}],null]}],["$","meta",null,{"name":"next-size-adjust","content":""}]]}],"p":"$@21","v":null,"s":"$8"}},"u":"$@22","b":"upoWMmG-Z4YikkNjvXUfe"}
23:I[32959,["$e","$f"],"CopyButton"]
2b:I[48291,["$3"],"OutletBoundary"]
:HL["/_next/static/chunks/21zegx2_b0hd1.css","style"]
12:["$","figure",null,{"aria-label":"How to run demos/canvas/06-transitions.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L23",null,{"label":"Copy the commands","text":"pnpm build\nnode demos/canvas/06-transitions.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"pnpm build"]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/canvas/06-transitions.js"]}]]}]]}]
13:[["$","p",null,{"className":"mt-5 text-[15px] leading-[1.6] text-fg-body","children":"The header of the file lists these as well:"}],["$","figure",null,{"aria-label":"More ways to run demos/canvas/06-transitions.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L23",null,{"label":"Copy the commands","text":"node demos/canvas/06-transitions.js | cat"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/canvas/06-transitions.js | cat",["$","span","2",{"className":"text-dim","children":"     <- one frame per step, no cursor tricks"}]]}]]}]]}]]
14:["$","section",null,{"aria-labelledby":"output","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"output","children":"What it prints"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"What the demo wrote when it was run with its output piped, which is how the demos are tested."}],["$","figure",null,{"aria-label":"What node demos/canvas/06-transitions.js printed","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L23",null,{"label":"Copy the commands","text":"node demos/canvas/06-transitions.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],["$","span","1",{"className":"text-dim","children":"node demos/canvas/06-transitions.js"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","2",{"className":"min-h-[1lh] whitespace-pre ","children":["  ZERO"]}],["$","div","3",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","4",{"className":"min-h-[1lh] whitespace-pre ","children":["  nothing to dissolve from yet"]}],["$","div","5",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","6",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","7",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","8",{"className":"min-h-[1lh] whitespace-pre ","children":["-> dissolve  (shuffled permutation)"]}],["$","div","9",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","10",{"className":"min-h-[1lh] whitespace-pre ","children":["  ONE"]}],["$","div","11",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","12",{"className":"min-h-[1lh] whitespace-pre ","children":["  every cell at its own moment,"]}],["$","div","13",{"className":"min-h-[1lh] whitespace-pre ","children":["  in a shuffled order"]}],["$","div","14",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","15",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","16",{"className":"min-h-[1lh] whitespace-pre ","children":["-> dissolve  (blue noise)"]}],["$","div","17",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","18",{"className":"min-h-[1lh] whitespace-pre ","children":["  TWO"]}],["$","div","19",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","20",{"className":"min-h-[1lh] whitespace-pre ","children":["  the same even ramp, spread so"]}],["$","div","21",{"className":"min-h-[1lh] whitespace-pre ","children":["  no step of it clumps"]}],["$","div","22",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","23",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","24",{"className":"min-h-[1lh] whitespace-pre ","children":["-> wipe      (a hard edge, left to right)"]}],["$","div","25",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","26",{"className":"min-h-[1lh] whitespace-pre ","children":["  THREE"]}],["$","div","27",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","28",{"className":"min-h-[1lh] whitespace-pre ","children":["  one value per column, so the"]}],["$","div","29",{"className":"min-h-[1lh] whitespace-pre ","children":["  edge is a straight line"]}],["$","div","30",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","31",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","32",{"className":"min-h-[1lh] whitespace-pre ","children":["-> iris      (a circle, opening out)"]}],["$","div","33",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","34",{"className":"min-h-[1lh] whitespace-pre ","children":["  FOUR"]}],["$","div","35",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],"$L24","$L25","$L26","$L27","$L28"]}]]}]]]}]
29:T100f,/**
 * Layers and masks: a dissolve, a wipe and an iris over the frame that was
 * already on screen.
 *
 *   node demos/canvas/06-transitions.js
 *   node demos/canvas/06-transitions.js | cat     <- one frame per step, no cursor tricks
 *
 * A canvas paints one grid. A layer is a second one plus where its top-left sits
 * relative to the canvas's, and a mask is one byte per cell saying *when* that
 * cell shows -- so what makes a dissolve differ from a wipe is only which
 * generator filled the field.
 *
 * The thing worth watching is why this needs the framework at all. A dissolve
 * can be faked inside the `paint()` callback by painting conditionally; what
 * cannot be faked is that a transition needs the **previous screen's content**,
 * and by the time anybody wants one the state that produced it is gone.
 * `snapshot()` is that content, and it is the only thing here a caller could not
 * write for themselves.
 *
 * So each transition is the same six lines: snapshot the screen, push it as a
 * layer with a mask, ramp the threshold down to -1 across the frames, drop the
 * layer. The new state is painted underneath on every frame and the snapshot
 * gives way over it.
 */
import {
  blueNoiseMask,
  createInlineCanvas,
  dissolveMask,
  irisMask,
  maskThreshold,
  palette,
  seeded,
  wipeMask,
} from '@ttylabs/sigil/canvas';

const WIDTH = 44;
const HEIGHT = 7;
const FRAMES = 18;

const backend = createInlineCanvas({ height: HEIGHT, width: WIDTH });
const { canvas } = backend;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A card of text, so each state is something a reader can tell apart. */
const card = (title, body, colour) => (p) => {
  p.fill(0, 0, WIDTH, HEIGHT, { bg: palette(colour) });
  p.text(2, 1, title, { attrs: 1, bg: palette(colour), fg: palette(15) });
  for (const [i, line] of body.entries()) {
    p.text(2, 3 + i, line, { bg: palette(colour), fg: palette(15) });
  }
};

const states = [
  {
    // a seed, so the demo looks the same every time somebody runs it
    mask: () => dissolveMask(WIDTH, HEIGHT, seeded(7)),
    name: 'dissolve  (shuffled permutation)',
    draw: card('ONE', ['every cell at its own moment,', 'in a shuffled order'], 4),
  },
  {
    mask: () => blueNoiseMask(WIDTH, HEIGHT, seeded(7)),
    name: 'dissolve  (blue noise)',
    draw: card('TWO', ['the same even ramp, spread so', 'no step of it clumps'], 5),
  },
  {
    mask: () => wipeMask(WIDTH, HEIGHT, 'right'),
    name: 'wipe      (a hard edge, left to right)',
    draw: card('THREE', ['one value per column, so the', 'edge is a straight line'], 2),
  },
  {
    mask: () => irisMask(WIDTH, HEIGHT),
    name: 'iris      (a circle, opening out)',
    draw: card('FOUR', ['distance from the center, with', 'a row worth two columns'], 6),
  },
];

// the first state just appears; there is nothing on screen to transition from
backend.render(card('ZERO', ['nothing to dissolve from yet'], 8));
await sleep(600);

for (const state of states) {
  backend.write(`-> ${state.name}`);

  // generated once, before the ramp, and never per frame. A per-frame random
  // gives a cell that is in on frame nine and out on frame ten, which flickers
  // -- and the blue-noise generator is the one that costs enough to notice
  const mask = state.mask();

  // the snapshot is the old screen, and it is the whole reason this is a
  // framework feature rather than six lines in the callback
  const over = { cells: canvas.snapshot(), mask, x: 0, y: 0 };
  canvas.layers.push(over);

  for (let frame = FRAMES; frame >= 0; frame--) {
    // ramped down: the snapshot's highest values give way first, revealing the
    // new state painted underneath it
    mask.threshold = maskThreshold(frame / FRAMES);
    backend.render(state.draw);
    await sleep(45);
  }

  // and the layer goes, so the next frame is the new state and nothing else
  canvas.layers.length = 0;
  backend.render(state.draw);
  await sleep(400);
}

// the frame stays in the log and the cursor comes off the end of it
backend.done();
console.log('four transitions, one mechanism');15:["$","section",null,{"aria-labelledby":"source","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"source","children":"Source"}],["$","figure",null,{"aria-label":"demos/canvas/06-transitions.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar justify-between","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"demos/canvas/06-transitions.js"}],["$","$L23",null,{"label":"Copy demos/canvas/06-transitions.js","text":"$29"}]]}],"$L2a"]}]]}]
16:["$","section",null,{"aria-labelledby":"more","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"more","children":"More in the canvas"}],["$","ul",null,{"className":"mt-4 grid gap-x-6 gap-y-1.5 font-mono text-[13px] sm:grid-cols-2","children":[["$","li","01-sparkline",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/canvas/01-sparkline","children":"sparkline"}]}],["$","li","02-image",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/canvas/02-image","children":"image"}]}],["$","li","03-links",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/canvas/03-links","children":"links"}]}],["$","li","04-inline",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/canvas/04-inline","children":"inline"}]}],["$","li","05-fullscreen",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/canvas/05-fullscreen","children":"fullscreen"}]}],["$","li","06-transitions",{"children":["$","span",null,{"aria-current":"page","className":"text-fg-strong","children":"transitions"}]}],["$","li","07-screenshot",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/canvas/07-screenshot","children":"screenshot"}]}]]}]]}]
17:["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/21zegx2_b0hd1.css","precedence":"next"}]
18:["$","script","script-0",{"src":"/_next/static/chunks/166nq1_isl17h.js","async":true}]
19:["$","$L2b",null,{"children":["$","$1f",null,{"name":"Next.MetadataOutlet","children":"$@2c"}]}]
22:true
8:300
24:["$","div","36",{"className":"min-h-[1lh] whitespace-pre ","children":["  distance from the center, with"]}]
25:["$","div","37",{"className":"min-h-[1lh] whitespace-pre ","children":["  a row worth two columns"]}]
26:["$","div","38",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
27:["$","div","39",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
28:["$","div","40",{"className":"min-h-[1lh] whitespace-pre ","children":["four transitions, one mechanism"]}]
2a:["$","pre",null,{"className":"overflow-x-auto px-5 pt-[18px] pb-[22px] font-mono text-code text-fg-code focus-visible:-outline-offset-2","data-copy-body":"","tabIndex":0,"children":["$","code",null,{"children":[["$","span","0",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}],["$","span","1",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Layers and masks: a dissolve, a wipe and an iris over the frame that was"}]],"\n"]}],["$","span","2",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * already on screen."}]],"\n"]}],["$","span","3",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","4",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/canvas/06-transitions.js"}]],"\n"]}],["$","span","5",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/canvas/06-transitions.js | cat     <- one frame per step, no cursor tricks"}]],"\n"]}],["$","span","6",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","7",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A canvas paints one grid. A layer is a second one plus where its top-left sits"}]],"\n"]}],["$","span","8",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * relative to the canvas's, and a mask is one byte per cell saying *when* that"}]],"\n"]}],["$","span","9",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * cell shows -- so what makes a dissolve differ from a wipe is only which"}]],"\n"]}],["$","span","10",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * generator filled the field."}]],"\n"]}],["$","span","11",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","12",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * The thing worth watching is why this needs the framework at all. A dissolve"}]],"\n"]}],["$","span","13",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * can be faked inside the `paint()` callback by painting conditionally; what"}]],"\n"]}],["$","span","14",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * cannot be faked is that a transition needs the **previous screen's content**,"}]],"\n"]}],["$","span","15",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * and by the time anybody wants one the state that produced it is gone."}]],"\n"]}],["$","span","16",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `snapshot()` is that content, and it is the only thing here a caller could not"}]],"\n"]}],["$","span","17",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * write for themselves."}]],"\n"]}],["$","span","18",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","19",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * So each transition is the same six lines: snapshot the screen, push it as a"}]],"\n"]}],["$","span","20",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * layer with a mask, ramp the threshold down to -1 across the frames, drop the"}]],"\n"]}],["$","span","21",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * layer. The new state is painted underneath on every frame and the snapshot"}]],"\n"]}],"$L2d","$L2e","$L2f","$L30","$L31","$L32","$L33","$L34","$L35","$L36","$L37","$L38","$L39","$L3a","$L3b","$L3c","$L3d","$L3e","$L3f","$L40","$L41","$L42","$L43","$L44","$L45","$L46","$L47","$L48","$L49","$L4a","$L4b","$L4c","$L4d","$L4e","$L4f","$L50","$L51","$L52","$L53","$L54","$L55","$L56","$L57","$L58","$L59","$L5a","$L5b","$L5c","$L5d","$L5e","$L5f","$L60","$L61","$L62","$L63","$L64","$L65","$L66","$L67","$L68","$L69","$L6a","$L6b","$L6c","$L6d","$L6e","$L6f","$L70","$L71","$L72","$L73","$L74","$L75","$L76","$L77","$L78","$L79","$L7a","$L7b","$L7c","$L7d","$L7e","$L7f","$L80","$L81","$L82","$L83","$L84","$L85"]}]}]
2c:null
8:C
2d:["$","span","22",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * gives way over it."}]],"\n"]}]
2e:["$","span","23",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
2f:["$","span","24",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," {"],"\n"]}]
30:["$","span","25",{"children":[["  blueNoiseMask,"],"\n"]}]
31:["$","span","26",{"children":[["  createInlineCanvas,"],"\n"]}]
32:["$","span","27",{"children":[["  dissolveMask,"],"\n"]}]
33:["$","span","28",{"children":[["  irisMask,"],"\n"]}]
34:["$","span","29",{"children":[["  maskThreshold,"],"\n"]}]
35:["$","span","30",{"children":[["  palette,"],"\n"]}]
36:["$","span","31",{"children":[["  seeded,"],"\n"]}]
37:["$","span","32",{"children":[["  wipeMask,"],"\n"]}]
38:["$","span","33",{"children":[["} ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/canvas'"}],";"],"\n"]}]
39:["$","span","34",{"children":[[],"\n"]}]
3a:["$","span","35",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," WIDTH = ",["$","span","2",{"style":{"color":"var(--color-syn-number)"},"children":"44"}],";"],"\n"]}]
3b:["$","span","36",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," HEIGHT = ",["$","span","2",{"style":{"color":"var(--color-syn-number)"},"children":"7"}],";"],"\n"]}]
3c:["$","span","37",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," FRAMES = ",["$","span","2",{"style":{"color":"var(--color-syn-number)"},"children":"18"}],";"],"\n"]}]
3d:["$","span","38",{"children":[[],"\n"]}]
3e:["$","span","39",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," backend = ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"createInlineCanvas"}],"({ height: HEIGHT, width: WIDTH });"],"\n"]}]
3f:["$","span","40",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," { canvas } = backend;"],"\n"]}]
40:["$","span","41",{"children":[[],"\n"]}]
41:["$","span","42",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"sleep"}]," = (ms) => ",["$","span","4",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," Promise((resolve) => ",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"setTimeout"}],"(resolve, ms));"],"\n"]}]
42:["$","span","43",{"children":[[],"\n"]}]
43:["$","span","44",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** A card of text, so each state is something a reader can tell apart. */"}]],"\n"]}]
44:["$","span","45",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"card"}]," = (title, body, colour) => (p) => {"],"\n"]}]
45:["$","span","46",{"children":[["  p.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"fill"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],", ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],", WIDTH, HEIGHT, { bg: ",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"palette"}],"(colour) });"],"\n"]}]
46:["$","span","47",{"children":[["  p.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"2"}],", ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],", title, { attrs: ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],", bg: ",["$","span","9",{"style":{"color":"var(--color-syn-function)"},"children":"palette"}],"(colour), fg: ",["$","span","11",{"style":{"color":"var(--color-syn-function)"},"children":"palette"}],"(",["$","span","13",{"style":{"color":"var(--color-syn-number)"},"children":"15"}],") });"],"\n"]}]
47:["$","span","48",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," [i, line] ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"of"}]," body.",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"entries"}],"()) {"],"\n"]}]
48:["$","span","49",{"children":[["    p.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"2"}],", ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"3"}]," + i, line, { bg: ",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"palette"}],"(colour), fg: ",["$","span","9",{"style":{"color":"var(--color-syn-function)"},"children":"palette"}],"(",["$","span","11",{"style":{"color":"var(--color-syn-number)"},"children":"15"}],") });"],"\n"]}]
49:["$","span","50",{"children":[["  }"],"\n"]}]
4a:["$","span","51",{"children":[["};"],"\n"]}]
4b:["$","span","52",{"children":[[],"\n"]}]
4c:["$","span","53",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," states = ["],"\n"]}]
4d:["$","span","54",{"children":[["  {"],"\n"]}]
4e:["$","span","55",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// a seed, so the demo looks the same every time somebody runs it"}]],"\n"]}]
4f:["$","span","56",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"mask"}],": () => ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"dissolveMask"}],"(WIDTH, HEIGHT, ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"seeded"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"7"}],")),"],"\n"]}]
50:["$","span","57",{"children":[["    name: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'dissolve  (shuffled permutation)'"}],","],"\n"]}]
51:["$","span","58",{"children":[["    draw: ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"card"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'ONE'"}],", [",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'every cell at its own moment,'"}],", ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'in a shuffled order'"}],"], ",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"4"}],"),"],"\n"]}]
52:["$","span","59",{"children":[["  },"],"\n"]}]
53:["$","span","60",{"children":[["  {"],"\n"]}]
54:["$","span","61",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"mask"}],": () => ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"blueNoiseMask"}],"(WIDTH, HEIGHT, ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"seeded"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"7"}],")),"],"\n"]}]
55:["$","span","62",{"children":[["    name: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'dissolve  (blue noise)'"}],","],"\n"]}]
56:["$","span","63",{"children":[["    draw: ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"card"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'TWO'"}],", [",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'the same even ramp, spread so'"}],", ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'no step of it clumps'"}],"], ",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"5"}],"),"],"\n"]}]
57:["$","span","64",{"children":[["  },"],"\n"]}]
58:["$","span","65",{"children":[["  {"],"\n"]}]
59:["$","span","66",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"mask"}],": () => ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"wipeMask"}],"(WIDTH, HEIGHT, ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'right'"}],"),"],"\n"]}]
5a:["$","span","67",{"children":[["    name: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'wipe      (a hard edge, left to right)'"}],","],"\n"]}]
5b:["$","span","68",{"children":[["    draw: ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"card"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'THREE'"}],", [",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'one value per column, so the'"}],", ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'edge is a straight line'"}],"], ",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"2"}],"),"],"\n"]}]
5c:["$","span","69",{"children":[["  },"],"\n"]}]
5d:["$","span","70",{"children":[["  {"],"\n"]}]
5e:["$","span","71",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"mask"}],": () => ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"irisMask"}],"(WIDTH, HEIGHT),"],"\n"]}]
5f:["$","span","72",{"children":[["    name: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'iris      (a circle, opening out)'"}],","],"\n"]}]
60:["$","span","73",{"children":[["    draw: ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"card"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'FOUR'"}],", [",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'distance from the center, with'"}],", ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'a row worth two columns'"}],"], ",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"6"}],"),"],"\n"]}]
61:["$","span","74",{"children":[["  },"],"\n"]}]
62:["$","span","75",{"children":[["];"],"\n"]}]
63:["$","span","76",{"children":[[],"\n"]}]
64:["$","span","77",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the first state just appears; there is nothing on screen to transition from"}]],"\n"]}]
65:["$","span","78",{"children":[["backend.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"render"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"card"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'ZERO'"}],", [",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'nothing to dissolve from yet'"}],"], ",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"8"}],"));"],"\n"]}]
66:["$","span","79",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"sleep"}],"(",["$","span","4",{"style":{"color":"var(--color-syn-number)"},"children":"600"}],");"],"\n"]}]
67:["$","span","80",{"children":[[],"\n"]}]
68:["$","span","81",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," state ",["$","span","4",{"style":{"color":"var(--color-syn-keyword)"},"children":"of"}]," states) {"],"\n"]}]
69:["$","span","82",{"children":[["  backend.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"write"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`-> "}],"$${","state.name","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
6a:["$","span","83",{"children":[[],"\n"]}]
6b:["$","span","84",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// generated once, before the ramp, and never per frame. A per-frame random"}]],"\n"]}]
6c:["$","span","85",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// gives a cell that is in on frame nine and out on frame ten, which flickers"}]],"\n"]}]
6d:["$","span","86",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// -- and the blue-noise generator is the one that costs enough to notice"}]],"\n"]}]
6e:["$","span","87",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," mask = state.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"mask"}],"();"],"\n"]}]
6f:["$","span","88",{"children":[[],"\n"]}]
70:["$","span","89",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the snapshot is the old screen, and it is the whole reason this is a"}]],"\n"]}]
71:["$","span","90",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// framework feature rather than six lines in the callback"}]],"\n"]}]
72:["$","span","91",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," over = { cells: canvas.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"snapshot"}],"(), mask, x: ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],", y: ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"0"}]," };"],"\n"]}]
73:["$","span","92",{"children":[["  canvas.layers.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"push"}],"(over);"],"\n"]}]
74:["$","span","93",{"children":[[],"\n"]}]
75:["$","span","94",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"let"}]," frame = FRAMES; frame >= ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],"; frame--) {"],"\n"]}]
76:["$","span","95",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// ramped down: the snapshot's highest values give way first, revealing the"}]],"\n"]}]
77:["$","span","96",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// new state painted underneath it"}]],"\n"]}]
78:["$","span","97",{"children":[["    mask.threshold = ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"maskThreshold"}],"(frame / FRAMES);"],"\n"]}]
79:["$","span","98",{"children":[["    backend.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"render"}],"(state.draw);"],"\n"]}]
7a:["$","span","99",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"sleep"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"45"}],");"],"\n"]}]
7b:["$","span","100",{"children":[["  }"],"\n"]}]
7c:["$","span","101",{"children":[[],"\n"]}]
7d:["$","span","102",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// and the layer goes, so the next frame is the new state and nothing else"}]],"\n"]}]
7e:["$","span","103",{"children":[["  canvas.layers.length = ",["$","span","1",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],";"],"\n"]}]
7f:["$","span","104",{"children":[["  backend.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"render"}],"(state.draw);"],"\n"]}]
80:["$","span","105",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"sleep"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"400"}],");"],"\n"]}]
81:["$","span","106",{"children":[["}"],"\n"]}]
82:["$","span","107",{"children":[[],"\n"]}]
83:["$","span","108",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the frame stays in the log and the cursor comes off the end of it"}]],"\n"]}]
84:["$","span","109",{"children":[["backend.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"done"}],"();"],"\n"]}]
85:["$","span","110",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'four transitions, one mechanism'"}],");"],null]}]
c:"$undefined"
a:"$undefined"
6:"$undefined"
21:"$undefined"
1a:"$undefined"

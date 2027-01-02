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
d:[["children",{"s":"__PAGE__","h":160,"d":{"r":["$","$2","c",{"children":[["$","div",null,{"className":"flex flex-1 flex-col","children":[["$","div",null,{"className":"relative overflow-hidden border-b border-line ","children":[["$","$L10",null,{"variant":"sweep"}],["$","div",null,{"className":"layout-page relative flex flex-col gap-4 pt-9 pb-10 sm:pt-12 sm:pb-12","children":[["$","nav",null,{"aria-label":"Breadcrumb","children":["$","ol",null,{"className":"flex flex-wrap items-center gap-x-1.5 font-mono text-[13px] text-fg-body","children":[["$","li","Examples",{"className":"flex items-center gap-x-1.5","children":[null,["$","$L11",null,{"href":"/examples","className":"hover:text-brand","children":"Examples"}]]}],["$","li","The renderer",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","$L11",null,{"href":"/examples#demos-renderer","className":"hover:text-brand","children":"The renderer"}]]}],["$","li","app",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","span",null,{"aria-current":"page","children":"app"}]]}]]}]}],[["$","h1",null,{"className":"font-mono text-[30px] leading-[1.1] font-bold tracking-[-0.02em] break-words text-fg-strong sm:text-[44px]","children":"app"}],["$","p",null,{"className":"lede-docs max-w-[40em]","children":[["$","$2","0",{"children":"A component runtime: bodies that run once, effects that update in place."}]]}],["$","p",null,{"className":"flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-fg-body","children":[["$","code",null,{"className":"font-mono","children":"demos/renderer/01-app.js"}],["$","a",null,{"className":"text-link hover:text-brand","href":"https://github.com/ttylabs/sigil/blob/main/demos/renderer/01-app.js","rel":"noreferrer","target":"_blank","children":"Source on GitHub"}]]}]]]}]]}],["$","div",null,{"className":"layout-page pb-24","children":["$","div",null,{"className":"max-w-[820px]","children":[["$","section",null,{"aria-labelledby":"what","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"what","children":"What it shows"}],["$","div",null,{"className":"mt-4","children":["$","div",null,{"className":"prose-sigil min-w-0 max-w-[44rem]","children":[["$","p","p-0",{"children":["Everything below the renderer, assembled. A component is a function of props\nthat builds elements, and its body runs ",["$","strong","strong-0",{"children":"once"}]," -- there is no re-render and\nno diff. The reactive parts are ",["$","code","code-0",{"children":"createEffect()"}],"s that write to the node they\nbuilt, so a signal change runs the one effect that reads it, and the frame\nthat follows restyles, lays out and paints whatever that disturbed."]}],"\n",["$","p","p-1",{"children":["Which means the interesting thing to watch is what ",["$","em","em-0",{"children":"does not"}]," happen: the\ncounter below prints how many times each component body ran, and those numbers\nnever move however much the screen changes."]}],"\n",["$","p","p-2",{"children":[["$","code","code-0",{"children":"Show"}]," and ",["$","code","code-1",{"children":"For"}]," are the tax that charges: an ",["$","code","code-2",{"children":"if"}]," in a body runs once and a\n",["$","code","code-3",{"children":".map()"}]," builds the list it saw, so a conditional and a list have to be\ncomponents -- they are the only thing that can own a branch and dispose it."]}]]}]}]]}],["$","section",null,{"aria-labelledby":"run","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"run","children":"Run it"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"The demos import the built package, so build once from a clone of the repository."}],"$L12","$L13"]]}],"$L14","$L15","$L16"]}]}]]}],["$L17","$L18"],"$L19"]}],"p":"$@1a","v":null,"s":"$8"}}]]
b:[["children",{"s":{"n":"name","t":"d","k":"01-app","s":[]},"h":131168,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@c","v":"$7","s":"$8"},"c":"$Qd"}]]
9:[["children",{"s":{"n":"folder","t":"d","k":"renderer","s":[]},"h":393312,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@a","v":"$7","s":"$8"},"c":"$Qb"}]]
1:[["children",{"s":"examples","h":262208,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@6","v":"$7","s":"$8"},"c":"$Q9"}]]
0:{"t":{"t":{"s":"","h":262160,"c":"$Q1"},"h":{"r":["$","$2","h",{"children":[null,["$","$L1c",null,{"children":[["$","meta","0",{"charSet":"utf-8"}],["$","meta","1",{"name":"viewport","content":"width=device-width, initial-scale=1"}],["$","meta","2",{"name":"theme-color","content":"#0d0915"}]]}],["$","$L1e",null,{"children":[["$","div",null,{"hidden":true,"children":["$","$1f",null,{"name":"Next.Metadata","children":[["$","title","0",{"children":"app · The renderer · sigil"}],["$","meta","1",{"name":"description","content":"A component runtime: bodies that run once, effects that update in place."}],["$","meta","2",{"name":"application-name","content":"sigil"}],["$","link","3",{"rel":"manifest","href":"/manifest.webmanifest"}],["$","link","4",{"rel":"canonical","href":"https://sigil.ttylabs.dev/examples/renderer/01-app"}],["$","meta","5",{"property":"og:title","content":"app · The renderer · sigil"}],["$","meta","6",{"property":"og:description","content":"A component runtime: bodies that run once, effects that update in place."}],["$","meta","7",{"property":"og:url","content":"https://sigil.ttylabs.dev/examples/renderer/01-app"}],["$","meta","8",{"property":"og:site_name","content":"sigil"}],["$","meta","9",{"property":"og:locale","content":"en_US"}],["$","meta","10",{"property":"og:image","content":"https://sigil.ttylabs.dev/examples/renderer/01-app/opengraph-image?31478c84f20f030b"}],["$","meta","11",{"property":"og:image:type","content":"image/png"}],["$","meta","12",{"property":"og:image:width","content":"1200"}],["$","meta","13",{"property":"og:image:height","content":"630"}],["$","meta","14",{"property":"og:image:alt","content":"A sigil demo"}],["$","meta","15",{"property":"og:type","content":"website"}],["$","meta","16",{"name":"twitter:card","content":"summary_large_image"}],["$","meta","17",{"name":"twitter:title","content":"app · The renderer · sigil"}],["$","meta","18",{"name":"twitter:description","content":"A component runtime: bodies that run once, effects that update in place."}],["$","meta","19",{"name":"twitter:image","content":"https://sigil.ttylabs.dev/examples/renderer/01-app/opengraph-image?31478c84f20f030b"}],["$","meta","20",{"name":"twitter:image:alt","content":"A sigil demo"}],["$","meta","21",{"name":"twitter:image:type","content":"image/png"}],["$","meta","22",{"name":"twitter:image:width","content":"1200"}],["$","meta","23",{"name":"twitter:image:height","content":"630"}],["$","link","24",{"rel":"icon","href":"/favicon.ico?favicon.3s0lmfzjpnuz8.ico","sizes":"48x48","type":"image/x-icon"}],["$","link","25",{"rel":"icon","href":"/icon.svg?icon.043tsn8hmhm1z.svg","sizes":"any","type":"image/svg+xml"}],["$","link","26",{"rel":"apple-touch-icon","href":"/apple-icon.png?apple-icon.1o1i67hvsz906.png","sizes":"180x180","type":"image/png"}],["$","$L20","27",{}]]}]}],null]}],["$","meta",null,{"name":"next-size-adjust","content":""}]]}],"p":"$@21","v":null,"s":"$8"}},"u":"$@22","b":"upoWMmG-Z4YikkNjvXUfe"}
23:I[32959,["$e","$f"],"CopyButton"]
24:I[35970,["$e","$f"],"RecordingPlayer"]
27:I[48291,["$3"],"OutletBoundary"]
:HL["/_next/static/chunks/21zegx2_b0hd1.css","style"]
12:["$","figure",null,{"aria-label":"How to run demos/renderer/01-app.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L23",null,{"label":"Copy the commands","text":"pnpm build\nnode demos/renderer/01-app.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"pnpm build"]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/renderer/01-app.js"]}]]}]]}]
13:[["$","p",null,{"className":"mt-5 text-[15px] leading-[1.6] text-fg-body","children":"The header of the file lists these as well:"}],["$","figure",null,{"aria-label":"More ways to run demos/renderer/01-app.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L23",null,{"label":"Copy the commands","text":"node demos/renderer/01-app.js\nnode demos/renderer/01-app.js | cat"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/renderer/01-app.js",["$","span","2",{"className":"text-dim","children":"        <- Tab, space, a/d, q"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/renderer/01-app.js | cat",["$","span","2",{"className":"text-dim","children":"  <- refuses: one line on stderr, exit 1"}]]}]]}]]}]]
14:["$","section",null,{"aria-labelledby":"output","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"output","children":"In a terminal"}],[[["$","p",null,{"className":"mt-3 mb-4 text-[15px] leading-[1.6] text-fg-body","children":"This one needs a terminal: it reads keys or the mouse. The recording is the real demo, driven by a script and played back; the screens in it are the ones it drew."}],["$","$L24",null,{"columns":80,"label":"A recording of demos/renderer/01-app.js","poster":5.27,"rows":14,"src":"/demo-sessions/renderer/01-app.cast"}],["$","p",null,{"className":"mt-6 text-[15px] leading-[1.6] text-fg-body","children":"Without a terminal it says so and stops:"}]],["$","figure",null,{"aria-label":"What node demos/renderer/01-app.js printed","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L23",null,{"label":"Copy the commands","text":"node demos/renderer/01-app.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],["$","span","1",{"className":"text-dim","children":"node demos/renderer/01-app.js"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"# stderr"}]]}],["$","div","2",{"className":"min-h-[1lh] whitespace-pre ","children":["Error: Cannot run an app because stdin or the output is not a terminal: it needs"]}],["$","div","3",{"className":"min-h-[1lh] whitespace-pre ","children":[" somebody to type and a screen to draw on"]}],["$","div","4",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"# exit code 1"}]]}]]}]]}]]]}]
25:T12b7,/**
 * A component runtime: bodies that run once, effects that update in place.
 *
 *   node demos/renderer/01-app.js        <- Tab, space, a/d, q
 *   node demos/renderer/01-app.js | cat  <- refuses: one line on stderr, exit 1
 *
 * Everything below the renderer, assembled. A component is a function of props
 * that builds elements, and its body runs **once** -- there is no re-render and
 * no diff. The reactive parts are `createEffect()`s that write to the node they
 * built, so a signal change runs the one effect that reads it, and the frame
 * that follows restyles, lays out and paints whatever that disturbed.
 *
 * Which means the interesting thing to watch is what *does not* happen: the
 * counter below prints how many times each component body ran, and those numbers
 * never move however much the screen changes.
 *
 * `Show` and `For` are the tax that charges: an `if` in a body runs once and a
 * `.map()` builds the list it saw, so a conditional and a list have to be
 * components -- they are the only thing that can own a branch and dispose it.
 */
import { runApp, useApp } from '@ttylabs/sigil/app';
import { box, text } from '@ttylabs/sigil/element';
import { createEffect, For, onMount, Show } from '@ttylabs/sigil/renderer';
import { State } from '@ttylabs/sigil/signals';

const sheet = `
  .app { flex-direction: column; width: 46; border: round; border-color: gray; padding: 1 }
  .title { font-weight: bold }
  .hint { color: gray }
  .row { padding-left: 1 }
  .row:focus { background-color: blue; color: white }
  .badge { color: cyan }
  .empty { color: gray; font-style: italic }
  .count { color: gray }
`;

const items = new State([
  { id: 1, name: 'parser' },
  { id: 2, name: 'canvas' },
  { id: 3, name: 'layout' },
]);
const showDone = new State(true);
/** How many component bodies have run. The number that does not move. */
const bodies = new State(0);
const ranOne = () => bodies.set(bodies.get() + 1);

/** One row. Built once per item, and kept while that item is in the list. */
function Row({ index, item }) {
  ranOne();
  const label = text('');
  // the row follows its own position without being rebuilt: `index` is an
  // accessor because a row that moved is the same row
  createEffect(() => {
    label.setText(`${index() + 1}. ${item.name}`);
  });
  return box({ class: 'row', focusable: true }, label);
}

let next = 4;

function App() {
  ranOne();
  // the app is the context the body runs under, so the keys are bound here, where
  // the state they change already is, rather than on a router built afterwards
  const app = useApp();
  app.input.bind((event) => {
    const { key } = event;
    if (key.name === 'q') {
      // the app choosing to go, which is a clean exit -- Ctrl-C is runApp()'s
      // own quit key and hands back 130
      event.stop();
      app.exit();
    } else if (key.name === 'space') {
      event.stop();
      showDone.set(!showDone.get());
    } else if (key.name === 'a') {
      event.stop();
      items.set([...items.get(), { id: next, name: `thing ${next}` }]);
      next++;
    } else if (key.name === 'd') {
      event.stop();
      items.set(items.get().slice(0, -1));
    }
  });

  const counter = text('', { class: 'count' });
  createEffect(() => {
    counter.setText(`${items.get().length} items - ${bodies.get()} component bodies have run`);
  });

  onMount(() => {
    // after a frame rather than at the end of the body, because what is worth
    // knowing here is where the component landed -- and during the body there
    // is no answer. `box` is that answer, and it is why this fires when it does
    if (process.env.SIGIL_DEMO_TRACE) {
      console.error(`mounted ${counter.box?.width} columns wide`);
    }
  });

  return box(
    { class: 'app' },
    text('sigil', { class: 'title' }),
    Show({
      children: () =>
        For({
          children: (item, index) => Row({ index, item }),
          each: () => items.get(),
          fallback: () => text('nothing left', { class: 'empty' }),
          props: { 'flex-direction': 'column' },
        }),
      props: { 'flex-direction': 'column' },
      when: () => showDone.get(),
    }),
    counter,
    text('Tab moves, space hides, a adds, d deletes, q quits', { class: 'hint' })
  );
}

// the TTY check, the router, the framework sheet under this one, the alternate
// screen, Ctrl-C, and putting all of it back: `runApp()`. It resolves an exit
// code and leaves the process's to the app, which is this one line -- `q` is a
// clean 0, Ctrl-C is 130, and without a terminal on both sides it refuses with 1
const app = runApp(App, { sheets: [sheet] });
process.exitCode = await app.exited;
if (app.interactive) {
  console.log(`${bodies.get()} component bodies ran, for every frame that was drawn`);
}15:["$","section",null,{"aria-labelledby":"source","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"source","children":"Source"}],["$","figure",null,{"aria-label":"demos/renderer/01-app.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar justify-between","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"demos/renderer/01-app.js"}],["$","$L23",null,{"label":"Copy demos/renderer/01-app.js","text":"$25"}]]}],"$L26"]}]]}]
16:["$","section",null,{"aria-labelledby":"more","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"more","children":"More in the renderer"}],["$","ul",null,{"className":"mt-4 grid gap-x-6 gap-y-1.5 font-mono text-[13px] sm:grid-cols-2","children":[["$","li","01-app",{"children":["$","span",null,{"aria-current":"page","className":"text-fg-strong","children":"app"}]}],["$","li","02-tasks",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/renderer/02-tasks","children":"tasks"}]}],["$","li","03-debug",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/renderer/03-debug","children":"debug"}]}]]}]]}]
17:["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/21zegx2_b0hd1.css","precedence":"next"}]
18:["$","script","script-0",{"src":"/_next/static/chunks/166nq1_isl17h.js","async":true}]
19:["$","$L27",null,{"children":["$","$1f",null,{"name":"Next.MetadataOutlet","children":"$@28"}]}]
22:true
8:300
26:["$","pre",null,{"className":"overflow-x-auto px-5 pt-[18px] pb-[22px] font-mono text-code text-fg-code focus-visible:-outline-offset-2","data-copy-body":"","tabIndex":0,"children":["$","code",null,{"children":[["$","span","0",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}],["$","span","1",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A component runtime: bodies that run once, effects that update in place."}]],"\n"]}],["$","span","2",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","3",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/renderer/01-app.js        <- Tab, space, a/d, q"}]],"\n"]}],["$","span","4",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/renderer/01-app.js | cat  <- refuses: one line on stderr, exit 1"}]],"\n"]}],["$","span","5",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","6",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Everything below the renderer, assembled. A component is a function of props"}]],"\n"]}],["$","span","7",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * that builds elements, and its body runs **once** -- there is no re-render and"}]],"\n"]}],["$","span","8",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * no diff. The reactive parts are `createEffect()`s that write to the node they"}]],"\n"]}],["$","span","9",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * built, so a signal change runs the one effect that reads it, and the frame"}]],"\n"]}],["$","span","10",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * that follows restyles, lays out and paints whatever that disturbed."}]],"\n"]}],["$","span","11",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","12",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Which means the interesting thing to watch is what *does not* happen: the"}]],"\n"]}],["$","span","13",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * counter below prints how many times each component body ran, and those numbers"}]],"\n"]}],["$","span","14",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * never move however much the screen changes."}]],"\n"]}],["$","span","15",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","16",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `Show` and `For` are the tax that charges: an `if` in a body runs once and a"}]],"\n"]}],["$","span","17",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `.map()` builds the list it saw, so a conditional and a list have to be"}]],"\n"]}],["$","span","18",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * components -- they are the only thing that can own a branch and dispose it."}]],"\n"]}],["$","span","19",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}],["$","span","20",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { runApp, useApp } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/app'"}],";"],"\n"]}],"$L29","$L2a","$L2b","$L2c","$L2d","$L2e","$L2f","$L30","$L31","$L32","$L33","$L34","$L35","$L36","$L37","$L38","$L39","$L3a","$L3b","$L3c","$L3d","$L3e","$L3f","$L40","$L41","$L42","$L43","$L44","$L45","$L46","$L47","$L48","$L49","$L4a","$L4b","$L4c","$L4d","$L4e","$L4f","$L50","$L51","$L52","$L53","$L54","$L55","$L56","$L57","$L58","$L59","$L5a","$L5b","$L5c","$L5d","$L5e","$L5f","$L60","$L61","$L62","$L63","$L64","$L65","$L66","$L67","$L68","$L69","$L6a","$L6b","$L6c","$L6d","$L6e","$L6f","$L70","$L71","$L72","$L73","$L74","$L75","$L76","$L77","$L78","$L79","$L7a","$L7b","$L7c","$L7d","$L7e","$L7f","$L80","$L81","$L82","$L83","$L84","$L85","$L86","$L87","$L88","$L89","$L8a","$L8b","$L8c","$L8d","$L8e","$L8f","$L90","$L91","$L92"]}]}]
28:null
8:C
29:["$","span","21",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { box, text } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/element'"}],";"],"\n"]}]
2a:["$","span","22",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createEffect, For, onMount, Show } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/renderer'"}],";"],"\n"]}]
2b:["$","span","23",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { State } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/signals'"}],";"],"\n"]}]
2c:["$","span","24",{"children":[[],"\n"]}]
2d:["$","span","25",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," sheet = ",["$","span","2",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]],"\n"]}]
2e:["$","span","26",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .app { flex-direction: column; width: 46; border: round; border-color: gray; padding: 1 }"}]],"\n"]}]
2f:["$","span","27",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .title { font-weight: bold }"}]],"\n"]}]
30:["$","span","28",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .hint { color: gray }"}]],"\n"]}]
31:["$","span","29",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .row { padding-left: 1 }"}]],"\n"]}]
32:["$","span","30",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .row:focus { background-color: blue; color: white }"}]],"\n"]}]
33:["$","span","31",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .badge { color: cyan }"}]],"\n"]}]
34:["$","span","32",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .empty { color: gray; font-style: italic }"}]],"\n"]}]
35:["$","span","33",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .count { color: gray }"}]],"\n"]}]
36:["$","span","34",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],";"],"\n"]}]
37:["$","span","35",{"children":[[],"\n"]}]
38:["$","span","36",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," items = ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(["],"\n"]}]
39:["$","span","37",{"children":[["  { id: ",["$","span","1",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],", name: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'parser'"}]," },"],"\n"]}]
3a:["$","span","38",{"children":[["  { id: ",["$","span","1",{"style":{"color":"var(--color-syn-number)"},"children":"2"}],", name: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'canvas'"}]," },"],"\n"]}]
3b:["$","span","39",{"children":[["  { id: ",["$","span","1",{"style":{"color":"var(--color-syn-number)"},"children":"3"}],", name: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'layout'"}]," },"],"\n"]}]
3c:["$","span","40",{"children":[["]);"],"\n"]}]
3d:["$","span","41",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," showDone = ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","6",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],");"],"\n"]}]
3e:["$","span","42",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** How many component bodies have run. The number that does not move. */"}]],"\n"]}]
3f:["$","span","43",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," bodies = ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","6",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],");"],"\n"]}]
40:["$","span","44",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"ranOne"}]," = () => bodies.",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(bodies.",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"() + ",["$","span","8",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],");"],"\n"]}]
41:["$","span","45",{"children":[[],"\n"]}]
42:["$","span","46",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** One row. Built once per item, and kept while that item is in the list. */"}]],"\n"]}]
43:["$","span","47",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"Row"}],"({ index, item }) {"],"\n"]}]
44:["$","span","48",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"ranOne"}],"();"],"\n"]}]
45:["$","span","49",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," label = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],");"],"\n"]}]
46:["$","span","50",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the row follows its own position without being rebuilt: `index` is an"}]],"\n"]}]
47:["$","span","51",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// accessor because a row that moved is the same row"}]],"\n"]}]
48:["$","span","52",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => {"],"\n"]}]
49:["$","span","53",{"children":[["    label.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"index"}],"() + ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],"}",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":". "}],"$${","item.name","}",["$","span","13",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
4a:["$","span","54",{"children":[["  });"],"\n"]}]
4b:["$","span","55",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"({ class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'row'"}],", focusable: ",["$","span","7",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}]," }, label);"],"\n"]}]
4c:["$","span","56",{"children":[["}"],"\n"]}]
4d:["$","span","57",{"children":[[],"\n"]}]
4e:["$","span","58",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"let"}]," next = ",["$","span","2",{"style":{"color":"var(--color-syn-number)"},"children":"4"}],";"],"\n"]}]
4f:["$","span","59",{"children":[[],"\n"]}]
50:["$","span","60",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"App"}],"() {"],"\n"]}]
51:["$","span","61",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"ranOne"}],"();"],"\n"]}]
52:["$","span","62",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the app is the context the body runs under, so the keys are bound here, where"}]],"\n"]}]
53:["$","span","63",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the state they change already is, rather than on a router built afterwards"}]],"\n"]}]
54:["$","span","64",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," app = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"useApp"}],"();"],"\n"]}]
55:["$","span","65",{"children":[["  app.input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"bind"}],"((event) => {"],"\n"]}]
56:["$","span","66",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," { key } = event;"],"\n"]}]
57:["$","span","67",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (key.name === ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'q'"}],") {"],"\n"]}]
58:["$","span","68",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the app choosing to go, which is a clean exit -- Ctrl-C is runApp()'s"}]],"\n"]}]
59:["$","span","69",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// own quit key and hands back 130"}]],"\n"]}]
5a:["$","span","70",{"children":[["      event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
5b:["$","span","71",{"children":[["      app.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"exit"}],"();"],"\n"]}]
5c:["$","span","72",{"children":[["    } ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (key.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'space'"}],") {"],"\n"]}]
5d:["$","span","73",{"children":[["      event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
5e:["$","span","74",{"children":[["      showDone.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(!showDone.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"());"],"\n"]}]
5f:["$","span","75",{"children":[["    } ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (key.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'a'"}],") {"],"\n"]}]
60:["$","span","76",{"children":[["      event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
61:["$","span","77",{"children":[["      items.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"([...items.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"(), { id: next, name: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`thing "}],"$${","next","}",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]," }]);"],"\n"]}]
62:["$","span","78",{"children":[["      next++;"],"\n"]}]
63:["$","span","79",{"children":[["    } ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (key.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'d'"}],") {"],"\n"]}]
64:["$","span","80",{"children":[["      event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
65:["$","span","81",{"children":[["      items.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(items.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"().",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"slice"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],", -",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],"));"],"\n"]}]
66:["$","span","82",{"children":[["    }"],"\n"]}]
67:["$","span","83",{"children":[["  });"],"\n"]}]
68:["$","span","84",{"children":[[],"\n"]}]
69:["$","span","85",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," counter = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'count'"}]," });"],"\n"]}]
6a:["$","span","86",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => {"],"\n"]}]
6b:["$","span","87",{"children":[["    counter.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${","items.",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"().length","}",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":" items - "}],"$${","bodies.",["$","span","12",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()","}",["$","span","15",{"style":{"color":"var(--color-syn-string)"},"children":" component bodies have run`"}],");"],"\n"]}]
6c:["$","span","88",{"children":[["  });"],"\n"]}]
6d:["$","span","89",{"children":[[],"\n"]}]
6e:["$","span","90",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"onMount"}],"(() => {"],"\n"]}]
6f:["$","span","91",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// after a frame rather than at the end of the body, because what is worth"}]],"\n"]}]
70:["$","span","92",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// knowing here is where the component landed -- and during the body there"}]],"\n"]}]
71:["$","span","93",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// is no answer. `box` is that answer, and it is why this fires when it does"}]],"\n"]}]
72:["$","span","94",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (process.env.SIGIL_DEMO_TRACE) {"],"\n"]}]
73:["$","span","95",{"children":[["      console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"error"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`mounted "}],"$${","counter.box?.width","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":" columns wide`"}],");"],"\n"]}]
74:["$","span","96",{"children":[["    }"],"\n"]}]
75:["$","span","97",{"children":[["  });"],"\n"]}]
76:["$","span","98",{"children":[[],"\n"]}]
77:["$","span","99",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"("],"\n"]}]
78:["$","span","100",{"children":[["    { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'app'"}]," },"],"\n"]}]
79:["$","span","101",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'sigil'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'title'"}]," }),"],"\n"]}]
7a:["$","span","102",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"Show"}],"({"],"\n"]}]
7b:["$","span","103",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"children"}],": () =>"],"\n"]}]
7c:["$","span","104",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"For"}],"({"],"\n"]}]
7d:["$","span","105",{"children":[["          ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"children"}],": (item, index) => ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"Row"}],"({ index, item }),"],"\n"]}]
7e:["$","span","106",{"children":[["          ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"each"}],": () => items.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"(),"],"\n"]}]
7f:["$","span","107",{"children":[["          ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"fallback"}],": () => ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'nothing left'"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'empty'"}]," }),"],"\n"]}]
80:["$","span","108",{"children":[["          props: { ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'flex-direction'"}],": ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'column'"}]," },"],"\n"]}]
81:["$","span","109",{"children":[["        }),"],"\n"]}]
82:["$","span","110",{"children":[["      props: { ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'flex-direction'"}],": ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'column'"}]," },"],"\n"]}]
83:["$","span","111",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"when"}],": () => showDone.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"(),"],"\n"]}]
84:["$","span","112",{"children":[["    }),"],"\n"]}]
85:["$","span","113",{"children":[["    counter,"],"\n"]}]
86:["$","span","114",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Tab moves, space hides, a adds, d deletes, q quits'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'hint'"}]," })"],"\n"]}]
87:["$","span","115",{"children":[["  );"],"\n"]}]
88:["$","span","116",{"children":[["}"],"\n"]}]
89:["$","span","117",{"children":[[],"\n"]}]
8a:["$","span","118",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the TTY check, the router, the framework sheet under this one, the alternate"}]],"\n"]}]
8b:["$","span","119",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// screen, Ctrl-C, and putting all of it back: `runApp()`. It resolves an exit"}]],"\n"]}]
8c:["$","span","120",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// code and leaves the process's to the app, which is this one line -- `q` is a"}]],"\n"]}]
8d:["$","span","121",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// clean 0, Ctrl-C is 130, and without a terminal on both sides it refuses with 1"}]],"\n"]}]
8e:["$","span","122",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," app = ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"runApp"}],"(App, { sheets: [sheet] });"],"\n"]}]
8f:["$","span","123",{"children":[["process.exitCode = ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," app.exited;"],"\n"]}]
90:["$","span","124",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (app.interactive) {"],"\n"]}]
91:["$","span","125",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${","bodies.",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()","}",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":" component bodies ran, for every frame that was drawn`"}],");"],"\n"]}]
92:["$","span","126",{"children":[["}"],null]}]
c:"$undefined"
a:"$undefined"
6:"$undefined"
21:"$undefined"
1a:"$undefined"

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
d:[["children",{"s":"__PAGE__","h":160,"d":{"r":["$","$2","c",{"children":[["$","div",null,{"className":"flex flex-1 flex-col","children":[["$","div",null,{"className":"relative overflow-hidden border-b border-line ","children":[["$","$L10",null,{"variant":"sweep"}],["$","div",null,{"className":"layout-page relative flex flex-col gap-4 pt-9 pb-10 sm:pt-12 sm:pb-12","children":[["$","nav",null,{"aria-label":"Breadcrumb","children":["$","ol",null,{"className":"flex flex-wrap items-center gap-x-1.5 font-mono text-[13px] text-fg-body","children":[["$","li","Examples",{"className":"flex items-center gap-x-1.5","children":[null,["$","$L11",null,{"href":"/examples","className":"hover:text-brand","children":"Examples"}]]}],["$","li","The renderer",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","$L11",null,{"href":"/examples#demos-renderer","className":"hover:text-brand","children":"The renderer"}]]}],["$","li","tasks",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","span",null,{"aria-current":"page","children":"tasks"}]]}]]}]}],[["$","h1",null,{"className":"font-mono text-[30px] leading-[1.1] font-bold tracking-[-0.02em] break-words text-fg-strong sm:text-[44px]","children":"tasks"}],["$","p",null,{"className":"lede-docs max-w-[40em]","children":[["$","$2","0",{"children":"A list that holds state while it is on screen, and keeps it through a move."}]]}],["$","p",null,{"className":"flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-fg-body","children":[["$","code",null,{"className":"font-mono","children":"demos/renderer/02-tasks.js"}],["$","a",null,{"className":"text-link hover:text-brand","href":"https://github.com/ttylabs/sigil/blob/main/demos/renderer/02-tasks.js","rel":"noreferrer","target":"_blank","children":"Source on GitHub"}]]}]]]}]]}],["$","div",null,{"className":"layout-page pb-24","children":["$","div",null,{"className":"max-w-[820px]","children":[["$","section",null,{"aria-labelledby":"what","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"what","children":"What it shows"}],["$","div",null,{"className":"mt-4","children":["$","div",null,{"className":"prose-sigil min-w-0 max-w-[44rem]","children":[["$","p","p-0",{"children":[["$","code","code-0",{"children":"01-app.js"}]," shows what a component runtime ",["$","em","em-0",{"children":"is"}],". This one is the question\nSIG-78 actually asked: whether the explicit control flow signals require --\n",["$","code","code-1",{"children":"Show"}]," and ",["$","code","code-2",{"children":"For"}]," instead of an ",["$","code","code-3",{"children":"if"}]," and a ",["$","code","code-4",{"children":".map()"}]," -- is tolerable in code\nsomebody has to live with, rather than merely defensible in a design document.\nSo it is written the way an app would be written, and the thing to watch is\nwhat survives."]}],"\n",["$","p","p-1",{"children":["Each row owns two pieces of state nothing above it can see: whether its notes\nare expanded, and how many times it has been moved. Neither is in the task\ndata and neither is in a signal the list knows about -- they are a ",["$","code","code-0",{"children":"State"}]," and\na ",["$","code","code-1",{"children":"createEffect"}]," inside the row's own body, which ",["$","code","code-2",{"children":"For"}]," ran once."]}],"\n",["$","p","p-2",{"children":["Reorder a row with ",["$","code","code-0",{"children":"J"}]," and watch all three of those stay with it: the\nexpansion, the move count, and the focus. That is what keyed-by-identity buys\nand the whole reason ",["$","code","code-1",{"children":"For"}]," is not a ",["$","code","code-2",{"children":".map()"}],": the row that moved is the ","$L12","\nrow, so its element, its effects and anything attached to them are left alone.\nPosition keying would rebuild every row below the change, which in a terminal\nmeans the focus ring moving out from under whoever was typing."]}],"\n","$L13","\n","$L14"]}]}]]}],"$L15","$L16","$L17","$L18"]}]}]]}],["$L19","$L1a"],"$L1b"]}],"p":"$@1c","v":null,"s":"$8"}}]]
b:[["children",{"s":{"n":"name","t":"d","k":"02-tasks","s":[]},"h":131168,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@c","v":"$7","s":"$8"},"c":"$Qd"}]]
9:[["children",{"s":{"n":"folder","t":"d","k":"renderer","s":[]},"h":393312,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@a","v":"$7","s":"$8"},"c":"$Qb"}]]
1:[["children",{"s":"examples","h":262208,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@6","v":"$7","s":"$8"},"c":"$Q9"}]]
0:{"t":{"t":{"s":"","h":262160,"c":"$Q1"},"h":{"r":["$","$2","h",{"children":[null,["$","$L1e",null,{"children":[["$","meta","0",{"charSet":"utf-8"}],["$","meta","1",{"name":"viewport","content":"width=device-width, initial-scale=1"}],["$","meta","2",{"name":"theme-color","content":"#0d0915"}]]}],["$","$L20",null,{"children":[["$","div",null,{"hidden":true,"children":["$","$21",null,{"name":"Next.Metadata","children":[["$","title","0",{"children":"tasks · The renderer · sigil"}],["$","meta","1",{"name":"description","content":"A list that holds state while it is on screen, and keeps it through a move."}],["$","meta","2",{"name":"application-name","content":"sigil"}],["$","link","3",{"rel":"manifest","href":"/manifest.webmanifest"}],["$","link","4",{"rel":"canonical","href":"https://sigil.ttylabs.dev/examples/renderer/02-tasks"}],["$","meta","5",{"property":"og:title","content":"tasks · The renderer · sigil"}],["$","meta","6",{"property":"og:description","content":"A list that holds state while it is on screen, and keeps it through a move."}],["$","meta","7",{"property":"og:url","content":"https://sigil.ttylabs.dev/examples/renderer/02-tasks"}],["$","meta","8",{"property":"og:site_name","content":"sigil"}],["$","meta","9",{"property":"og:locale","content":"en_US"}],["$","meta","10",{"property":"og:image","content":"https://sigil.ttylabs.dev/examples/renderer/02-tasks/opengraph-image?31478c84f20f030b"}],["$","meta","11",{"property":"og:image:type","content":"image/png"}],["$","meta","12",{"property":"og:image:width","content":"1200"}],["$","meta","13",{"property":"og:image:height","content":"630"}],["$","meta","14",{"property":"og:image:alt","content":"A sigil demo"}],["$","meta","15",{"property":"og:type","content":"website"}],["$","meta","16",{"name":"twitter:card","content":"summary_large_image"}],["$","meta","17",{"name":"twitter:title","content":"tasks · The renderer · sigil"}],["$","meta","18",{"name":"twitter:description","content":"A list that holds state while it is on screen, and keeps it through a move."}],["$","meta","19",{"name":"twitter:image","content":"https://sigil.ttylabs.dev/examples/renderer/02-tasks/opengraph-image?31478c84f20f030b"}],["$","meta","20",{"name":"twitter:image:alt","content":"A sigil demo"}],["$","meta","21",{"name":"twitter:image:type","content":"image/png"}],["$","meta","22",{"name":"twitter:image:width","content":"1200"}],["$","meta","23",{"name":"twitter:image:height","content":"630"}],["$","link","24",{"rel":"icon","href":"/favicon.ico?favicon.3s0lmfzjpnuz8.ico","sizes":"48x48","type":"image/x-icon"}],["$","link","25",{"rel":"icon","href":"/icon.svg?icon.043tsn8hmhm1z.svg","sizes":"any","type":"image/svg+xml"}],["$","link","26",{"rel":"apple-touch-icon","href":"/apple-icon.png?apple-icon.1o1i67hvsz906.png","sizes":"180x180","type":"image/png"}],["$","$L22","27",{}]]}]}],null]}],["$","meta",null,{"name":"next-size-adjust","content":""}]]}],"p":"$@23","v":null,"s":"$8"}},"u":"$@24","b":"upoWMmG-Z4YikkNjvXUfe"}
25:I[32959,["$e","$f"],"CopyButton"]
26:I[35970,["$e","$f"],"RecordingPlayer"]
29:I[48291,["$3"],"OutletBoundary"]
:HL["/_next/static/chunks/21zegx2_b0hd1.css","style"]
12:["$","em","em-0",{"children":"same"}]
13:["$","p","p-3",{"children":["Filter with ",["$","code","code-0",{"children":"f"}]," and the same thing holds for a row that leaves the list and\ncomes back -- except that it does not, and that is the honest half: a row\nfiltered out is ",["$","em","em-0",{"children":"disposed"}],", because ",["$","code","code-1",{"children":"For"}]," keys on the items it was given and a\nrow nothing is asking for is a branch to tear down. Its expansion goes with\nit. ",["$","code","code-2",{"children":"Show"}]," is the same rule one level up, which is why collapsing the whole\nlist loses every expansion at once."]}]
14:["$","p","p-4",{"children":["The panel at the bottom is why this demo exists rather than merely runs. ",["$","code","code-0",{"children":"e"}],"\npicks a task to inspect, and the panel is a ",["$","code","code-1",{"children":"Show"}]," whose ",["$","code","code-2",{"children":"when"}]," produces a\n",["$","em","em-0",{"children":"value"}]," rather than a boolean -- which is the shape anybody writes for a\ndetail pane, an error banner or a selected row. Press ",["$","code","code-3",{"children":"e"}]," on one task and then\non another and the panel follows, because ",["$","code","code-4",{"children":"children"}]," is handed an ",["$","strong","strong-0",{"children":"accessor"}],"\nonto what ",["$","code","code-5",{"children":"when"}]," produced and reads it in an effect. It was handed the value\nitself until this demo was written, and then it did not follow: both tasks are\npresent, so presence never moved, so the branch was never rebuilt, and the\npanel described the first task for the rest of the run. That is the one bug\nSIG-118 turned up, and it was found by writing an app rather than by writing\nthe renderer."]}]
15:["$","section",null,{"aria-labelledby":"run","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"run","children":"Run it"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"The demos import the built package, so build once from a clone of the repository."}],["$","figure",null,{"aria-label":"How to run demos/renderer/02-tasks.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L25",null,{"label":"Copy the commands","text":"pnpm build\nnode demos/renderer/02-tasks.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"pnpm build"]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/renderer/02-tasks.js"]}]]}]]}],[["$","p",null,{"className":"mt-5 text-[15px] leading-[1.6] text-fg-body","children":"The header of the file lists these as well:"}],["$","figure",null,{"aria-label":"More ways to run demos/renderer/02-tasks.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L25",null,{"label":"Copy the commands","text":"node demos/renderer/02-tasks.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/renderer/02-tasks.js",["$","span","2",{"className":"text-dim","children":"      <- needs a terminal; j/k, space, e, x, J/K, f, n, q"}]]}]]}]]}]]]]}]
16:["$","section",null,{"aria-labelledby":"output","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"output","children":"In a terminal"}],[[["$","p",null,{"className":"mt-3 mb-4 text-[15px] leading-[1.6] text-fg-body","children":"This one needs a terminal: it reads keys or the mouse. The recording is the real demo, driven by a script and played back; the screens in it are the ones it drew."}],["$","$L26",null,{"columns":80,"label":"A recording of demos/renderer/02-tasks.js","poster":4.15,"rows":16,"src":"/demo-sessions/renderer/02-tasks.cast"}],["$","p",null,{"className":"mt-6 text-[15px] leading-[1.6] text-fg-body","children":"Without a terminal it says so and stops:"}]],["$","figure",null,{"aria-label":"What node demos/renderer/02-tasks.js printed","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L25",null,{"label":"Copy the commands","text":"node demos/renderer/02-tasks.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],["$","span","1",{"className":"text-dim","children":"node demos/renderer/02-tasks.js"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":["This demo reads keys and draws frames, so it needs a terminal on both sides."]}]]}]]}]]]}]
27:T32aa,/**
 * A list that holds state while it is on screen, and keeps it through a move.
 *
 *   node demos/renderer/02-tasks.js      <- needs a terminal; j/k, space, e, x, J/K, f, n, q
 *
 * `01-app.js` shows what a component runtime *is*. This one is the question
 * SIG-78 actually asked: whether the explicit control flow signals require --
 * `Show` and `For` instead of an `if` and a `.map()` -- is tolerable in code
 * somebody has to live with, rather than merely defensible in a design document.
 * So it is written the way an app would be written, and the thing to watch is
 * what survives.
 *
 * Each row owns two pieces of state nothing above it can see: whether its notes
 * are expanded, and how many times it has been moved. Neither is in the task
 * data and neither is in a signal the list knows about -- they are a `State` and
 * a `createEffect` inside the row's own body, which `For` ran once.
 *
 * Reorder a row with `J` and watch all three of those stay with it: the
 * expansion, the move count, and the focus. That is what keyed-by-identity buys
 * and the whole reason `For` is not a `.map()`: the row that moved is the *same*
 * row, so its element, its effects and anything attached to them are left alone.
 * Position keying would rebuild every row below the change, which in a terminal
 * means the focus ring moving out from under whoever was typing.
 *
 * Filter with `f` and the same thing holds for a row that leaves the list and
 * comes back -- except that it does not, and that is the honest half: a row
 * filtered out is *disposed*, because `For` keys on the items it was given and a
 * row nothing is asking for is a branch to tear down. Its expansion goes with
 * it. `Show` is the same rule one level up, which is why collapsing the whole
 * list loses every expansion at once.
 *
 * The panel at the bottom is why this demo exists rather than merely runs. `e`
 * picks a task to inspect, and the panel is a `Show` whose `when` produces a
 * *value* rather than a boolean -- which is the shape anybody writes for a
 * detail pane, an error banner or a selected row. Press `e` on one task and then
 * on another and the panel follows, because `children` is handed an **accessor**
 * onto what `when` produced and reads it in an effect. It was handed the value
 * itself until this demo was written, and then it did not follow: both tasks are
 * present, so presence never moved, so the branch was never rebuilt, and the
 * panel described the first task for the rest of the run. That is the one bug
 * SIG-118 turned up, and it was found by writing an app rather than by writing
 * the renderer.
 */
import { box, text } from '@ttylabs/sigil/element';
import { createInput, isAbort } from '@ttylabs/sigil/input';
import { createEffect, For, onCleanup, render, Show } from '@ttylabs/sigil/renderer';
import { State } from '@ttylabs/sigil/signals';
import { Cascade, parseStylesheet } from '@ttylabs/sigil/style';

// both sides, which is the rule `demos/terminal/01-capabilities.js` is written
// down for: `createInput()` refuses to exist unless stdin *and* the terminal's
// output are terminals, because the keys arrive on one and the frame is drawn to
// the other. Asking only about stdin let `| cat` through *from a terminal*, where
// stdin is a TTY and stdout is a pipe, and what reached the screen was half a
// frame and then an `InputError` stack over a minified module
if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.log('This demo reads keys and draws frames, so it needs a terminal on both sides.');
  process.exit(0);
}

const sheet = parseStylesheet(`
  .app { flex-direction: column; width: 56; border: round; border-color: gray; padding: 1 }
  .head { font-weight: bold }
  .tally { color: gray }
  .hint { color: gray }
  .rows { flex-direction: column }
  .task { flex-direction: column; padding-left: 1 }
  .line { }
  .task:focus .title { color: cyan; font-weight: bold }
  .task:focus .mark { color: cyan }
  .mark { padding-right: 1 }
  .done .title { color: gray; text-decoration: strikethrough }
  .notes { flex-direction: column; padding-left: 4 }
  .note { color: gray; font-style: italic }
  .moves { color: magenta; padding-left: 1 }
  .empty { color: gray; font-style: italic; padding-left: 1 }
  .panel { flex-direction: column; border: single; border-color: yellow; padding-left: 1 }
  .panel-title { color: yellow; font-weight: bold }
  .panel-note { color: gray }
`);

/** The data. Rows are keyed on these objects, so they are never replaced. */
const tasks = new State([
  { done: true, notes: ['the multi-pass walk', 'and the registries'], title: 'write the parser' },
  { done: false, notes: ['80 columns', 'then a theme'], title: 'draw the help screen' },
  { done: false, notes: ['keyed, so a move keeps the row'], title: 'port the component set' },
  { done: false, notes: [], title: 'ship 1.0' },
]);

const FILTERS = ['all', 'open', 'done'];
const filter = new State('all');
/** Collapsing the list wholesale, which is what the outer `Show` is for. */
const listOpen = new State(true);
/**
 * The task the panel is describing, or nothing.
 *
 * A `Show` over this is the shape that found the bug: moving from one task to
 * another is a value change with no presence change, so the branch is kept --
 * which is only correct because `children` is handed an accessor.
 */
const inspecting = new State(undefined);

/** Read by `For`, so a filter change is a reconcile rather than a rebuild. */
function visible() {
  const mode = filter.get();
  return tasks.get().filter((task) => mode === 'all' || (mode === 'done') === task.done);
}

/**
 * Moves a task, and says whether it went anywhere.
 *
 * @param task - The task to move.
 * @param by - How far, in list positions.
 * @returns Whether the list changed.
 */
function move(task, by) {
  const list = [...tasks.get()];
  const at = list.indexOf(task);
  const to = at + by;
  if (at === -1 || to < 0 || to >= list.length) {
    return false;
  }
  list.splice(to, 0, ...list.splice(at, 1));
  tasks.set(list);
  return true;
}

/**
 * One task. Built once per task object, and kept while that object is in the
 * list -- whatever the list does to its order.
 *
 * @param item - The task.
 * @param index - Where it currently sits, as an accessor: a row that moved is
 *   the same row, so it is told its new position rather than rebuilt at it.
 * @returns The row.
 */
function Task(item, index) {
  /** Row-local, and the point of the demo: nothing above can see either. */
  const expanded = new State(false);
  const moves = new State(0);

  const title = text('', { class: 'title' });
  const mark = text('', { class: 'mark' });
  const moved = text('', { class: 'moves' });

  createEffect(() => {
    title.setText(`${index() + 1}. ${item.title}`);
  });
  // two effects over one row rather than one over both, because they read
  // different things: the title follows the position, the mark follows `done`.
  // A signal change runs the one effect that read it
  createEffect(() => {
    mark.setText(tasks.get().includes(item) && item.done ? '[x]' : '[ ]');
  });
  createEffect(() => {
    const count = moves.get();
    moved.setText(count === 0 ? '' : `moved ${count}x`);
  });

  // a row that goes away says so, which is the branch being disposed -- and is
  // how an app cancels whatever the row had in flight
  onCleanup(() => {
    if (process.env.SIGIL_DEMO_TRACE) {
      console.error(`disposed: ${item.title}`);
    }
  });

  const row = box({ class: 'task', focusable: true });
  row.append(
    box({ class: 'line' }, mark, title, moved),
    // the notes hang off the row's *own* state, so expanding one row says
    // nothing about any other. Each wrapper is told the layout the branch would
    // have had and *only* that, which is the tax every `Show` and `For` charges
    // here: `.notes` carries the indent, so it goes on exactly one of the two.
    // It was on both for a review round, and the notes were indented twice
    Show({
      children: () =>
        For({
          children: (note) => text(`- ${note}`, { class: 'note' }),
          each: () => item.notes,
          // a task with no notes still has something to say, so that `space`
          // is never a key that does nothing
          fallback: () => text('(no notes)', { class: 'note' }),
          props: { class: 'notes' },
        }),
      props: { 'flex-direction': 'column' },
      when: () => expanded.get(),
    })
  );

  createEffect(() => {
    row.toggleClass('done', tasks.get().includes(item) && item.done);
  });

  row.onKey = (event) => {
    const { key } = event;
    if (key.name === 'space') {
      event.stop();
      expanded.set(!expanded.get());
    } else if (key.name === 'e') {
      event.stop();
      // one truthy value replacing another, which is the case the panel's
      // `Show` is here to keep honest
      inspecting.set(inspecting.get() === item ? undefined : item);
    } else if (key.name === 'x') {
      event.stop();
      item.done = !item.done;
      // the data is not a signal, so say what changed: the array identity is
      // what the effects above are watching
      tasks.set([...tasks.get()]);
    } else if (key.sequence === 'J' || key.sequence === 'K') {
      event.stop();
      // counted only where the list changed, or the row at an end reports a
      // move it did not make -- and the whole point of the counter is that it
      // is a true record of what happened to *this* row
      if (move(item, key.sequence === 'J' ? 1 : -1)) {
        moves.set(moves.get() + 1);
      }
    }
  };

  return row;
}

function App() {
  const tally = text('', { class: 'tally' });
  createEffect(() => {
    const list = tasks.get();
    const open = list.filter((task) => !task.done).length;
    tally.setText(`${open} of ${list.length} open - filter: ${filter.get()}`);
  });

  return box(
    { class: 'app' },
    box({ class: 'line' }, text('tasks', { class: 'head' })),
    tally,
    // collapsing the list disposes every row, which is what `Show` means: a
    // hidden branch is still a branch, so it is not hidden, it is gone
    Show({
      children: () =>
        For({
          children: Task,
          each: visible,
          fallback: () => text('nothing matches this filter', { class: 'empty' }),
          props: { class: 'rows' },
        }),
      fallback: () => text('list collapsed', { class: 'empty' }),
      props: { class: 'rows' },
      when: () => listOpen.get(),
    }),
    // a detail pane over a value rather than a boolean. `task` is an accessor,
    // so the one effect below is what makes the panel follow a different task
    // without the branch -- and anything it held -- being thrown away
    Show({
      children: (task) => {
        const title = text('', { class: 'panel-title' });
        const note = text('', { class: 'panel-note' });
        createEffect(() => {
          title.setText(task().title);
        });
        createEffect(() => {
          const count = task().notes.length;
          note.setText(`${count} note${count === 1 ? '' : 's'} - e again to close`);
        });
        return box({ class: 'panel' }, title, note);
      },
      props: { class: 'rows' },
      when: () => inspecting.get(),
    }),
    text('j/k move  space notes  e inspect  x done  J/K reorder  f filter  n collapse  q quit', {
      class: 'hint',
    })
  );
}

const view = render(App, { cascade: new Cascade([sheet]) });
const input = createInput({ root: view.root });

input.bind((event) => {
  const { key } = event;
  if (isAbort(key) || key.name === 'q') {
    event.stop();
    view.dispose();
    input.stop();
    process.exit(0);
  }

  // the rows claim what is theirs first, so these only ever see what is left
  if (key.name === 'j') {
    event.stop();
    input.focus.next();
  } else if (key.name === 'k') {
    event.stop();
    input.focus.previous();
  } else if (key.name === 'f') {
    event.stop();
    filter.set(FILTERS[(FILTERS.indexOf(filter.get()) + 1) % FILTERS.length]);
  } else if (key.name === 'n') {
    event.stop();
    const open = !listOpen.get();
    listOpen.set(open);
    // collapsing disposes every row, so the focus goes with them -- and nothing
    // focused is a legitimate state the ring will not repair, since the element
    // it would repair *to* is exactly what has gone. So an app that collapses
    // focusable content has to put the focus back itself, or the next keystroke
    // reaches the bindings and nowhere else
    if (open) {
      // and the frame has to be forced first, which is the friction worth
      // knowing: `listOpen.set()` only *marks* the branch stale, so the rows do
      // not exist until a frame has settled -- and `focusables()` walks the
      // tree, so focusing before that walks a tree with no rows in it and
      // lands on nothing
      view.frame();
      input.focus.next();
    }
  }
});

input.focus.next();17:["$","section",null,{"aria-labelledby":"source","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"source","children":"Source"}],["$","figure",null,{"aria-label":"demos/renderer/02-tasks.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar justify-between","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"demos/renderer/02-tasks.js"}],["$","$L25",null,{"label":"Copy demos/renderer/02-tasks.js","text":"$27"}]]}],"$L28"]}]]}]
18:["$","section",null,{"aria-labelledby":"more","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"more","children":"More in the renderer"}],["$","ul",null,{"className":"mt-4 grid gap-x-6 gap-y-1.5 font-mono text-[13px] sm:grid-cols-2","children":[["$","li","01-app",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/renderer/01-app","children":"app"}]}],["$","li","02-tasks",{"children":["$","span",null,{"aria-current":"page","className":"text-fg-strong","children":"tasks"}]}],["$","li","03-debug",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/renderer/03-debug","children":"debug"}]}]]}]]}]
19:["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/21zegx2_b0hd1.css","precedence":"next"}]
1a:["$","script","script-0",{"src":"/_next/static/chunks/166nq1_isl17h.js","async":true}]
1b:["$","$L29",null,{"children":["$","$21",null,{"name":"Next.MetadataOutlet","children":"$@2a"}]}]
24:true
8:300
28:["$","pre",null,{"className":"overflow-x-auto px-5 pt-[18px] pb-[22px] font-mono text-code text-fg-code focus-visible:-outline-offset-2","data-copy-body":"","tabIndex":0,"children":["$","code",null,{"children":[["$","span","0",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}],["$","span","1",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A list that holds state while it is on screen, and keeps it through a move."}]],"\n"]}],["$","span","2",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","3",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/renderer/02-tasks.js      <- needs a terminal; j/k, space, e, x, J/K, f, n, q"}]],"\n"]}],["$","span","4",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","5",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `01-app.js` shows what a component runtime *is*. This one is the question"}]],"\n"]}],["$","span","6",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * SIG-78 actually asked: whether the explicit control flow signals require --"}]],"\n"]}],["$","span","7",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `Show` and `For` instead of an `if` and a `.map()` -- is tolerable in code"}]],"\n"]}],["$","span","8",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * somebody has to live with, rather than merely defensible in a design document."}]],"\n"]}],["$","span","9",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * So it is written the way an app would be written, and the thing to watch is"}]],"\n"]}],["$","span","10",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * what survives."}]],"\n"]}],["$","span","11",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","12",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Each row owns two pieces of state nothing above it can see: whether its notes"}]],"\n"]}],["$","span","13",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * are expanded, and how many times it has been moved. Neither is in the task"}]],"\n"]}],["$","span","14",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * data and neither is in a signal the list knows about -- they are a `State` and"}]],"\n"]}],["$","span","15",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * a `createEffect` inside the row's own body, which `For` ran once."}]],"\n"]}],["$","span","16",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","17",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Reorder a row with `J` and watch all three of those stay with it: the"}]],"\n"]}],["$","span","18",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * expansion, the move count, and the focus. That is what keyed-by-identity buys"}]],"\n"]}],["$","span","19",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * and the whole reason `For` is not a `.map()`: the row that moved is the *same*"}]],"\n"]}],["$","span","20",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * row, so its element, its effects and anything attached to them are left alone."}]],"\n"]}],"$L2b","$L2c","$L2d","$L2e","$L2f","$L30","$L31","$L32","$L33","$L34","$L35","$L36","$L37","$L38","$L39","$L3a","$L3b","$L3c","$L3d","$L3e","$L3f","$L40","$L41","$L42","$L43","$L44","$L45","$L46","$L47","$L48","$L49","$L4a","$L4b","$L4c","$L4d","$L4e","$L4f","$L50","$L51","$L52","$L53","$L54","$L55","$L56","$L57","$L58","$L59","$L5a","$L5b","$L5c","$L5d","$L5e","$L5f","$L60","$L61","$L62","$L63","$L64","$L65","$L66","$L67","$L68","$L69","$L6a","$L6b","$L6c","$L6d","$L6e","$L6f","$L70","$L71","$L72","$L73","$L74","$L75","$L76","$L77","$L78","$L79","$L7a","$L7b","$L7c","$L7d","$L7e","$L7f","$L80","$L81","$L82","$L83","$L84","$L85","$L86","$L87","$L88","$L89","$L8a","$L8b","$L8c","$L8d","$L8e","$L8f","$L90","$L91","$L92","$L93","$L94","$L95","$L96","$L97","$L98","$L99","$L9a","$L9b","$L9c","$L9d","$L9e","$L9f","$La0","$La1","$La2","$La3","$La4","$La5","$La6","$La7","$La8","$La9","$Laa","$Lab","$Lac","$Lad","$Lae","$Laf","$Lb0","$Lb1","$Lb2","$Lb3","$Lb4","$Lb5","$Lb6","$Lb7","$Lb8","$Lb9","$Lba","$Lbb","$Lbc","$Lbd","$Lbe","$Lbf","$Lc0","$Lc1","$Lc2","$Lc3","$Lc4","$Lc5","$Lc6","$Lc7","$Lc8","$Lc9","$Lca","$Lcb","$Lcc","$Lcd","$Lce","$Lcf","$Ld0","$Ld1","$Ld2","$Ld3","$Ld4","$Ld5","$Ld6","$Ld7","$Ld8","$Ld9","$Lda","$Ldb","$Ldc","$Ldd","$Lde","$Ldf","$Le0","$Le1","$Le2","$Le3","$Le4","$Le5","$Le6","$Le7","$Le8","$Le9","$Lea","$Leb","$Lec","$Led","$Lee","$Lef","$Lf0","$Lf1","$Lf2","$Lf3","$Lf4","$Lf5","$Lf6","$Lf7","$Lf8","$Lf9","$Lfa","$Lfb","$Lfc","$Lfd","$Lfe","$Lff","$L100","$L101","$L102","$L103","$L104","$L105","$L106","$L107","$L108","$L109","$L10a","$L10b","$L10c","$L10d","$L10e","$L10f","$L110","$L111","$L112","$L113","$L114","$L115","$L116","$L117","$L118","$L119","$L11a","$L11b","$L11c","$L11d","$L11e","$L11f","$L120","$L121","$L122","$L123","$L124","$L125","$L126","$L127","$L128","$L129","$L12a","$L12b","$L12c","$L12d","$L12e","$L12f","$L130","$L131","$L132","$L133","$L134","$L135","$L136","$L137","$L138","$L139","$L13a","$L13b","$L13c","$L13d","$L13e","$L13f","$L140","$L141","$L142","$L143","$L144","$L145","$L146","$L147","$L148","$L149","$L14a","$L14b","$L14c","$L14d","$L14e","$L14f","$L150","$L151","$L152","$L153","$L154"]}]}]
2a:null
8:C
2b:["$","span","21",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Position keying would rebuild every row below the change, which in a terminal"}]],"\n"]}]
2c:["$","span","22",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * means the focus ring moving out from under whoever was typing."}]],"\n"]}]
2d:["$","span","23",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
2e:["$","span","24",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Filter with `f` and the same thing holds for a row that leaves the list and"}]],"\n"]}]
2f:["$","span","25",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * comes back -- except that it does not, and that is the honest half: a row"}]],"\n"]}]
30:["$","span","26",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * filtered out is *disposed*, because `For` keys on the items it was given and a"}]],"\n"]}]
31:["$","span","27",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * row nothing is asking for is a branch to tear down. Its expansion goes with"}]],"\n"]}]
32:["$","span","28",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * it. `Show` is the same rule one level up, which is why collapsing the whole"}]],"\n"]}]
33:["$","span","29",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * list loses every expansion at once."}]],"\n"]}]
34:["$","span","30",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
35:["$","span","31",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * The panel at the bottom is why this demo exists rather than merely runs. `e`"}]],"\n"]}]
36:["$","span","32",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * picks a task to inspect, and the panel is a `Show` whose `when` produces a"}]],"\n"]}]
37:["$","span","33",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * *value* rather than a boolean -- which is the shape anybody writes for a"}]],"\n"]}]
38:["$","span","34",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * detail pane, an error banner or a selected row. Press `e` on one task and then"}]],"\n"]}]
39:["$","span","35",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * on another and the panel follows, because `children` is handed an **accessor**"}]],"\n"]}]
3a:["$","span","36",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * onto what `when` produced and reads it in an effect. It was handed the value"}]],"\n"]}]
3b:["$","span","37",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * itself until this demo was written, and then it did not follow: both tasks are"}]],"\n"]}]
3c:["$","span","38",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * present, so presence never moved, so the branch was never rebuilt, and the"}]],"\n"]}]
3d:["$","span","39",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * panel described the first task for the rest of the run. That is the one bug"}]],"\n"]}]
3e:["$","span","40",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * SIG-118 turned up, and it was found by writing an app rather than by writing"}]],"\n"]}]
3f:["$","span","41",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * the renderer."}]],"\n"]}]
40:["$","span","42",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
41:["$","span","43",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { box, text } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/element'"}],";"],"\n"]}]
42:["$","span","44",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createInput, isAbort } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/input'"}],";"],"\n"]}]
43:["$","span","45",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createEffect, For, onCleanup, render, Show } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/renderer'"}],";"],"\n"]}]
44:["$","span","46",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { State } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/signals'"}],";"],"\n"]}]
45:["$","span","47",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { Cascade, parseStylesheet } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/style'"}],";"],"\n"]}]
46:["$","span","48",{"children":[[],"\n"]}]
47:["$","span","49",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// both sides, which is the rule `demos/terminal/01-capabilities.js` is written"}]],"\n"]}]
48:["$","span","50",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// down for: `createInput()` refuses to exist unless stdin *and* the terminal's"}]],"\n"]}]
49:["$","span","51",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// output are terminals, because the keys arrive on one and the frame is drawn to"}]],"\n"]}]
4a:["$","span","52",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the other. Asking only about stdin let `| cat` through *from a terminal*, where"}]],"\n"]}]
4b:["$","span","53",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// stdin is a TTY and stdout is a pipe, and what reached the screen was half a"}]],"\n"]}]
4c:["$","span","54",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// frame and then an `InputError` stack over a minified module"}]],"\n"]}]
4d:["$","span","55",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (!process.stdin.isTTY || !process.stdout.isTTY) {"],"\n"]}]
4e:["$","span","56",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'This demo reads keys and draws frames, so it needs a terminal on both sides.'"}],");"],"\n"]}]
4f:["$","span","57",{"children":[["  process.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"exit"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],");"],"\n"]}]
50:["$","span","58",{"children":[["}"],"\n"]}]
51:["$","span","59",{"children":[[],"\n"]}]
52:["$","span","60",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," sheet = ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"parseStylesheet"}],"(",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]],"\n"]}]
53:["$","span","61",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .app { flex-direction: column; width: 56; border: round; border-color: gray; padding: 1 }"}]],"\n"]}]
54:["$","span","62",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .head { font-weight: bold }"}]],"\n"]}]
55:["$","span","63",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .tally { color: gray }"}]],"\n"]}]
56:["$","span","64",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .hint { color: gray }"}]],"\n"]}]
57:["$","span","65",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .rows { flex-direction: column }"}]],"\n"]}]
58:["$","span","66",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .task { flex-direction: column; padding-left: 1 }"}]],"\n"]}]
59:["$","span","67",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .line { }"}]],"\n"]}]
5a:["$","span","68",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .task:focus .title { color: cyan; font-weight: bold }"}]],"\n"]}]
5b:["$","span","69",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .task:focus .mark { color: cyan }"}]],"\n"]}]
5c:["$","span","70",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .mark { padding-right: 1 }"}]],"\n"]}]
5d:["$","span","71",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .done .title { color: gray; text-decoration: strikethrough }"}]],"\n"]}]
5e:["$","span","72",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .notes { flex-direction: column; padding-left: 4 }"}]],"\n"]}]
5f:["$","span","73",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .note { color: gray; font-style: italic }"}]],"\n"]}]
60:["$","span","74",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .moves { color: magenta; padding-left: 1 }"}]],"\n"]}]
61:["$","span","75",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .empty { color: gray; font-style: italic; padding-left: 1 }"}]],"\n"]}]
62:["$","span","76",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .panel { flex-direction: column; border: single; border-color: yellow; padding-left: 1 }"}]],"\n"]}]
63:["$","span","77",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .panel-title { color: yellow; font-weight: bold }"}]],"\n"]}]
64:["$","span","78",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .panel-note { color: gray }"}]],"\n"]}]
65:["$","span","79",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
66:["$","span","80",{"children":[[],"\n"]}]
67:["$","span","81",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** The data. Rows are keyed on these objects, so they are never replaced. */"}]],"\n"]}]
68:["$","span","82",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," tasks = ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(["],"\n"]}]
69:["$","span","83",{"children":[["  { done: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],", notes: [",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'the multi-pass walk'"}],", ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'and the registries'"}],"], title: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'write the parser'"}]," },"],"\n"]}]
6a:["$","span","84",{"children":[["  { done: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],", notes: [",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'80 columns'"}],", ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'then a theme'"}],"], title: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'draw the help screen'"}]," },"],"\n"]}]
6b:["$","span","85",{"children":[["  { done: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],", notes: [",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'keyed, so a move keeps the row'"}],"], title: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'port the component set'"}]," },"],"\n"]}]
6c:["$","span","86",{"children":[["  { done: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],", notes: [], title: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'ship 1.0'"}]," },"],"\n"]}]
6d:["$","span","87",{"children":[["]);"],"\n"]}]
6e:["$","span","88",{"children":[[],"\n"]}]
6f:["$","span","89",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," FILTERS = [",["$","span","2",{"style":{"color":"var(--color-syn-string)"},"children":"'all'"}],", ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'open'"}],", ",["$","span","6",{"style":{"color":"var(--color-syn-string)"},"children":"'done'"}],"];"],"\n"]}]
70:["$","span","90",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," filter = ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","6",{"style":{"color":"var(--color-syn-string)"},"children":"'all'"}],");"],"\n"]}]
71:["$","span","91",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Collapsing the list wholesale, which is what the outer `Show` is for. */"}]],"\n"]}]
72:["$","span","92",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," listOpen = ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","6",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],");"],"\n"]}]
73:["$","span","93",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}]
74:["$","span","94",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * The task the panel is describing, or nothing."}]],"\n"]}]
75:["$","span","95",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
76:["$","span","96",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A `Show` over this is the shape that found the bug: moving from one task to"}]],"\n"]}]
77:["$","span","97",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * another is a value change with no presence change, so the branch is kept --"}]],"\n"]}]
78:["$","span","98",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * which is only correct because `children` is handed an accessor."}]],"\n"]}]
79:["$","span","99",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
7a:["$","span","100",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," inspecting = ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","6",{"style":{"color":"var(--color-syn-keyword)"},"children":"undefined"}],");"],"\n"]}]
7b:["$","span","101",{"children":[[],"\n"]}]
7c:["$","span","102",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Read by `For`, so a filter change is a reconcile rather than a rebuild. */"}]],"\n"]}]
7d:["$","span","103",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"visible"}],"() {"],"\n"]}]
7e:["$","span","104",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," mode = filter.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"();"],"\n"]}]
7f:["$","span","105",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," tasks.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"().",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"filter"}],"((task) => mode === ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'all'"}]," || (mode === ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'done'"}],") === task.done);"],"\n"]}]
80:["$","span","106",{"children":[["}"],"\n"]}]
81:["$","span","107",{"children":[[],"\n"]}]
82:["$","span","108",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}]
83:["$","span","109",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Moves a task, and says whether it went anywhere."}]],"\n"]}]
84:["$","span","110",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
85:["$","span","111",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * "}],["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-keyword)"},"children":"@param"}],["$","span","2",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" task - The task to move."}]],"\n"]}]
86:["$","span","112",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * "}],["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-keyword)"},"children":"@param"}],["$","span","2",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" by - How far, in list positions."}]],"\n"]}]
87:["$","span","113",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * "}],["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-keyword)"},"children":"@returns"}],["$","span","2",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" Whether the list changed."}]],"\n"]}]
88:["$","span","114",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
89:["$","span","115",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"move"}],"(task, by) {"],"\n"]}]
8a:["$","span","116",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," list = [...tasks.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()];"],"\n"]}]
8b:["$","span","117",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," at = list.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"indexOf"}],"(task);"],"\n"]}]
8c:["$","span","118",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," to = at + by;"],"\n"]}]
8d:["$","span","119",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (at === -",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"1"}]," || to < ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"0"}]," || to >= list.length) {"],"\n"]}]
8e:["$","span","120",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],";"],"\n"]}]
8f:["$","span","121",{"children":[["  }"],"\n"]}]
90:["$","span","122",{"children":[["  list.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"splice"}],"(to, ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],", ...list.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"splice"}],"(at, ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],"));"],"\n"]}]
91:["$","span","123",{"children":[["  tasks.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(list);"],"\n"]}]
92:["$","span","124",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],";"],"\n"]}]
93:["$","span","125",{"children":[["}"],"\n"]}]
94:["$","span","126",{"children":[[],"\n"]}]
95:["$","span","127",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}]
96:["$","span","128",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * One task. Built once per task object, and kept while that object is in the"}]],"\n"]}]
97:["$","span","129",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * list -- whatever the list does to its order."}]],"\n"]}]
98:["$","span","130",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
99:["$","span","131",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * "}],["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-keyword)"},"children":"@param"}],["$","span","2",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" item - The task."}]],"\n"]}]
9a:["$","span","132",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * "}],["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-keyword)"},"children":"@param"}],["$","span","2",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" index - Where it currently sits, as an accessor: a row that moved is"}]],"\n"]}]
9b:["$","span","133",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   the same row, so it is told its new position rather than rebuilt at it."}]],"\n"]}]
9c:["$","span","134",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * "}],["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-keyword)"},"children":"@returns"}],["$","span","2",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" The row."}]],"\n"]}]
9d:["$","span","135",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
9e:["$","span","136",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"Task"}],"(item, index) {"],"\n"]}]
9f:["$","span","137",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Row-local, and the point of the demo: nothing above can see either. */"}]],"\n"]}]
a0:["$","span","138",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," expanded = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],");"],"\n"]}]
a1:["$","span","139",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," moves = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],");"],"\n"]}]
a2:["$","span","140",{"children":[[],"\n"]}]
a3:["$","span","141",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," title = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'title'"}]," });"],"\n"]}]
a4:["$","span","142",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," mark = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'mark'"}]," });"],"\n"]}]
a5:["$","span","143",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," moved = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'moves'"}]," });"],"\n"]}]
a6:["$","span","144",{"children":[[],"\n"]}]
a7:["$","span","145",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => {"],"\n"]}]
a8:["$","span","146",{"children":[["    title.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"index"}],"() + ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],"}",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":". "}],"$${","item.title","}",["$","span","13",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
a9:["$","span","147",{"children":[["  });"],"\n"]}]
aa:["$","span","148",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// two effects over one row rather than one over both, because they read"}]],"\n"]}]
ab:["$","span","149",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// different things: the title follows the position, the mark follows `done`."}]],"\n"]}]
ac:["$","span","150",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// A signal change runs the one effect that read it"}]],"\n"]}]
ad:["$","span","151",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => {"],"\n"]}]
ae:["$","span","152",{"children":[["    mark.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(tasks.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"().",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"includes"}],"(item) && item.done ? ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'[x]'"}]," : ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'[ ]'"}],");"],"\n"]}]
af:["$","span","153",{"children":[["  });"],"\n"]}]
b0:["$","span","154",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => {"],"\n"]}]
b1:["$","span","155",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," count = moves.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"();"],"\n"]}]
b2:["$","span","156",{"children":[["    moved.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(count === ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"0"}]," ? ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}]," : ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"`moved "}],"$${","count","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"x`"}],");"],"\n"]}]
b3:["$","span","157",{"children":[["  });"],"\n"]}]
b4:["$","span","158",{"children":[[],"\n"]}]
b5:["$","span","159",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// a row that goes away says so, which is the branch being disposed -- and is"}]],"\n"]}]
b6:["$","span","160",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// how an app cancels whatever the row had in flight"}]],"\n"]}]
b7:["$","span","161",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"onCleanup"}],"(() => {"],"\n"]}]
b8:["$","span","162",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (process.env.SIGIL_DEMO_TRACE) {"],"\n"]}]
b9:["$","span","163",{"children":[["      console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"error"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`disposed: "}],"$${","item.title","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
ba:["$","span","164",{"children":[["    }"],"\n"]}]
bb:["$","span","165",{"children":[["  });"],"\n"]}]
bc:["$","span","166",{"children":[[],"\n"]}]
bd:["$","span","167",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," row = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"({ class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'task'"}],", focusable: ",["$","span","7",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}]," });"],"\n"]}]
be:["$","span","168",{"children":[["  row.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"append"}],"("],"\n"]}]
bf:["$","span","169",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"({ class: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'line'"}]," }, mark, title, moved),"],"\n"]}]
c0:["$","span","170",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the notes hang off the row's *own* state, so expanding one row says"}]],"\n"]}]
c1:["$","span","171",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// nothing about any other. Each wrapper is told the layout the branch would"}]],"\n"]}]
c2:["$","span","172",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// have had and *only* that, which is the tax every `Show` and `For` charges"}]],"\n"]}]
c3:["$","span","173",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// here: `.notes` carries the indent, so it goes on exactly one of the two."}]],"\n"]}]
c4:["$","span","174",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// It was on both for a review round, and the notes were indented twice"}]],"\n"]}]
c5:["$","span","175",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"Show"}],"({"],"\n"]}]
c6:["$","span","176",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"children"}],": () =>"],"\n"]}]
c7:["$","span","177",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"For"}],"({"],"\n"]}]
c8:["$","span","178",{"children":[["          ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"children"}],": (note) => ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`- "}],"$${","note","}",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],", { class: ",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"'note'"}]," }),"],"\n"]}]
c9:["$","span","179",{"children":[["          ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"each"}],": () => item.notes,"],"\n"]}]
ca:["$","span","180",{"children":[["          ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// a task with no notes still has something to say, so that `space`"}]],"\n"]}]
cb:["$","span","181",{"children":[["          ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// is never a key that does nothing"}]],"\n"]}]
cc:["$","span","182",{"children":[["          ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"fallback"}],": () => ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'(no notes)'"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'note'"}]," }),"],"\n"]}]
cd:["$","span","183",{"children":[["          props: { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'notes'"}]," },"],"\n"]}]
ce:["$","span","184",{"children":[["        }),"],"\n"]}]
cf:["$","span","185",{"children":[["      props: { ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'flex-direction'"}],": ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'column'"}]," },"],"\n"]}]
d0:["$","span","186",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"when"}],": () => expanded.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"(),"],"\n"]}]
d1:["$","span","187",{"children":[["    })"],"\n"]}]
d2:["$","span","188",{"children":[["  );"],"\n"]}]
d3:["$","span","189",{"children":[[],"\n"]}]
d4:["$","span","190",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => {"],"\n"]}]
d5:["$","span","191",{"children":[["    row.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"toggleClass"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'done'"}],", tasks.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"().",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"includes"}],"(item) && item.done);"],"\n"]}]
d6:["$","span","192",{"children":[["  });"],"\n"]}]
d7:["$","span","193",{"children":[[],"\n"]}]
d8:["$","span","194",{"children":[["  row.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"onKey"}]," = (event) => {"],"\n"]}]
d9:["$","span","195",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," { key } = event;"],"\n"]}]
da:["$","span","196",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (key.name === ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'space'"}],") {"],"\n"]}]
db:["$","span","197",{"children":[["      event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
dc:["$","span","198",{"children":[["      expanded.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(!expanded.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"());"],"\n"]}]
dd:["$","span","199",{"children":[["    } ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (key.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'e'"}],") {"],"\n"]}]
de:["$","span","200",{"children":[["      event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
df:["$","span","201",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// one truthy value replacing another, which is the case the panel's"}]],"\n"]}]
e0:["$","span","202",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// `Show` is here to keep honest"}]],"\n"]}]
e1:["$","span","203",{"children":[["      inspecting.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(inspecting.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"() === item ? ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"undefined"}]," : item);"],"\n"]}]
e2:["$","span","204",{"children":[["    } ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (key.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'x'"}],") {"],"\n"]}]
e3:["$","span","205",{"children":[["      event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
e4:["$","span","206",{"children":[["      item.done = !item.done;"],"\n"]}]
e5:["$","span","207",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the data is not a signal, so say what changed: the array identity is"}]],"\n"]}]
e6:["$","span","208",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// what the effects above are watching"}]],"\n"]}]
e7:["$","span","209",{"children":[["      tasks.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"([...tasks.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()]);"],"\n"]}]
e8:["$","span","210",{"children":[["    } ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (key.sequence === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'J'"}]," || key.sequence === ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'K'"}],") {"],"\n"]}]
e9:["$","span","211",{"children":[["      event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
ea:["$","span","212",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// counted only where the list changed, or the row at an end reports a"}]],"\n"]}]
eb:["$","span","213",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// move it did not make -- and the whole point of the counter is that it"}]],"\n"]}]
ec:["$","span","214",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// is a true record of what happened to *this* row"}]],"\n"]}]
ed:["$","span","215",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"move"}],"(item, key.sequence === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'J'"}]," ? ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"1"}]," : -",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],")) {"],"\n"]}]
ee:["$","span","216",{"children":[["        moves.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(moves.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"() + ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],");"],"\n"]}]
ef:["$","span","217",{"children":[["      }"],"\n"]}]
f0:["$","span","218",{"children":[["    }"],"\n"]}]
f1:["$","span","219",{"children":[["  };"],"\n"]}]
f2:["$","span","220",{"children":[[],"\n"]}]
f3:["$","span","221",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," row;"],"\n"]}]
f4:["$","span","222",{"children":[["}"],"\n"]}]
f5:["$","span","223",{"children":[[],"\n"]}]
f6:["$","span","224",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"App"}],"() {"],"\n"]}]
f7:["$","span","225",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," tally = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'tally'"}]," });"],"\n"]}]
f8:["$","span","226",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => {"],"\n"]}]
f9:["$","span","227",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," list = tasks.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"();"],"\n"]}]
fa:["$","span","228",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," open = list.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"filter"}],"((task) => !task.done).length;"],"\n"]}]
fb:["$","span","229",{"children":[["    tally.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${","open","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":" of "}],"$${","list.length","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":" open - filter: "}],"$${","filter.",["$","span","14",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()","}",["$","span","17",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
fc:["$","span","230",{"children":[["  });"],"\n"]}]
fd:["$","span","231",{"children":[[],"\n"]}]
fe:["$","span","232",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"("],"\n"]}]
ff:["$","span","233",{"children":[["    { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'app'"}]," },"],"\n"]}]
100:["$","span","234",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"({ class: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'line'"}]," }, ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'tasks'"}],", { class: ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'head'"}]," })),"],"\n"]}]
101:["$","span","235",{"children":[["    tally,"],"\n"]}]
102:["$","span","236",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// collapsing the list disposes every row, which is what `Show` means: a"}]],"\n"]}]
103:["$","span","237",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// hidden branch is still a branch, so it is not hidden, it is gone"}]],"\n"]}]
104:["$","span","238",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"Show"}],"({"],"\n"]}]
105:["$","span","239",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"children"}],": () =>"],"\n"]}]
106:["$","span","240",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"For"}],"({"],"\n"]}]
107:["$","span","241",{"children":[["          children: Task,"],"\n"]}]
108:["$","span","242",{"children":[["          each: visible,"],"\n"]}]
109:["$","span","243",{"children":[["          ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"fallback"}],": () => ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'nothing matches this filter'"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'empty'"}]," }),"],"\n"]}]
10a:["$","span","244",{"children":[["          props: { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'rows'"}]," },"],"\n"]}]
10b:["$","span","245",{"children":[["        }),"],"\n"]}]
10c:["$","span","246",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"fallback"}],": () => ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'list collapsed'"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'empty'"}]," }),"],"\n"]}]
10d:["$","span","247",{"children":[["      props: { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'rows'"}]," },"],"\n"]}]
10e:["$","span","248",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"when"}],": () => listOpen.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"(),"],"\n"]}]
10f:["$","span","249",{"children":[["    }),"],"\n"]}]
110:["$","span","250",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// a detail pane over a value rather than a boolean. `task` is an accessor,"}]],"\n"]}]
111:["$","span","251",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// so the one effect below is what makes the panel follow a different task"}]],"\n"]}]
112:["$","span","252",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// without the branch -- and anything it held -- being thrown away"}]],"\n"]}]
113:["$","span","253",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"Show"}],"({"],"\n"]}]
114:["$","span","254",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"children"}],": (task) => {"],"\n"]}]
115:["$","span","255",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," title = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'panel-title'"}]," });"],"\n"]}]
116:["$","span","256",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," note = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'panel-note'"}]," });"],"\n"]}]
117:["$","span","257",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => {"],"\n"]}]
118:["$","span","258",{"children":[["          title.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"task"}],"().title);"],"\n"]}]
119:["$","span","259",{"children":[["        });"],"\n"]}]
11a:["$","span","260",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => {"],"\n"]}]
11b:["$","span","261",{"children":[["          ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," count = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"task"}],"().notes.length;"],"\n"]}]
11c:["$","span","262",{"children":[["          note.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${","count","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":" note"}],"$${","count === ",["$","span","10",{"style":{"color":"var(--color-syn-number)"},"children":"1"}]," ? ",["$","span","12",{"style":{"color":"var(--color-syn-string)"},"children":"''"}]," : ",["$","span","14",{"style":{"color":"var(--color-syn-string)"},"children":"'s'"}],"}",["$","span","16",{"style":{"color":"var(--color-syn-string)"},"children":" - e again to close`"}],");"],"\n"]}]
11d:["$","span","263",{"children":[["        });"],"\n"]}]
11e:["$","span","264",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"({ class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'panel'"}]," }, title, note);"],"\n"]}]
11f:["$","span","265",{"children":[["      },"],"\n"]}]
120:["$","span","266",{"children":[["      props: { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'rows'"}]," },"],"\n"]}]
121:["$","span","267",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"when"}],": () => inspecting.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"(),"],"\n"]}]
122:["$","span","268",{"children":[["    }),"],"\n"]}]
123:["$","span","269",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'j/k move  space notes  e inspect  x done  J/K reorder  f filter  n collapse  q quit'"}],", {"],"\n"]}]
124:["$","span","270",{"children":[["      class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'hint'"}],","],"\n"]}]
125:["$","span","271",{"children":[["    })"],"\n"]}]
126:["$","span","272",{"children":[["  );"],"\n"]}]
127:["$","span","273",{"children":[["}"],"\n"]}]
128:["$","span","274",{"children":[[],"\n"]}]
129:["$","span","275",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," view = ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"render"}],"(App, { cascade: ",["$","span","4",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"Cascade"}],"([sheet]) });"],"\n"]}]
12a:["$","span","276",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," input = ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"createInput"}],"({ root: view.root });"],"\n"]}]
12b:["$","span","277",{"children":[[],"\n"]}]
12c:["$","span","278",{"children":[["input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"bind"}],"((event) => {"],"\n"]}]
12d:["$","span","279",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," { key } = event;"],"\n"]}]
12e:["$","span","280",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"isAbort"}],"(key) || key.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'q'"}],") {"],"\n"]}]
12f:["$","span","281",{"children":[["    event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
130:["$","span","282",{"children":[["    view.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"dispose"}],"();"],"\n"]}]
131:["$","span","283",{"children":[["    input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
132:["$","span","284",{"children":[["    process.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"exit"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],");"],"\n"]}]
133:["$","span","285",{"children":[["  }"],"\n"]}]
134:["$","span","286",{"children":[[],"\n"]}]
135:["$","span","287",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the rows claim what is theirs first, so these only ever see what is left"}]],"\n"]}]
136:["$","span","288",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (key.name === ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'j'"}],") {"],"\n"]}]
137:["$","span","289",{"children":[["    event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
138:["$","span","290",{"children":[["    input.focus.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"next"}],"();"],"\n"]}]
139:["$","span","291",{"children":[["  } ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (key.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'k'"}],") {"],"\n"]}]
13a:["$","span","292",{"children":[["    event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
13b:["$","span","293",{"children":[["    input.focus.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"previous"}],"();"],"\n"]}]
13c:["$","span","294",{"children":[["  } ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (key.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'f'"}],") {"],"\n"]}]
13d:["$","span","295",{"children":[["    event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
13e:["$","span","296",{"children":[["    filter.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(FILTERS[(FILTERS.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"indexOf"}],"(filter.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()) + ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],") % FILTERS.length]);"],"\n"]}]
13f:["$","span","297",{"children":[["  } ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (key.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'n'"}],") {"],"\n"]}]
140:["$","span","298",{"children":[["    event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
141:["$","span","299",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," open = !listOpen.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"();"],"\n"]}]
142:["$","span","300",{"children":[["    listOpen.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(open);"],"\n"]}]
143:["$","span","301",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// collapsing disposes every row, so the focus goes with them -- and nothing"}]],"\n"]}]
144:["$","span","302",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// focused is a legitimate state the ring will not repair, since the element"}]],"\n"]}]
145:["$","span","303",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// it would repair *to* is exactly what has gone. So an app that collapses"}]],"\n"]}]
146:["$","span","304",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// focusable content has to put the focus back itself, or the next keystroke"}]],"\n"]}]
147:["$","span","305",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// reaches the bindings and nowhere else"}]],"\n"]}]
148:["$","span","306",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (open) {"],"\n"]}]
149:["$","span","307",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// and the frame has to be forced first, which is the friction worth"}]],"\n"]}]
14a:["$","span","308",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// knowing: `listOpen.set()` only *marks* the branch stale, so the rows do"}]],"\n"]}]
14b:["$","span","309",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// not exist until a frame has settled -- and `focusables()` walks the"}]],"\n"]}]
14c:["$","span","310",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// tree, so focusing before that walks a tree with no rows in it and"}]],"\n"]}]
14d:["$","span","311",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// lands on nothing"}]],"\n"]}]
14e:["$","span","312",{"children":[["      view.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"frame"}],"();"],"\n"]}]
14f:["$","span","313",{"children":[["      input.focus.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"next"}],"();"],"\n"]}]
150:["$","span","314",{"children":[["    }"],"\n"]}]
151:["$","span","315",{"children":[["  }"],"\n"]}]
152:["$","span","316",{"children":[["});"],"\n"]}]
153:["$","span","317",{"children":[[],"\n"]}]
154:["$","span","318",{"children":[["input.focus.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"next"}],"();"],null]}]
c:"$undefined"
a:"$undefined"
6:"$undefined"
23:"$undefined"
1c:"$undefined"

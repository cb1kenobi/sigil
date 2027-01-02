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
d:[["children",{"s":"__PAGE__","h":160,"d":{"r":["$","$2","c",{"children":[["$","div",null,{"className":"flex flex-1 flex-col","children":[["$","div",null,{"className":"relative overflow-hidden border-b border-line ","children":[["$","$L10",null,{"variant":"sweep"}],["$","div",null,{"className":"layout-page relative flex flex-col gap-4 pt-9 pb-10 sm:pt-12 sm:pb-12","children":[["$","nav",null,{"aria-label":"Breadcrumb","children":["$","ol",null,{"className":"flex flex-wrap items-center gap-x-1.5 font-mono text-[13px] text-fg-body","children":[["$","li","Examples",{"className":"flex items-center gap-x-1.5","children":[null,["$","$L11",null,{"href":"/examples","className":"hover:text-brand","children":"Examples"}]]}],["$","li","The element tree",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","$L11",null,{"href":"/examples#demos-element","className":"hover:text-brand","children":"The element tree"}]]}],["$","li","sequences",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","span",null,{"aria-current":"page","children":"sequences"}]]}]]}]}],[["$","h1",null,{"className":"font-mono text-[30px] leading-[1.1] font-bold tracking-[-0.02em] break-words text-fg-strong sm:text-[44px]","children":"sequences"}],["$","p",null,{"className":"lede-docs max-w-[40em]","children":[["$","$2","0",{"children":"Key sequences: "}],["$","code","1",{"className":"bg-surface-2 px-1 font-mono text-[0.88em]","children":"g g"}],["$","$2","2",{"children":", "}],["$","code","3",{"className":"bg-surface-2 px-1 font-mono text-[0.88em]","children":"Ctrl-X Ctrl-S"}],["$","$2","4",{"children":", and a leader key with a pending state."}]]}],["$","p",null,{"className":"flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-fg-body","children":[["$","code",null,{"className":"font-mono","children":"demos/element/10-sequences.js"}],["$","a",null,{"className":"text-link hover:text-brand","href":"https://github.com/ttylabs/sigil/blob/main/demos/element/10-sequences.js","rel":"noreferrer","target":"_blank","children":"Source on GitHub"}]]}]]]}]]}],["$","div",null,{"className":"layout-page pb-24","children":["$","div",null,{"className":"max-w-[820px]","children":[["$","section",null,{"aria-labelledby":"what","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"what","children":"What it shows"}],["$","div",null,{"className":"mt-4","children":["$","div",null,{"className":"prose-sigil min-w-0 max-w-[44rem]","children":[["$","p","p-0",{"children":["A binding was one key, so ",["$","code","code-0",{"children":"g g"}]," and a leader key were both unexpressible.\nWhat makes them expressible is a trie over the bindings plus a ",["$","strong","strong-0",{"children":"pending\nsequence"}],": a key the trie has a child for is held rather than dispatched, and\nthe keys held so far are a signal an app can render -- which is what the ",["$","code","code-1",{"children":"g"}],"\nin the corner below is, and is how a vim-like UI stays usable."]}],"\n",["$","p","p-1",{"children":"Three things are worth watching rather than reading about."}],"\n",["$","p","p-2",{"children":[["$","code","code-0",{"children":"g"}]," is bound ",["$","strong","strong-0",{"children":"and"}]," ",["$","code","code-1",{"children":"g g"}]," is bound, so a lone ",["$","code","code-2",{"children":"g"}]," has to wait to find out\nwhich: press it and the status line shows ",["$","code","code-3",{"children":"g"}],", and half a second later ",["$","code","code-4",{"children":"g"}],"\nfires on its own. Press the second one inside that window and the pair fires\ninstead. That is ",["$","code","code-5",{"children":"SEQUENCE_TIMEOUT"}],", and it is the only thing here that waits\n-- press an ordinary key inside the window, ","$L12"," say, and ","$L13"," fires at once,\nbecause a key that does not continue the sequence has answered the question the\ndeadline was waiting on. Escape and Backspace are the three exceptions along\nwith Ctrl-C: those two are the user saying \"forget it\" rather than answering,\nso they commit nothing, and Ctrl-C never reaches the trie at all."]}],"\n","$L14","\n","$L15"]}]}]]}],"$L16","$L17","$L18","$L19"]}]}]]}],["$L1a","$L1b"],"$L1c"]}],"p":"$@1d","v":null,"s":"$8"}}]]
b:[["children",{"s":{"n":"name","t":"d","k":"10-sequences","s":[]},"h":131168,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@c","v":"$7","s":"$8"},"c":"$Qd"}]]
9:[["children",{"s":{"n":"folder","t":"d","k":"element","s":[]},"h":393312,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@a","v":"$7","s":"$8"},"c":"$Qb"}]]
1:[["children",{"s":"examples","h":262208,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@6","v":"$7","s":"$8"},"c":"$Q9"}]]
0:{"t":{"t":{"s":"","h":262160,"c":"$Q1"},"h":{"r":["$","$2","h",{"children":[null,["$","$L1f",null,{"children":[["$","meta","0",{"charSet":"utf-8"}],["$","meta","1",{"name":"viewport","content":"width=device-width, initial-scale=1"}],["$","meta","2",{"name":"theme-color","content":"#0d0915"}]]}],["$","$L21",null,{"children":[["$","div",null,{"hidden":true,"children":["$","$22",null,{"name":"Next.Metadata","children":[["$","title","0",{"children":"sequences · The element tree · sigil"}],["$","meta","1",{"name":"description","content":"Key sequences: g g, Ctrl-X Ctrl-S, and a leader key with a pending state."}],["$","meta","2",{"name":"application-name","content":"sigil"}],["$","link","3",{"rel":"manifest","href":"/manifest.webmanifest"}],["$","link","4",{"rel":"canonical","href":"https://sigil.ttylabs.dev/examples/element/10-sequences"}],["$","meta","5",{"property":"og:title","content":"sequences · The element tree · sigil"}],["$","meta","6",{"property":"og:description","content":"Key sequences: g g, Ctrl-X Ctrl-S, and a leader key with a pending state."}],["$","meta","7",{"property":"og:url","content":"https://sigil.ttylabs.dev/examples/element/10-sequences"}],["$","meta","8",{"property":"og:site_name","content":"sigil"}],["$","meta","9",{"property":"og:locale","content":"en_US"}],["$","meta","10",{"property":"og:image","content":"https://sigil.ttylabs.dev/examples/element/10-sequences/opengraph-image?31478c84f20f030b"}],["$","meta","11",{"property":"og:image:type","content":"image/png"}],["$","meta","12",{"property":"og:image:width","content":"1200"}],["$","meta","13",{"property":"og:image:height","content":"630"}],["$","meta","14",{"property":"og:image:alt","content":"A sigil demo"}],["$","meta","15",{"property":"og:type","content":"website"}],["$","meta","16",{"name":"twitter:card","content":"summary_large_image"}],["$","meta","17",{"name":"twitter:title","content":"sequences · The element tree · sigil"}],["$","meta","18",{"name":"twitter:description","content":"Key sequences: g g, Ctrl-X Ctrl-S, and a leader key with a pending state."}],["$","meta","19",{"name":"twitter:image","content":"https://sigil.ttylabs.dev/examples/element/10-sequences/opengraph-image?31478c84f20f030b"}],["$","meta","20",{"name":"twitter:image:alt","content":"A sigil demo"}],["$","meta","21",{"name":"twitter:image:type","content":"image/png"}],["$","meta","22",{"name":"twitter:image:width","content":"1200"}],["$","meta","23",{"name":"twitter:image:height","content":"630"}],["$","link","24",{"rel":"icon","href":"/favicon.ico?favicon.3s0lmfzjpnuz8.ico","sizes":"48x48","type":"image/x-icon"}],["$","link","25",{"rel":"icon","href":"/icon.svg?icon.043tsn8hmhm1z.svg","sizes":"any","type":"image/svg+xml"}],["$","link","26",{"rel":"apple-touch-icon","href":"/apple-icon.png?apple-icon.1o1i67hvsz906.png","sizes":"180x180","type":"image/png"}],["$","$L23","27",{}]]}]}],null]}],["$","meta",null,{"name":"next-size-adjust","content":""}]]}],"p":"$@24","v":null,"s":"$8"}},"u":"$@25","b":"upoWMmG-Z4YikkNjvXUfe"}
26:I[32959,["$e","$f"],"CopyButton"]
27:I[35970,["$e","$f"],"RecordingPlayer"]
2a:I[48291,["$3"],"OutletBoundary"]
:HL["/_next/static/chunks/21zegx2_b0hd1.css","style"]
12:["$","code","code-6",{"children":"x"}]
13:["$","code","code-7",{"children":"g"}]
14:["$","p","p-3",{"children":[["$","code","code-0",{"children":"Space"}]," is the leader and nothing else, so it waits with ",["$","strong","strong-0",{"children":"no deadline at\nall"}]," -- there is nothing to disambiguate, and any key that does not continue\nit already cancels it. Press Space and leave it; the ",["$","code","code-1",{"children":"space"}]," sits there."]}]
15:["$","p","p-4",{"children":"And Ctrl-C quits from inside a half-entered sequence, every time. A function\nbinding sees every key before the trie is even consulted, which is the same\nsentence this framework already carries about a focused input: an app that\ncannot be quit is the failure that ordering exists to prevent."}]
16:["$","section",null,{"aria-labelledby":"run","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"run","children":"Run it"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"The demos import the built package, so build once from a clone of the repository."}],["$","figure",null,{"aria-label":"How to run demos/element/10-sequences.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L26",null,{"label":"Copy the commands","text":"pnpm build\nnode demos/element/10-sequences.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"pnpm build"]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/element/10-sequences.js"]}]]}]]}],[["$","p",null,{"className":"mt-5 text-[15px] leading-[1.6] text-fg-body","children":"The header of the file lists these as well:"}],["$","figure",null,{"aria-label":"More ways to run demos/element/10-sequences.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L26",null,{"label":"Copy the commands","text":"node demos/element/10-sequences.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/element/10-sequences.js",["$","span","2",{"className":"text-dim","children":"   <- needs a terminal; g g, Space f, Ctrl-X Ctrl-S, q"}]]}]]}]]}]]]]}]
17:["$","section",null,{"aria-labelledby":"output","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"output","children":"In a terminal"}],[[["$","p",null,{"className":"mt-3 mb-4 text-[15px] leading-[1.6] text-fg-body","children":"This one needs a terminal: it reads keys or the mouse. The recording is the real demo, driven by a script and played back; the screens in it are the ones it drew."}],["$","$L27",null,{"columns":80,"label":"A recording of demos/element/10-sequences.js","poster":4.37,"rows":14,"src":"/demo-sessions/element/10-sequences.cast"}],["$","p",null,{"className":"mt-6 text-[15px] leading-[1.6] text-fg-body","children":"Without a terminal it says so and stops:"}]],["$","figure",null,{"aria-label":"What node demos/element/10-sequences.js printed","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L26",null,{"label":"Copy the commands","text":"node demos/element/10-sequences.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],["$","span","1",{"className":"text-dim","children":"node demos/element/10-sequences.js"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":["This demo reads keys and draws frames, so it needs a terminal on both sides."]}]]}]]}]]]}]
28:T1b87,/**
 * Key sequences: `g g`, `Ctrl-X Ctrl-S`, and a leader key with a pending state.
 *
 *   node demos/element/10-sequences.js   <- needs a terminal; g g, Space f, Ctrl-X Ctrl-S, q
 *
 * A binding was one key, so `g g` and a leader key were both unexpressible.
 * What makes them expressible is a trie over the bindings plus a **pending
 * sequence**: a key the trie has a child for is held rather than dispatched, and
 * the keys held so far are a signal an app can render -- which is what the `g`
 * in the corner below is, and is how a vim-like UI stays usable.
 *
 * Three things are worth watching rather than reading about.
 *
 * `g` is bound **and** `g g` is bound, so a lone `g` has to wait to find out
 * which: press it and the status line shows `g`, and half a second later `g`
 * fires on its own. Press the second one inside that window and the pair fires
 * instead. That is `SEQUENCE_TIMEOUT`, and it is the only thing here that waits
 * -- press an ordinary key inside the window, `x` say, and `g` fires at once,
 * because a key that does not continue the sequence has answered the question the
 * deadline was waiting on. Escape and Backspace are the three exceptions along
 * with Ctrl-C: those two are the user saying "forget it" rather than answering,
 * so they commit nothing, and Ctrl-C never reaches the trie at all.
 *
 * `Space` is the leader and nothing else, so it waits with **no deadline at
 * all** -- there is nothing to disambiguate, and any key that does not continue
 * it already cancels it. Press Space and leave it; the `space` sits there.
 *
 * And Ctrl-C quits from inside a half-entered sequence, every time. A function
 * binding sees every key before the trie is even consulted, which is the same
 * sentence this framework already carries about a focused input: an app that
 * cannot be quit is the failure that ordering exists to prevent.
 */
import { box, text } from '@ttylabs/sigil/element';
import { createInput, formatKeys, isAbort } from '@ttylabs/sigil/input';
import { createEffect, render } from '@ttylabs/sigil/renderer';
import { State } from '@ttylabs/sigil/signals';
import { Cascade, parseStylesheet } from '@ttylabs/sigil/style';

// both sides, which is the rule `demos/terminal/01-capabilities.js` is written
// down for: `createInput()` refuses to exist unless stdin *and* the terminal's
// output are terminals, because the keys arrive on one and the frame is drawn to
// the other
if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.log('This demo reads keys and draws frames, so it needs a terminal on both sides.');
  process.exit(0);
}

const sheet = parseStylesheet(`
  .app { flex-direction: column; width: 52; border: round; border-color: gray; padding: 1 }
  .title { font-weight: bold }
  .hint { color: gray }
  .log { color: cyan }
  /* a gap rather than a trailing space in the label, because the wrapper trims
     one: a text of "pending: " measured and drew "pending:". And no backtick in
     this comment, which is the rule FRAMEWORK_CSS carries -- one inside a
     template literal ends the sheet, and what the parser then reports is a
     syntax error further down than the character that caused it */
  .pending { flex-direction: row; padding-top: 1; column-gap: 1 }
  .label { color: gray }
  /* the pending keys, which is the whole of what an app renders about this */
  .keys { color: yellow; font-weight: bold }
  .waiting { color: gray; font-style: italic }
`);

/** What the last binding to fire did, so that the screen says it happened. */
const last = new State('nothing yet');

/** The pending sequence, read off the router rather than tracked here. */
const pending = new State('');

/**
 * Whether a deadline is running, which this demo knows rather than asks.
 *
 * `g` is the one binding here that is also a prefix, so it is the one that waits
 * -- `ctrl+x` and `space` are prefixes and nothing else, so neither arms
 * anything. There is no API for asking whether a deadline is up: the router
 * publishes the pending *keys*, and an app that wanted this would be asking for
 * a second signal that no caller has yet. So the demo hard-codes what it knows
 * about its own bindings, which is honest for a demo and would not be for a
 * component.
 */
const waiting = new State(false);

function App() {
  const log = text('', { class: 'log' });
  createEffect(() => log.setText(`last: ${last.get()}`));

  const keys = text('', { class: 'keys' });
  createEffect(() => keys.setText(pending.get() === '' ? '--' : pending.get()));

  const note = text('', { class: 'waiting' });
  createEffect(() => note.setText(waiting.get() ? '(waiting on a deadline)' : ''));

  return box(
    { class: 'app' },
    text('Key sequences', { class: 'title' }),
    text('g g, g, Space f, Space w w, Ctrl-X Ctrl-S', { class: 'hint' }),
    text('Escape clears, Backspace pops one, Ctrl-C always quits', { class: 'hint' }),
    log,
    box({ class: 'pending' }, text('pending:', { class: 'label' }), keys, note),
    text('q quits', { class: 'hint' })
  );
}

const view = render(App, { cascade: new Cascade([sheet]) });
const input = createInput({ root: view.root });

// a function binding, which sees every key before the trie is consulted. That is
// where quitting belongs and it is the whole Ctrl-C guarantee: no keystroke
// whatsoever, pending sequence or not, can make this unreachable
input.bind((event) => {
  if (isAbort(event.key) || event.key.name === 'q') {
    event.stop();
    view.dispose();
    input.stop();
    console.log('one trie, one pending sequence, and Ctrl-C reachable throughout');
    process.exit(0);
  }
});

// `g` and `g g` are both bound, which is the only shape that waits
// and the message names neither route, because there are two: the deadline, and
// a key that answered the question before it
input.bind('g', () => last.set('g -- the shorter one'));
input.bind('g g', () => last.set('g g -- the pair, inside the window'));
input.bind('ctrl+x ctrl+s', () => last.set('ctrl+x ctrl+s -- saved'));

// and the leader, declared once so that moving it off Space is one edit
const leader = input.leader('space');
leader.bind('f', (keys) => last.set(`${formatKeys(keys)} -- find`));
// `w w` rather than vim's `w q`, and the reason is this demo's own point: the
// quit binding above is a *function* binding, so it sees every key before the
// trie is consulted -- which means a sequence ending in `q` could never fire
// here, and a demo advertising a binding that cannot fire is worse than one that
// does not advertise it. That is the Ctrl-C guarantee read from the other side
leader.bind('w w', (keys) => last.set(`${formatKeys(keys)} -- write`));

// the pending state is a signal, so the status line follows the *deadline*
// firing as well as every key -- which a redraw-on-keypress could not do, since
// a sequence committing on a timeout is not a key
createEffect(() => {
  const keys = input.sequence.get();
  pending.set(formatKeys(keys));
  waiting.set(keys.length === 1 && keys[0]?.name === 'g');
});18:["$","section",null,{"aria-labelledby":"source","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"source","children":"Source"}],["$","figure",null,{"aria-label":"demos/element/10-sequences.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar justify-between","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"demos/element/10-sequences.js"}],["$","$L26",null,{"label":"Copy demos/element/10-sequences.js","text":"$28"}]]}],"$L29"]}]]}]
19:["$","section",null,{"aria-labelledby":"more","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"more","children":"More in the element tree"}],["$","ul",null,{"className":"mt-4 grid gap-x-6 gap-y-1.5 font-mono text-[13px] sm:grid-cols-2","children":[["$","li","01-tree",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/01-tree","children":"tree"}]}],["$","li","02-overlay",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/02-overlay","children":"overlay"}]}],["$","li","03-focus",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/03-focus","children":"focus"}]}],["$","li","04-mouse",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/04-mouse","children":"mouse"}]}],["$","li","05-drag",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/05-drag","children":"drag"}]}],["$","li","06-panes",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/06-panes","children":"panes"}]}],["$","li","07-selection",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/07-selection","children":"selection"}]}],["$","li","08-scroll",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/08-scroll","children":"scroll"}]}],["$","li","09-virtual",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/element/09-virtual","children":"virtual"}]}],["$","li","10-sequences",{"children":["$","span",null,{"aria-current":"page","className":"text-fg-strong","children":"sequences"}]}]]}]]}]
1a:["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/21zegx2_b0hd1.css","precedence":"next"}]
1b:["$","script","script-0",{"src":"/_next/static/chunks/166nq1_isl17h.js","async":true}]
1c:["$","$L2a",null,{"children":["$","$22",null,{"name":"Next.MetadataOutlet","children":"$@2b"}]}]
25:true
8:300
29:["$","pre",null,{"className":"overflow-x-auto px-5 pt-[18px] pb-[22px] font-mono text-code text-fg-code focus-visible:-outline-offset-2","data-copy-body":"","tabIndex":0,"children":["$","code",null,{"children":[["$","span","0",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}],["$","span","1",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Key sequences: `g g`, `Ctrl-X Ctrl-S`, and a leader key with a pending state."}]],"\n"]}],["$","span","2",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","3",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/element/10-sequences.js   <- needs a terminal; g g, Space f, Ctrl-X Ctrl-S, q"}]],"\n"]}],["$","span","4",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","5",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A binding was one key, so `g g` and a leader key were both unexpressible."}]],"\n"]}],["$","span","6",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * What makes them expressible is a trie over the bindings plus a **pending"}]],"\n"]}],["$","span","7",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * sequence**: a key the trie has a child for is held rather than dispatched, and"}]],"\n"]}],["$","span","8",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * the keys held so far are a signal an app can render -- which is what the `g`"}]],"\n"]}],["$","span","9",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * in the corner below is, and is how a vim-like UI stays usable."}]],"\n"]}],["$","span","10",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","11",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Three things are worth watching rather than reading about."}]],"\n"]}],["$","span","12",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","13",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `g` is bound **and** `g g` is bound, so a lone `g` has to wait to find out"}]],"\n"]}],["$","span","14",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * which: press it and the status line shows `g`, and half a second later `g`"}]],"\n"]}],["$","span","15",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * fires on its own. Press the second one inside that window and the pair fires"}]],"\n"]}],["$","span","16",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * instead. That is `SEQUENCE_TIMEOUT`, and it is the only thing here that waits"}]],"\n"]}],["$","span","17",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * -- press an ordinary key inside the window, `x` say, and `g` fires at once,"}]],"\n"]}],["$","span","18",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * because a key that does not continue the sequence has answered the question the"}]],"\n"]}],["$","span","19",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * deadline was waiting on. Escape and Backspace are the three exceptions along"}]],"\n"]}],["$","span","20",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * with Ctrl-C: those two are the user saying \"forget it\" rather than answering,"}]],"\n"]}],"$L2c","$L2d","$L2e","$L2f","$L30","$L31","$L32","$L33","$L34","$L35","$L36","$L37","$L38","$L39","$L3a","$L3b","$L3c","$L3d","$L3e","$L3f","$L40","$L41","$L42","$L43","$L44","$L45","$L46","$L47","$L48","$L49","$L4a","$L4b","$L4c","$L4d","$L4e","$L4f","$L50","$L51","$L52","$L53","$L54","$L55","$L56","$L57","$L58","$L59","$L5a","$L5b","$L5c","$L5d","$L5e","$L5f","$L60","$L61","$L62","$L63","$L64","$L65","$L66","$L67","$L68","$L69","$L6a","$L6b","$L6c","$L6d","$L6e","$L6f","$L70","$L71","$L72","$L73","$L74","$L75","$L76","$L77","$L78","$L79","$L7a","$L7b","$L7c","$L7d","$L7e","$L7f","$L80","$L81","$L82","$L83","$L84","$L85","$L86","$L87","$L88","$L89","$L8a","$L8b","$L8c","$L8d","$L8e","$L8f","$L90","$L91","$L92","$L93","$L94","$L95","$L96","$L97","$L98","$L99","$L9a","$L9b","$L9c","$L9d","$L9e","$L9f","$La0","$La1","$La2","$La3","$La4","$La5","$La6","$La7"]}]}]
2b:null
8:C
2c:["$","span","21",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * so they commit nothing, and Ctrl-C never reaches the trie at all."}]],"\n"]}]
2d:["$","span","22",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
2e:["$","span","23",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `Space` is the leader and nothing else, so it waits with **no deadline at"}]],"\n"]}]
2f:["$","span","24",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * all** -- there is nothing to disambiguate, and any key that does not continue"}]],"\n"]}]
30:["$","span","25",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * it already cancels it. Press Space and leave it; the `space` sits there."}]],"\n"]}]
31:["$","span","26",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
32:["$","span","27",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * And Ctrl-C quits from inside a half-entered sequence, every time. A function"}]],"\n"]}]
33:["$","span","28",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * binding sees every key before the trie is even consulted, which is the same"}]],"\n"]}]
34:["$","span","29",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * sentence this framework already carries about a focused input: an app that"}]],"\n"]}]
35:["$","span","30",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * cannot be quit is the failure that ordering exists to prevent."}]],"\n"]}]
36:["$","span","31",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
37:["$","span","32",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { box, text } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/element'"}],";"],"\n"]}]
38:["$","span","33",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createInput, formatKeys, isAbort } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/input'"}],";"],"\n"]}]
39:["$","span","34",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createEffect, render } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/renderer'"}],";"],"\n"]}]
3a:["$","span","35",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { State } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/signals'"}],";"],"\n"]}]
3b:["$","span","36",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { Cascade, parseStylesheet } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/style'"}],";"],"\n"]}]
3c:["$","span","37",{"children":[[],"\n"]}]
3d:["$","span","38",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// both sides, which is the rule `demos/terminal/01-capabilities.js` is written"}]],"\n"]}]
3e:["$","span","39",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// down for: `createInput()` refuses to exist unless stdin *and* the terminal's"}]],"\n"]}]
3f:["$","span","40",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// output are terminals, because the keys arrive on one and the frame is drawn to"}]],"\n"]}]
40:["$","span","41",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the other"}]],"\n"]}]
41:["$","span","42",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (!process.stdin.isTTY || !process.stdout.isTTY) {"],"\n"]}]
42:["$","span","43",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'This demo reads keys and draws frames, so it needs a terminal on both sides.'"}],");"],"\n"]}]
43:["$","span","44",{"children":[["  process.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"exit"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],");"],"\n"]}]
44:["$","span","45",{"children":[["}"],"\n"]}]
45:["$","span","46",{"children":[[],"\n"]}]
46:["$","span","47",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," sheet = ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"parseStylesheet"}],"(",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]],"\n"]}]
47:["$","span","48",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .app { flex-direction: column; width: 52; border: round; border-color: gray; padding: 1 }"}]],"\n"]}]
48:["$","span","49",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .title { font-weight: bold }"}]],"\n"]}]
49:["$","span","50",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .hint { color: gray }"}]],"\n"]}]
4a:["$","span","51",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .log { color: cyan }"}]],"\n"]}]
4b:["$","span","52",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  /* a gap rather than a trailing space in the label, because the wrapper trims"}]],"\n"]}]
4c:["$","span","53",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"     one: a text of \"pending: \" measured and drew \"pending:\". And no backtick in"}]],"\n"]}]
4d:["$","span","54",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"     this comment, which is the rule FRAMEWORK_CSS carries -- one inside a"}]],"\n"]}]
4e:["$","span","55",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"     template literal ends the sheet, and what the parser then reports is a"}]],"\n"]}]
4f:["$","span","56",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"     syntax error further down than the character that caused it */"}]],"\n"]}]
50:["$","span","57",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .pending { flex-direction: row; padding-top: 1; column-gap: 1 }"}]],"\n"]}]
51:["$","span","58",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .label { color: gray }"}]],"\n"]}]
52:["$","span","59",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  /* the pending keys, which is the whole of what an app renders about this */"}]],"\n"]}]
53:["$","span","60",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .keys { color: yellow; font-weight: bold }"}]],"\n"]}]
54:["$","span","61",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  .waiting { color: gray; font-style: italic }"}]],"\n"]}]
55:["$","span","62",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
56:["$","span","63",{"children":[[],"\n"]}]
57:["$","span","64",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** What the last binding to fire did, so that the screen says it happened. */"}]],"\n"]}]
58:["$","span","65",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," last = ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","6",{"style":{"color":"var(--color-syn-string)"},"children":"'nothing yet'"}],");"],"\n"]}]
59:["$","span","66",{"children":[[],"\n"]}]
5a:["$","span","67",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** The pending sequence, read off the router rather than tracked here. */"}]],"\n"]}]
5b:["$","span","68",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," pending = ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","6",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],");"],"\n"]}]
5c:["$","span","69",{"children":[[],"\n"]}]
5d:["$","span","70",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}]
5e:["$","span","71",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Whether a deadline is running, which this demo knows rather than asks."}]],"\n"]}]
5f:["$","span","72",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
60:["$","span","73",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `g` is the one binding here that is also a prefix, so it is the one that waits"}]],"\n"]}]
61:["$","span","74",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * -- `ctrl+x` and `space` are prefixes and nothing else, so neither arms"}]],"\n"]}]
62:["$","span","75",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * anything. There is no API for asking whether a deadline is up: the router"}]],"\n"]}]
63:["$","span","76",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * publishes the pending *keys*, and an app that wanted this would be asking for"}]],"\n"]}]
64:["$","span","77",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * a second signal that no caller has yet. So the demo hard-codes what it knows"}]],"\n"]}]
65:["$","span","78",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * about its own bindings, which is honest for a demo and would not be for a"}]],"\n"]}]
66:["$","span","79",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * component."}]],"\n"]}]
67:["$","span","80",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
68:["$","span","81",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," waiting = ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","6",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],");"],"\n"]}]
69:["$","span","82",{"children":[[],"\n"]}]
6a:["$","span","83",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"App"}],"() {"],"\n"]}]
6b:["$","span","84",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," log = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'log'"}]," });"],"\n"]}]
6c:["$","span","85",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => log.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`last: "}],"$${","last.",["$","span","8",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"));"],"\n"]}]
6d:["$","span","86",{"children":[[],"\n"]}]
6e:["$","span","87",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," keys = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'keys'"}]," });"],"\n"]}]
6f:["$","span","88",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => keys.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(pending.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"() === ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"''"}]," ? ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'--'"}]," : pending.",["$","span","11",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()));"],"\n"]}]
70:["$","span","89",{"children":[[],"\n"]}]
71:["$","span","90",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," note = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'waiting'"}]," });"],"\n"]}]
72:["$","span","91",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => note.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(waiting.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"() ? ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'(waiting on a deadline)'"}]," : ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],"));"],"\n"]}]
73:["$","span","92",{"children":[[],"\n"]}]
74:["$","span","93",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"("],"\n"]}]
75:["$","span","94",{"children":[["    { class: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'app'"}]," },"],"\n"]}]
76:["$","span","95",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Key sequences'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'title'"}]," }),"],"\n"]}]
77:["$","span","96",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'g g, g, Space f, Space w w, Ctrl-X Ctrl-S'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'hint'"}]," }),"],"\n"]}]
78:["$","span","97",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Escape clears, Backspace pops one, Ctrl-C always quits'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'hint'"}]," }),"],"\n"]}]
79:["$","span","98",{"children":[["    log,"],"\n"]}]
7a:["$","span","99",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"({ class: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'pending'"}]," }, ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'pending:'"}],", { class: ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'label'"}]," }), keys, note),"],"\n"]}]
7b:["$","span","100",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'q quits'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'hint'"}]," })"],"\n"]}]
7c:["$","span","101",{"children":[["  );"],"\n"]}]
7d:["$","span","102",{"children":[["}"],"\n"]}]
7e:["$","span","103",{"children":[[],"\n"]}]
7f:["$","span","104",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," view = ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"render"}],"(App, { cascade: ",["$","span","4",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"Cascade"}],"([sheet]) });"],"\n"]}]
80:["$","span","105",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," input = ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"createInput"}],"({ root: view.root });"],"\n"]}]
81:["$","span","106",{"children":[[],"\n"]}]
82:["$","span","107",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// a function binding, which sees every key before the trie is consulted. That is"}]],"\n"]}]
83:["$","span","108",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// where quitting belongs and it is the whole Ctrl-C guarantee: no keystroke"}]],"\n"]}]
84:["$","span","109",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// whatsoever, pending sequence or not, can make this unreachable"}]],"\n"]}]
85:["$","span","110",{"children":[["input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"bind"}],"((event) => {"],"\n"]}]
86:["$","span","111",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"isAbort"}],"(event.key) || event.key.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'q'"}],") {"],"\n"]}]
87:["$","span","112",{"children":[["    event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
88:["$","span","113",{"children":[["    view.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"dispose"}],"();"],"\n"]}]
89:["$","span","114",{"children":[["    input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
8a:["$","span","115",{"children":[["    console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'one trie, one pending sequence, and Ctrl-C reachable throughout'"}],");"],"\n"]}]
8b:["$","span","116",{"children":[["    process.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"exit"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],");"],"\n"]}]
8c:["$","span","117",{"children":[["  }"],"\n"]}]
8d:["$","span","118",{"children":[["});"],"\n"]}]
8e:["$","span","119",{"children":[[],"\n"]}]
8f:["$","span","120",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// `g` and `g g` are both bound, which is the only shape that waits"}]],"\n"]}]
90:["$","span","121",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// and the message names neither route, because there are two: the deadline, and"}]],"\n"]}]
91:["$","span","122",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// a key that answered the question before it"}]],"\n"]}]
92:["$","span","123",{"children":[["input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"bind"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'g'"}],", () => last.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'g -- the shorter one'"}],"));"],"\n"]}]
93:["$","span","124",{"children":[["input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"bind"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'g g'"}],", () => last.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'g g -- the pair, inside the window'"}],"));"],"\n"]}]
94:["$","span","125",{"children":[["input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"bind"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'ctrl+x ctrl+s'"}],", () => last.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'ctrl+x ctrl+s -- saved'"}],"));"],"\n"]}]
95:["$","span","126",{"children":[[],"\n"]}]
96:["$","span","127",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// and the leader, declared once so that moving it off Space is one edit"}]],"\n"]}]
97:["$","span","128",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," leader = input.",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"leader"}],"(",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'space'"}],");"],"\n"]}]
98:["$","span","129",{"children":[["leader.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"bind"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'f'"}],", (keys) => last.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${",["$","span","9",{"style":{"color":"var(--color-syn-function)"},"children":"formatKeys"}],"(keys)","}",["$","span","12",{"style":{"color":"var(--color-syn-string)"},"children":" -- find`"}],"));"],"\n"]}]
99:["$","span","130",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// `w w` rather than vim's `w q`, and the reason is this demo's own point: the"}]],"\n"]}]
9a:["$","span","131",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// quit binding above is a *function* binding, so it sees every key before the"}]],"\n"]}]
9b:["$","span","132",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// trie is consulted -- which means a sequence ending in `q` could never fire"}]],"\n"]}]
9c:["$","span","133",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// here, and a demo advertising a binding that cannot fire is worse than one that"}]],"\n"]}]
9d:["$","span","134",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// does not advertise it. That is the Ctrl-C guarantee read from the other side"}]],"\n"]}]
9e:["$","span","135",{"children":[["leader.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"bind"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'w w'"}],", (keys) => last.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${",["$","span","9",{"style":{"color":"var(--color-syn-function)"},"children":"formatKeys"}],"(keys)","}",["$","span","12",{"style":{"color":"var(--color-syn-string)"},"children":" -- write`"}],"));"],"\n"]}]
9f:["$","span","136",{"children":[[],"\n"]}]
a0:["$","span","137",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the pending state is a signal, so the status line follows the *deadline*"}]],"\n"]}]
a1:["$","span","138",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// firing as well as every key -- which a redraw-on-keypress could not do, since"}]],"\n"]}]
a2:["$","span","139",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// a sequence committing on a timeout is not a key"}]],"\n"]}]
a3:["$","span","140",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-function)"},"children":"createEffect"}],"(() => {"],"\n"]}]
a4:["$","span","141",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," keys = input.sequence.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"();"],"\n"]}]
a5:["$","span","142",{"children":[["  pending.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"formatKeys"}],"(keys));"],"\n"]}]
a6:["$","span","143",{"children":[["  waiting.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(keys.length === ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"1"}]," && keys[",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],"]?.name === ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'g'"}],");"],"\n"]}]
a7:["$","span","144",{"children":[["});"],null]}]
c:"$undefined"
a:"$undefined"
6:"$undefined"
24:"$undefined"
1d:"$undefined"

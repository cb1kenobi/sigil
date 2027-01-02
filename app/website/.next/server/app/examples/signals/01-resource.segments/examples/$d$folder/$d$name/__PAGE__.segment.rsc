2:"$Sreact.fragment"
3:"/_next/static/chunks/048-r9k50-o2v.js"
4:I[75682,["$3"],"default"]
5:I[84733,["$3"],"default"]
e:"/_next/static/chunks/361lmbk68xtso.js"
f:"/_next/static/chunks/166nq1_isl17h.js"
10:I[9577,["$e","$f"],"Halftone"]
11:I[91002,["$e","$f"],""]
1a:"ViewportBoundary"
1b:I[48291,["$3"],"$1a"]
1c:"MetadataBoundary"
1d:I[48291,["$3"],"$1c"]
1e:"$Sreact.suspense"
1f:I[25165,["$3"],"IconMark"]
7:X
7:C
8:X
d:[["children",{"s":"__PAGE__","h":160,"d":{"r":["$","$2","c",{"children":[["$","div",null,{"className":"flex flex-1 flex-col","children":[["$","div",null,{"className":"relative overflow-hidden border-b border-line ","children":[["$","$L10",null,{"variant":"sweep"}],["$","div",null,{"className":"layout-page relative flex flex-col gap-4 pt-9 pb-10 sm:pt-12 sm:pb-12","children":[["$","nav",null,{"aria-label":"Breadcrumb","children":["$","ol",null,{"className":"flex flex-wrap items-center gap-x-1.5 font-mono text-[13px] text-fg-body","children":[["$","li","Examples",{"className":"flex items-center gap-x-1.5","children":[null,["$","$L11",null,{"href":"/examples","className":"hover:text-brand","children":"Examples"}]]}],["$","li","Signals",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","$L11",null,{"href":"/examples#demos-signals","className":"hover:text-brand","children":"Signals"}]]}],["$","li","resource",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","span",null,{"aria-current":"page","children":"resource"}]]}]]}]}],[["$","h1",null,{"className":"font-mono text-[30px] leading-[1.1] font-bold tracking-[-0.02em] break-words text-fg-strong sm:text-[44px]","children":"resource"}],["$","p",null,{"className":"lede-docs max-w-[40em]","children":[["$","$2","0",{"children":"A value that loads: a key, a load that runs from it, and the last answer held."}]]}],["$","p",null,{"className":"flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-fg-body","children":[["$","code",null,{"className":"font-mono","children":"demos/signals/01-resource.js"}],["$","a",null,{"className":"text-link hover:text-brand","href":"https://github.com/ttylabs/sigil/blob/main/demos/signals/01-resource.js","rel":"noreferrer","target":"_blank","children":"Source on GitHub"}]]}]]]}]]}],["$","div",null,{"className":"layout-page pb-24","children":["$","div",null,{"className":"max-w-[820px]","children":[["$","section",null,{"aria-labelledby":"what","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"what","children":"What it shows"}],["$","div",null,{"className":"mt-4","children":["$","div",null,{"className":"prose-sigil min-w-0 max-w-[44rem]","children":[["$","p","p-0",{"children":["No terminal needed. A search box types ",["$","code","code-0",{"children":"a"}],", ",["$","code","code-1",{"children":"ab"}],", ",["$","code","code-2",{"children":"abc"}]," faster than the search\nanswers, and the one for ",["$","code","code-3",{"children":"a"}]," is the slowest -- so by hand this is the race\nevery loader writes a counter for: the late answer for ",["$","code","code-4",{"children":"a"}]," arriving after the\nanswer for ",["$","code","code-5",{"children":"abc"}]," and putting the wrong results on screen."]}],"\n",["$","p","p-1",{"children":[["$","code","code-0",{"children":"resource()"}]," does not have the race. Each new key aborts the load before it\n(its ",["$","code","code-1",{"children":"AbortSignal"}]," fires, which is what makes this search stop its timer), an\nanswer from a load that was aborted is dropped even by a loader that ignores\nthe signal, and reads hold the last answer while the next one loads -- so a\nresults pane does not blank between two searches."]}]]}]}]]}],["$","section",null,{"aria-labelledby":"run","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"run","children":"Run it"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"The demos import the built package, so build once from a clone of the repository."}],["$","figure",null,{"aria-label":"How to run demos/signals/01-resource.js","className":"window mt-5","data-copy-block":"","children":["$L12","$L13"]}],null]]}],"$L14","$L15",null]}]}]]}],["$L16","$L17"],"$L18"]}],"p":"$@19","v":null,"s":"$8"}}]]
b:[["children",{"s":{"n":"name","t":"d","k":"01-resource","s":[]},"h":131168,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@c","v":"$7","s":"$8"},"c":"$Qd"}]]
9:[["children",{"s":{"n":"folder","t":"d","k":"signals","s":[]},"h":393312,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@a","v":"$7","s":"$8"},"c":"$Qb"}]]
1:[["children",{"s":"examples","h":262208,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@6","v":"$7","s":"$8"},"c":"$Q9"}]]
0:{"t":{"t":{"s":"","h":262160,"c":"$Q1"},"h":{"r":["$","$2","h",{"children":[null,["$","$L1b",null,{"children":[["$","meta","0",{"charSet":"utf-8"}],["$","meta","1",{"name":"viewport","content":"width=device-width, initial-scale=1"}],["$","meta","2",{"name":"theme-color","content":"#0d0915"}]]}],["$","$L1d",null,{"children":[["$","div",null,{"hidden":true,"children":["$","$1e",null,{"name":"Next.Metadata","children":[["$","title","0",{"children":"resource · Signals · sigil"}],["$","meta","1",{"name":"description","content":"A value that loads: a key, a load that runs from it, and the last answer held."}],["$","meta","2",{"name":"application-name","content":"sigil"}],["$","link","3",{"rel":"manifest","href":"/manifest.webmanifest"}],["$","link","4",{"rel":"canonical","href":"https://sigil.ttylabs.dev/examples/signals/01-resource"}],["$","meta","5",{"property":"og:title","content":"resource · Signals · sigil"}],["$","meta","6",{"property":"og:description","content":"A value that loads: a key, a load that runs from it, and the last answer held."}],["$","meta","7",{"property":"og:url","content":"https://sigil.ttylabs.dev/examples/signals/01-resource"}],["$","meta","8",{"property":"og:site_name","content":"sigil"}],["$","meta","9",{"property":"og:locale","content":"en_US"}],["$","meta","10",{"property":"og:image","content":"https://sigil.ttylabs.dev/examples/signals/01-resource/opengraph-image?31478c84f20f030b"}],["$","meta","11",{"property":"og:image:type","content":"image/png"}],["$","meta","12",{"property":"og:image:width","content":"1200"}],["$","meta","13",{"property":"og:image:height","content":"630"}],["$","meta","14",{"property":"og:image:alt","content":"A sigil demo"}],["$","meta","15",{"property":"og:type","content":"website"}],["$","meta","16",{"name":"twitter:card","content":"summary_large_image"}],["$","meta","17",{"name":"twitter:title","content":"resource · Signals · sigil"}],["$","meta","18",{"name":"twitter:description","content":"A value that loads: a key, a load that runs from it, and the last answer held."}],["$","meta","19",{"name":"twitter:image","content":"https://sigil.ttylabs.dev/examples/signals/01-resource/opengraph-image?31478c84f20f030b"}],["$","meta","20",{"name":"twitter:image:alt","content":"A sigil demo"}],["$","meta","21",{"name":"twitter:image:type","content":"image/png"}],["$","meta","22",{"name":"twitter:image:width","content":"1200"}],["$","meta","23",{"name":"twitter:image:height","content":"630"}],["$","link","24",{"rel":"icon","href":"/favicon.ico?favicon.3s0lmfzjpnuz8.ico","sizes":"48x48","type":"image/x-icon"}],["$","link","25",{"rel":"icon","href":"/icon.svg?icon.043tsn8hmhm1z.svg","sizes":"any","type":"image/svg+xml"}],["$","link","26",{"rel":"apple-touch-icon","href":"/apple-icon.png?apple-icon.1o1i67hvsz906.png","sizes":"180x180","type":"image/png"}],["$","$L1f","27",{}]]}]}],null]}],["$","meta",null,{"name":"next-size-adjust","content":""}]]}],"p":"$@20","v":null,"s":"$8"}},"u":"$@21","b":"upoWMmG-Z4YikkNjvXUfe"}
22:I[32959,["$e","$f"],"CopyButton"]
25:I[48291,["$3"],"OutletBoundary"]
:HL["/_next/static/chunks/21zegx2_b0hd1.css","style"]
12:["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L22",null,{"label":"Copy the commands","text":"pnpm build\nnode demos/signals/01-resource.js"}]]}]
13:["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"pnpm build"]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/signals/01-resource.js"]}]]}]
14:["$","section",null,{"aria-labelledby":"output","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"output","children":"What it prints"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"What the demo wrote when it was run with its output piped, which is how the demos are tested."}],["$","figure",null,{"aria-label":"What node demos/signals/01-resource.js printed","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L22",null,{"label":"Copy the commands","text":"node demos/signals/01-resource.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],["$","span","1",{"className":"text-dim","children":"node demos/signals/01-resource.js"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":["typing a, ab, abc quickly:"]}],["$","div","2",{"className":"min-h-[1lh] whitespace-pre ","children":["  results: [] (loading)"]}],["$","div","3",{"className":"min-h-[1lh] whitespace-pre ","children":["  search \"a\" aborted: nobody is waiting for it any more"]}],["$","div","4",{"className":"min-h-[1lh] whitespace-pre ","children":["  search \"ab\" aborted: nobody is waiting for it any more"]}],["$","div","5",{"className":"min-h-[1lh] whitespace-pre ","children":["  results: [abc-1, abc-2]"]}],["$","div","6",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","7",{"className":"min-h-[1lh] whitespace-pre ","children":["a search that fails says why, and the next one clears it:"]}],["$","div","8",{"className":"min-h-[1lh] whitespace-pre ","children":["  \"abc\" answered \"ABC\""]}],["$","div","9",{"className":"min-h-[1lh] whitespace-pre ","children":["  \"abcd\" failed: the search service is down"]}],["$","div","10",{"className":"min-h-[1lh] whitespace-pre ","children":["  get() rethrows it: the search service is down"]}],["$","div","11",{"className":"min-h-[1lh] whitespace-pre ","children":["  latest() still holds \"ABC\", for a view to show beside the error"]}],["$","div","12",{"className":"min-h-[1lh] whitespace-pre ","children":["  \"abcde\" answered \"ABCDE\", error undefined"]}]]}]]}]]]}]
23:Tb2d,/**
 * A value that loads: a key, a load that runs from it, and the last answer held.
 *
 *   node demos/signals/01-resource.js
 *
 * No terminal needed. A search box types `a`, `ab`, `abc` faster than the search
 * answers, and the one for `a` is the slowest -- so by hand this is the race
 * every loader writes a counter for: the late answer for `a` arriving after the
 * answer for `abc` and putting the wrong results on screen.
 *
 * `resource()` does not have the race. Each new key aborts the load before it
 * (its `AbortSignal` fires, which is what makes this search stop its timer), an
 * answer from a load that was aborted is dropped even by a loader that ignores
 * the signal, and reads hold the last answer while the next one loads -- so a
 * results pane does not blank between two searches.
 */
import { effect, resource, State } from '@ttylabs/sigil/signals';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A search that takes longer the shorter the query is, and stops when told to. */
const search = (text, signal) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => {
        finished = true;
        resolve([`${text}-1`, `${text}-2`]);
      },
      160 - text.length * 40
    );
    let finished = false;
    // the signal fires for a load that is superseded or disposed, finished or not
    signal.addEventListener('abort', () => {
      if (!finished) {
        clearTimeout(timer);
        console.log(`  search "${text}" aborted: nobody is waiting for it any more`);
        reject(signal.reason);
      }
    });
  });

console.log('typing a, ab, abc quickly:');
const query = new State('a');
const results = resource(() => query.get(), search, { initial: [] });
const stop = effect(() => {
  console.log(`  results: [${results.get().join(', ')}]${results.pending() ? ' (loading)' : ''}`);
});
for (const text of ['ab', 'abc']) {
  await sleep(10);
  query.set(text);
}
await sleep(250);
stop();
results.dispose();

console.log('\na search that fails says why, and the next one clears it:');
const word = new State('abc');
const failing = resource(
  () => word.get(),
  async (text) => {
    if (text === 'abcd') {
      throw new Error('the search service is down');
    }
    return text.toUpperCase();
  },
  { initial: '' }
);
await sleep(20);
console.log(`  "abc" answered ${JSON.stringify(failing.get())}`);
word.set('abcd');
await sleep(20);
console.log(`  "abcd" failed: ${failing.error().message}`);
try {
  failing.get();
} catch (err) {
  console.log(`  get() rethrows it: ${err.message}`);
}
console.log(
  `  latest() still holds ${JSON.stringify(failing.latest())}, for a view to show beside the error`
);
word.set('abcde');
await sleep(20);
console.log(`  "abcde" answered ${JSON.stringify(failing.get())}, error ${failing.error()}`);
failing.dispose();15:["$","section",null,{"aria-labelledby":"source","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"source","children":"Source"}],["$","figure",null,{"aria-label":"demos/signals/01-resource.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar justify-between","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"demos/signals/01-resource.js"}],["$","$L22",null,{"label":"Copy demos/signals/01-resource.js","text":"$23"}]]}],"$L24"]}]]}]
16:["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/21zegx2_b0hd1.css","precedence":"next"}]
17:["$","script","script-0",{"src":"/_next/static/chunks/166nq1_isl17h.js","async":true}]
18:["$","$L25",null,{"children":["$","$1e",null,{"name":"Next.MetadataOutlet","children":"$@26"}]}]
21:true
8:300
24:["$","pre",null,{"className":"overflow-x-auto px-5 pt-[18px] pb-[22px] font-mono text-code text-fg-code focus-visible:-outline-offset-2","data-copy-body":"","tabIndex":0,"children":["$","code",null,{"children":[["$","span","0",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}],["$","span","1",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A value that loads: a key, a load that runs from it, and the last answer held."}]],"\n"]}],["$","span","2",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","3",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/signals/01-resource.js"}]],"\n"]}],["$","span","4",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","5",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * No terminal needed. A search box types `a`, `ab`, `abc` faster than the search"}]],"\n"]}],["$","span","6",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * answers, and the one for `a` is the slowest -- so by hand this is the race"}]],"\n"]}],["$","span","7",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * every loader writes a counter for: the late answer for `a` arriving after the"}]],"\n"]}],["$","span","8",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * answer for `abc` and putting the wrong results on screen."}]],"\n"]}],["$","span","9",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","10",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `resource()` does not have the race. Each new key aborts the load before it"}]],"\n"]}],["$","span","11",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * (its `AbortSignal` fires, which is what makes this search stop its timer), an"}]],"\n"]}],["$","span","12",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * answer from a load that was aborted is dropped even by a loader that ignores"}]],"\n"]}],["$","span","13",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * the signal, and reads hold the last answer while the next one loads -- so a"}]],"\n"]}],["$","span","14",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * results pane does not blank between two searches."}]],"\n"]}],["$","span","15",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}],["$","span","16",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { effect, resource, State } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/signals'"}],";"],"\n"]}],["$","span","17",{"children":[[],"\n"]}],["$","span","18",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"sleep"}]," = (ms) => ",["$","span","4",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," Promise((resolve) => ",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"setTimeout"}],"(resolve, ms));"],"\n"]}],["$","span","19",{"children":[[],"\n"]}],["$","span","20",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** A search that takes longer the shorter the query is, and stops when told to. */"}]],"\n"]}],["$","span","21",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ","$L27"," = (text, signal) =>"],"\n"]}],"$L28","$L29","$L2a","$L2b","$L2c","$L2d","$L2e","$L2f","$L30","$L31","$L32","$L33","$L34","$L35","$L36","$L37","$L38","$L39","$L3a","$L3b","$L3c","$L3d","$L3e","$L3f","$L40","$L41","$L42","$L43","$L44","$L45","$L46","$L47","$L48","$L49","$L4a","$L4b","$L4c","$L4d","$L4e","$L4f","$L50","$L51","$L52","$L53","$L54","$L55","$L56","$L57","$L58","$L59","$L5a","$L5b","$L5c","$L5d","$L5e","$L5f","$L60","$L61","$L62","$L63","$L64","$L65"]}]}]
26:null
8:C
27:["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"search"}]
28:["$","span","22",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," Promise((resolve, reject) => {"],"\n"]}]
29:["$","span","23",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," timer = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"setTimeout"}],"("],"\n"]}]
2a:["$","span","24",{"children":[["      () => {"],"\n"]}]
2b:["$","span","25",{"children":[["        finished = ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],";"],"\n"]}]
2c:["$","span","26",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"resolve"}],"([",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${","text","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"-1`"}],", ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${","text","}",["$","span","13",{"style":{"color":"var(--color-syn-string)"},"children":"-2`"}],"]);"],"\n"]}]
2d:["$","span","27",{"children":[["      },"],"\n"]}]
2e:["$","span","28",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-number)"},"children":"160"}]," - text.length * ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"40"}]],"\n"]}]
2f:["$","span","29",{"children":[["    );"],"\n"]}]
30:["$","span","30",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"let"}]," finished = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],";"],"\n"]}]
31:["$","span","31",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the signal fires for a load that is superseded or disposed, finished or not"}]],"\n"]}]
32:["$","span","32",{"children":[["    signal.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"addEventListener"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'abort'"}],", () => {"],"\n"]}]
33:["$","span","33",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (!finished) {"],"\n"]}]
34:["$","span","34",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"clearTimeout"}],"(timer);"],"\n"]}]
35:["$","span","35",{"children":[["        console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  search \""}],"$${","text","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"\" aborted: nobody is waiting for it any more`"}],");"],"\n"]}]
36:["$","span","36",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"reject"}],"(signal.reason);"],"\n"]}]
37:["$","span","37",{"children":[["      }"],"\n"]}]
38:["$","span","38",{"children":[["    });"],"\n"]}]
39:["$","span","39",{"children":[["  });"],"\n"]}]
3a:["$","span","40",{"children":[[],"\n"]}]
3b:["$","span","41",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'typing a, ab, abc quickly:'"}],");"],"\n"]}]
3c:["$","span","42",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," query = ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","6",{"style":{"color":"var(--color-syn-string)"},"children":"'a'"}],");"],"\n"]}]
3d:["$","span","43",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," results = ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"resource"}],"(() => query.",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"(), search, { initial: [] });"],"\n"]}]
3e:["$","span","44",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," stop = ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"effect"}],"(() => {"],"\n"]}]
3f:["$","span","45",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  results: ["}],"$${","results.",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"().",["$","span","8",{"style":{"color":"var(--color-syn-function)"},"children":"join"}],"(",["$","span","10",{"style":{"color":"var(--color-syn-string)"},"children":"', '"}],")","}",["$","span","13",{"style":{"color":"var(--color-syn-string)"},"children":"]"}],"$${","results.",["$","span","16",{"style":{"color":"var(--color-syn-function)"},"children":"pending"}],"() ? ",["$","span","18",{"style":{"color":"var(--color-syn-string)"},"children":"' (loading)'"}]," : ",["$","span","20",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],"}",["$","span","22",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
40:["$","span","46",{"children":[["});"],"\n"]}]
41:["$","span","47",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," text ",["$","span","4",{"style":{"color":"var(--color-syn-keyword)"},"children":"of"}]," [",["$","span","6",{"style":{"color":"var(--color-syn-string)"},"children":"'ab'"}],", ",["$","span","8",{"style":{"color":"var(--color-syn-string)"},"children":"'abc'"}],"]) {"],"\n"]}]
42:["$","span","48",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"sleep"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"10"}],");"],"\n"]}]
43:["$","span","49",{"children":[["  query.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(text);"],"\n"]}]
44:["$","span","50",{"children":[["}"],"\n"]}]
45:["$","span","51",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"sleep"}],"(",["$","span","4",{"style":{"color":"var(--color-syn-number)"},"children":"250"}],");"],"\n"]}]
46:["$","span","52",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
47:["$","span","53",{"children":[["results.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"dispose"}],"();"],"\n"]}]
48:["$","span","54",{"children":[[],"\n"]}]
49:["$","span","55",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'\\na search that fails says why, and the next one clears it:'"}],");"],"\n"]}]
4a:["$","span","56",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," word = ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(",["$","span","6",{"style":{"color":"var(--color-syn-string)"},"children":"'abc'"}],");"],"\n"]}]
4b:["$","span","57",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," failing = ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"resource"}],"("],"\n"]}]
4c:["$","span","58",{"children":[["  () => word.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"(),"],"\n"]}]
4d:["$","span","59",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"async"}]," (text) => {"],"\n"]}]
4e:["$","span","60",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (text === ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'abcd'"}],") {"],"\n"]}]
4f:["$","span","61",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"throw"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"Error"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'the search service is down'"}],");"],"\n"]}]
50:["$","span","62",{"children":[["    }"],"\n"]}]
51:["$","span","63",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," text.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"toUpperCase"}],"();"],"\n"]}]
52:["$","span","64",{"children":[["  },"],"\n"]}]
53:["$","span","65",{"children":[["  { initial: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"''"}]," }"],"\n"]}]
54:["$","span","66",{"children":[[");"],"\n"]}]
55:["$","span","67",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"sleep"}],"(",["$","span","4",{"style":{"color":"var(--color-syn-number)"},"children":"20"}],");"],"\n"]}]
56:["$","span","68",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  \"abc\" answered "}],"$${","JSON.",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"stringify"}],"(failing.",["$","span","8",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"())","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
57:["$","span","69",{"children":[["word.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'abcd'"}],");"],"\n"]}]
58:["$","span","70",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"sleep"}],"(",["$","span","4",{"style":{"color":"var(--color-syn-number)"},"children":"20"}],");"],"\n"]}]
59:["$","span","71",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  \"abcd\" failed: "}],"$${","failing.",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"error"}],"().message","}",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
5a:["$","span","72",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"try"}]," {"],"\n"]}]
5b:["$","span","73",{"children":[["  failing.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"();"],"\n"]}]
5c:["$","span","74",{"children":[["} ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"catch"}]," (err) {"],"\n"]}]
5d:["$","span","75",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  get() rethrows it: "}],"$${","err.message","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
5e:["$","span","76",{"children":[["}"],"\n"]}]
5f:["$","span","77",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"("],"\n"]}]
60:["$","span","78",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"`  latest() still holds "}],"$${","JSON.",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"stringify"}],"(failing.",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"latest"}],"())","}",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":", for a view to show beside the error`"}]],"\n"]}]
61:["$","span","79",{"children":[[");"],"\n"]}]
62:["$","span","80",{"children":[["word.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'abcde'"}],");"],"\n"]}]
63:["$","span","81",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"sleep"}],"(",["$","span","4",{"style":{"color":"var(--color-syn-number)"},"children":"20"}],");"],"\n"]}]
64:["$","span","82",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  \"abcde\" answered "}],"$${","JSON.",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"stringify"}],"(failing.",["$","span","8",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"())","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":", error "}],"$${","failing.",["$","span","14",{"style":{"color":"var(--color-syn-function)"},"children":"error"}],"()","}",["$","span","17",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
65:["$","span","83",{"children":[["failing.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"dispose"}],"();"],null]}]
c:"$undefined"
a:"$undefined"
6:"$undefined"
20:"$undefined"
19:"$undefined"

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
d:[["children",{"s":"__PAGE__","h":160,"d":{"r":["$","$2","c",{"children":[["$","div",null,{"className":"flex flex-1 flex-col","children":[["$","div",null,{"className":"relative overflow-hidden border-b border-line ","children":[["$","$L10",null,{"variant":"sweep"}],["$","div",null,{"className":"layout-page relative flex flex-col gap-4 pt-9 pb-10 sm:pt-12 sm:pb-12","children":[["$","nav",null,{"aria-label":"Breadcrumb","children":["$","ol",null,{"className":"flex flex-wrap items-center gap-x-1.5 font-mono text-[13px] text-fg-body","children":[["$","li","Examples",{"className":"flex items-center gap-x-1.5","children":[null,["$","$L11",null,{"href":"/examples","className":"hover:text-brand","children":"Examples"}]]}],["$","li","Components",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","$L11",null,{"href":"/examples#demos-components","className":"hover:text-brand","children":"Components"}]]}],["$","li","qrcode",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","span",null,{"aria-current":"page","children":"qrcode"}]]}]]}]}],[["$","h1",null,{"className":"font-mono text-[30px] leading-[1.1] font-bold tracking-[-0.02em] break-words text-fg-strong sm:text-[44px]","children":"qrcode"}],["$","p",null,{"className":"lede-docs max-w-[40em]","children":[["$","$2","0",{"children":"A QR code: the encoder, and the two ways to draw one in cells."}]]}],["$","p",null,{"className":"flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-fg-body","children":[["$","code",null,{"className":"font-mono","children":"demos/components/10-qrcode.js"}],["$","a",null,{"className":"text-link hover:text-brand","href":"https://github.com/ttylabs/sigil/blob/main/demos/components/10-qrcode.js","rel":"noreferrer","target":"_blank","children":"Source on GitHub"}]]}]]]}]]}],["$","div",null,{"className":"layout-page pb-24","children":["$","div",null,{"className":"max-w-[820px]","children":[["$","section",null,{"aria-labelledby":"what","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"what","children":"What it shows"}],["$","div",null,{"className":"mt-4","children":["$","div",null,{"className":"prose-sigil min-w-0 max-w-[44rem]","children":[["$","p","p-0",{"children":[["$","strong","strong-0",{"children":"The check is to scan one of these with a phone."}]," Everything a test can say\nabout this component it already says -- every matrix here is compared against a\nreference encoder's, module for module -- and what no test can say is whether\nyour terminal's font draws a contiguous half block, whether your colours have\nthe contrast a camera needs, and whether your scanner reads the result. That\none needs a camera."]}],"\n",["$","p","p-1",{"children":["A pipe and a terminal get the ",["$","strong","strong-0",{"children":"same bytes"}],", which is the one thing in this\nfile worth knowing before running it: the component borrows the terminal's own\ntwo colours rather than painting any, so the drawn modules are whichever ones\nits foreground already is and there is not one escape sequence in the output at\nany colour level. ",["$","code","code-0",{"children":"SIGIL_COLOR_SCHEME=light"}]," flips which modules are drawn."]}],"\n",["$","p","p-2",{"children":[["$","code","code-0",{"children":"paint: true"}]," is the opt-in that paints black on white instead, for a terminal\nwhose own two colours lack the contrast a camera needs. It costs an uneven\nborder: a painted code is a white rectangle of whole cells and a symbol is an\nodd number of module rows, so the vertical border is odd and comes out one\nmodule on one edge and two on the other, where borrowing leaves the odd\nhalf-cell as the page and the border is the quiet zone and nothing else."]}],"\n","$L12"]}]}]]}],"$L13","$L14","$L15","$L16"]}]}]]}],["$L17","$L18"],"$L19"]}],"p":"$@1a","v":null,"s":"$8"}}]]
b:[["children",{"s":{"n":"name","t":"d","k":"10-qrcode","s":[]},"h":131168,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@c","v":"$7","s":"$8"},"c":"$Qd"}]]
9:[["children",{"s":{"n":"folder","t":"d","k":"components","s":[]},"h":393312,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@a","v":"$7","s":"$8"},"c":"$Qb"}]]
1:[["children",{"s":"examples","h":262208,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@6","v":"$7","s":"$8"},"c":"$Q9"}]]
0:{"t":{"t":{"s":"","h":262160,"c":"$Q1"},"h":{"r":["$","$2","h",{"children":[null,["$","$L1c",null,{"children":[["$","meta","0",{"charSet":"utf-8"}],["$","meta","1",{"name":"viewport","content":"width=device-width, initial-scale=1"}],["$","meta","2",{"name":"theme-color","content":"#0d0915"}]]}],["$","$L1e",null,{"children":[["$","div",null,{"hidden":true,"children":["$","$1f",null,{"name":"Next.Metadata","children":[["$","title","0",{"children":"qrcode · Components · sigil"}],["$","meta","1",{"name":"description","content":"A QR code: the encoder, and the two ways to draw one in cells."}],["$","meta","2",{"name":"application-name","content":"sigil"}],["$","link","3",{"rel":"manifest","href":"/manifest.webmanifest"}],["$","link","4",{"rel":"canonical","href":"https://sigil.ttylabs.dev/examples/components/10-qrcode"}],["$","meta","5",{"property":"og:title","content":"qrcode · Components · sigil"}],["$","meta","6",{"property":"og:description","content":"A QR code: the encoder, and the two ways to draw one in cells."}],["$","meta","7",{"property":"og:url","content":"https://sigil.ttylabs.dev/examples/components/10-qrcode"}],["$","meta","8",{"property":"og:site_name","content":"sigil"}],["$","meta","9",{"property":"og:locale","content":"en_US"}],["$","meta","10",{"property":"og:image","content":"https://sigil.ttylabs.dev/examples/components/10-qrcode/opengraph-image?31478c84f20f030b"}],["$","meta","11",{"property":"og:image:type","content":"image/png"}],["$","meta","12",{"property":"og:image:width","content":"1200"}],["$","meta","13",{"property":"og:image:height","content":"630"}],["$","meta","14",{"property":"og:image:alt","content":"A sigil demo"}],["$","meta","15",{"property":"og:type","content":"website"}],["$","meta","16",{"name":"twitter:card","content":"summary_large_image"}],["$","meta","17",{"name":"twitter:title","content":"qrcode · Components · sigil"}],["$","meta","18",{"name":"twitter:description","content":"A QR code: the encoder, and the two ways to draw one in cells."}],["$","meta","19",{"name":"twitter:image","content":"https://sigil.ttylabs.dev/examples/components/10-qrcode/opengraph-image?31478c84f20f030b"}],["$","meta","20",{"name":"twitter:image:alt","content":"A sigil demo"}],["$","meta","21",{"name":"twitter:image:type","content":"image/png"}],["$","meta","22",{"name":"twitter:image:width","content":"1200"}],["$","meta","23",{"name":"twitter:image:height","content":"630"}],["$","link","24",{"rel":"icon","href":"/favicon.ico?favicon.3s0lmfzjpnuz8.ico","sizes":"48x48","type":"image/x-icon"}],["$","link","25",{"rel":"icon","href":"/icon.svg?icon.043tsn8hmhm1z.svg","sizes":"any","type":"image/svg+xml"}],["$","link","26",{"rel":"apple-touch-icon","href":"/apple-icon.png?apple-icon.1o1i67hvsz906.png","sizes":"180x180","type":"image/png"}],["$","$L20","27",{}]]}]}],null]}],["$","meta",null,{"name":"next-size-adjust","content":""}]]}],"p":"$@21","v":null,"s":"$8"}},"u":"$@22","b":"upoWMmG-Z4YikkNjvXUfe"}
23:I[32959,["$e","$f"],"CopyButton"]
9d:I[48291,["$3"],"OutletBoundary"]
:HL["/_next/static/chunks/21zegx2_b0hd1.css","style"]
12:["$","p","p-3",{"children":"It reads no keys, so there is nothing here that needs a terminal on both sides."}]
13:["$","section",null,{"aria-labelledby":"run","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"run","children":"Run it"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"The demos import the built package, so build once from a clone of the repository."}],["$","figure",null,{"aria-label":"How to run demos/components/10-qrcode.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L23",null,{"label":"Copy the commands","text":"pnpm build\nnode demos/components/10-qrcode.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"pnpm build"]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/components/10-qrcode.js"]}]]}]]}],[["$","p",null,{"className":"mt-5 text-[15px] leading-[1.6] text-fg-body","children":"The header of the file lists these as well:"}],["$","figure",null,{"aria-label":"More ways to run demos/components/10-qrcode.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L23",null,{"label":"Copy the commands","text":"node demos/components/10-qrcode.js | cat\nNO_COLOR=1 node demos/components/10-qrcode.js\nSIGIL_COLOR_SCHEME=light NO_COLOR=1 node demos/components/10-qrcode.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/components/10-qrcode.js | cat",["$","span","2",{"className":"text-dim","children":"     <- a different code, on purpose"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"NO_COLOR=1 node demos/components/10-qrcode.js"]}],["$","div","2",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"SIGIL_COLOR_SCHEME=light NO_COLOR=1 node demos/components/10-qrcode.js"]}]]}]]}]]]]}]
14:["$","section",null,{"aria-labelledby":"output","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"output","children":"What it prints"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"What the demo wrote when it was run with its output piped, which is how the demos are tested."}],["$","figure",null,{"aria-label":"What node demos/components/10-qrcode.js printed","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L23",null,{"label":"Copy the commands","text":"node demos/components/10-qrcode.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],["$","span","1",{"className":"text-dim","children":"node demos/components/10-qrcode.js"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","2",{"className":"min-h-[1lh] whitespace-pre ","children":["  Scan these. That is the only check that matters, and it is the one"]}],["$","div","3",{"className":"min-h-[1lh] whitespace-pre ","children":["  nothing in the test suite can make."]}],["$","div","4",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","5",{"className":"min-h-[1lh] whitespace-pre ","children":["  https://github.com/ttylabs/sigil"]}],["$","div","6",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","7",{"className":"min-h-[1lh] whitespace-pre ","children":["  compact -- 31 columns by 16 lines"]}],["$","div","8",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","9",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄"]}],["$","div","10",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["█ ▄▄▄▄▄ ███▀▄▄   ▀▄▄▄ █ ▄▄▄▄▄ █"]}],["$","div","11",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["█ █   █ █ █ ▀█▄▀ █▀▄▀▀█ █   █ █"]}],["$","div","12",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["█ █▄▄▄█ █  █▄▀██▄▄█ ▄▄█ █▄▄▄█ █"]}],["$","div","13",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["█▄▄▄▄▄▄▄█ █ █▄█ █ █▄█ █▄▄▄▄▄▄▄█"]}],["$","div","14",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["█ ▀ ▄  ▄█▀▄▄█▄▀▀▀▄▄▀▀ █   ▄▄█▀█"]}],["$","div","15",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["█ █ █ █▄█ ▄█ █ ▄ ▄▄ █▀███▄▀█▀██"]}],["$","div","16",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["█ █ █ █▄█▄ ████▄ ▀▄█▀ ▀▀▀▀▄▄█▀█"]}],["$","div","17",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["█▄▄ ▄▀▄▄▄ ██ ▀█▀█▀▄▄▀  ▀▀ ▄▄▀██"]}],["$","div","18",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["█  ▀▄▄ ▄▄▄█▄▀▄▀▀▀█   █ ▀ ▀▄ █▀█"]}],["$","div","19",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["█ █▀▄▀▄▄█▄██▄  ▄ ▀▄██ ▀ ▄▄█▄▀██"]}],["$","div","20",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["█▄█▄▄▄█▄▄ ▄▄▀▀█▄█▀▄█▄ ▄▄▄ ▀   █"]}],["$","div","21",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["█ ▄▄▄▄▄ █▀ █▀██▀ ▄▄▄  █▄█ ▄▄▀██"]}],["$","div","22",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["█ █   █ █ ▀▄▄ █▀█▀ ▀▀ ▄▄▄▄▀  ▀█"]}],["$","div","23",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["█ █▄▄▄█ █▄▀ ██▄▀▄ █▄▄  ▄ ▄ ▄ ██"]}],["$","div","24",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["█▄▄▄▄▄▄▄█▄██▄▄▄█▄█▄█▄██▄▄▄█▄███"]}],["$","div","25",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","26",{"className":"min-h-[1lh] whitespace-pre ","children":["  large -- 62 columns by 31 lines"]}],"$L24","$L25","$L26","$L27","$L28","$L29","$L2a","$L2b","$L2c","$L2d","$L2e","$L2f","$L30","$L31","$L32","$L33","$L34","$L35","$L36","$L37","$L38","$L39","$L3a","$L3b","$L3c","$L3d","$L3e","$L3f","$L40","$L41","$L42","$L43","$L44","$L45","$L46","$L47","$L48","$L49","$L4a","$L4b","$L4c","$L4d","$L4e","$L4f","$L50","$L51","$L52","$L53","$L54","$L55","$L56","$L57","$L58","$L59","$L5a","$L5b","$L5c","$L5d","$L5e","$L5f","$L60","$L61","$L62","$L63","$L64","$L65","$L66","$L67","$L68","$L69","$L6a","$L6b","$L6c"]}]]}]]]}]
6d:T16b7,import { strip } from '@ttylabs/sigil/ansi';
import { encodeQr, qrcode } from '@ttylabs/sigil/components';
import { stringWidth } from '@ttylabs/sigil/width';

/**
 * A QR code: the encoder, and the two ways to draw one in cells.
 *
 *   node demos/components/10-qrcode.js
 *   node demos/components/10-qrcode.js | cat     <- a different code, on purpose
 *   NO_COLOR=1 node demos/components/10-qrcode.js
 *   SIGIL_COLOR_SCHEME=light NO_COLOR=1 node demos/components/10-qrcode.js
 *
 * **The check is to scan one of these with a phone.** Everything a test can say
 * about this component it already says -- every matrix here is compared against a
 * reference encoder's, module for module -- and what no test can say is whether
 * your terminal's font draws a contiguous half block, whether your colours have
 * the contrast a camera needs, and whether your scanner reads the result. That
 * one needs a camera.
 *
 * A pipe and a terminal get the **same bytes**, which is the one thing in this
 * file worth knowing before running it: the component borrows the terminal's own
 * two colours rather than painting any, so the drawn modules are whichever ones
 * its foreground already is and there is not one escape sequence in the output at
 * any colour level. `SIGIL_COLOR_SCHEME=light` flips which modules are drawn.
 *
 * `paint: true` is the opt-in that paints black on white instead, for a terminal
 * whose own two colours lack the contrast a camera needs. It costs an uneven
 * border: a painted code is a white rectangle of whole cells and a symbol is an
 * odd number of module rows, so the vertical border is odd and comes out one
 * module on one edge and two on the other, where borrowing leaves the odd
 * half-cell as the page and the border is the quiet zone and nothing else.
 *
 * It reads no keys, so there is nothing here that needs a terminal on both sides.
 */

const url = 'https://github.com/ttylabs/sigil';

/**
 * How big a drawn code is, in cells.
 *
 * `String.length` is the wrong answer and is the obvious one: above colour level
 * 0 every line carries the SGR that paints the two colours, so a code's first
 * line is a dozen characters longer than it is columns wide -- and this demo
 * printed the character count for a round.
 * Stripping and then measuring display columns is what every other size in this
 * repository is measured through, for the same reason the table's own column
 * widths are.
 *
 * @param {string} drawn - What `qrcode()` answered.
 * @returns {string} The size, as columns by lines.
 */
function sizeOf(drawn) {
  const lines = drawn.split('\n');
  return `${stringWidth(strip(lines[0]))} columns by ${lines.length} lines`;
}

console.log(`
  Scan these. That is the only check that matters, and it is the one
  nothing in the test suite can make.

  ${url}
`);

// the compact form, which is the one the ticket described: a half block per cell,
// so one cell holds two vertically stacked modules and a module comes out one
// column by half a cell -- which on a terminal whose cells are about twice as
// tall as they are wide is about square
const compact = qrcode(url);
console.log(`  compact -- ${sizeOf(compact)}\n`);
console.log(compact);

// and the large one, which is two columns per module and one row: the same
// symbol, about square again, and twice the size on both axes. What to reach for
// when a scanner is struggling or the font is small
const large = qrcode(url, { form: 'large' });
console.log(`\n  large -- ${sizeOf(large)}\n`);
console.log(large);

// what the encoder chose, which is most of what there is to get wrong
const code = encodeQr(url);
console.log(`
  mode     ${code.mode}
  version  ${code.version}, which is ${code.size} modules square
  level    ${code.ecc}
  mask     ${code.mask} of the eight, chosen by the spec's penalty score
`);

// the four levels, so that what error correction costs in size is a thing on
// screen rather than a number in a table. H recovers about thirty per cent of a
// damaged symbol and is one version larger than L for this payload -- a screen is
// not damaged, which is why the default is M. The loop prints the real versions
// rather than a number in this comment, which is what the comment said wrongly
// for a commit
console.log('  what each error-correction level costs, for this payload:\n');
for (const ecc of ['L', 'M', 'Q', 'H']) {
  const one = encodeQr(url, { ecc });
  const drawn = qrcode(url, { ecc });
  console.log(
    `    ${ecc}  version ${String(one.version).padStart(2)}, ` +
      `${String(one.size).padStart(3)} modules square, ` +
      sizeOf(drawn)
  );
}

// the quiet zone, which is the thing most hand-rolled terminal QR renderers lose.
// Four light modules on every side is what a scanner locates the symbol against,
// and a code drawn flush against a text run is frequently unscannable -- so it is
// in the matrix rather than in padding, where a theme cannot take it away. The one
// below is drawn with **none**, and it is here to be the harder scan: the codes
// above have their quiet zone and this one does not
console.log(`
  and the same code with no quiet zone, which is the thing to try scanning
  second: a scanner that reads the one above and not this one is the quiet
  zone earning its place.
`);
console.log(qrcode(url, { quietZone: 0 }));

console.log(`
  Both forms hold the same symbol -- the compact one is the large one with
  its rows folded two to a cell. If one scans and the other does not, that
  is your terminal's font rather than the code: the half blocks have to
  meet, and some fonts draw them a pixel short at small sizes.

  scripts/terminal-probe.mjs --qrcode is the same claim with more of it,
  including the braille rendering this component deliberately does not
  offer and which is expected not to scan.
`);15:["$","section",null,{"aria-labelledby":"source","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"source","children":"Source"}],["$","figure",null,{"aria-label":"demos/components/10-qrcode.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar justify-between","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"demos/components/10-qrcode.js"}],["$","$L23",null,{"label":"Copy demos/components/10-qrcode.js","text":"$6d"}]]}],"$L6e"]}]]}]
16:["$","section",null,{"aria-labelledby":"more","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"more","children":"More in components"}],["$","ul",null,{"className":"mt-4 grid gap-x-6 gap-y-1.5 font-mono text-[13px] sm:grid-cols-2","children":[["$","li","01-spinner",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/01-spinner","children":"spinner"}]}],["$","li","02-progress",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/02-progress","children":"progress"}]}],["$","li","03-table",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/03-table","children":"table"}]}],["$","li","04-prompts",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/04-prompts","children":"prompts"}]}],["$","li","05-live-region",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/05-live-region","children":"live-region"}]}],["$","li","06-ansi-and-wrap",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/06-ansi-and-wrap","children":"ansi-and-wrap"}]}],["$","li","07-typewriter",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/07-typewriter","children":"typewriter"}]}],["$","li","08-large-text",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/08-large-text","children":"large-text"}]}],["$","li","09-decrypt",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/09-decrypt","children":"decrypt"}]}],["$","li","10-qrcode",{"children":["$","span",null,{"aria-current":"page","className":"text-fg-strong","children":"qrcode"}]}],["$","li","11-choices",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/11-choices","children":"choices"}]}],["$","li","12-autocomplete",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/12-autocomplete","children":"autocomplete"}]}],["$","li","13-number",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/13-number","children":"number"}]}],["$","li","14-group",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/14-group","children":"group"}]}],["$","li","15-tasks",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/15-tasks","children":"tasks"}]}],["$","li","16-log",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/16-log","children":"log"}]}],["$","li","17-note",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/17-note","children":"note"}]}],["$","li","18-path",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/18-path","children":"path"}]}],["$","li","19-date",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/19-date","children":"date"}]}],["$","li","20-key-help",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/20-key-help","children":"key-help"}]}],["$","li","21-list",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/21-list","children":"list"}]}],["$","li","22-group-multiselect",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/22-group-multiselect","children":"group-multiselect"}]}],["$","li","23-autocomplete-multiselect",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/23-autocomplete-multiselect","children":"autocomplete-multiselect"}]}],["$","li","24-select-key",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/24-select-key","children":"select-key"}]}],["$","li","25-sort",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/25-sort","children":"sort"}]}],["$","li","26-multi-progress",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/26-multi-progress","children":"multi-progress"}]}],"$L6f","$L70","$L71","$L72","$L73","$L74","$L75","$L76","$L77","$L78","$L79","$L7a","$L7b","$L7c","$L7d","$L7e","$L7f","$L80","$L81","$L82","$L83","$L84","$L85","$L86","$L87","$L88","$L89","$L8a","$L8b","$L8c","$L8d","$L8e","$L8f","$L90","$L91","$L92","$L93","$L94","$L95","$L96","$L97","$L98","$L99","$L9a","$L9b","$L9c"]}]]}]
17:["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/21zegx2_b0hd1.css","precedence":"next"}]
18:["$","script","script-0",{"src":"/_next/static/chunks/166nq1_isl17h.js","async":true}]
19:["$","$L9d",null,{"children":["$","$1f",null,{"name":"Next.MetadataOutlet","children":"$@9e"}]}]
22:true
8:300
24:["$","div","27",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
25:["$","div","28",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██████████████████████████████████████████████████████████████"]}]
26:["$","div","29",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██              ████████          ██        ██              ██"]}]
27:["$","div","30",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██████████  ██████  ████        ██████  ██  ██████████  ██"]}]
28:["$","div","31",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██      ██  ██  ██  ████  ██  ████  ██████  ██      ██  ██"]}]
29:["$","div","32",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██      ██  ██  ██    ████    ██  ██    ██  ██      ██  ██"]}]
2a:["$","div","33",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██      ██  ██    ██  ██████    ██      ██  ██      ██  ██"]}]
2b:["$","div","34",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██████████  ██    ████  ██████████  ██████  ██████████  ██"]}]
2c:["$","div","35",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██              ██  ██  ██  ██  ██  ██  ██  ██              ██"]}]
2d:["$","div","36",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██████████████████  ██  ██████  ██  ██████  ██████████████████"]}]
2e:["$","div","37",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██          ████    ██  ██████    ████  ██          ██████"]}]
2f:["$","div","38",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██      ██    ████  ████████      ████      ██      ██████  ██"]}]
30:["$","div","39",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██  ██  ██  ██    ██  ██            ██████████  ██████████"]}]
31:["$","div","40",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██  ██  ██████  ████  ██  ██  ████  ██  ████████  ██  ████"]}]
32:["$","div","41",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██  ██  ██  ██    ████████    ██  ████  ████████    ██████"]}]
33:["$","div","42",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██  ██  ████████  ██████████    ████            ██████  ██"]}]
34:["$","div","43",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██        ██        ████  ██████████    ██    ████      ██████"]}]
35:["$","div","44",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██████  ██  ██████  ████    ██  ██  ████            ████  ████"]}]
36:["$","div","45",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██    ██            ██  ██  ████████      ██  ██  ██    ██████"]}]
37:["$","div","46",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██      ████  ██████████  ██      ██      ██        ██  ██  ██"]}]
38:["$","div","47",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ████  ██    ██  ████          ██  ████  ██      ██  ██████"]}]
39:["$","div","48",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██  ██  ██████████████    ██    ██████      ████████  ████"]}]
3a:["$","div","49",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██      ██          ██████  ████  ██            ██      ██"]}]
3b:["$","div","50",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██████████████████  ████    ██████  ██████  ██████          ██"]}]
3c:["$","div","51",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██              ████  ██████████            ██  ██      ██████"]}]
3d:["$","div","52",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██████████  ██    ██  ████    ██████    ██████  ████  ████"]}]
3e:["$","div","53",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██      ██  ██  ██      ████████  ████          ██    ████"]}]
3f:["$","div","54",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██      ██  ██    ████  ██  ██          ████████        ██"]}]
40:["$","div","55",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██      ██  ██  ██  ████  ██    ██                    ████"]}]
41:["$","div","56",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██  ██████████  ████    ██████  ██  ██████    ██  ██  ██  ████"]}]
42:["$","div","57",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██              ██  ████      ██  ██  ██  ████      ██  ██████"]}]
43:["$","div","58",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["██████████████████████████████████████████████████████████████"]}]
44:["$","div","59",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
45:["$","div","60",{"className":"min-h-[1lh] whitespace-pre ","children":["  mode     byte"]}]
46:["$","div","61",{"className":"min-h-[1lh] whitespace-pre ","children":["  version  3, which is 29 modules square"]}]
47:["$","div","62",{"className":"min-h-[1lh] whitespace-pre ","children":["  level    M"]}]
48:["$","div","63",{"className":"min-h-[1lh] whitespace-pre ","children":["  mask     2 of the eight, chosen by the spec's penalty score"]}]
49:["$","div","64",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
4a:["$","div","65",{"className":"min-h-[1lh] whitespace-pre ","children":["  what each error-correction level costs, for this payload:"]}]
4b:["$","div","66",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
4c:["$","div","67",{"className":"min-h-[1lh] whitespace-pre ","children":["    L  version  2,  25 modules square, 27 columns by 14 lines"]}]
4d:["$","div","68",{"className":"min-h-[1lh] whitespace-pre ","children":["    M  version  3,  29 modules square, 31 columns by 16 lines"]}]
4e:["$","div","69",{"className":"min-h-[1lh] whitespace-pre ","children":["    Q  version  3,  29 modules square, 31 columns by 16 lines"]}]
4f:["$","div","70",{"className":"min-h-[1lh] whitespace-pre ","children":["    H  version  4,  33 modules square, 35 columns by 18 lines"]}]
50:["$","div","71",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
51:["$","div","72",{"className":"min-h-[1lh] whitespace-pre ","children":["  and the same code with no quiet zone, which is the thing to try scanning"]}]
52:["$","div","73",{"className":"min-h-[1lh] whitespace-pre ","children":["  second: a scanner that reads the one above and not this one is the quiet"]}]
53:["$","div","74",{"className":"min-h-[1lh] whitespace-pre ","children":["  zone earning its place."]}]
54:["$","div","75",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
55:["$","div","76",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["       ▄▄▄▄     ▄    ▄"]}]
56:["$","div","77",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":[" █▀▀▀█ █▀█ ██ ▄ ▄█▀█▄█ █▀▀▀█"]}]
57:["$","div","78",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":[" █   █ █ ▀▄ ██▄ ▀▄▀  █ █   █"]}]
58:["$","div","79",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":[" ▀▀▀▀▀ █ ▄▀█ █▀█▀█ █▀█ ▀▀▀▀▀"]}]
59:["$","div","80",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["▀█▀▀▀▀▀█▄▀ █▀█▄█ ▀██ █▀▀▀▀▀██"]}]
5a:["$","div","81",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":[" ▄ █ ▄▀█ ▀█▀█   ▀▀ ▄▄█▄▄ ███▄"]}]
5b:["$","div","82",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":[" █ █ █▀█ ▀█▄█▄▀ █▀▄█ ████ ▀▄█"]}]
5c:["$","div","83",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":[" ▀ ▀▄▀▀▀▀▄█▀███▄▄▀▀▄  ▄▄ ▀▀█▄"]}]
5d:["$","div","84",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["▀▀▄▀ ▀▀▀ █▀▄ █▄█▄▀▀ ▄ ▄ ▄▀▀▄█"]}]
5e:["$","div","85",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":[" ▄▄▀█ ▀█▀██ ▀   █ ▄▄▀▄   █ █▄"]}]
5f:["$","div","86",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":[" █ ▀ █▀▀▀▀▀█▄▄▀▄▄▀█▀   ▀▀█▀ ▀"]}]
60:["$","div","87",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":["▀▀▀▀▀▀▀█▄▀█▄▄██▀ ▀▀▀ █▀█   ▄▄"]}]
61:["$","div","88",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":[" █▀▀▀█ █ ▄▀ ▀█▄▄█▀█▄ ▀▀▀ █▀ █"]}]
62:["$","div","89",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":[" █   █ █ ▄▀█▄▀▄▀ ▄   ▀▀▀▀   ▄"]}]
63:["$","div","90",{"className":"min-h-[1lh] whitespace-pre leading-[1.1]","children":[" ▀▀▀▀▀ █▀▄▄▀▀▀▄▀▄▀█▀▄▄▀ ▀▄▀▄█"]}]
64:["$","div","91",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
65:["$","div","92",{"className":"min-h-[1lh] whitespace-pre ","children":["  Both forms hold the same symbol -- the compact one is the large one with"]}]
66:["$","div","93",{"className":"min-h-[1lh] whitespace-pre ","children":["  its rows folded two to a cell. If one scans and the other does not, that"]}]
67:["$","div","94",{"className":"min-h-[1lh] whitespace-pre ","children":["  is your terminal's font rather than the code: the half blocks have to"]}]
68:["$","div","95",{"className":"min-h-[1lh] whitespace-pre ","children":["  meet, and some fonts draw them a pixel short at small sizes."]}]
69:["$","div","96",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
6a:["$","div","97",{"className":"min-h-[1lh] whitespace-pre ","children":["  scripts/terminal-probe.mjs --qrcode is the same claim with more of it,"]}]
6b:["$","div","98",{"className":"min-h-[1lh] whitespace-pre ","children":["  including the braille rendering this component deliberately does not"]}]
6c:["$","div","99",{"className":"min-h-[1lh] whitespace-pre ","children":["  offer and which is expected not to scan."]}]
6e:["$","pre",null,{"className":"overflow-x-auto px-5 pt-[18px] pb-[22px] font-mono text-code text-fg-code focus-visible:-outline-offset-2","data-copy-body":"","tabIndex":0,"children":["$","code",null,{"children":[["$","span","0",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { strip } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/ansi'"}],";"],"\n"]}],["$","span","1",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { encodeQr, qrcode } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/components'"}],";"],"\n"]}],["$","span","2",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { stringWidth } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/width'"}],";"],"\n"]}],["$","span","3",{"children":[[],"\n"]}],["$","span","4",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}],["$","span","5",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A QR code: the encoder, and the two ways to draw one in cells."}]],"\n"]}],["$","span","6",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","7",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/components/10-qrcode.js"}]],"\n"]}],["$","span","8",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/components/10-qrcode.js | cat     <- a different code, on purpose"}]],"\n"]}],["$","span","9",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   NO_COLOR=1 node demos/components/10-qrcode.js"}]],"\n"]}],["$","span","10",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   SIGIL_COLOR_SCHEME=light NO_COLOR=1 node demos/components/10-qrcode.js"}]],"\n"]}],["$","span","11",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","12",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * **The check is to scan one of these with a phone.** Everything a test can say"}]],"\n"]}],["$","span","13",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * about this component it already says -- every matrix here is compared against a"}]],"\n"]}],["$","span","14",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * reference encoder's, module for module -- and what no test can say is whether"}]],"\n"]}],["$","span","15",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * your terminal's font draws a contiguous half block, whether your colours have"}]],"\n"]}],["$","span","16",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * the contrast a camera needs, and whether your scanner reads the result. That"}]],"\n"]}],["$","span","17",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * one needs a camera."}]],"\n"]}],["$","span","18",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","19",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A pipe and a terminal get the **same bytes**, which is the one thing in this"}]],"\n"]}],["$","span","20",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * file worth knowing before running it: the component borrows the terminal's own"}]],"\n"]}],"$L9f","$La0","$La1","$La2","$La3","$La4","$La5","$La6","$La7","$La8","$La9","$Laa","$Lab","$Lac","$Lad","$Lae","$Laf","$Lb0","$Lb1","$Lb2","$Lb3","$Lb4","$Lb5","$Lb6","$Lb7","$Lb8","$Lb9","$Lba","$Lbb","$Lbc","$Lbd","$Lbe","$Lbf","$Lc0","$Lc1","$Lc2","$Lc3","$Lc4","$Lc5","$Lc6","$Lc7","$Lc8","$Lc9","$Lca","$Lcb","$Lcc","$Lcd","$Lce","$Lcf","$Ld0","$Ld1","$Ld2","$Ld3","$Ld4","$Ld5","$Ld6","$Ld7","$Ld8","$Ld9","$Lda","$Ldb","$Ldc","$Ldd","$Lde","$Ldf","$Le0","$Le1","$Le2","$Le3","$Le4","$Le5","$Le6","$Le7","$Le8","$Le9","$Lea","$Leb","$Lec","$Led","$Lee","$Lef","$Lf0","$Lf1","$Lf2","$Lf3","$Lf4","$Lf5","$Lf6","$Lf7","$Lf8","$Lf9","$Lfa","$Lfb","$Lfc","$Lfd","$Lfe","$Lff","$L100","$L101","$L102","$L103","$L104","$L105","$L106","$L107","$L108"]}]}]
6f:["$","li","27-charts",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/27-charts","children":"charts"}]}]
70:["$","li","28-calendar",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/28-calendar","children":"calendar"}]}]
71:["$","li","29-toggle",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/29-toggle","children":"toggle"}]}]
72:["$","li","30-badge",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/30-badge","children":"badge"}]}]
73:["$","li","31-rule",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/31-rule","children":"rule"}]}]
74:["$","li","32-paginator",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/32-paginator","children":"paginator"}]}]
75:["$","li","33-masked-text",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/33-masked-text","children":"masked-text"}]}]
76:["$","li","34-outline",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/34-outline","children":"outline"}]}]
77:["$","li","35-file-picker",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/35-file-picker","children":"file-picker"}]}]
78:["$","li","36-select-row",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/36-select-row","children":"select-row"}]}]
79:["$","li","37-clock",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/37-clock","children":"clock"}]}]
7a:["$","li","38-spinners",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/38-spinners","children":"spinners"}]}]
7b:["$","li","39-tree",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/39-tree","children":"tree"}]}]
7c:["$","li","40-pager",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/40-pager","children":"pager"}]}]
7d:["$","li","41-collapsible",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/41-collapsible","children":"collapsible"}]}]
7e:["$","li","42-group-back",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/42-group-back","children":"group-back"}]}]
7f:["$","li","43-concurrent-tasks",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/43-concurrent-tasks","children":"concurrent-tasks"}]}]
80:["$","li","44-editor",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/44-editor","children":"editor"}]}]
81:["$","li","45-multiline-extras",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/45-multiline-extras","children":"multiline-extras"}]}]
82:["$","li","46-accessible",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/46-accessible","children":"accessible"}]}]
83:["$","li","47-diff",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/47-diff","children":"diff"}]}]
84:["$","li","48-tabs",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/48-tabs","children":"tabs"}]}]
85:["$","li","49-modal",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/49-modal","children":"modal"}]}]
86:["$","li","50-text-field",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/50-text-field","children":"text-field"}]}]
87:["$","li","51-toast",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/51-toast","children":"toast"}]}]
88:["$","li","52-tooltip",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/52-tooltip","children":"tooltip"}]}]
89:["$","li","53-settled-answers",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/53-settled-answers","children":"settled-answers"}]}]
8a:["$","li","54-markdown",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/54-markdown","children":"markdown"}]}]
8b:["$","li","55-image",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/55-image","children":"image"}]}]
8c:["$","li","56-panels",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/56-panels","children":"panels"}]}]
8d:["$","li","57-form-controls",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/57-form-controls","children":"form-controls"}]}]
8e:["$","li","58-list-view",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/58-list-view","children":"list-view"}]}]
8f:["$","li","59-text-area",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/59-text-area","children":"text-area"}]}]
90:["$","li","60-live-charts",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/60-live-charts","children":"live-charts"}]}]
91:["$","li","61-menus",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/61-menus","children":"menus"}]}]
92:["$","li","62-slider",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/62-slider","children":"slider"}]}]
93:["$","li","63-data-table",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/63-data-table","children":"data-table"}]}]
94:["$","li","64-tree-list-view",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/64-tree-list-view","children":"tree-list-view"}]}]
95:["$","li","65-highlight",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/65-highlight","children":"highlight"}]}]
96:["$","li","66-diff-view",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/66-diff-view","children":"diff-view"}]}]
97:["$","li","67-treemap",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/67-treemap","children":"treemap"}]}]
98:["$","li","68-repl",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/68-repl","children":"repl"}]}]
99:["$","li","69-command-repl",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/69-command-repl","children":"command-repl"}]}]
9a:["$","li","70-terminal-view",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/70-terminal-view","children":"terminal-view"}]}]
9b:["$","li","71-grid-multiselect",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/71-grid-multiselect","children":"grid-multiselect"}]}]
9c:["$","li","72-highlight-tree-sitter",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/72-highlight-tree-sitter","children":"highlight-tree-sitter"}]}]
9e:null
8:C
9f:["$","span","21",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * two colours rather than painting any, so the drawn modules are whichever ones"}]],"\n"]}]
a0:["$","span","22",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * its foreground already is and there is not one escape sequence in the output at"}]],"\n"]}]
a1:["$","span","23",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * any colour level. `SIGIL_COLOR_SCHEME=light` flips which modules are drawn."}]],"\n"]}]
a2:["$","span","24",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
a3:["$","span","25",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `paint: true` is the opt-in that paints black on white instead, for a terminal"}]],"\n"]}]
a4:["$","span","26",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * whose own two colours lack the contrast a camera needs. It costs an uneven"}]],"\n"]}]
a5:["$","span","27",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * border: a painted code is a white rectangle of whole cells and a symbol is an"}]],"\n"]}]
a6:["$","span","28",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * odd number of module rows, so the vertical border is odd and comes out one"}]],"\n"]}]
a7:["$","span","29",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * module on one edge and two on the other, where borrowing leaves the odd"}]],"\n"]}]
a8:["$","span","30",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * half-cell as the page and the border is the quiet zone and nothing else."}]],"\n"]}]
a9:["$","span","31",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
aa:["$","span","32",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * It reads no keys, so there is nothing here that needs a terminal on both sides."}]],"\n"]}]
ab:["$","span","33",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
ac:["$","span","34",{"children":[[],"\n"]}]
ad:["$","span","35",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," url = ",["$","span","2",{"style":{"color":"var(--color-syn-string)"},"children":"'https://github.com/ttylabs/sigil'"}],";"],"\n"]}]
ae:["$","span","36",{"children":[[],"\n"]}]
af:["$","span","37",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}]
b0:["$","span","38",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * How big a drawn code is, in cells."}]],"\n"]}]
b1:["$","span","39",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
b2:["$","span","40",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `String.length` is the wrong answer and is the obvious one: above colour level"}]],"\n"]}]
b3:["$","span","41",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * 0 every line carries the SGR that paints the two colours, so a code's first"}]],"\n"]}]
b4:["$","span","42",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * line is a dozen characters longer than it is columns wide -- and this demo"}]],"\n"]}]
b5:["$","span","43",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * printed the character count for a round."}]],"\n"]}]
b6:["$","span","44",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Stripping and then measuring display columns is what every other size in this"}]],"\n"]}]
b7:["$","span","45",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * repository is measured through, for the same reason the table's own column"}]],"\n"]}]
b8:["$","span","46",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * widths are."}]],"\n"]}]
b9:["$","span","47",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
ba:["$","span","48",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * "}],["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-keyword)"},"children":"@param"}],["$","span","2",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" {string} drawn - What `qrcode()` answered."}]],"\n"]}]
bb:["$","span","49",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * "}],["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-keyword)"},"children":"@returns"}],["$","span","2",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" {string} The size, as columns by lines."}]],"\n"]}]
bc:["$","span","50",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
bd:["$","span","51",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"sizeOf"}],"(drawn) {"],"\n"]}]
be:["$","span","52",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," lines = drawn.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"split"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'\\n'"}],");"],"\n"]}]
bf:["$","span","53",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"stringWidth"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"strip"}],"(lines[",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],"]))","}",["$","span","12",{"style":{"color":"var(--color-syn-string)"},"children":" columns by "}],"$${","lines.length","}",["$","span","16",{"style":{"color":"var(--color-syn-string)"},"children":" lines`"}],";"],"\n"]}]
c0:["$","span","54",{"children":[["}"],"\n"]}]
c1:["$","span","55",{"children":[[],"\n"]}]
c2:["$","span","56",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]],"\n"]}]
c3:["$","span","57",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  Scan these. That is the only check that matters, and it is the one"}]],"\n"]}]
c4:["$","span","58",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  nothing in the test suite can make."}]],"\n"]}]
c5:["$","span","59",{"children":[[],"\n"]}]
c6:["$","span","60",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  "}],"$${","url","}"],"\n"]}]
c7:["$","span","61",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
c8:["$","span","62",{"children":[[],"\n"]}]
c9:["$","span","63",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the compact form, which is the one the ticket described: a half block per cell,"}]],"\n"]}]
ca:["$","span","64",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// so one cell holds two vertically stacked modules and a module comes out one"}]],"\n"]}]
cb:["$","span","65",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// column by half a cell -- which on a terminal whose cells are about twice as"}]],"\n"]}]
cc:["$","span","66",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// tall as they are wide is about square"}]],"\n"]}]
cd:["$","span","67",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," compact = ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"qrcode"}],"(url);"],"\n"]}]
ce:["$","span","68",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  compact -- "}],"$${",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"sizeOf"}],"(compact)","}",["$","span","8",{"style":{"color":"var(--color-syn-string)"},"children":"\\n`"}],");"],"\n"]}]
cf:["$","span","69",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(compact);"],"\n"]}]
d0:["$","span","70",{"children":[[],"\n"]}]
d1:["$","span","71",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// and the large one, which is two columns per module and one row: the same"}]],"\n"]}]
d2:["$","span","72",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// symbol, about square again, and twice the size on both axes. What to reach for"}]],"\n"]}]
d3:["$","span","73",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// when a scanner is struggling or the font is small"}]],"\n"]}]
d4:["$","span","74",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," large = ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"qrcode"}],"(url, { form: ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'large'"}]," });"],"\n"]}]
d5:["$","span","75",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`\\n  large -- "}],"$${",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"sizeOf"}],"(large)","}",["$","span","8",{"style":{"color":"var(--color-syn-string)"},"children":"\\n`"}],");"],"\n"]}]
d6:["$","span","76",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(large);"],"\n"]}]
d7:["$","span","77",{"children":[[],"\n"]}]
d8:["$","span","78",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// what the encoder chose, which is most of what there is to get wrong"}]],"\n"]}]
d9:["$","span","79",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," code = ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"encodeQr"}],"(url);"],"\n"]}]
da:["$","span","80",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]],"\n"]}]
db:["$","span","81",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  mode     "}],"$${","code.mode","}"],"\n"]}]
dc:["$","span","82",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  version  "}],"$${","code.version","}",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":", which is "}],"$${","code.size","}",["$","span","8",{"style":{"color":"var(--color-syn-string)"},"children":" modules square"}]],"\n"]}]
dd:["$","span","83",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  level    "}],"$${","code.ecc","}"],"\n"]}]
de:["$","span","84",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  mask     "}],"$${","code.mask","}",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":" of the eight, chosen by the spec's penalty score"}]],"\n"]}]
df:["$","span","85",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
e0:["$","span","86",{"children":[[],"\n"]}]
e1:["$","span","87",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the four levels, so that what error correction costs in size is a thing on"}]],"\n"]}]
e2:["$","span","88",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// screen rather than a number in a table. H recovers about thirty per cent of a"}]],"\n"]}]
e3:["$","span","89",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// damaged symbol and is one version larger than L for this payload -- a screen is"}]],"\n"]}]
e4:["$","span","90",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// not damaged, which is why the default is M. The loop prints the real versions"}]],"\n"]}]
e5:["$","span","91",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// rather than a number in this comment, which is what the comment said wrongly"}]],"\n"]}]
e6:["$","span","92",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// for a commit"}]],"\n"]}]
e7:["$","span","93",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'  what each error-correction level costs, for this payload:\\n'"}],");"],"\n"]}]
e8:["$","span","94",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ecc ",["$","span","4",{"style":{"color":"var(--color-syn-keyword)"},"children":"of"}]," [",["$","span","6",{"style":{"color":"var(--color-syn-string)"},"children":"'L'"}],", ",["$","span","8",{"style":{"color":"var(--color-syn-string)"},"children":"'M'"}],", ",["$","span","10",{"style":{"color":"var(--color-syn-string)"},"children":"'Q'"}],", ",["$","span","12",{"style":{"color":"var(--color-syn-string)"},"children":"'H'"}],"]) {"],"\n"]}]
e9:["$","span","95",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," one = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"encodeQr"}],"(url, { ecc });"],"\n"]}]
ea:["$","span","96",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," drawn = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"qrcode"}],"(url, { ecc });"],"\n"]}]
eb:["$","span","97",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"("],"\n"]}]
ec:["$","span","98",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"`    "}],"$${","ecc","}",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"  version "}],"$${",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"String"}],"(one.version).",["$","span","9",{"style":{"color":"var(--color-syn-function)"},"children":"padStart"}],"(",["$","span","11",{"style":{"color":"var(--color-syn-number)"},"children":"2"}],")","}",["$","span","14",{"style":{"color":"var(--color-syn-string)"},"children":", `"}]," +"],"\n"]}]
ed:["$","span","99",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"String"}],"(one.size).",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"padStart"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"3"}],")","}",["$","span","10",{"style":{"color":"var(--color-syn-string)"},"children":" modules square, `"}]," +"],"\n"]}]
ee:["$","span","100",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"sizeOf"}],"(drawn)"],"\n"]}]
ef:["$","span","101",{"children":[["  );"],"\n"]}]
f0:["$","span","102",{"children":[["}"],"\n"]}]
f1:["$","span","103",{"children":[[],"\n"]}]
f2:["$","span","104",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the quiet zone, which is the thing most hand-rolled terminal QR renderers lose."}]],"\n"]}]
f3:["$","span","105",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// Four light modules on every side is what a scanner locates the symbol against,"}]],"\n"]}]
f4:["$","span","106",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// and a code drawn flush against a text run is frequently unscannable -- so it is"}]],"\n"]}]
f5:["$","span","107",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// in the matrix rather than in padding, where a theme cannot take it away. The one"}]],"\n"]}]
f6:["$","span","108",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// below is drawn with **none**, and it is here to be the harder scan: the codes"}]],"\n"]}]
f7:["$","span","109",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// above have their quiet zone and this one does not"}]],"\n"]}]
f8:["$","span","110",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]],"\n"]}]
f9:["$","span","111",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  and the same code with no quiet zone, which is the thing to try scanning"}]],"\n"]}]
fa:["$","span","112",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  second: a scanner that reads the one above and not this one is the quiet"}]],"\n"]}]
fb:["$","span","113",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  zone earning its place."}]],"\n"]}]
fc:["$","span","114",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
fd:["$","span","115",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"qrcode"}],"(url, { quietZone: ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"0"}]," }));"],"\n"]}]
fe:["$","span","116",{"children":[[],"\n"]}]
ff:["$","span","117",{"children":[["console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}]],"\n"]}]
100:["$","span","118",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  Both forms hold the same symbol -- the compact one is the large one with"}]],"\n"]}]
101:["$","span","119",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  its rows folded two to a cell. If one scans and the other does not, that"}]],"\n"]}]
102:["$","span","120",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  is your terminal's font rather than the code: the half blocks have to"}]],"\n"]}]
103:["$","span","121",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  meet, and some fonts draw them a pixel short at small sizes."}]],"\n"]}]
104:["$","span","122",{"children":[[],"\n"]}]
105:["$","span","123",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  scripts/terminal-probe.mjs --qrcode is the same claim with more of it,"}]],"\n"]}]
106:["$","span","124",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  including the braille rendering this component deliberately does not"}]],"\n"]}]
107:["$","span","125",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"  offer and which is expected not to scan."}]],"\n"]}]
108:["$","span","126",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],null]}]
c:"$undefined"
a:"$undefined"
6:"$undefined"
21:"$undefined"
1a:"$undefined"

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
d:[["children",{"s":"__PAGE__","h":160,"d":{"r":["$","$2","c",{"children":[["$","div",null,{"className":"flex flex-1 flex-col","children":[["$","div",null,{"className":"relative overflow-hidden border-b border-line ","children":[["$","$L10",null,{"variant":"sweep"}],["$","div",null,{"className":"layout-page relative flex flex-col gap-4 pt-9 pb-10 sm:pt-12 sm:pb-12","children":[["$","nav",null,{"aria-label":"Breadcrumb","children":["$","ol",null,{"className":"flex flex-wrap items-center gap-x-1.5 font-mono text-[13px] text-fg-body","children":[["$","li","Examples",{"className":"flex items-center gap-x-1.5","children":[null,["$","$L11",null,{"href":"/examples","className":"hover:text-brand","children":"Examples"}]]}],["$","li","Components",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","$L11",null,{"href":"/examples#demos-components","className":"hover:text-brand","children":"Components"}]]}],["$","li","text-field",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","span",null,{"aria-current":"page","children":"text-field"}]]}]]}]}],[["$","h1",null,{"className":"font-mono text-[30px] leading-[1.1] font-bold tracking-[-0.02em] break-words text-fg-strong sm:text-[44px]","children":"text-field"}],["$","p",null,{"className":"lede-docs max-w-[40em]","children":[["$","$2","0",{"children":"A text field: one editable line as an element, here inside a modal."}]]}],["$","p",null,{"className":"flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-fg-body","children":[["$","code",null,{"className":"font-mono","children":"demos/components/50-text-field.js"}],["$","a",null,{"className":"text-link hover:text-brand","href":"https://github.com/ttylabs/sigil/blob/main/demos/components/50-text-field.js","rel":"noreferrer","target":"_blank","children":"Source on GitHub"}]]}]]]}]]}],["$","div",null,{"className":"layout-page pb-24","children":["$","div",null,{"className":"max-w-[820px]","children":[["$","section",null,{"aria-labelledby":"what","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"what","children":"What it shows"}],["$","div",null,{"className":"mt-4","children":["$","div",null,{"className":"prose-sigil min-w-0 max-w-[44rem]","children":[["$","p","p-0",{"children":["A small file list where ",["$","code","code-0",{"children":"r"}]," opens a rename dialog with a text field in it. The\narrows move along the list because the rows claim them; Tab works too, as the\nrouter's default, and is the one key that moves the focus inside the dialog. The\nfield joins the dialog's focus trap: Tab and Shift-Tab cycle through the field\nand the two buttons, Enter in the field renames (it was given ",["$","code","code-1",{"children":"onSubmit"}],"), and\nEscape still dismisses, because Tab and Escape are never the field's."]}],"\n",["$","p","p-1",{"children":"The app also has a paste handler of its own, registered at startup, which says\nwhat was pasted on the list. A paste while the field has the focus goes into the\nfield and that handler never hears of it -- a focused element is offered a paste\nbefore the router's handlers are. Nor does it hear a paste on one of the\ndialog's buttons, which claim nothing: the dialog stops what reaches it."}],"\n",["$","p","p-2",{"children":["The field is drawn on a background of its own -- bright black on a dark\nterminal, white on a light one -- so ",["$","code","code-0",{"children":"parser.ts"}]," in the dialog reads as a name\nto edit before the caret appears, rather than as a label."]}],"\n",["$","p","p-3",{"children":"Piped, there is nobody to type, so a scripted keyboard drives the same tree and\nthe demo prints it after each step. The caret is an inverse cell and the field's\nbackground is a colour, both of which a pipe drops, so they are said in words:\nwhere the caret is, and which palette index the field resolved to in each scheme."}]]}]}]]}],"$L12","$L13","$L14","$L15"]}]}]]}],["$L16","$L17"],"$L18"]}],"p":"$@19","v":null,"s":"$8"}}]]
b:[["children",{"s":{"n":"name","t":"d","k":"50-text-field","s":[]},"h":131168,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@c","v":"$7","s":"$8"},"c":"$Qd"}]]
9:[["children",{"s":{"n":"folder","t":"d","k":"components","s":[]},"h":393312,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@a","v":"$7","s":"$8"},"c":"$Qb"}]]
1:[["children",{"s":"examples","h":262208,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@6","v":"$7","s":"$8"},"c":"$Q9"}]]
0:{"t":{"t":{"s":"","h":262160,"c":"$Q1"},"h":{"r":["$","$2","h",{"children":[null,["$","$L1b",null,{"children":[["$","meta","0",{"charSet":"utf-8"}],["$","meta","1",{"name":"viewport","content":"width=device-width, initial-scale=1"}],["$","meta","2",{"name":"theme-color","content":"#0d0915"}]]}],["$","$L1d",null,{"children":[["$","div",null,{"hidden":true,"children":["$","$1e",null,{"name":"Next.Metadata","children":[["$","title","0",{"children":"text-field · Components · sigil"}],["$","meta","1",{"name":"description","content":"A text field: one editable line as an element, here inside a modal."}],["$","meta","2",{"name":"application-name","content":"sigil"}],["$","link","3",{"rel":"manifest","href":"/manifest.webmanifest"}],["$","link","4",{"rel":"canonical","href":"https://sigil.ttylabs.dev/examples/components/50-text-field"}],["$","meta","5",{"property":"og:title","content":"text-field · Components · sigil"}],["$","meta","6",{"property":"og:description","content":"A text field: one editable line as an element, here inside a modal."}],["$","meta","7",{"property":"og:url","content":"https://sigil.ttylabs.dev/examples/components/50-text-field"}],["$","meta","8",{"property":"og:site_name","content":"sigil"}],["$","meta","9",{"property":"og:locale","content":"en_US"}],["$","meta","10",{"property":"og:image","content":"https://sigil.ttylabs.dev/examples/components/50-text-field/opengraph-image?31478c84f20f030b"}],["$","meta","11",{"property":"og:image:type","content":"image/png"}],["$","meta","12",{"property":"og:image:width","content":"1200"}],["$","meta","13",{"property":"og:image:height","content":"630"}],["$","meta","14",{"property":"og:image:alt","content":"A sigil demo"}],["$","meta","15",{"property":"og:type","content":"website"}],["$","meta","16",{"name":"twitter:card","content":"summary_large_image"}],["$","meta","17",{"name":"twitter:title","content":"text-field · Components · sigil"}],["$","meta","18",{"name":"twitter:description","content":"A text field: one editable line as an element, here inside a modal."}],["$","meta","19",{"name":"twitter:image","content":"https://sigil.ttylabs.dev/examples/components/50-text-field/opengraph-image?31478c84f20f030b"}],["$","meta","20",{"name":"twitter:image:alt","content":"A sigil demo"}],["$","meta","21",{"name":"twitter:image:type","content":"image/png"}],["$","meta","22",{"name":"twitter:image:width","content":"1200"}],["$","meta","23",{"name":"twitter:image:height","content":"630"}],["$","link","24",{"rel":"icon","href":"/favicon.ico?favicon.3s0lmfzjpnuz8.ico","sizes":"48x48","type":"image/x-icon"}],["$","link","25",{"rel":"icon","href":"/icon.svg?icon.043tsn8hmhm1z.svg","sizes":"any","type":"image/svg+xml"}],["$","link","26",{"rel":"apple-touch-icon","href":"/apple-icon.png?apple-icon.1o1i67hvsz906.png","sizes":"180x180","type":"image/png"}],["$","$L1f","27",{}]]}]}],null]}],["$","meta",null,{"name":"next-size-adjust","content":""}]]}],"p":"$@20","v":null,"s":"$8"}},"u":"$@21","b":"upoWMmG-Z4YikkNjvXUfe"}
22:I[32959,["$e","$f"],"CopyButton"]
84:I[48291,["$3"],"OutletBoundary"]
:HL["/_next/static/chunks/21zegx2_b0hd1.css","style"]
12:["$","section",null,{"aria-labelledby":"run","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"run","children":"Run it"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"The demos import the built package, so build once from a clone of the repository."}],["$","figure",null,{"aria-label":"How to run demos/components/50-text-field.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L22",null,{"label":"Copy the commands","text":"pnpm build\nnode demos/components/50-text-field.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"pnpm build"]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/components/50-text-field.js"]}]]}]]}],[["$","p",null,{"className":"mt-5 text-[15px] leading-[1.6] text-fg-body","children":"The header of the file lists these as well:"}],["$","figure",null,{"aria-label":"More ways to run demos/components/50-text-field.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L22",null,{"label":"Copy the commands","text":"node demos/components/50-text-field.js\nnode demos/components/50-text-field.js | cat"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/components/50-text-field.js",["$","span","2",{"className":"text-dim","children":"      <- Up/Down or Tab, r renames, q quits"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/components/50-text-field.js | cat"]}]]}]]}]]]]}]
13:["$","section",null,{"aria-labelledby":"output","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"output","children":"What it prints"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"What the demo wrote when it was run with its output piped, which is how the demos are tested."}],["$","figure",null,{"aria-label":"What node demos/components/50-text-field.js printed","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L22",null,{"label":"Copy the commands","text":"node demos/components/50-text-field.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],["$","span","1",{"className":"text-dim","children":"node demos/components/50-text-field.js"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":["-- Tab, Down x2, Up, then a paste on the list: the app handler has it"]}],["$","div","2",{"className":"min-h-[1lh] whitespace-pre ","children":["Files"]}],["$","div","3",{"className":"min-h-[1lh] whitespace-pre ","children":["parser.ts"]}],["$","div","4",{"className":"min-h-[1lh] whitespace-pre ","children":["canvas.ts"]}],["$","div","5",{"className":"min-h-[1lh] whitespace-pre ","children":["layout.ts"]}],["$","div","6",{"className":"min-h-[1lh] whitespace-pre ","children":["the list was pasted: notes.md"]}],["$","div","7",{"className":"min-h-[1lh] whitespace-pre ","children":["↑/↓ or Tab move · r renames · q quits"]}],["$","div","8",{"className":"min-h-[1lh] whitespace-pre ","children":["focus: \"canvas.ts\""]}],["$","div","9",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","10",{"className":"min-h-[1lh] whitespace-pre ","children":["-- r: the rename dialog opens with the name in a field"]}],["$","div","11",{"className":"min-h-[1lh] whitespace-pre ","children":["Files"]}],["$","div","12",{"className":"min-h-[1lh] whitespace-pre ","children":["parser.ts"]}],["$","div","13",{"className":"min-h-[1lh] whitespace-pre ","children":["canva╭────────────────────────────────╮"]}],["$","div","14",{"className":"min-h-[1lh] whitespace-pre ","children":["layou│ Rename canvas.ts               │"]}],["$","div","15",{"className":"min-h-[1lh] whitespace-pre ","children":["the l│ canvas.ts                      │"]}],["$","div","16",{"className":"min-h-[1lh] whitespace-pre ","children":["↑/↓ o│                                │"]}],["$","div","17",{"className":"min-h-[1lh] whitespace-pre ","children":["     │            Rename     Cancel   │"]}],["$","div","18",{"className":"min-h-[1lh] whitespace-pre ","children":["     ╰────────────────────────────────╯"]}],["$","div","19",{"className":"min-h-[1lh] whitespace-pre ","children":["focus: the text field"]}],["$","div","20",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","21",{"className":"min-h-[1lh] whitespace-pre ","children":["the field on a dark terminal: palette index 8 behind all 30 of its columns"]}],["$","div","22",{"className":"min-h-[1lh] whitespace-pre ","children":["the field on a light terminal: palette index 7 behind all 30 of its columns"]}],["$","div","23",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","24",{"className":"min-h-[1lh] whitespace-pre ","children":["-- Tab x3: the field, Rename and Cancel are one ring, and it comes back round"]}],["$","div","25",{"className":"min-h-[1lh] whitespace-pre ","children":["Files"]}],["$","div","26",{"className":"min-h-[1lh] whitespace-pre ","children":["parser.ts"]}],["$","div","27",{"className":"min-h-[1lh] whitespace-pre ","children":["canva╭────────────────────────────────╮"]}],"$L23","$L24","$L25","$L26","$L27","$L28","$L29","$L2a","$L2b","$L2c","$L2d","$L2e","$L2f","$L30","$L31","$L32","$L33","$L34","$L35","$L36","$L37","$L38","$L39","$L3a","$L3b","$L3c","$L3d","$L3e","$L3f","$L40","$L41","$L42","$L43","$L44","$L45","$L46","$L47","$L48","$L49","$L4a","$L4b","$L4c","$L4d","$L4e","$L4f","$L50","$L51","$L52"]}]]}]]]}]
53:T21c6,/**
 * A text field: one editable line as an element, here inside a modal.
 *
 *   node demos/components/50-text-field.js      <- Up/Down or Tab, r renames, q quits
 *   node demos/components/50-text-field.js | cat
 *
 * A small file list where `r` opens a rename dialog with a text field in it. The
 * arrows move along the list because the rows claim them; Tab works too, as the
 * router's default, and is the one key that moves the focus inside the dialog. The
 * field joins the dialog's focus trap: Tab and Shift-Tab cycle through the field
 * and the two buttons, Enter in the field renames (it was given `onSubmit`), and
 * Escape still dismisses, because Tab and Escape are never the field's.
 *
 * The app also has a paste handler of its own, registered at startup, which says
 * what was pasted on the list. A paste while the field has the focus goes into the
 * field and that handler never hears of it -- a focused element is offered a paste
 * before the router's handlers are. Nor does it hear a paste on one of the
 * dialog's buttons, which claim nothing: the dialog stops what reaches it.
 *
 * The field is drawn on a background of its own -- bright black on a dark
 * terminal, white on a light one -- so `parser.ts` in the dialog reads as a name
 * to edit before the caret appears, rather than as a label.
 *
 * Piped, there is nobody to type, so a scripted keyboard drives the same tree and
 * the demo prints it after each step. The caret is an inverse cell and the field's
 * background is a colour, both of which a pipe drops, so they are said in words:
 * where the caret is, and which palette index the field resolved to in each scheme.
 */
import { createFullscreenCanvas } from '@ttylabs/sigil/canvas';
import { openModal, TextField } from '@ttylabs/sigil/components';
import { box, renderToString, text } from '@ttylabs/sigil/element';
import { createInput, isAbort } from '@ttylabs/sigil/input';
import { render } from '@ttylabs/sigil/renderer';
import { State } from '@ttylabs/sigil/signals';
import { createTestTerminal, KEYS, pressEscape } from '@ttylabs/sigil/testing';
import { themedCascade } from '@ttylabs/sigil/theme';

const live = process.stdin.isTTY && process.stdout.isTTY;

const FILES = ['parser.ts', 'canvas.ts', 'layout.ts'];

// the row the keys go to, and the row a dialog is renaming -- which has lost the
// focus to the dialog, so it needs a mark of its own to stay found
const sheet = '.file:focus { inverse: true } .file.renaming { inverse: true }';

/** The list the dialog is laid over, the outcome line, and the keys. */
function scene() {
  const rows = FILES.map((name) => text(name, { class: 'file', focusable: true }));
  // a row of its own even while it is empty, so the keys under it never move
  const status = text('', { height: 1 });
  const root = box(
    { 'flex-direction': 'column', height: 10, width: 44 },
    text('Files', { class: 'sigil-heading' }),
    ...rows,
    status,
    text('↑/↓ or Tab move · r renames · q quits', { class: 'sigil-muted' })
  );
  return { root, rows, status };
}

/**
 * Wires `r` on the rows, and the app's own paste handler.
 *
 * @param {import('@ttylabs/sigil/input').InputRouter} input - The router.
 * @param {{ root: import('@ttylabs/sigil/element').Element; rows: any[]; field?: any; host?: any }} ui - The list, the renderer when there is one, and the field once a dialog has opened.
 * @param {import('@ttylabs/sigil/element').Element} status - Where the outcome is said.
 */
function wire(input, ui, status) {
  // an app-wide handler made at startup, before any dialog exists
  input.onPaste((event) => {
    status.setText(`the list was pasted: ${event.text}`);
    event.stop();
  });

  const rename = async (row) => {
    const name = new State(row.text);
    // the renderer when there is one: it owns what the body function builds
    const dialog = openModal(ui.host ?? ui.root, {
      actions: [{ label: 'Rename', value: true }, { label: 'Cancel' }],
      body: () => {
        ui.field = TextField({ onSubmit: () => dialog.close(true), value: name });
        return ui.field;
      },
      input,
      title: `Rename ${row.text}`,
      width: 34,
    });
    // the field rather than the first button, which is where a rename starts
    input.focus.focus(ui.field);
    row.addClass('renaming');
    const answer = await dialog.result;
    row.removeClass('renaming');
    if (answer === true && name.get() !== '') {
      status.setText(`renamed ${row.text} to ${name.get()}`);
      row.setText(name.get());
    } else {
      status.setText(`kept ${row.text}`);
    }
  };

  for (const row of ui.rows) {
    row.onKey = (event) => {
      if (event.paste) {
        return;
      }
      // Tab is the router's default and works anywhere; the arrows are this list's,
      // so they are claimed here rather than bound app-wide, where they would also
      // be taken from the dialog's buttons
      if (event.key.name === 'down') {
        event.stop();
        input.focus.next();
      } else if (event.key.name === 'up') {
        event.stop();
        input.focus.previous();
      } else if (event.key.name === 'r') {
        event.stop();
        void rename(row);
      }
    };
  }
}

if (live) {
  const ui = scene();
  const { status } = ui;
  const view = render(() => ui.root, {
    backend: createFullscreenCanvas(),
    cascade: themedCascade({ sheets: [sheet] }),
  });
  const input = createInput({ root: view.root });
  ui.host = view;
  wire(input, ui, status);

  input.bind((event) => {
    if (
      isAbort(event.key) ||
      (event.key.name === 'q' && event.target !== undefined && ui.rows.includes(event.target))
    ) {
      event.stop();
      view.dispose();
      input.stop();
      process.stdin.unref();
    }
  });
  input.focus.next();
} else {
  const term = createTestTerminal({ columns: 44 });
  const ui = scene();
  const { status } = ui;
  const input = createInput({ root: ui.root, terminal: term.terminal });
  wire(input, ui, status);
  const cascade = themedCascade({ sheets: [sheet] });

  const settle = () => new Promise((resolve) => setImmediate(resolve));
  /** Where the focus is, in words. */
  const where = () => {
    const at = input.focus.current.get();
    if (at === undefined) {
      return 'nothing';
    }
    return at.classes.includes('sigil-text-field') ? 'the text field' : JSON.stringify(at.text);
  };
  const show = async (label) => {
    await settle();
    const body = renderToString(ui.root, { cascade, colorLevel: 0, height: 10, width: 44 });
    console.log(`-- ${label}\n${body.replace(/\s+$/gm, '')}\nfocus: ${where()}\n`);
  };

  await term.press(KEYS.tab, KEYS.down, KEYS.down, KEYS.up);
  await term.paste('notes.md');
  await show('Tab, Down x2, Up, then a paste on the list: the app handler has it');

  await term.press('r');
  await show('r: the rename dialog opens with the name in a field');

  // the background a pipe drops, read back off the field rather than off the bytes:
  // resolved once per scheme at colour level 1, which is the lowest that keeps it
  for (const colorScheme of ['dark', 'light']) {
    const scheme = themedCascade({ colorScheme, sheets: [sheet] });
    renderToString(ui.root, { cascade: scheme, colorLevel: 1, colorScheme, height: 10, width: 44 });
    const { backgroundColor } = ui.field.style;
    console.log(
      `the field on a ${colorScheme} terminal: palette index ${backgroundColor} behind all ${ui.field.box.width} of its columns`
    );
  }
  console.log('');

  await term.press(KEYS.tab, KEYS.tab, KEYS.tab);
  await show('Tab x3: the field, Rename and Cancel are one ring, and it comes back round');

  await term.press(KEYS.tab);
  await term.paste('todo.md');
  await show('Tab, then a paste on Rename: the dialog keeps it, and the list hears nothing');
  // the list's status line is under the dialog, so what it says is said in words:
  // still the first paste, because this one never reached the app's handler
  console.log(`the list's status line, under the dialog: ${status.text}\n`);

  await term.press(KEYS.shiftTab, KEYS.backspace, KEYS.backspace, KEYS.backspace);
  await term.paste('.mts');
  await show('Shift-Tab, Backspace x3, then a paste: it goes into the field, not to the app');

  await term.press(KEYS.enter);
  await show('Enter in the field: it was given onSubmit, so that is Rename');

  await term.press('r', 'x');
  // a lone Escape is held until nothing follows it, so this waits for it to be decided
  await pressEscape(term);
  await show('r, x, Escape: the field did not keep Escape, so the dialog was dismissed');

  input.stop();
}14:["$","section",null,{"aria-labelledby":"source","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"source","children":"Source"}],["$","figure",null,{"aria-label":"demos/components/50-text-field.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar justify-between","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"demos/components/50-text-field.js"}],["$","$L22",null,{"label":"Copy demos/components/50-text-field.js","text":"$53"}]]}],"$L54"]}]]}]
15:["$","section",null,{"aria-labelledby":"more","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"more","children":"More in components"}],["$","ul",null,{"className":"mt-4 grid gap-x-6 gap-y-1.5 font-mono text-[13px] sm:grid-cols-2","children":[["$","li","01-spinner",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/01-spinner","children":"spinner"}]}],["$","li","02-progress",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/02-progress","children":"progress"}]}],["$","li","03-table",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/03-table","children":"table"}]}],["$","li","04-prompts",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/04-prompts","children":"prompts"}]}],["$","li","05-live-region",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/05-live-region","children":"live-region"}]}],["$","li","06-ansi-and-wrap",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/06-ansi-and-wrap","children":"ansi-and-wrap"}]}],["$","li","07-typewriter",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/07-typewriter","children":"typewriter"}]}],["$","li","08-large-text",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/08-large-text","children":"large-text"}]}],["$","li","09-decrypt",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/09-decrypt","children":"decrypt"}]}],["$","li","10-qrcode",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/10-qrcode","children":"qrcode"}]}],["$","li","11-choices",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/11-choices","children":"choices"}]}],["$","li","12-autocomplete",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/12-autocomplete","children":"autocomplete"}]}],["$","li","13-number",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/13-number","children":"number"}]}],["$","li","14-group",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/14-group","children":"group"}]}],["$","li","15-tasks",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/15-tasks","children":"tasks"}]}],["$","li","16-log",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/16-log","children":"log"}]}],["$","li","17-note",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/17-note","children":"note"}]}],["$","li","18-path",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/18-path","children":"path"}]}],["$","li","19-date",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/19-date","children":"date"}]}],["$","li","20-key-help",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/20-key-help","children":"key-help"}]}],["$","li","21-list",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/21-list","children":"list"}]}],["$","li","22-group-multiselect",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/22-group-multiselect","children":"group-multiselect"}]}],["$","li","23-autocomplete-multiselect",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/23-autocomplete-multiselect","children":"autocomplete-multiselect"}]}],["$","li","24-select-key",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/24-select-key","children":"select-key"}]}],["$","li","25-sort",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/25-sort","children":"sort"}]}],["$","li","26-multi-progress",{"children":"$L55"}],"$L56","$L57","$L58","$L59","$L5a","$L5b","$L5c","$L5d","$L5e","$L5f","$L60","$L61","$L62","$L63","$L64","$L65","$L66","$L67","$L68","$L69","$L6a","$L6b","$L6c","$L6d","$L6e","$L6f","$L70","$L71","$L72","$L73","$L74","$L75","$L76","$L77","$L78","$L79","$L7a","$L7b","$L7c","$L7d","$L7e","$L7f","$L80","$L81","$L82","$L83"]}]]}]
16:["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/21zegx2_b0hd1.css","precedence":"next"}]
17:["$","script","script-0",{"src":"/_next/static/chunks/166nq1_isl17h.js","async":true}]
18:["$","$L84",null,{"children":["$","$1e",null,{"name":"Next.MetadataOutlet","children":"$@85"}]}]
21:true
8:300
23:["$","div","28",{"className":"min-h-[1lh] whitespace-pre ","children":["layou│ Rename canvas.ts               │"]}]
24:["$","div","29",{"className":"min-h-[1lh] whitespace-pre ","children":["the l│ canvas.ts                      │"]}]
25:["$","div","30",{"className":"min-h-[1lh] whitespace-pre ","children":["↑/↓ o│                                │"]}]
26:["$","div","31",{"className":"min-h-[1lh] whitespace-pre ","children":["     │            Rename     Cancel   │"]}]
27:["$","div","32",{"className":"min-h-[1lh] whitespace-pre ","children":["     ╰────────────────────────────────╯"]}]
28:["$","div","33",{"className":"min-h-[1lh] whitespace-pre ","children":["focus: the text field"]}]
29:["$","div","34",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
2a:["$","div","35",{"className":"min-h-[1lh] whitespace-pre ","children":["-- Tab, then a paste on Rename: the dialog keeps it, and the list hears nothing"]}]
2b:["$","div","36",{"className":"min-h-[1lh] whitespace-pre ","children":["Files"]}]
2c:["$","div","37",{"className":"min-h-[1lh] whitespace-pre ","children":["parser.ts"]}]
2d:["$","div","38",{"className":"min-h-[1lh] whitespace-pre ","children":["canva╭────────────────────────────────╮"]}]
2e:["$","div","39",{"className":"min-h-[1lh] whitespace-pre ","children":["layou│ Rename canvas.ts               │"]}]
2f:["$","div","40",{"className":"min-h-[1lh] whitespace-pre ","children":["the l│ canvas.ts                      │"]}]
30:["$","div","41",{"className":"min-h-[1lh] whitespace-pre ","children":["↑/↓ o│                                │"]}]
31:["$","div","42",{"className":"min-h-[1lh] whitespace-pre ","children":["     │          [ Rename ]   Cancel   │"]}]
32:["$","div","43",{"className":"min-h-[1lh] whitespace-pre ","children":["     ╰────────────────────────────────╯"]}]
33:["$","div","44",{"className":"min-h-[1lh] whitespace-pre ","children":["focus: \"\""]}]
34:["$","div","45",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
35:["$","div","46",{"className":"min-h-[1lh] whitespace-pre ","children":["the list's status line, under the dialog: the list was pasted: notes.md"]}]
36:["$","div","47",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
37:["$","div","48",{"className":"min-h-[1lh] whitespace-pre ","children":["-- Shift-Tab, Backspace x3, then a paste: it goes into the field, not to the app"]}]
38:["$","div","49",{"className":"min-h-[1lh] whitespace-pre ","children":["Files"]}]
39:["$","div","50",{"className":"min-h-[1lh] whitespace-pre ","children":["parser.ts"]}]
3a:["$","div","51",{"className":"min-h-[1lh] whitespace-pre ","children":["canva╭────────────────────────────────╮"]}]
3b:["$","div","52",{"className":"min-h-[1lh] whitespace-pre ","children":["layou│ Rename canvas.ts               │"]}]
3c:["$","div","53",{"className":"min-h-[1lh] whitespace-pre ","children":["the l│ canvas.mts                     │"]}]
3d:["$","div","54",{"className":"min-h-[1lh] whitespace-pre ","children":["↑/↓ o│                                │"]}]
3e:["$","div","55",{"className":"min-h-[1lh] whitespace-pre ","children":["     │            Rename     Cancel   │"]}]
3f:["$","div","56",{"className":"min-h-[1lh] whitespace-pre ","children":["     ╰────────────────────────────────╯"]}]
40:["$","div","57",{"className":"min-h-[1lh] whitespace-pre ","children":["focus: the text field"]}]
41:["$","div","58",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
42:["$","div","59",{"className":"min-h-[1lh] whitespace-pre ","children":["-- Enter in the field: it was given onSubmit, so that is Rename"]}]
43:["$","div","60",{"className":"min-h-[1lh] whitespace-pre ","children":["Files"]}]
44:["$","div","61",{"className":"min-h-[1lh] whitespace-pre ","children":["parser.ts"]}]
45:["$","div","62",{"className":"min-h-[1lh] whitespace-pre ","children":["canvas.mts"]}]
46:["$","div","63",{"className":"min-h-[1lh] whitespace-pre ","children":["layout.ts"]}]
47:["$","div","64",{"className":"min-h-[1lh] whitespace-pre ","children":["renamed canvas.ts to canvas.mts"]}]
48:["$","div","65",{"className":"min-h-[1lh] whitespace-pre ","children":["↑/↓ or Tab move · r renames · q quits"]}]
49:["$","div","66",{"className":"min-h-[1lh] whitespace-pre ","children":["focus: \"canvas.mts\""]}]
4a:["$","div","67",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
4b:["$","div","68",{"className":"min-h-[1lh] whitespace-pre ","children":["-- r, x, Escape: the field did not keep Escape, so the dialog was dismissed"]}]
4c:["$","div","69",{"className":"min-h-[1lh] whitespace-pre ","children":["Files"]}]
4d:["$","div","70",{"className":"min-h-[1lh] whitespace-pre ","children":["parser.ts"]}]
4e:["$","div","71",{"className":"min-h-[1lh] whitespace-pre ","children":["canvas.mts"]}]
4f:["$","div","72",{"className":"min-h-[1lh] whitespace-pre ","children":["layout.ts"]}]
50:["$","div","73",{"className":"min-h-[1lh] whitespace-pre ","children":["kept canvas.mts"]}]
51:["$","div","74",{"className":"min-h-[1lh] whitespace-pre ","children":["↑/↓ or Tab move · r renames · q quits"]}]
52:["$","div","75",{"className":"min-h-[1lh] whitespace-pre ","children":["focus: \"canvas.mts\""]}]
54:["$","pre",null,{"className":"overflow-x-auto px-5 pt-[18px] pb-[22px] font-mono text-code text-fg-code focus-visible:-outline-offset-2","data-copy-body":"","tabIndex":0,"children":["$","code",null,{"children":[["$","span","0",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}],["$","span","1",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A text field: one editable line as an element, here inside a modal."}]],"\n"]}],["$","span","2",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","3",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/components/50-text-field.js      <- Up/Down or Tab, r renames, q quits"}]],"\n"]}],["$","span","4",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/components/50-text-field.js | cat"}]],"\n"]}],["$","span","5",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","6",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A small file list where `r` opens a rename dialog with a text field in it. The"}]],"\n"]}],["$","span","7",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * arrows move along the list because the rows claim them; Tab works too, as the"}]],"\n"]}],["$","span","8",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * router's default, and is the one key that moves the focus inside the dialog. The"}]],"\n"]}],["$","span","9",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * field joins the dialog's focus trap: Tab and Shift-Tab cycle through the field"}]],"\n"]}],["$","span","10",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * and the two buttons, Enter in the field renames (it was given `onSubmit`), and"}]],"\n"]}],["$","span","11",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Escape still dismisses, because Tab and Escape are never the field's."}]],"\n"]}],["$","span","12",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","13",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * The app also has a paste handler of its own, registered at startup, which says"}]],"\n"]}],["$","span","14",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * what was pasted on the list. A paste while the field has the focus goes into the"}]],"\n"]}],["$","span","15",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * field and that handler never hears of it -- a focused element is offered a paste"}]],"\n"]}],["$","span","16",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * before the router's handlers are. Nor does it hear a paste on one of the"}]],"\n"]}],["$","span","17",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * dialog's buttons, which claim nothing: the dialog stops what reaches it."}]],"\n"]}],["$","span","18",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","19",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * The field is drawn on a background of its own -- bright black on a dark"}]],"\n"]}],["$","span","20",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * terminal, white on a light one -- so `parser.ts` in the dialog reads as a name"}]],"\n"]}],"$L86","$L87","$L88","$L89","$L8a","$L8b","$L8c","$L8d","$L8e","$L8f","$L90","$L91","$L92","$L93","$L94","$L95","$L96","$L97","$L98","$L99","$L9a","$L9b","$L9c","$L9d","$L9e","$L9f","$La0","$La1","$La2","$La3","$La4","$La5","$La6","$La7","$La8","$La9","$Laa","$Lab","$Lac","$Lad","$Lae","$Laf","$Lb0","$Lb1","$Lb2","$Lb3","$Lb4","$Lb5","$Lb6","$Lb7","$Lb8","$Lb9","$Lba","$Lbb","$Lbc","$Lbd","$Lbe","$Lbf","$Lc0","$Lc1","$Lc2","$Lc3","$Lc4","$Lc5","$Lc6","$Lc7","$Lc8","$Lc9","$Lca","$Lcb","$Lcc","$Lcd","$Lce","$Lcf","$Ld0","$Ld1","$Ld2","$Ld3","$Ld4","$Ld5","$Ld6","$Ld7","$Ld8","$Ld9","$Lda","$Ldb","$Ldc","$Ldd","$Lde","$Ldf","$Le0","$Le1","$Le2","$Le3","$Le4","$Le5","$Le6","$Le7","$Le8","$Le9","$Lea","$Leb","$Lec","$Led","$Lee","$Lef","$Lf0","$Lf1","$Lf2","$Lf3","$Lf4","$Lf5","$Lf6","$Lf7","$Lf8","$Lf9","$Lfa","$Lfb","$Lfc","$Lfd","$Lfe","$Lff","$L100","$L101","$L102","$L103","$L104","$L105","$L106","$L107","$L108","$L109","$L10a","$L10b","$L10c","$L10d","$L10e","$L10f","$L110","$L111","$L112","$L113","$L114","$L115","$L116","$L117","$L118","$L119","$L11a","$L11b","$L11c","$L11d","$L11e","$L11f","$L120","$L121","$L122","$L123","$L124","$L125","$L126","$L127","$L128","$L129","$L12a","$L12b","$L12c","$L12d","$L12e","$L12f","$L130","$L131","$L132","$L133","$L134","$L135","$L136","$L137","$L138","$L139","$L13a","$L13b","$L13c","$L13d","$L13e","$L13f","$L140","$L141","$L142","$L143"]}]}]
55:["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/26-multi-progress","children":"multi-progress"}]
56:["$","li","27-charts",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/27-charts","children":"charts"}]}]
57:["$","li","28-calendar",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/28-calendar","children":"calendar"}]}]
58:["$","li","29-toggle",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/29-toggle","children":"toggle"}]}]
59:["$","li","30-badge",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/30-badge","children":"badge"}]}]
5a:["$","li","31-rule",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/31-rule","children":"rule"}]}]
5b:["$","li","32-paginator",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/32-paginator","children":"paginator"}]}]
5c:["$","li","33-masked-text",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/33-masked-text","children":"masked-text"}]}]
5d:["$","li","34-outline",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/34-outline","children":"outline"}]}]
5e:["$","li","35-file-picker",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/35-file-picker","children":"file-picker"}]}]
5f:["$","li","36-select-row",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/36-select-row","children":"select-row"}]}]
60:["$","li","37-clock",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/37-clock","children":"clock"}]}]
61:["$","li","38-spinners",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/38-spinners","children":"spinners"}]}]
62:["$","li","39-tree",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/39-tree","children":"tree"}]}]
63:["$","li","40-pager",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/40-pager","children":"pager"}]}]
64:["$","li","41-collapsible",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/41-collapsible","children":"collapsible"}]}]
65:["$","li","42-group-back",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/42-group-back","children":"group-back"}]}]
66:["$","li","43-concurrent-tasks",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/43-concurrent-tasks","children":"concurrent-tasks"}]}]
67:["$","li","44-editor",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/44-editor","children":"editor"}]}]
68:["$","li","45-multiline-extras",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/45-multiline-extras","children":"multiline-extras"}]}]
69:["$","li","46-accessible",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/46-accessible","children":"accessible"}]}]
6a:["$","li","47-diff",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/47-diff","children":"diff"}]}]
6b:["$","li","48-tabs",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/48-tabs","children":"tabs"}]}]
6c:["$","li","49-modal",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/49-modal","children":"modal"}]}]
6d:["$","li","50-text-field",{"children":["$","span",null,{"aria-current":"page","className":"text-fg-strong","children":"text-field"}]}]
6e:["$","li","51-toast",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/51-toast","children":"toast"}]}]
6f:["$","li","52-tooltip",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/52-tooltip","children":"tooltip"}]}]
70:["$","li","53-settled-answers",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/53-settled-answers","children":"settled-answers"}]}]
71:["$","li","54-markdown",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/54-markdown","children":"markdown"}]}]
72:["$","li","55-image",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/55-image","children":"image"}]}]
73:["$","li","56-panels",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/56-panels","children":"panels"}]}]
74:["$","li","57-form-controls",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/57-form-controls","children":"form-controls"}]}]
75:["$","li","58-list-view",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/58-list-view","children":"list-view"}]}]
76:["$","li","59-text-area",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/59-text-area","children":"text-area"}]}]
77:["$","li","60-live-charts",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/60-live-charts","children":"live-charts"}]}]
78:["$","li","61-menus",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/61-menus","children":"menus"}]}]
79:["$","li","62-slider",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/62-slider","children":"slider"}]}]
7a:["$","li","63-data-table",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/63-data-table","children":"data-table"}]}]
7b:["$","li","64-tree-list-view",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/64-tree-list-view","children":"tree-list-view"}]}]
7c:["$","li","65-highlight",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/65-highlight","children":"highlight"}]}]
7d:["$","li","66-diff-view",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/66-diff-view","children":"diff-view"}]}]
7e:["$","li","67-treemap",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/67-treemap","children":"treemap"}]}]
7f:["$","li","68-repl",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/68-repl","children":"repl"}]}]
80:["$","li","69-command-repl",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/69-command-repl","children":"command-repl"}]}]
81:["$","li","70-terminal-view",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/70-terminal-view","children":"terminal-view"}]}]
82:["$","li","71-grid-multiselect",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/71-grid-multiselect","children":"grid-multiselect"}]}]
83:["$","li","72-highlight-tree-sitter",{"children":["$","$L11",null,{"className":"text-link hover:text-brand","href":"/examples/components/72-highlight-tree-sitter","children":"highlight-tree-sitter"}]}]
85:null
8:C
86:["$","span","21",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * to edit before the caret appears, rather than as a label."}]],"\n"]}]
87:["$","span","22",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
88:["$","span","23",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Piped, there is nobody to type, so a scripted keyboard drives the same tree and"}]],"\n"]}]
89:["$","span","24",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * the demo prints it after each step. The caret is an inverse cell and the field's"}]],"\n"]}]
8a:["$","span","25",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * background is a colour, both of which a pipe drops, so they are said in words:"}]],"\n"]}]
8b:["$","span","26",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * where the caret is, and which palette index the field resolved to in each scheme."}]],"\n"]}]
8c:["$","span","27",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
8d:["$","span","28",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createFullscreenCanvas } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/canvas'"}],";"],"\n"]}]
8e:["$","span","29",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { openModal, TextField } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/components'"}],";"],"\n"]}]
8f:["$","span","30",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { box, renderToString, text } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/element'"}],";"],"\n"]}]
90:["$","span","31",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createInput, isAbort } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/input'"}],";"],"\n"]}]
91:["$","span","32",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { render } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/renderer'"}],";"],"\n"]}]
92:["$","span","33",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { State } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/signals'"}],";"],"\n"]}]
93:["$","span","34",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createTestTerminal, KEYS, pressEscape } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/testing'"}],";"],"\n"]}]
94:["$","span","35",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { themedCascade } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/theme'"}],";"],"\n"]}]
95:["$","span","36",{"children":[[],"\n"]}]
96:["$","span","37",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," live = process.stdin.isTTY && process.stdout.isTTY;"],"\n"]}]
97:["$","span","38",{"children":[[],"\n"]}]
98:["$","span","39",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," FILES = [",["$","span","2",{"style":{"color":"var(--color-syn-string)"},"children":"'parser.ts'"}],", ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'canvas.ts'"}],", ",["$","span","6",{"style":{"color":"var(--color-syn-string)"},"children":"'layout.ts'"}],"];"],"\n"]}]
99:["$","span","40",{"children":[[],"\n"]}]
9a:["$","span","41",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the row the keys go to, and the row a dialog is renaming -- which has lost the"}]],"\n"]}]
9b:["$","span","42",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// focus to the dialog, so it needs a mark of its own to stay found"}]],"\n"]}]
9c:["$","span","43",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," sheet = ",["$","span","2",{"style":{"color":"var(--color-syn-string)"},"children":"'.file:focus { inverse: true } .file.renaming { inverse: true }'"}],";"],"\n"]}]
9d:["$","span","44",{"children":[[],"\n"]}]
9e:["$","span","45",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** The list the dialog is laid over, the outcome line, and the keys. */"}]],"\n"]}]
9f:["$","span","46",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"scene"}],"() {"],"\n"]}]
a0:["$","span","47",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," rows = FILES.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"map"}],"((name) => ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(name, { class: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'file'"}],", focusable: ",["$","span","9",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}]," }));"],"\n"]}]
a1:["$","span","48",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// a row of its own even while it is empty, so the keys under it never move"}]],"\n"]}]
a2:["$","span","49",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," status = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],", { height: ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"1"}]," });"],"\n"]}]
a3:["$","span","50",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," root = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"box"}],"("],"\n"]}]
a4:["$","span","51",{"children":[["    { ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'flex-direction'"}],": ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'column'"}],", height: ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"10"}],", width: ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"44"}]," },"],"\n"]}]
a5:["$","span","52",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Files'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'sigil-heading'"}]," }),"],"\n"]}]
a6:["$","span","53",{"children":[["    ...rows,"],"\n"]}]
a7:["$","span","54",{"children":[["    status,"],"\n"]}]
a8:["$","span","55",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"text"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'↑/↓ or Tab move · r renames · q quits'"}],", { class: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'sigil-muted'"}]," })"],"\n"]}]
a9:["$","span","56",{"children":[["  );"],"\n"]}]
aa:["$","span","57",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," { root, rows, status };"],"\n"]}]
ab:["$","span","58",{"children":[["}"],"\n"]}]
ac:["$","span","59",{"children":[[],"\n"]}]
ad:["$","span","60",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}]
ae:["$","span","61",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Wires `r` on the rows, and the app's own paste handler."}]],"\n"]}]
af:["$","span","62",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
b0:["$","span","63",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * "}],["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-keyword)"},"children":"@param"}],["$","span","2",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" {import('@ttylabs/sigil/input').InputRouter} input - The router."}]],"\n"]}]
b1:["$","span","64",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * "}],["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-keyword)"},"children":"@param"}],["$","span","2",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" {{ root: import('@ttylabs/sigil/element').Element; rows: any[]; field?: any; host?: any }} ui - The list, the renderer when there is one, and the field once a dialog has opened."}]],"\n"]}]
b2:["$","span","65",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * "}],["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-keyword)"},"children":"@param"}],["$","span","2",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" {import('@ttylabs/sigil/element').Element} status - Where the outcome is said."}]],"\n"]}]
b3:["$","span","66",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
b4:["$","span","67",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-function)"},"children":"wire"}],"(input, ui, status) {"],"\n"]}]
b5:["$","span","68",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// an app-wide handler made at startup, before any dialog exists"}]],"\n"]}]
b6:["$","span","69",{"children":[["  input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"onPaste"}],"((event) => {"],"\n"]}]
b7:["$","span","70",{"children":[["    status.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`the list was pasted: "}],"$${","event.text","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
b8:["$","span","71",{"children":[["    event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
b9:["$","span","72",{"children":[["  });"],"\n"]}]
ba:["$","span","73",{"children":[[],"\n"]}]
bb:["$","span","74",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"rename"}]," = ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"async"}]," (row) => {"],"\n"]}]
bc:["$","span","75",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," name = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"State"}],"(row.text);"],"\n"]}]
bd:["$","span","76",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the renderer when there is one: it owns what the body function builds"}]],"\n"]}]
be:["$","span","77",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," dialog = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"openModal"}],"(ui.host ?? ui.root, {"],"\n"]}]
bf:["$","span","78",{"children":[["      actions: [{ label: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'Rename'"}],", value: ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}]," }, { label: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'Cancel'"}]," }],"],"\n"]}]
c0:["$","span","79",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"body"}],": () => {"],"\n"]}]
c1:["$","span","80",{"children":[["        ui.field = ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"TextField"}],"({ ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"onSubmit"}],": () => dialog.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"close"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],"), value: name });"],"\n"]}]
c2:["$","span","81",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ui.field;"],"\n"]}]
c3:["$","span","82",{"children":[["      },"],"\n"]}]
c4:["$","span","83",{"children":[["      input,"],"\n"]}]
c5:["$","span","84",{"children":[["      title: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"`Rename "}],"$${","row.text","}",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],","],"\n"]}]
c6:["$","span","85",{"children":[["      width: ",["$","span","1",{"style":{"color":"var(--color-syn-number)"},"children":"34"}],","],"\n"]}]
c7:["$","span","86",{"children":[["    });"],"\n"]}]
c8:["$","span","87",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the field rather than the first button, which is where a rename starts"}]],"\n"]}]
c9:["$","span","88",{"children":[["    input.focus.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"focus"}],"(ui.field);"],"\n"]}]
ca:["$","span","89",{"children":[["    row.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"addClass"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'renaming'"}],");"],"\n"]}]
cb:["$","span","90",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," answer = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," dialog.result;"],"\n"]}]
cc:["$","span","91",{"children":[["    row.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"removeClass"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'renaming'"}],");"],"\n"]}]
cd:["$","span","92",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (answer === ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}]," && name.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"() !== ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],") {"],"\n"]}]
ce:["$","span","93",{"children":[["      status.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`renamed "}],"$${","row.text","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":" to "}],"$${","name.",["$","span","10",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"()","}",["$","span","13",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
cf:["$","span","94",{"children":[["      row.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(name.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"());"],"\n"]}]
d0:["$","span","95",{"children":[["    } ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," {"],"\n"]}]
d1:["$","span","96",{"children":[["      status.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"setText"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`kept "}],"$${","row.text","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
d2:["$","span","97",{"children":[["    }"],"\n"]}]
d3:["$","span","98",{"children":[["  };"],"\n"]}]
d4:["$","span","99",{"children":[[],"\n"]}]
d5:["$","span","100",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," row ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"of"}]," ui.rows) {"],"\n"]}]
d6:["$","span","101",{"children":[["    row.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"onKey"}]," = (event) => {"],"\n"]}]
d7:["$","span","102",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (event.paste) {"],"\n"]}]
d8:["$","span","103",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}],";"],"\n"]}]
d9:["$","span","104",{"children":[["      }"],"\n"]}]
da:["$","span","105",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// Tab is the router's default and works anywhere; the arrows are this list's,"}]],"\n"]}]
db:["$","span","106",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// so they are claimed here rather than bound app-wide, where they would also"}]],"\n"]}]
dc:["$","span","107",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// be taken from the dialog's buttons"}]],"\n"]}]
dd:["$","span","108",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (event.key.name === ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'down'"}],") {"],"\n"]}]
de:["$","span","109",{"children":[["        event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
df:["$","span","110",{"children":[["        input.focus.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"next"}],"();"],"\n"]}]
e0:["$","span","111",{"children":[["      } ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (event.key.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'up'"}],") {"],"\n"]}]
e1:["$","span","112",{"children":[["        event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
e2:["$","span","113",{"children":[["        input.focus.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"previous"}],"();"],"\n"]}]
e3:["$","span","114",{"children":[["      } ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (event.key.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'r'"}],") {"],"\n"]}]
e4:["$","span","115",{"children":[["        event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
e5:["$","span","116",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"void"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"rename"}],"(row);"],"\n"]}]
e6:["$","span","117",{"children":[["      }"],"\n"]}]
e7:["$","span","118",{"children":[["    };"],"\n"]}]
e8:["$","span","119",{"children":[["  }"],"\n"]}]
e9:["$","span","120",{"children":[["}"],"\n"]}]
ea:["$","span","121",{"children":[[],"\n"]}]
eb:["$","span","122",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (live) {"],"\n"]}]
ec:["$","span","123",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ui = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"scene"}],"();"],"\n"]}]
ed:["$","span","124",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," { status } = ui;"],"\n"]}]
ee:["$","span","125",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," view = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"render"}],"(() => ui.root, {"],"\n"]}]
ef:["$","span","126",{"children":[["    backend: ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createFullscreenCanvas"}],"(),"],"\n"]}]
f0:["$","span","127",{"children":[["    cascade: ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"themedCascade"}],"({ sheets: [sheet] }),"],"\n"]}]
f1:["$","span","128",{"children":[["  });"],"\n"]}]
f2:["$","span","129",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," input = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createInput"}],"({ root: view.root });"],"\n"]}]
f3:["$","span","130",{"children":[["  ui.host = view;"],"\n"]}]
f4:["$","span","131",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"wire"}],"(input, ui, status);"],"\n"]}]
f5:["$","span","132",{"children":[[],"\n"]}]
f6:["$","span","133",{"children":[["  input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"bind"}],"((event) => {"],"\n"]}]
f7:["$","span","134",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," ("],"\n"]}]
f8:["$","span","135",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"isAbort"}],"(event.key) ||"],"\n"]}]
f9:["$","span","136",{"children":[["      (event.key.name === ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'q'"}]," && event.target !== ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"undefined"}]," && ui.rows.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"includes"}],"(event.target))"],"\n"]}]
fa:["$","span","137",{"children":[["    ) {"],"\n"]}]
fb:["$","span","138",{"children":[["      event.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
fc:["$","span","139",{"children":[["      view.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"dispose"}],"();"],"\n"]}]
fd:["$","span","140",{"children":[["      input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
fe:["$","span","141",{"children":[["      process.stdin.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"unref"}],"();"],"\n"]}]
ff:["$","span","142",{"children":[["    }"],"\n"]}]
100:["$","span","143",{"children":[["  });"],"\n"]}]
101:["$","span","144",{"children":[["  input.focus.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"next"}],"();"],"\n"]}]
102:["$","span","145",{"children":[["} ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," {"],"\n"]}]
103:["$","span","146",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," term = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createTestTerminal"}],"({ columns: ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"44"}]," });"],"\n"]}]
104:["$","span","147",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ui = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"scene"}],"();"],"\n"]}]
105:["$","span","148",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," { status } = ui;"],"\n"]}]
106:["$","span","149",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," input = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createInput"}],"({ root: ui.root, terminal: term.terminal });"],"\n"]}]
107:["$","span","150",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"wire"}],"(input, ui, status);"],"\n"]}]
108:["$","span","151",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," cascade = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"themedCascade"}],"({ sheets: [sheet] });"],"\n"]}]
109:["$","span","152",{"children":[[],"\n"]}]
10a:["$","span","153",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"settle"}]," = () => ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," Promise((resolve) => ",["$","span","7",{"style":{"color":"var(--color-syn-function)"},"children":"setImmediate"}],"(resolve));"],"\n"]}]
10b:["$","span","154",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Where the focus is, in words. */"}]],"\n"]}]
10c:["$","span","155",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"where"}]," = () => {"],"\n"]}]
10d:["$","span","156",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," at = input.focus.current.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"();"],"\n"]}]
10e:["$","span","157",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (at === ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"undefined"}],") {"],"\n"]}]
10f:["$","span","158",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'nothing'"}],";"],"\n"]}]
110:["$","span","159",{"children":[["    }"],"\n"]}]
111:["$","span","160",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," at.classes.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"includes"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'sigil-text-field'"}],") ? ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'the text field'"}]," : JSON.",["$","span","9",{"style":{"color":"var(--color-syn-function)"},"children":"stringify"}],"(at.text);"],"\n"]}]
112:["$","span","161",{"children":[["  };"],"\n"]}]
113:["$","span","162",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}]," = ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"async"}]," (label) => {"],"\n"]}]
114:["$","span","163",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"settle"}],"();"],"\n"]}]
115:["$","span","164",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," body = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"renderToString"}],"(ui.root, { cascade, colorLevel: ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],", height: ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"10"}],", width: ",["$","span","9",{"style":{"color":"var(--color-syn-number)"},"children":"44"}]," });"],"\n"]}]
116:["$","span","165",{"children":[["    console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`-- "}],"$${","label","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"\\n"}],"$${","body.",["$","span","10",{"style":{"color":"var(--color-syn-function)"},"children":"replace"}],"(",["$","span","12",{"style":{"color":"var(--color-syn-string)"},"children":"/\\s"}],"+",["$","span","14",{"style":{"color":"var(--color-syn-keyword)"},"children":"$$"}],["$","span","15",{"style":{"color":"var(--color-syn-string)"},"children":"/"}],["$","span","16",{"style":{"color":"var(--color-syn-keyword)"},"children":"gm"}],", ",["$","span","18",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],")","}",["$","span","21",{"style":{"color":"var(--color-syn-string)"},"children":"\\nfocus: "}],"$${",["$","span","23",{"style":{"color":"var(--color-syn-function)"},"children":"where"}],"()","}",["$","span","26",{"style":{"color":"var(--color-syn-string)"},"children":"\\n`"}],");"],"\n"]}]
117:["$","span","166",{"children":[["  };"],"\n"]}]
118:["$","span","167",{"children":[[],"\n"]}]
119:["$","span","168",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"press"}],"(KEYS.tab, KEYS.down, KEYS.down, KEYS.up);"],"\n"]}]
11a:["$","span","169",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"paste"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'notes.md'"}],");"],"\n"]}]
11b:["$","span","170",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'Tab, Down x2, Up, then a paste on the list: the app handler has it'"}],");"],"\n"]}]
11c:["$","span","171",{"children":[[],"\n"]}]
11d:["$","span","172",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"press"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'r'"}],");"],"\n"]}]
11e:["$","span","173",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'r: the rename dialog opens with the name in a field'"}],");"],"\n"]}]
11f:["$","span","174",{"children":[[],"\n"]}]
120:["$","span","175",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the background a pipe drops, read back off the field rather than off the bytes:"}]],"\n"]}]
121:["$","span","176",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// resolved once per scheme at colour level 1, which is the lowest that keeps it"}]],"\n"]}]
122:["$","span","177",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," colorScheme ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"of"}]," [",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'dark'"}],", ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'light'"}],"]) {"],"\n"]}]
123:["$","span","178",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," scheme = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"themedCascade"}],"({ colorScheme, sheets: [sheet] });"],"\n"]}]
124:["$","span","179",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"renderToString"}],"(ui.root, { cascade: scheme, colorLevel: ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],", colorScheme, height: ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"10"}],", width: ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"44"}]," });"],"\n"]}]
125:["$","span","180",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," { backgroundColor } = ui.field.style;"],"\n"]}]
126:["$","span","181",{"children":[["    console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"("],"\n"]}]
127:["$","span","182",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"`the field on a "}],"$${","colorScheme","}",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":" terminal: palette index "}],"$${","backgroundColor","}",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":" behind all "}],"$${","ui.field.box.width","}",["$","span","13",{"style":{"color":"var(--color-syn-string)"},"children":" of its columns`"}]],"\n"]}]
128:["$","span","183",{"children":[["    );"],"\n"]}]
129:["$","span","184",{"children":[["  }"],"\n"]}]
12a:["$","span","185",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],");"],"\n"]}]
12b:["$","span","186",{"children":[[],"\n"]}]
12c:["$","span","187",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"press"}],"(KEYS.tab, KEYS.tab, KEYS.tab);"],"\n"]}]
12d:["$","span","188",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'Tab x3: the field, Rename and Cancel are one ring, and it comes back round'"}],");"],"\n"]}]
12e:["$","span","189",{"children":[[],"\n"]}]
12f:["$","span","190",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"press"}],"(KEYS.tab);"],"\n"]}]
130:["$","span","191",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"paste"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'todo.md'"}],");"],"\n"]}]
131:["$","span","192",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'Tab, then a paste on Rename: the dialog keeps it, and the list hears nothing'"}],");"],"\n"]}]
132:["$","span","193",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the list's status line is under the dialog, so what it says is said in words:"}]],"\n"]}]
133:["$","span","194",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// still the first paste, because this one never reached the app's handler"}]],"\n"]}]
134:["$","span","195",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`the list's status line, under the dialog: "}],"$${","status.text","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"\\n`"}],");"],"\n"]}]
135:["$","span","196",{"children":[[],"\n"]}]
136:["$","span","197",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"press"}],"(KEYS.shiftTab, KEYS.backspace, KEYS.backspace, KEYS.backspace);"],"\n"]}]
137:["$","span","198",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"paste"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'.mts'"}],");"],"\n"]}]
138:["$","span","199",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'Shift-Tab, Backspace x3, then a paste: it goes into the field, not to the app'"}],");"],"\n"]}]
139:["$","span","200",{"children":[[],"\n"]}]
13a:["$","span","201",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"press"}],"(KEYS.enter);"],"\n"]}]
13b:["$","span","202",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'Enter in the field: it was given onSubmit, so that is Rename'"}],");"],"\n"]}]
13c:["$","span","203",{"children":[[],"\n"]}]
13d:["$","span","204",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," term.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"press"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'r'"}],", ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'x'"}],");"],"\n"]}]
13e:["$","span","205",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// a lone Escape is held until nothing follows it, so this waits for it to be decided"}]],"\n"]}]
13f:["$","span","206",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"pressEscape"}],"(term);"],"\n"]}]
140:["$","span","207",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"show"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'r, x, Escape: the field did not keep Escape, so the dialog was dismissed'"}],");"],"\n"]}]
141:["$","span","208",{"children":[[],"\n"]}]
142:["$","span","209",{"children":[["  input.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"stop"}],"();"],"\n"]}]
143:["$","span","210",{"children":[["}"],null]}]
c:"$undefined"
a:"$undefined"
6:"$undefined"
20:"$undefined"
19:"$undefined"

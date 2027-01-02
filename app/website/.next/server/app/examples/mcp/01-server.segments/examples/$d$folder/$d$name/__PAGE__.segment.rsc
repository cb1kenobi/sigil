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
d:[["children",{"s":"__PAGE__","h":160,"d":{"r":["$","$2","c",{"children":[["$","div",null,{"className":"flex flex-1 flex-col","children":[["$","div",null,{"className":"relative overflow-hidden border-b border-line ","children":[["$","$L10",null,{"variant":"sweep"}],["$","div",null,{"className":"layout-page relative flex flex-col gap-4 pt-9 pb-10 sm:pt-12 sm:pb-12","children":[["$","nav",null,{"aria-label":"Breadcrumb","children":["$","ol",null,{"className":"flex flex-wrap items-center gap-x-1.5 font-mono text-[13px] text-fg-body","children":[["$","li","Examples",{"className":"flex items-center gap-x-1.5","children":[null,["$","$L11",null,{"href":"/examples","className":"hover:text-brand","children":"Examples"}]]}],["$","li","MCP",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","$L11",null,{"href":"/examples#demos-mcp","className":"hover:text-brand","children":"MCP"}]]}],["$","li","server",{"className":"flex items-center gap-x-1.5","children":[["$","span",null,{"aria-hidden":"true","children":"/"}],["$","span",null,{"aria-current":"page","children":"server"}]]}]]}]}],[["$","h1",null,{"className":"font-mono text-[30px] leading-[1.1] font-bold tracking-[-0.02em] break-words text-fg-strong sm:text-[44px]","children":"server"}],["$","p",null,{"className":"lede-docs max-w-[40em]","children":[["$","$2","0",{"children":"A sigil app served to an agent over MCP, by adding one command."}]]}],["$","p",null,{"className":"flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-fg-body","children":[["$","code",null,{"className":"font-mono","children":"demos/mcp/01-server.js"}],["$","a",null,{"className":"text-link hover:text-brand","href":"https://github.com/ttylabs/sigil/blob/main/demos/mcp/01-server.js","rel":"noreferrer","target":"_blank","children":"Source on GitHub"}]]}]]]}]]}],["$","div",null,{"className":"layout-page pb-24","children":["$","div",null,{"className":"max-w-[820px]","children":[["$","section",null,{"aria-labelledby":"what","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"what","children":"What it shows"}],["$","div",null,{"className":"mt-4","children":["$","div",null,{"className":"prose-sigil min-w-0 max-w-[44rem]","children":[["$","p","p-0",{"children":[["$","code","code-0",{"children":"mcpCommand()"}]," from ",["$","code","code-1",{"children":"@ttylabs/mcp"}]," is the whole of the wiring: every command\nthe app can run becomes a tool, its options and arguments become the tool's\ninput schema, and what it declares about running it -- ",["$","code","code-2",{"children":"readOnly"}],",\n",["$","code","code-3",{"children":"destructive"}],", ",["$","code","code-4",{"children":"idempotent"}]," -- become the tool's annotations."]}],"\n",["$","p","p-1",{"children":["With no arguments this file is the client as well. It starts itself with\n",["$","code","code-0",{"children":"mcp"}],", speaks JSON-RPC to it over a pipe the way Claude Code or any other MCP\nclient would, and prints both halves of each exchange. Every call the server\nanswers runs in a child process of its own, which is what keeps a command\nthat prints from writing into the protocol stream."]}],"\n",["$","p","p-2",{"children":[["$","code","code-0",{"children":"deploy"}]," is the command a terminal would draw: a prompt for the region and a\nprogress bar. Under MCP neither has a terminal, so the bar is reported as\nprogress notifications, and the prompt is asked of the client's user as an\nelicitation -- unless the call's arguments already answered it, or the client\ncannot elicit, in which case the call fails naming the argument to pass."]}],"\n",["$","p","p-3",{"children":["Needs no terminal: every line is ","$L12",", so this is the same output\npiped as it is on a screen."]}]]}]}]]}],"$L13","$L14","$L15",null]}]}]]}],["$L16","$L17"],"$L18"]}],"p":"$@19","v":null,"s":"$8"}}]]
b:[["children",{"s":{"n":"name","t":"d","k":"01-server","s":[]},"h":131168,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@c","v":"$7","s":"$8"},"c":"$Qd"}]]
9:[["children",{"s":{"n":"folder","t":"d","k":"mcp","s":[]},"h":393312,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@a","v":"$7","s":"$8"},"c":"$Qb"}]]
1:[["children",{"s":"examples","h":262208,"d":{"r":["$","$2","c",{"children":[null,["$","$L4",null,{"parallelRouterKey":"children","template":["$","$L5",null,{}]}]]}],"p":"$@6","v":"$7","s":"$8"},"c":"$Q9"}]]
0:{"t":{"t":{"s":"","h":262160,"c":"$Q1"},"h":{"r":["$","$2","h",{"children":[null,["$","$L1b",null,{"children":[["$","meta","0",{"charSet":"utf-8"}],["$","meta","1",{"name":"viewport","content":"width=device-width, initial-scale=1"}],["$","meta","2",{"name":"theme-color","content":"#0d0915"}]]}],["$","$L1d",null,{"children":[["$","div",null,{"hidden":true,"children":["$","$1e",null,{"name":"Next.Metadata","children":[["$","title","0",{"children":"server · MCP · sigil"}],["$","meta","1",{"name":"description","content":"A sigil app served to an agent over MCP, by adding one command."}],["$","meta","2",{"name":"application-name","content":"sigil"}],["$","link","3",{"rel":"manifest","href":"/manifest.webmanifest"}],["$","link","4",{"rel":"canonical","href":"https://sigil.ttylabs.dev/examples/mcp/01-server"}],["$","meta","5",{"property":"og:title","content":"server · MCP · sigil"}],["$","meta","6",{"property":"og:description","content":"A sigil app served to an agent over MCP, by adding one command."}],["$","meta","7",{"property":"og:url","content":"https://sigil.ttylabs.dev/examples/mcp/01-server"}],["$","meta","8",{"property":"og:site_name","content":"sigil"}],["$","meta","9",{"property":"og:locale","content":"en_US"}],["$","meta","10",{"property":"og:image","content":"https://sigil.ttylabs.dev/examples/mcp/01-server/opengraph-image?31478c84f20f030b"}],["$","meta","11",{"property":"og:image:type","content":"image/png"}],["$","meta","12",{"property":"og:image:width","content":"1200"}],["$","meta","13",{"property":"og:image:height","content":"630"}],["$","meta","14",{"property":"og:image:alt","content":"A sigil demo"}],["$","meta","15",{"property":"og:type","content":"website"}],["$","meta","16",{"name":"twitter:card","content":"summary_large_image"}],["$","meta","17",{"name":"twitter:title","content":"server · MCP · sigil"}],["$","meta","18",{"name":"twitter:description","content":"A sigil app served to an agent over MCP, by adding one command."}],["$","meta","19",{"name":"twitter:image","content":"https://sigil.ttylabs.dev/examples/mcp/01-server/opengraph-image?31478c84f20f030b"}],["$","meta","20",{"name":"twitter:image:alt","content":"A sigil demo"}],["$","meta","21",{"name":"twitter:image:type","content":"image/png"}],["$","meta","22",{"name":"twitter:image:width","content":"1200"}],["$","meta","23",{"name":"twitter:image:height","content":"630"}],["$","link","24",{"rel":"icon","href":"/favicon.ico?favicon.3s0lmfzjpnuz8.ico","sizes":"48x48","type":"image/x-icon"}],["$","link","25",{"rel":"icon","href":"/icon.svg?icon.043tsn8hmhm1z.svg","sizes":"any","type":"image/svg+xml"}],["$","link","26",{"rel":"apple-touch-icon","href":"/apple-icon.png?apple-icon.1o1i67hvsz906.png","sizes":"180x180","type":"image/png"}],["$","$L1f","27",{}]]}]}],null]}],["$","meta",null,{"name":"next-size-adjust","content":""}]]}],"p":"$@20","v":null,"s":"$8"}},"u":"$@21","b":"upoWMmG-Z4YikkNjvXUfe"}
22:I[32959,["$e","$f"],"CopyButton"]
57:I[48291,["$3"],"OutletBoundary"]
:HL["/_next/static/chunks/21zegx2_b0hd1.css","style"]
12:["$","code","code-0",{"children":"console.log"}]
13:["$","section",null,{"aria-labelledby":"run","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"run","children":"Run it"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"The demos import the built package, so build once from a clone of the repository."}],["$","figure",null,{"aria-label":"How to run demos/mcp/01-server.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L22",null,{"label":"Copy the commands","text":"pnpm build\nnode demos/mcp/01-server.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"pnpm build"]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/mcp/01-server.js"]}]]}]]}],[["$","p",null,{"className":"mt-5 text-[15px] leading-[1.6] text-fg-body","children":"The header of the file lists these as well:"}],["$","figure",null,{"aria-label":"More ways to run demos/mcp/01-server.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L22",null,{"label":"Copy the commands","text":"node demos/mcp/01-server.js\nnode demos/mcp/01-server.js mcp\nnode demos/mcp/01-server.js sum 12 30 --json\nnode demos/mcp/01-server.js sum -- -5 12\nnode demos/mcp/01-server.js deploy\nnode demos/mcp/01-server.js deploy --region eu --json\nclaude mcp add sigil-ops -- node \"$PWD/demos/mcp/01-server.js\" mcp"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/mcp/01-server.js",["$","span","2",{"className":"text-dim","children":"                    # the tour: it starts itself as a server and calls it"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/mcp/01-server.js mcp",["$","span","2",{"className":"text-dim","children":"                # the server, on stdin and stdout, for a real client"}]]}],["$","div","2",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/mcp/01-server.js sum 12 30 --json",["$","span","2",{"className":"text-dim","children":"   # the same app, run as a CLI"}]]}],["$","div","3",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/mcp/01-server.js sum -- -5 12",["$","span","2",{"className":"text-dim","children":"       # which cannot pass -5 as a number"}]]}],["$","div","4",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/mcp/01-server.js deploy",["$","span","2",{"className":"text-dim","children":"             # asks for the region, on a terminal"}]]}],["$","div","5",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"node demos/mcp/01-server.js deploy --region eu --json"]}],["$","div","6",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],"claude mcp add sigil-ops -- node \"$PWD/demos/mcp/01-server.js\" mcp"]}]]}]]}]]]]}]
14:["$","section",null,{"aria-labelledby":"output","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"output","children":"What it prints"}],[["$","p",null,{"className":"mt-3 text-[15px] leading-[1.6] text-fg-body","children":"What the demo wrote when it was run with its output piped, which is how the demos are tested."}],["$","figure",null,{"aria-label":"What node demos/mcp/01-server.js printed","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"~/sigil"}],["$","span",null,{"className":"ml-auto shrink-0","children":"zsh · 80×24"}],["$","$L22",null,{"label":"Copy the commands","text":"node demos/mcp/01-server.js"}]]}],["$","div",null,{"className":"overflow-x-auto font-mono text-fg-term focus-visible:-outline-offset-2 px-5 pt-4 pb-5 text-term","data-copy-body":"","tabIndex":0,"children":[["$","div","0",{"className":"min-h-[1lh] whitespace-pre ","children":[["$","span","0",{"className":"text-dim","children":"$$ "}],["$","span","1",{"className":"text-dim","children":"node demos/mcp/01-server.js"}]]}],["$","div","1",{"className":"min-h-[1lh] whitespace-pre ","children":["→ initialize, as a client that can elicit"]}],["$","div","2",{"className":"min-h-[1lh] whitespace-pre ","children":["← ops 0.0.0, protocol 2025-11-25"]}],["$","div","3",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","4",{"className":"min-h-[1lh] whitespace-pre ","children":["→ tools/list"]}],["$","div","5",{"className":"min-h-[1lh] whitespace-pre ","children":["← cache_clear  Throw the cache away                       destructiveHint, idemp"]}],["$","div","6",{"className":"min-h-[1lh] whitespace-pre ","children":["otentHint"]}],["$","div","7",{"className":"min-h-[1lh] whitespace-pre ","children":["← deploy       Ship a release to a region                 no annotations"]}],["$","div","8",{"className":"min-h-[1lh] whitespace-pre ","children":["← greet        Say hello, on stdout                       no annotations"]}],["$","div","9",{"className":"min-h-[1lh] whitespace-pre ","children":["← status       Show the services and whether each is up   idempotentHint, readOn"]}],["$","div","10",{"className":"min-h-[1lh] whitespace-pre ","children":["lyHint"]}],["$","div","11",{"className":"min-h-[1lh] whitespace-pre ","children":["← sum          Add some numbers up                        readOnlyHint"]}],["$","div","12",{"className":"min-h-[1lh] whitespace-pre ","children":[]}],["$","div","13",{"className":"min-h-[1lh] whitespace-pre ","children":["sum's input schema, from its declared argument:"]}],["$","div","14",{"className":"min-h-[1lh] whitespace-pre ","children":["  {"]}],["$","div","15",{"className":"min-h-[1lh] whitespace-pre ","children":["    \"$schema\": \"https://json-schema.org/draft/2020-12/schema\","]}],["$","div","16",{"className":"min-h-[1lh] whitespace-pre ","children":["    \"additionalProperties\": false,"]}],["$","div","17",{"className":"min-h-[1lh] whitespace-pre ","children":["    \"properties\": {"]}],["$","div","18",{"className":"min-h-[1lh] whitespace-pre ","children":["      \"numbers\": {"]}],["$","div","19",{"className":"min-h-[1lh] whitespace-pre ","children":["        \"items\": {"]}],["$","div","20",{"className":"min-h-[1lh] whitespace-pre ","children":["          \"maximum\": 9007199254740991,"]}],["$","div","21",{"className":"min-h-[1lh] whitespace-pre ","children":["          \"minimum\": -9007199254740991,"]}],["$","div","22",{"className":"min-h-[1lh] whitespace-pre ","children":["          \"type\": \"integer\""]}],["$","div","23",{"className":"min-h-[1lh] whitespace-pre ","children":["        },"]}],["$","div","24",{"className":"min-h-[1lh] whitespace-pre ","children":["        \"type\": \"array\","]}],["$","div","25",{"className":"min-h-[1lh] whitespace-pre ","children":["        \"minItems\": 1,"]}],["$","div","26",{"className":"min-h-[1lh] whitespace-pre ","children":["        \"description\": \"What to add\""]}],"$L23","$L24","$L25","$L26","$L27","$L28","$L29","$L2a","$L2b","$L2c","$L2d","$L2e","$L2f","$L30","$L31","$L32","$L33","$L34","$L35","$L36","$L37","$L38","$L39","$L3a","$L3b","$L3c","$L3d","$L3e","$L3f","$L40","$L41","$L42","$L43","$L44","$L45","$L46","$L47","$L48","$L49","$L4a","$L4b","$L4c","$L4d","$L4e","$L4f","$L50","$L51","$L52","$L53","$L54"]}]]}]]]}]
55:T270c,/**
 * A sigil app served to an agent over MCP, by adding one command.
 *
 *   node demos/mcp/01-server.js                    # the tour: it starts itself as a server and calls it
 *   node demos/mcp/01-server.js mcp                # the server, on stdin and stdout, for a real client
 *   node demos/mcp/01-server.js sum 12 30 --json   # the same app, run as a CLI
 *   node demos/mcp/01-server.js sum -- -5 12       # which cannot pass -5 as a number
 *   node demos/mcp/01-server.js deploy             # asks for the region, on a terminal
 *   node demos/mcp/01-server.js deploy --region eu --json
 *
 *   claude mcp add sigil-ops -- node "$PWD/demos/mcp/01-server.js" mcp
 *
 * `mcpCommand()` from `@ttylabs/mcp` is the whole of the wiring: every command
 * the app can run becomes a tool, its options and arguments become the tool's
 * input schema, and what it declares about running it -- `readOnly`,
 * `destructive`, `idempotent` -- become the tool's annotations.
 *
 * With no arguments this file is the client as well. It starts itself with
 * `mcp`, speaks JSON-RPC to it over a pipe the way Claude Code or any other MCP
 * client would, and prints both halves of each exchange. Every call the server
 * answers runs in a child process of its own, which is what keeps a command
 * that prints from writing into the protocol stream.
 *
 * `deploy` is the command a terminal would draw: a prompt for the region and a
 * progress bar. Under MCP neither has a terminal, so the bar is reported as
 * progress notifications, and the prompt is asked of the client's user as an
 * elicitation -- unless the call's arguments already answered it, or the client
 * cannot elicit, in which case the call fails naming the argument to pass.
 *
 * Needs no terminal: every line is `console.log`, so this is the same output
 * piped as it is on a screen.
 */
import { mcpCommand } from '@ttylabs/mcp';
import { main } from '@ttylabs/sigil';
import { createProgress } from '@ttylabs/sigil/components/progress';
import { select } from '@ttylabs/sigil/components/prompt';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const schema = {
  name: 'ops',
  desc: 'Look after a handful of services',
  completion: false,
  schema: false,
  commands: {
    status: {
      desc: 'Show the services and whether each is up',
      readOnly: true,
      idempotent: true,
      format: true,
      run() {
        return {
          services: [
            { name: 'api', up: true },
            { name: 'worker', up: false },
          ],
        };
      },
    },
    sum: {
      desc: 'Add some numbers up',
      readOnly: true,
      format: true,
      args: [{ name: '<numbers...>', type: 'int', desc: 'What to add' }],
      run({ argv }) {
        return { total: argv.numbers.reduce((sum, n) => sum + n, 0) };
      },
    },
    greet: {
      desc: 'Say hello, on stdout',
      args: [{ name: '[who]', desc: 'Who to greet' }],
      options: { '--shout': { desc: 'Louder' } },
      run({ argv }) {
        // printed rather than returned, so the tool's answer is what it printed
        const line = `hello ${argv.who ?? 'world'}`;
        console.log(argv.shout ? line.toUpperCase() : line);
      },
    },
    cache: {
      desc: 'Manage the cache',
      commands: {
        clear: {
          desc: 'Throw the cache away',
          destructive: true,
          idempotent: true,
          format: true,
          run() {
            return { cleared: 42 };
          },
        },
      },
    },
    deploy: {
      desc: 'Ship a release to a region',
      format: true,
      options: { '--region [name]': { choices: ['us', 'eu'], desc: 'Where to ship it' } },
      async run(state) {
        // answered by --region where it was given; asked where it was not
        const region = await select({
          choices: ['us', 'eu'],
          message: 'Which region?',
          option: '--region',
          state,
        });
        const steps = ['build', 'upload', 'switch over'];
        const bar = createProgress({ text: steps[0], total: steps.length });
        for (const step of steps) {
          await sleep(100);
          bar.text = step;
          bar.tick();
        }
        bar.done('shipped');
        return { region, shipped: true };
      },
    },
    mcp: mcpCommand(),
  },
};

if (process.argv.length > 2) {
  // the app: run by a person, by a client as `mcp`, and by the server for each
  // call it answers, as `mcp --mcp-call`
  await main({ schema });
} else {
  await tour();
}

/**
 * Starts this file as a server and opens a session with it, as a client that can
 * do what `capabilities` says.
 */
async function connect(capabilities) {
  const server = spawn(process.execPath, [fileURLToPath(import.meta.url), 'mcp'], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const waiting = new Map();
  const session = { answer: undefined, request, server };
  let next = 1;

  /** Writes one JSON-RPC message. */
  function send(message) {
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  }

  /** Sends a request and waits for its response. */
  function request(method, params) {
    const id = next++;
    send({ id, method, params });
    return new Promise((resolve) => waiting.set(id, resolve));
  }

  createInterface({ input: server.stdout }).on('line', (line) => {
    // every line the server writes is JSON-RPC: this would throw on anything else
    const message = JSON.parse(line);
    if (message.method === 'notifications/progress') {
      const { message: said, progress, total } = message.params;
      console.log(`  ← progress ${progress}/${total} ${said}`);
    } else if (message.method === 'elicitation/create') {
      // the server asking the client's user something, which a real client
      // would show them; this one answers from the session's script
      const { message: asked, requestedSchema } = message.params;
      const offered = requestedSchema.properties.value.enum;
      console.log(`  ← elicitation/create "${asked}" of ${JSON.stringify(offered)}`);
      console.log(`  → ${JSON.stringify(session.answer)}`);
      send({ id: message.id, result: session.answer });
    } else {
      waiting.get(message.id)?.(message);
      waiting.delete(message.id);
    }
  });

  // the handshake: the client names the revision it speaks and what it can do
  const init = await request('initialize', {
    capabilities,
    clientInfo: { name: 'demo', version: '1.0.0' },
    protocolVersion: '2025-11-25',
  });
  send({ method: 'notifications/initialized' });
  session.init = init.result;
  return session;
}

/** Calls a tool and prints what came back, and what the server sent meanwhile. */
async function call(session, name, args, why, meta) {
  console.log(`→ tools/call ${name} ${JSON.stringify(args)}`);
  if (why) {
    console.log(`  ${why}`);
  }
  const { result } = await session.request('tools/call', {
    arguments: args,
    name,
    ...(meta ? { _meta: meta } : {}),
  });
  const answer = result.structuredContent ?? result.content.map((it) => it.text).join('\n');
  console.log(`← ${result.isError ? 'isError ' : ''}${JSON.stringify(answer)}`);
  console.log();
}

/** Ends a session: closing stdin is how a client says it is done. */
async function close(session) {
  session.server.stdin.end();
  await new Promise((resolve) => session.server.on('exit', resolve));
}

/** Starts this file as a server, and calls it the way an agent would. */
async function tour() {
  // a client that can put a question to its user, which is what elicitation is
  const session = await connect({ elicitation: {} });
  const { protocolVersion, serverInfo } = session.init;
  console.log('→ initialize, as a client that can elicit');
  console.log(`← ${serverInfo.name} ${serverInfo.version}, protocol ${protocolVersion}`);
  console.log();

  // the tools: one per command that runs, so not `cache` itself, which only
  // lists what is under it, and not `mcp`, which is the server
  const { tools } = (await session.request('tools/list', {})).result;
  console.log('→ tools/list');
  for (const tool of tools) {
    const said = Object.keys(tool.annotations ?? {}).join(', ') || 'no annotations';
    console.log(`← ${tool.name.padEnd(12)} ${tool.description.padEnd(42)} ${said}`);
  }
  console.log();
  const sum = tools.find((tool) => tool.name === 'sum');
  console.log("sum's input schema, from its declared argument:");
  console.log(JSON.stringify(sum.inputSchema, null, 2).replace(/^/gm, '  '));
  console.log();

  await call(session, 'status', {}, "what a command returns is the tool's structuredContent");
  await call(
    session,
    'sum',
    { numbers: [-5, 12, 30] },
    'the arguments travel as data, so -5 is a number and not an option'
  );
  await call(
    session,
    'greet',
    { shout: true, who: 'Ada' },
    'a command that prints answers with what it printed, and never into the protocol'
  );
  await call(
    session,
    'sum',
    { numbers: ['ten'] },
    'a usage error is isError, with the code an agent can act on'
  );
  await call(session, 'cache_clear', {}, 'a subcommand is a tool named after its path');

  session.answer = { action: 'accept', content: { value: 'eu' } };
  await call(
    session,
    'deploy',
    {},
    'no region was passed, so the prompt is asked of the user; the bar is progress',
    { progressToken: 'deploy-1' }
  );
  await call(session, 'deploy', { region: 'us' }, 'a region was passed, so nobody is asked');
  await close(session);

  // a client that cannot elicit is told which argument would have answered it
  const plain = await connect({});
  console.log('→ initialize, as a client that cannot elicit');
  console.log();
  await call(plain, 'deploy', {}, 'nobody to ask, so the call says what to pass');
  await close(plain);
}15:["$","section",null,{"aria-labelledby":"source","className":"mt-12","children":[["$","h2",null,{"className":"scroll-mt-24 text-docs-h2 text-fg-strong","id":"source","children":"Source"}],["$","figure",null,{"aria-label":"demos/mcp/01-server.js","className":"window mt-5","data-copy-block":"","children":[["$","div",null,{"className":"window-bar justify-between","children":[["$","span",null,{"className":"window-label min-w-0 truncate","children":"demos/mcp/01-server.js"}],["$","$L22",null,{"label":"Copy demos/mcp/01-server.js","text":"$55"}]]}],"$L56"]}]]}]
16:["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/21zegx2_b0hd1.css","precedence":"next"}]
17:["$","script","script-0",{"src":"/_next/static/chunks/166nq1_isl17h.js","async":true}]
18:["$","$L57",null,{"children":["$","$1e",null,{"name":"Next.MetadataOutlet","children":"$@58"}]}]
21:true
8:300
23:["$","div","27",{"className":"min-h-[1lh] whitespace-pre ","children":["      }"]}]
24:["$","div","28",{"className":"min-h-[1lh] whitespace-pre ","children":["    },"]}]
25:["$","div","29",{"className":"min-h-[1lh] whitespace-pre ","children":["    \"required\": ["]}]
26:["$","div","30",{"className":"min-h-[1lh] whitespace-pre ","children":["      \"numbers\""]}]
27:["$","div","31",{"className":"min-h-[1lh] whitespace-pre ","children":["    ],"]}]
28:["$","div","32",{"className":"min-h-[1lh] whitespace-pre ","children":["    \"type\": \"object\""]}]
29:["$","div","33",{"className":"min-h-[1lh] whitespace-pre ","children":["  }"]}]
2a:["$","div","34",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
2b:["$","div","35",{"className":"min-h-[1lh] whitespace-pre ","children":["→ tools/call status {}"]}]
2c:["$","div","36",{"className":"min-h-[1lh] whitespace-pre ","children":["  what a command returns is the tool's structuredContent"]}]
2d:["$","div","37",{"className":"min-h-[1lh] whitespace-pre ","children":["← {\"services\":[{\"name\":\"api\",\"up\":true},{\"name\":\"worker\",\"up\":false}]}"]}]
2e:["$","div","38",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
2f:["$","div","39",{"className":"min-h-[1lh] whitespace-pre ","children":["→ tools/call sum {\"numbers\":[-5,12,30]}"]}]
30:["$","div","40",{"className":"min-h-[1lh] whitespace-pre ","children":["  the arguments travel as data, so -5 is a number and not an option"]}]
31:["$","div","41",{"className":"min-h-[1lh] whitespace-pre ","children":["← {\"total\":37}"]}]
32:["$","div","42",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
33:["$","div","43",{"className":"min-h-[1lh] whitespace-pre ","children":["→ tools/call greet {\"shout\":true,\"who\":\"Ada\"}"]}]
34:["$","div","44",{"className":"min-h-[1lh] whitespace-pre ","children":["  a command that prints answers with what it printed, and never into the protoco"]}]
35:["$","div","45",{"className":"min-h-[1lh] whitespace-pre ","children":["l"]}]
36:["$","div","46",{"className":"min-h-[1lh] whitespace-pre ","children":["← \"HELLO ADA\""]}]
37:["$","div","47",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
38:["$","div","48",{"className":"min-h-[1lh] whitespace-pre ","children":["→ tools/call sum {\"numbers\":[\"ten\"]}"]}]
39:["$","div","49",{"className":"min-h-[1lh] whitespace-pre ","children":["  a usage error is isError, with the code an agent can act on"]}]
3a:["$","div","50",{"className":"min-h-[1lh] whitespace-pre ","children":["← isError {\"error\":{\"code\":\"invalid-value\",\"message\":\"Invalid integer: ten\",\"nam"]}]
3b:["$","div","51",{"className":"min-h-[1lh] whitespace-pre ","children":["e\":\"UsageError\"}}"]}]
3c:["$","div","52",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
3d:["$","div","53",{"className":"min-h-[1lh] whitespace-pre ","children":["→ tools/call cache_clear {}"]}]
3e:["$","div","54",{"className":"min-h-[1lh] whitespace-pre ","children":["  a subcommand is a tool named after its path"]}]
3f:["$","div","55",{"className":"min-h-[1lh] whitespace-pre ","children":["← {\"cleared\":42}"]}]
40:["$","div","56",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
41:["$","div","57",{"className":"min-h-[1lh] whitespace-pre ","children":["→ tools/call deploy {}"]}]
42:["$","div","58",{"className":"min-h-[1lh] whitespace-pre ","children":["  no region was passed, so the prompt is asked of the user; the bar is progress"]}]
43:["$","div","59",{"className":"min-h-[1lh] whitespace-pre ","children":["  ← elicitation/create \"Which region?\" of [\"us\",\"eu\"]"]}]
44:["$","div","60",{"className":"min-h-[1lh] whitespace-pre ","children":["  → {\"action\":\"accept\",\"content\":{\"value\":\"eu\"}}"]}]
45:["$","div","61",{"className":"min-h-[1lh] whitespace-pre ","children":["  ← progress 0/3 build"]}]
46:["$","div","62",{"className":"min-h-[1lh] whitespace-pre ","children":["  ← progress 1/3 build"]}]
47:["$","div","63",{"className":"min-h-[1lh] whitespace-pre ","children":["  ← progress 2/3 upload"]}]
48:["$","div","64",{"className":"min-h-[1lh] whitespace-pre ","children":["  ← progress 3/3 switch over"]}]
49:["$","div","65",{"className":"min-h-[1lh] whitespace-pre ","children":["← {\"region\":\"eu\",\"shipped\":true}"]}]
4a:["$","div","66",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
4b:["$","div","67",{"className":"min-h-[1lh] whitespace-pre ","children":["→ tools/call deploy {\"region\":\"us\"}"]}]
4c:["$","div","68",{"className":"min-h-[1lh] whitespace-pre ","children":["  a region was passed, so nobody is asked"]}]
4d:["$","div","69",{"className":"min-h-[1lh] whitespace-pre ","children":["← {\"region\":\"us\",\"shipped\":true}"]}]
4e:["$","div","70",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
4f:["$","div","71",{"className":"min-h-[1lh] whitespace-pre ","children":["→ initialize, as a client that cannot elicit"]}]
50:["$","div","72",{"className":"min-h-[1lh] whitespace-pre ","children":[]}]
51:["$","div","73",{"className":"min-h-[1lh] whitespace-pre ","children":["→ tools/call deploy {}"]}]
52:["$","div","74",{"className":"min-h-[1lh] whitespace-pre ","children":["  nobody to ask, so the call says what to pass"]}]
53:["$","div","75",{"className":"min-h-[1lh] whitespace-pre ","children":["← isError {\"error\":{\"code\":\"missing-option\",\"message\":\"Cannot ask \\\"Which region"]}]
54:["$","div","76",{"className":"min-h-[1lh] whitespace-pre ","children":["?\\\" without a terminal; pass --region <us|eu>\",\"name\":\"UsageError\"}}"]}]
56:["$","pre",null,{"className":"overflow-x-auto px-5 pt-[18px] pb-[22px] font-mono text-code text-fg-code focus-visible:-outline-offset-2","data-copy-body":"","tabIndex":0,"children":["$","code",null,{"children":[["$","span","0",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}],["$","span","1",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * A sigil app served to an agent over MCP, by adding one command."}]],"\n"]}],["$","span","2",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","3",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/mcp/01-server.js                    # the tour: it starts itself as a server and calls it"}]],"\n"]}],["$","span","4",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/mcp/01-server.js mcp                # the server, on stdin and stdout, for a real client"}]],"\n"]}],["$","span","5",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/mcp/01-server.js sum 12 30 --json   # the same app, run as a CLI"}]],"\n"]}],["$","span","6",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/mcp/01-server.js sum -- -5 12       # which cannot pass -5 as a number"}]],"\n"]}],["$","span","7",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/mcp/01-server.js deploy             # asks for the region, on a terminal"}]],"\n"]}],["$","span","8",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   node demos/mcp/01-server.js deploy --region eu --json"}]],"\n"]}],["$","span","9",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","10",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *   claude mcp add sigil-ops -- node \"$PWD/demos/mcp/01-server.js\" mcp"}]],"\n"]}],["$","span","11",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","12",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `mcpCommand()` from `@ttylabs/mcp` is the whole of the wiring: every command"}]],"\n"]}],["$","span","13",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * the app can run becomes a tool, its options and arguments become the tool's"}]],"\n"]}],["$","span","14",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * input schema, and what it declares about running it -- `readOnly`,"}]],"\n"]}],["$","span","15",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `destructive`, `idempotent` -- become the tool's annotations."}]],"\n"]}],["$","span","16",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}],["$","span","17",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * With no arguments this file is the client as well. It starts itself with"}]],"\n"]}],["$","span","18",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `mcp`, speaks JSON-RPC to it over a pipe the way Claude Code or any other MCP"}]],"\n"]}],["$","span","19",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * client would, and prints both halves of each exchange. Every call the server"}]],"\n"]}],["$","span","20",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * answers runs in a child process of its own, which is what keeps a command"}]],"\n"]}],"$L59","$L5a","$L5b","$L5c","$L5d","$L5e","$L5f","$L60","$L61","$L62","$L63","$L64","$L65","$L66","$L67","$L68","$L69","$L6a","$L6b","$L6c","$L6d","$L6e","$L6f","$L70","$L71","$L72","$L73","$L74","$L75","$L76","$L77","$L78","$L79","$L7a","$L7b","$L7c","$L7d","$L7e","$L7f","$L80","$L81","$L82","$L83","$L84","$L85","$L86","$L87","$L88","$L89","$L8a","$L8b","$L8c","$L8d","$L8e","$L8f","$L90","$L91","$L92","$L93","$L94","$L95","$L96","$L97","$L98","$L99","$L9a","$L9b","$L9c","$L9d","$L9e","$L9f","$La0","$La1","$La2","$La3","$La4","$La5","$La6","$La7","$La8","$La9","$Laa","$Lab","$Lac","$Lad","$Lae","$Laf","$Lb0","$Lb1","$Lb2","$Lb3","$Lb4","$Lb5","$Lb6","$Lb7","$Lb8","$Lb9","$Lba","$Lbb","$Lbc","$Lbd","$Lbe","$Lbf","$Lc0","$Lc1","$Lc2","$Lc3","$Lc4","$Lc5","$Lc6","$Lc7","$Lc8","$Lc9","$Lca","$Lcb","$Lcc","$Lcd","$Lce","$Lcf","$Ld0","$Ld1","$Ld2","$Ld3","$Ld4","$Ld5","$Ld6","$Ld7","$Ld8","$Ld9","$Lda","$Ldb","$Ldc","$Ldd","$Lde","$Ldf","$Le0","$Le1","$Le2","$Le3","$Le4","$Le5","$Le6","$Le7","$Le8","$Le9","$Lea","$Leb","$Lec","$Led","$Lee","$Lef","$Lf0","$Lf1","$Lf2","$Lf3","$Lf4","$Lf5","$Lf6","$Lf7","$Lf8","$Lf9","$Lfa","$Lfb","$Lfc","$Lfd","$Lfe","$Lff","$L100","$L101","$L102","$L103","$L104","$L105","$L106","$L107","$L108","$L109","$L10a","$L10b","$L10c","$L10d","$L10e","$L10f","$L110","$L111","$L112","$L113","$L114","$L115","$L116","$L117","$L118","$L119","$L11a","$L11b","$L11c","$L11d","$L11e","$L11f","$L120","$L121","$L122","$L123","$L124","$L125","$L126","$L127","$L128","$L129","$L12a","$L12b","$L12c","$L12d","$L12e","$L12f","$L130","$L131","$L132","$L133","$L134","$L135","$L136","$L137","$L138","$L139","$L13a","$L13b","$L13c","$L13d","$L13e","$L13f","$L140","$L141","$L142","$L143","$L144","$L145","$L146","$L147","$L148","$L149","$L14a","$L14b","$L14c","$L14d","$L14e","$L14f"]}]}]
58:null
8:C
59:["$","span","21",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * that prints from writing into the protocol stream."}]],"\n"]}]
5a:["$","span","22",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
5b:["$","span","23",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * `deploy` is the command a terminal would draw: a prompt for the region and a"}]],"\n"]}]
5c:["$","span","24",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * progress bar. Under MCP neither has a terminal, so the bar is reported as"}]],"\n"]}]
5d:["$","span","25",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * progress notifications, and the prompt is asked of the client's user as an"}]],"\n"]}]
5e:["$","span","26",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * elicitation -- unless the call's arguments already answered it, or the client"}]],"\n"]}]
5f:["$","span","27",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * cannot elicit, in which case the call fails naming the argument to pass."}]],"\n"]}]
60:["$","span","28",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" *"}]],"\n"]}]
61:["$","span","29",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Needs no terminal: every line is `console.log`, so this is the same output"}]],"\n"]}]
62:["$","span","30",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * piped as it is on a screen."}]],"\n"]}]
63:["$","span","31",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
64:["$","span","32",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { mcpCommand } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/mcp'"}],";"],"\n"]}]
65:["$","span","33",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { main } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil'"}],";"],"\n"]}]
66:["$","span","34",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createProgress } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/components/progress'"}],";"],"\n"]}]
67:["$","span","35",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { select } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'@ttylabs/sigil/components/prompt'"}],";"],"\n"]}]
68:["$","span","36",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { spawn } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'node:child_process'"}],";"],"\n"]}]
69:["$","span","37",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { createInterface } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'node:readline'"}],";"],"\n"]}]
6a:["$","span","38",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { setTimeout ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"as"}]," sleep } ",["$","span","4",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","6",{"style":{"color":"var(--color-syn-string)"},"children":"'node:timers/promises'"}],";"],"\n"]}]
6b:["$","span","39",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}]," { fileURLToPath } ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"from"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-string)"},"children":"'node:url'"}],";"],"\n"]}]
6c:["$","span","40",{"children":[[],"\n"]}]
6d:["$","span","41",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," schema = {"],"\n"]}]
6e:["$","span","42",{"children":[["  name: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'ops'"}],","],"\n"]}]
6f:["$","span","43",{"children":[["  desc: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'Look after a handful of services'"}],","],"\n"]}]
70:["$","span","44",{"children":[["  completion: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],","],"\n"]}]
71:["$","span","45",{"children":[["  schema: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}],","],"\n"]}]
72:["$","span","46",{"children":[["  commands: {"],"\n"]}]
73:["$","span","47",{"children":[["    status: {"],"\n"]}]
74:["$","span","48",{"children":[["      desc: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'Show the services and whether each is up'"}],","],"\n"]}]
75:["$","span","49",{"children":[["      readOnly: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],","],"\n"]}]
76:["$","span","50",{"children":[["      idempotent: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],","],"\n"]}]
77:["$","span","51",{"children":[["      format: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],","],"\n"]}]
78:["$","span","52",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"run"}],"() {"],"\n"]}]
79:["$","span","53",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," {"],"\n"]}]
7a:["$","span","54",{"children":[["          services: ["],"\n"]}]
7b:["$","span","55",{"children":[["            { name: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'api'"}],", up: ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}]," },"],"\n"]}]
7c:["$","span","56",{"children":[["            { name: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'worker'"}],", up: ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"false"}]," },"],"\n"]}]
7d:["$","span","57",{"children":[["          ],"],"\n"]}]
7e:["$","span","58",{"children":[["        };"],"\n"]}]
7f:["$","span","59",{"children":[["      },"],"\n"]}]
80:["$","span","60",{"children":[["    },"],"\n"]}]
81:["$","span","61",{"children":[["    sum: {"],"\n"]}]
82:["$","span","62",{"children":[["      desc: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'Add some numbers up'"}],","],"\n"]}]
83:["$","span","63",{"children":[["      readOnly: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],","],"\n"]}]
84:["$","span","64",{"children":[["      format: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],","],"\n"]}]
85:["$","span","65",{"children":[["      args: [{ name: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'<numbers...>'"}],", type: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'int'"}],", desc: ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'What to add'"}]," }],"],"\n"]}]
86:["$","span","66",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"run"}],"({ argv }) {"],"\n"]}]
87:["$","span","67",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," { total: argv.numbers.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"reduce"}],"((sum, n) => sum + n, ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],") };"],"\n"]}]
88:["$","span","68",{"children":[["      },"],"\n"]}]
89:["$","span","69",{"children":[["    },"],"\n"]}]
8a:["$","span","70",{"children":[["    greet: {"],"\n"]}]
8b:["$","span","71",{"children":[["      desc: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'Say hello, on stdout'"}],","],"\n"]}]
8c:["$","span","72",{"children":[["      args: [{ name: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'[who]'"}],", desc: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Who to greet'"}]," }],"],"\n"]}]
8d:["$","span","73",{"children":[["      options: { ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'--shout'"}],": { desc: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Louder'"}]," } },"],"\n"]}]
8e:["$","span","74",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"run"}],"({ argv }) {"],"\n"]}]
8f:["$","span","75",{"children":[["        ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// printed rather than returned, so the tool's answer is what it printed"}]],"\n"]}]
90:["$","span","76",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," line = ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`hello "}],"$${","argv.who ?? ",["$","span","6",{"style":{"color":"var(--color-syn-string)"},"children":"'world'"}],"}",["$","span","8",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],";"],"\n"]}]
91:["$","span","77",{"children":[["        console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(argv.shout ? line.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"toUpperCase"}],"() : line);"],"\n"]}]
92:["$","span","78",{"children":[["      },"],"\n"]}]
93:["$","span","79",{"children":[["    },"],"\n"]}]
94:["$","span","80",{"children":[["    cache: {"],"\n"]}]
95:["$","span","81",{"children":[["      desc: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'Manage the cache'"}],","],"\n"]}]
96:["$","span","82",{"children":[["      commands: {"],"\n"]}]
97:["$","span","83",{"children":[["        clear: {"],"\n"]}]
98:["$","span","84",{"children":[["          desc: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'Throw the cache away'"}],","],"\n"]}]
99:["$","span","85",{"children":[["          destructive: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],","],"\n"]}]
9a:["$","span","86",{"children":[["          idempotent: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],","],"\n"]}]
9b:["$","span","87",{"children":[["          format: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],","],"\n"]}]
9c:["$","span","88",{"children":[["          ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"run"}],"() {"],"\n"]}]
9d:["$","span","89",{"children":[["            ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," { cleared: ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"42"}]," };"],"\n"]}]
9e:["$","span","90",{"children":[["          },"],"\n"]}]
9f:["$","span","91",{"children":[["        },"],"\n"]}]
a0:["$","span","92",{"children":[["      },"],"\n"]}]
a1:["$","span","93",{"children":[["    },"],"\n"]}]
a2:["$","span","94",{"children":[["    deploy: {"],"\n"]}]
a3:["$","span","95",{"children":[["      desc: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'Ship a release to a region'"}],","],"\n"]}]
a4:["$","span","96",{"children":[["      format: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],","],"\n"]}]
a5:["$","span","97",{"children":[["      options: { ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'--region [name]'"}],": { choices: [",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'us'"}],", ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'eu'"}],"], desc: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'Where to ship it'"}]," } },"],"\n"]}]
a6:["$","span","98",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"async"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"run"}],"(state) {"],"\n"]}]
a7:["$","span","99",{"children":[["        ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// answered by --region where it was given; asked where it was not"}]],"\n"]}]
a8:["$","span","100",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," region = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"select"}],"({"],"\n"]}]
a9:["$","span","101",{"children":[["          choices: [",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'us'"}],", ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'eu'"}],"],"],"\n"]}]
aa:["$","span","102",{"children":[["          message: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'Which region?'"}],","],"\n"]}]
ab:["$","span","103",{"children":[["          option: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'--region'"}],","],"\n"]}]
ac:["$","span","104",{"children":[["          state,"],"\n"]}]
ad:["$","span","105",{"children":[["        });"],"\n"]}]
ae:["$","span","106",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," steps = [",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'build'"}],", ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'upload'"}],", ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'switch over'"}],"];"],"\n"]}]
af:["$","span","107",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," bar = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"createProgress"}],"({ text: steps[",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"0"}],"], total: steps.length });"],"\n"]}]
b0:["$","span","108",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," step ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"of"}]," steps) {"],"\n"]}]
b1:["$","span","109",{"children":[["          ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"sleep"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"100"}],");"],"\n"]}]
b2:["$","span","110",{"children":[["          bar.text = step;"],"\n"]}]
b3:["$","span","111",{"children":[["          bar.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"tick"}],"();"],"\n"]}]
b4:["$","span","112",{"children":[["        }"],"\n"]}]
b5:["$","span","113",{"children":[["        bar.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"done"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'shipped'"}],");"],"\n"]}]
b6:["$","span","114",{"children":[["        ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," { region, shipped: ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}]," };"],"\n"]}]
b7:["$","span","115",{"children":[["      },"],"\n"]}]
b8:["$","span","116",{"children":[["    },"],"\n"]}]
b9:["$","span","117",{"children":[["    mcp: ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"mcpCommand"}],"(),"],"\n"]}]
ba:["$","span","118",{"children":[["  },"],"\n"]}]
bb:["$","span","119",{"children":[["};"],"\n"]}]
bc:["$","span","120",{"children":[[],"\n"]}]
bd:["$","span","121",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (process.argv.length > ",["$","span","2",{"style":{"color":"var(--color-syn-number)"},"children":"2"}],") {"],"\n"]}]
be:["$","span","122",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the app: run by a person, by a client as `mcp`, and by the server for each"}]],"\n"]}]
bf:["$","span","123",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// call it answers, as `mcp --mcp-call`"}]],"\n"]}]
c0:["$","span","124",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"main"}],"({ schema });"],"\n"]}]
c1:["$","span","125",{"children":[["} ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," {"],"\n"]}]
c2:["$","span","126",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"tour"}],"();"],"\n"]}]
c3:["$","span","127",{"children":[["}"],"\n"]}]
c4:["$","span","128",{"children":[[],"\n"]}]
c5:["$","span","129",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/**"}]],"\n"]}]
c6:["$","span","130",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * Starts this file as a server and opens a session with it, as a client that can"}]],"\n"]}]
c7:["$","span","131",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" * do what `capabilities` says."}]],"\n"]}]
c8:["$","span","132",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":" */"}]],"\n"]}]
c9:["$","span","133",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"async"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"connect"}],"(capabilities) {"],"\n"]}]
ca:["$","span","134",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," server = ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"spawn"}],"(process.execPath, [",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"fileURLToPath"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-keyword)"},"children":"import"}],".meta.url), ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'mcp'"}],"], {"],"\n"]}]
cb:["$","span","135",{"children":[["    stdio: [",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'pipe'"}],", ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'pipe'"}],", ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'inherit'"}],"],"],"\n"]}]
cc:["$","span","136",{"children":[["  });"],"\n"]}]
cd:["$","span","137",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," waiting = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"Map"}],"();"],"\n"]}]
ce:["$","span","138",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," session = { answer: ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"undefined"}],", request, server };"],"\n"]}]
cf:["$","span","139",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"let"}]," next = ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"1"}],";"],"\n"]}]
d0:["$","span","140",{"children":[[],"\n"]}]
d1:["$","span","141",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Writes one JSON-RPC message. */"}]],"\n"]}]
d2:["$","span","142",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"send"}],"(message) {"],"\n"]}]
d3:["$","span","143",{"children":[["    server.stdin.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"write"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],"$${","JSON.",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"stringify"}],"({ jsonrpc: ",["$","span","8",{"style":{"color":"var(--color-syn-string)"},"children":"'2.0'"}],", ...message })","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"\\n`"}],");"],"\n"]}]
d4:["$","span","144",{"children":[["  }"],"\n"]}]
d5:["$","span","145",{"children":[[],"\n"]}]
d6:["$","span","146",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Sends a request and waits for its response. */"}]],"\n"]}]
d7:["$","span","147",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"request"}],"(method, params) {"],"\n"]}]
d8:["$","span","148",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," id = next++;"],"\n"]}]
d9:["$","span","149",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"send"}],"({ id, method, params });"],"\n"]}]
da:["$","span","150",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," Promise((resolve) => waiting.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"set"}],"(id, resolve));"],"\n"]}]
db:["$","span","151",{"children":[["  }"],"\n"]}]
dc:["$","span","152",{"children":[[],"\n"]}]
dd:["$","span","153",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"createInterface"}],"({ input: server.stdout }).",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"on"}],"(",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'line'"}],", (line) => {"],"\n"]}]
de:["$","span","154",{"children":[["    ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// every line the server writes is JSON-RPC: this would throw on anything else"}]],"\n"]}]
df:["$","span","155",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," message = JSON.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"parse"}],"(line);"],"\n"]}]
e0:["$","span","156",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (message.method === ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'notifications/progress'"}],") {"],"\n"]}]
e1:["$","span","157",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," { message: said, progress, total } = message.params;"],"\n"]}]
e2:["$","span","158",{"children":[["      console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  ← progress "}],"$${","progress","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"/"}],"$${","total","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":" "}],"$${","said","}",["$","span","15",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
e3:["$","span","159",{"children":[["    } ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (message.method === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'elicitation/create'"}],") {"],"\n"]}]
e4:["$","span","160",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the server asking the client's user something, which a real client"}]],"\n"]}]
e5:["$","span","161",{"children":[["      ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// would show them; this one answers from the session's script"}]],"\n"]}]
e6:["$","span","162",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," { message: asked, requestedSchema } = message.params;"],"\n"]}]
e7:["$","span","163",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," offered = requestedSchema.properties.value.enum;"],"\n"]}]
e8:["$","span","164",{"children":[["      console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  ← elicitation/create \""}],"$${","asked","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"\" of "}],"$${","JSON.",["$","span","10",{"style":{"color":"var(--color-syn-function)"},"children":"stringify"}],"(offered)","}",["$","span","13",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
e9:["$","span","165",{"children":[["      console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  → "}],"$${","JSON.",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"stringify"}],"(session.answer)","}",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
ea:["$","span","166",{"children":[["      ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"send"}],"({ id: message.id, result: session.answer });"],"\n"]}]
eb:["$","span","167",{"children":[["    } ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"else"}]," {"],"\n"]}]
ec:["$","span","168",{"children":[["      waiting.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"get"}],"(message.id)?.(message);"],"\n"]}]
ed:["$","span","169",{"children":[["      waiting.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"delete"}],"(message.id);"],"\n"]}]
ee:["$","span","170",{"children":[["    }"],"\n"]}]
ef:["$","span","171",{"children":[["  });"],"\n"]}]
f0:["$","span","172",{"children":[[],"\n"]}]
f1:["$","span","173",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the handshake: the client names the revision it speaks and what it can do"}]],"\n"]}]
f2:["$","span","174",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," init = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"request"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'initialize'"}],", {"],"\n"]}]
f3:["$","span","175",{"children":[["    capabilities,"],"\n"]}]
f4:["$","span","176",{"children":[["    clientInfo: { name: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'demo'"}],", version: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'1.0.0'"}]," },"],"\n"]}]
f5:["$","span","177",{"children":[["    protocolVersion: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'2025-11-25'"}],","],"\n"]}]
f6:["$","span","178",{"children":[["  });"],"\n"]}]
f7:["$","span","179",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"send"}],"({ method: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'notifications/initialized'"}]," });"],"\n"]}]
f8:["$","span","180",{"children":[["  session.init = init.result;"],"\n"]}]
f9:["$","span","181",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"return"}]," session;"],"\n"]}]
fa:["$","span","182",{"children":[["}"],"\n"]}]
fb:["$","span","183",{"children":[[],"\n"]}]
fc:["$","span","184",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Calls a tool and prints what came back, and what the server sent meanwhile. */"}]],"\n"]}]
fd:["$","span","185",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"async"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"call"}],"(session, name, args, why, meta) {"],"\n"]}]
fe:["$","span","186",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`→ tools/call "}],"$${","name","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":" "}],"$${","JSON.",["$","span","10",{"style":{"color":"var(--color-syn-function)"},"children":"stringify"}],"(args)","}",["$","span","13",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
ff:["$","span","187",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"if"}]," (why) {"],"\n"]}]
100:["$","span","188",{"children":[["    console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`  "}],"$${","why","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
101:["$","span","189",{"children":[["  }"],"\n"]}]
102:["$","span","190",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," { result } = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," session.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"request"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'tools/call'"}],", {"],"\n"]}]
103:["$","span","191",{"children":[["    arguments: args,"],"\n"]}]
104:["$","span","192",{"children":[["    name,"],"\n"]}]
105:["$","span","193",{"children":[["    ...(meta ? { _meta: meta } : {}),"],"\n"]}]
106:["$","span","194",{"children":[["  });"],"\n"]}]
107:["$","span","195",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," answer = result.structuredContent ?? result.content.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"map"}],"((it) => it.text).",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"join"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'\\n'"}],");"],"\n"]}]
108:["$","span","196",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`← "}],"$${","result.isError ? ",["$","span","6",{"style":{"color":"var(--color-syn-string)"},"children":"'isError '"}]," : ",["$","span","8",{"style":{"color":"var(--color-syn-string)"},"children":"''"}],"}${","JSON.",["$","span","11",{"style":{"color":"var(--color-syn-function)"},"children":"stringify"}],"(answer)","}",["$","span","14",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
109:["$","span","197",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"();"],"\n"]}]
10a:["$","span","198",{"children":[["}"],"\n"]}]
10b:["$","span","199",{"children":[[],"\n"]}]
10c:["$","span","200",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Ends a session: closing stdin is how a client says it is done. */"}]],"\n"]}]
10d:["$","span","201",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"async"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"close"}],"(session) {"],"\n"]}]
10e:["$","span","202",{"children":[["  session.server.stdin.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"end"}],"();"],"\n"]}]
10f:["$","span","203",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"new"}]," Promise((resolve) => session.server.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"on"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'exit'"}],", resolve));"],"\n"]}]
110:["$","span","204",{"children":[["}"],"\n"]}]
111:["$","span","205",{"children":[[],"\n"]}]
112:["$","span","206",{"children":[[["$","span","0",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"/** Starts this file as a server, and calls it the way an agent would. */"}]],"\n"]}]
113:["$","span","207",{"children":[[["$","span","0",{"style":{"color":"var(--color-syn-keyword)"},"children":"async"}]," ",["$","span","2",{"style":{"color":"var(--color-syn-keyword)"},"children":"function"}]," ",["$","span","4",{"style":{"color":"var(--color-syn-function)"},"children":"tour"}],"() {"],"\n"]}]
114:["$","span","208",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// a client that can put a question to its user, which is what elicitation is"}]],"\n"]}]
115:["$","span","209",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," session = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"connect"}],"({ elicitation: {} });"],"\n"]}]
116:["$","span","210",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," { protocolVersion, serverInfo } = session.init;"],"\n"]}]
117:["$","span","211",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'→ initialize, as a client that can elicit'"}],");"],"\n"]}]
118:["$","span","212",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`← "}],"$${","serverInfo.name","}",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":" "}],"$${","serverInfo.version","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":", protocol "}],"$${","protocolVersion","}",["$","span","15",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
119:["$","span","213",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"();"],"\n"]}]
11a:["$","span","214",{"children":[[],"\n"]}]
11b:["$","span","215",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// the tools: one per command that runs, so not `cache` itself, which only"}]],"\n"]}]
11c:["$","span","216",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// lists what is under it, and not `mcp`, which is the server"}]],"\n"]}]
11d:["$","span","217",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," { tools } = (",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," session.",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"request"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'tools/list'"}],", {})).result;"],"\n"]}]
11e:["$","span","218",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'→ tools/list'"}],");"],"\n"]}]
11f:["$","span","219",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"for"}]," (",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," tool ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"of"}]," tools) {"],"\n"]}]
120:["$","span","220",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," said = Object.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"keys"}],"(tool.annotations ?? {}).",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"join"}],"(",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"', '"}],") || ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'no annotations'"}],";"],"\n"]}]
121:["$","span","221",{"children":[["    console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"`← "}],"$${","tool.name.",["$","span","6",{"style":{"color":"var(--color-syn-function)"},"children":"padEnd"}],"(",["$","span","8",{"style":{"color":"var(--color-syn-number)"},"children":"12"}],")","}",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":" "}],"$${","tool.description.",["$","span","14",{"style":{"color":"var(--color-syn-function)"},"children":"padEnd"}],"(",["$","span","16",{"style":{"color":"var(--color-syn-number)"},"children":"42"}],")","}",["$","span","19",{"style":{"color":"var(--color-syn-string)"},"children":" "}],"$${","said","}",["$","span","23",{"style":{"color":"var(--color-syn-string)"},"children":"`"}],");"],"\n"]}]
122:["$","span","222",{"children":[["  }"],"\n"]}]
123:["$","span","223",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"();"],"\n"]}]
124:["$","span","224",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," sum = tools.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"find"}],"((tool) => tool.name === ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'sum'"}],");"],"\n"]}]
125:["$","span","225",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"\"sum's input schema, from its declared argument:\""}],");"],"\n"]}]
126:["$","span","226",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(JSON.",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"stringify"}],"(sum.inputSchema, ",["$","span","5",{"style":{"color":"var(--color-syn-keyword)"},"children":"null"}],", ",["$","span","7",{"style":{"color":"var(--color-syn-number)"},"children":"2"}],").",["$","span","9",{"style":{"color":"var(--color-syn-function)"},"children":"replace"}],"(",["$","span","11",{"style":{"color":"var(--color-syn-string)"},"children":"/"}],["$","span","12",{"style":{"color":"var(--color-syn-keyword)"},"children":"^"}],["$","span","13",{"style":{"color":"var(--color-syn-string)"},"children":"/"}],["$","span","14",{"style":{"color":"var(--color-syn-keyword)"},"children":"gm"}],", ",["$","span","16",{"style":{"color":"var(--color-syn-string)"},"children":"'  '"}],"));"],"\n"]}]
127:["$","span","227",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"();"],"\n"]}]
128:["$","span","228",{"children":[[],"\n"]}]
129:["$","span","229",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"call"}],"(session, ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'status'"}],", {}, ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"\"what a command returns is the tool's structuredContent\""}],");"],"\n"]}]
12a:["$","span","230",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"call"}],"("],"\n"]}]
12b:["$","span","231",{"children":[["    session,"],"\n"]}]
12c:["$","span","232",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'sum'"}],","],"\n"]}]
12d:["$","span","233",{"children":[["    { numbers: [-",["$","span","1",{"style":{"color":"var(--color-syn-number)"},"children":"5"}],", ",["$","span","3",{"style":{"color":"var(--color-syn-number)"},"children":"12"}],", ",["$","span","5",{"style":{"color":"var(--color-syn-number)"},"children":"30"}],"] },"],"\n"]}]
12e:["$","span","234",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'the arguments travel as data, so -5 is a number and not an option'"}]],"\n"]}]
12f:["$","span","235",{"children":[["  );"],"\n"]}]
130:["$","span","236",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"call"}],"("],"\n"]}]
131:["$","span","237",{"children":[["    session,"],"\n"]}]
132:["$","span","238",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'greet'"}],","],"\n"]}]
133:["$","span","239",{"children":[["    { shout: ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"true"}],", who: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'Ada'"}]," },"],"\n"]}]
134:["$","span","240",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'a command that prints answers with what it printed, and never into the protocol'"}]],"\n"]}]
135:["$","span","241",{"children":[["  );"],"\n"]}]
136:["$","span","242",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"call"}],"("],"\n"]}]
137:["$","span","243",{"children":[["    session,"],"\n"]}]
138:["$","span","244",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'sum'"}],","],"\n"]}]
139:["$","span","245",{"children":[["    { numbers: [",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'ten'"}],"] },"],"\n"]}]
13a:["$","span","246",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'a usage error is isError, with the code an agent can act on'"}]],"\n"]}]
13b:["$","span","247",{"children":[["  );"],"\n"]}]
13c:["$","span","248",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"call"}],"(session, ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'cache_clear'"}],", {}, ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'a subcommand is a tool named after its path'"}],");"],"\n"]}]
13d:["$","span","249",{"children":[[],"\n"]}]
13e:["$","span","250",{"children":[["  session.answer = { action: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'accept'"}],", content: { value: ",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'eu'"}]," } };"],"\n"]}]
13f:["$","span","251",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"call"}],"("],"\n"]}]
140:["$","span","252",{"children":[["    session,"],"\n"]}]
141:["$","span","253",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'deploy'"}],","],"\n"]}]
142:["$","span","254",{"children":[["    {},"],"\n"]}]
143:["$","span","255",{"children":[["    ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'no region was passed, so the prompt is asked of the user; the bar is progress'"}],","],"\n"]}]
144:["$","span","256",{"children":[["    { progressToken: ",["$","span","1",{"style":{"color":"var(--color-syn-string)"},"children":"'deploy-1'"}]," }"],"\n"]}]
145:["$","span","257",{"children":[["  );"],"\n"]}]
146:["$","span","258",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"call"}],"(session, ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'deploy'"}],", { region: ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'us'"}]," }, ",["$","span","9",{"style":{"color":"var(--color-syn-string)"},"children":"'a region was passed, so nobody is asked'"}],");"],"\n"]}]
147:["$","span","259",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"close"}],"(session);"],"\n"]}]
148:["$","span","260",{"children":[[],"\n"]}]
149:["$","span","261",{"children":[["  ",["$","span","1",{"className":"italic","style":{"color":"var(--color-syn-comment)"},"children":"// a client that cannot elicit is told which argument would have answered it"}]],"\n"]}]
14a:["$","span","262",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"const"}]," plain = ",["$","span","3",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","5",{"style":{"color":"var(--color-syn-function)"},"children":"connect"}],"({});"],"\n"]}]
14b:["$","span","263",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"(",["$","span","3",{"style":{"color":"var(--color-syn-string)"},"children":"'→ initialize, as a client that cannot elicit'"}],");"],"\n"]}]
14c:["$","span","264",{"children":[["  console.",["$","span","1",{"style":{"color":"var(--color-syn-function)"},"children":"log"}],"();"],"\n"]}]
14d:["$","span","265",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"call"}],"(plain, ",["$","span","5",{"style":{"color":"var(--color-syn-string)"},"children":"'deploy'"}],", {}, ",["$","span","7",{"style":{"color":"var(--color-syn-string)"},"children":"'nobody to ask, so the call says what to pass'"}],");"],"\n"]}]
14e:["$","span","266",{"children":[["  ",["$","span","1",{"style":{"color":"var(--color-syn-keyword)"},"children":"await"}]," ",["$","span","3",{"style":{"color":"var(--color-syn-function)"},"children":"close"}],"(plain);"],"\n"]}]
14f:["$","span","267",{"children":[["}"],null]}]
c:"$undefined"
a:"$undefined"
6:"$undefined"
20:"$undefined"
19:"$undefined"

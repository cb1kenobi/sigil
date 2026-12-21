import { latchesAcrossAwait } from './latch-across-await.ts';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * A module-level guard that is held across an `await` (SIG-964).
 *
 * SIG-915's defect: a `WeakSet` of commands, added to before the help hook was
 * awaited and removed after it, so a second and unrelated render of the same
 * command while the hook waited was refused as recursion and the error blamed a
 * hook that had done nothing. SIG-952 audited the tree for another and found
 * none, in prose in `packages/sigil/src/help/AGENTS.md`; this is what stops the
 * next one being written, and what the audit's list is held to.
 *
 * It lives in this package for the parser it reads with -- `oxc-parser` is a
 * dependency of the toolchain and is not one of `@ttylabs/sigil`'s, which may
 * have none -- and the analysis is `latch-across-await.ts`, whose docblock says
 * what it looks for and what it cannot see.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Every tracked `src/` file: each package's, each example's, the site's, and the toolchain's test fixtures'. */
function sources(): string[] {
  return execFileSync('git', ['ls-files', '-z'], { cwd: root, maxBuffer: 1 << 24 })
    .toString('utf8')
    .split('\0')
    .filter(
      (name) =>
        /(?:^|\/)src\/.*\.(?:[cm]?[jt]s|[jt]sx)$/u.test(name) && !/\.d\.[cm]?ts$/u.test(name)
    );
}

/**
 * The latches the tree holds on purpose, by file and binding, each with why.
 *
 * Listed rather than inferred, for the reason `sources.test.ts` lists what may
 * hold a control character: the shape is a counter as readily as a guard, and
 * whether a given one refuses an honest second caller is a decision somebody makes
 * when they write it. An entry the tree no longer holds fails, so this cannot
 * outlive its reasons. The key is the file, the function and the binding, never a
 * line: a second function latching the same binding is a new decision.
 */
const ALLOWED = new Map<string, string>([
  [
    'packages/sigil/src/nested-call.ts::inCall::inFlight',
    'a list of the `main()` calls in flight, which the call being made finds its parent in. ' +
      'It refuses nothing: a second call is a sibling or a child, and is counted.',
  ],
  [
    'packages/sigil/src/testing/command.ts::runCommand::running',
    'refuses on purpose (SIG-952). `runCommand()` patches `process.stdout` and ' +
      '`process.stderr`, which are shared, so two at once would each capture part of the ' +
      'other; it throws and says why.',
  ],
  [
    'packages/highlight-tree-sitter/src/highlighter.ts::start::started',
    'the promise of the parser runtime starting, which is process-wide state, kept so a second ' +
      'highlighter shares the first start and cleared when it fails so the next call tries again. ' +
      'Nothing is refused (SIG-380).',
  ],
  [
    'packages/highlight-tree-sitter/src/highlighter.ts::compile::compiled',
    'the promise of a compiled grammar, by its file, kept so a second highlighter shares the ' +
      'first compile (the library cannot free one) and dropped when it fails so the next call ' +
      'tries again. Nothing is refused (SIG-380).',
  ],
  [
    'packages/sigil/src/index.ts::parserModule::parserImport',
    'the promise of importing the parser, kept so a second `main()` in the process shares the ' +
      'first load instead of asking the loader again (SIG-1337), and cleared when it fails so ' +
      'the next call tries again. Nothing is refused.',
  ],
  [
    'website/src/components/search/site-search.tsx::loadPagefind::runtime',
    'the promise of a dynamic import, kept so a second open shares the first load and ' +
      'cleared when it fails so the next open tries again. Nothing is refused.',
  ],
]);

const key = (file: string, fn: string, binding: string): string => `${file}::${fn}::${binding}`;

describe('a module-level latch held across an await', () => {
  // read when a test asks, so that a file that does not parse fails a test
  // rather than the collection of the whole file
  const names = sources();
  // parsing the whole tree is the expensive part, several seconds on a busy
  // macOS runner, so it is done once and shared by the two tests that read it --
  // done twice, the second one crossed the 10 s default on its own
  let found: (ReturnType<typeof latchesAcrossAwait>[number] & { file: string })[] | undefined;
  const scan = () =>
    (found ??= names.flatMap((file) =>
      latchesAcrossAwait(file, readFileSync(join(root, file), 'utf8')).map((latch) => ({
        file,
        ...latch,
      }))
    ));

  it('should have read the source it is about', () => {
    // a glob that matched nothing would read as a clean tree
    expect(names.length).toBeGreaterThan(500);
    expect(names).toContain('packages/sigil/src/help/index.ts');
    expect(names).toContain('packages/sigil/src/testing/command.ts');
  });

  it('should find none in the tree that is not listed', () => {
    const unlisted = scan().filter(({ file, fn, binding }) => !ALLOWED.has(key(file, fn, binding)));

    expect(
      unlisted.map(
        (each) =>
          `${each.file}:${each.set} writes \`${each.binding}\`, waits at line ${each.wait} and ` +
          `writes it again at line ${each.clear}, in ${each.fn}()`
      )
    ).toEqual([]);
  }, 60_000);

  it('should list only latches the tree still holds', () => {
    const held = new Set(scan().map(({ file, fn, binding }) => key(file, fn, binding)));

    expect([...ALLOWED.keys()].filter((entry) => !held.has(entry))).toEqual([]);
  }, 60_000);
});

describe('what counts as a latch held across an await', () => {
  const find = (source: string) => latchesAcrossAwait('fixture.ts', source);

  it("should find SIG-915's guard as it was written", () => {
    // `contributedSections()` in `packages/sigil/src/help/index.ts` as it stood
    // before SIG-915, the message shortened: the guard, the set, the await, the
    // clear in a `finally`, and the module-level `WeakSet` beneath it
    const found = find(`
      async function contributedSections(cmd, state) {
        const hook = cmd.hooks?.help;

        if (typeof hook !== 'function') {
          return undefined;
        }

        if (rendering.has(cmd)) {
          throw diagnostic(Error, 'SIGIL_HELP_HOOK_RECURSION', 'asked for the help it is part of');
        }

        const internal = cmd[Internal];
        const sections = createSections();
        rendering.add(cmd);

        try {
          await hook({
            args: internal.args,
            cmd,
            commands: internal.commands,
            options: internal.options,
            sections,
            state,
          });
        } finally {
          rendering.delete(cmd);
        }

        return sections.list;
      }

      const rendering = new WeakSet();
    `);

    expect(found).toEqual([
      { binding: 'rendering', clear: 27, fn: 'contributedSections', set: 15, wait: 18 },
    ]);
  });

  it('should find a latch that is a flag', () => {
    expect(
      find(`
        let busy = false;
        async function run() {
          if (busy) throw new Error('busy');
          busy = true;
          try {
            await work();
          } finally {
            busy = false;
          }
        }
      `).map((each) => each.binding)
    ).toEqual(['busy']);
  });

  it('should find one released in a callback, which is the other way to write it', () => {
    for (const settle of ['finally', 'then', 'catch']) {
      expect(
        find(`
          const active = new Set();
          function run(id) {
            active.add(id);
            return work().${settle}(() => {
              active.delete(id);
            });
          }
        `).map((each) => each.binding),
        settle
      ).toEqual(['active']);
    }
  });

  it('should find one reached through a property, a method chain or a wrapper', () => {
    for (const write of [
      'state.busy = true',
      'state.busy++',
      'delete state.busy',
      'state.list.push(1)',
      'state?.list.push(1)',
      '(state as any).busy = true',
      'state!.list.push(1)',
    ]) {
      expect(
        find(`
          const state: any = { busy: false, list: [] };
          async function run() {
            ${write};
            await work();
            state.busy = false;
          }
        `).map((each) => each.binding),
        write
      ).toEqual(['state']);
    }
  });

  it('should find a latch held across a yield and a for await', () => {
    expect(
      find(`
        let busy = false;
        function* gen() {
          busy = true;
          yield 1;
          busy = false;
        }
      `)
    ).toHaveLength(1);
    expect(
      find(`
        let busy = false;
        async function run(stream) {
          busy = true;
          for await (const chunk of stream) {
            use(chunk);
          }
          busy = false;
        }
      `)
    ).toHaveLength(1);
  });

  it('should find one in an arrow function, a method and a class method', () => {
    expect(
      find(`
        let busy = false;
        const run = async () => {
          busy = true;
          await work();
          busy = false;
        };
        const object = {
          async method() {
            busy = true;
            await work();
            busy = false;
          },
        };
        class Thing {
          async method() {
            busy = true;
            await work();
            busy = false;
          }
        }
      `).map((each) => each.fn)
    ).toEqual(['run', 'method', 'method']);
  });

  it('should find an exported binding', () => {
    expect(
      find(`
        export let busy = false;
        export async function run() {
          busy = true;
          await work();
          busy = false;
        }
      `)
    ).toHaveLength(1);
  });

  it('should not find a guard that is per call, which is the fix SIG-915 made', () => {
    // the shape the render guard has now: a frame of its own in an
    // `AsyncLocalStorage`, marked dead when the hook settles
    expect(
      find(`
        const rendering = new AsyncLocalStorage();
        async function contributedSections(cmd, hook) {
          const frame = { cmd, live: true, parent: rendering.getStore() };

          try {
            await rendering.run(frame, () => hook());
          } finally {
            frame.live = false;
          }
        }
      `)
    ).toEqual([]);
  });

  it('should not find a set that is only written before or only after the wait', () => {
    expect(
      find(`
        const seen = new Set();
        async function before() {
          seen.add(1);
          seen.add(2);
          await work();
        }
        async function after() {
          await work();
          seen.add(1);
          seen.delete(1);
        }
      `)
    ).toEqual([]);
  });

  it('should not find a guard with nothing to wait for, which cannot refuse an honest caller', () => {
    expect(
      find(`
        let notifying = false;
        function notify() {
          if (notifying) return;
          notifying = true;
          try {
            run();
          } finally {
            notifying = false;
          }
        }
      `)
    ).toEqual([]);
  });

  it('should not find a binding the function declares for itself', () => {
    expect(
      find(`
        const busy = new Set();
        async function parameter(busy) {
          busy.add(1);
          await work();
          busy.delete(1);
        }
        async function local() {
          const busy = new Set();
          busy.add(1);
          await work();
          busy.delete(1);
        }
        async function destructured({ busy }) {
          busy.add(1);
          await work();
          busy.delete(1);
        }
      `)
    ).toEqual([]);
  });

  it('should not read a nested function as the outer one waiting or writing', () => {
    expect(
      find(`
        let busy = false;
        async function outer() {
          busy = true;
          const later = async () => {
            await work();
          };
          const clear = () => {
            busy = false;
          };
          return [later, clear];
        }
      `)
    ).toEqual([]);
  });

  it('should not find a binding that is not module-level, which is a limit and is the intent', () => {
    // per instance and per call, which is what a guard should be; widened to every
    // enclosing scope the check found dozens in this tree, and none was module-level
    expect(
      find(`
        function createRepl() {
          let busy = false;
          return async () => {
            busy = true;
            await work();
            busy = false;
          };
        }
        class Layer {
          #saving = false;
          async save() {
            this.#saving = true;
            await work();
            this.#saving = false;
          }
        }
      `)
    ).toEqual([]);
  });

  it('should not find a latch taken and released by helpers, which is a limit', () => {
    expect(
      find(`
        let busy = false;
        const acquire = () => { busy = true; };
        const release = () => { busy = false; };
        async function run() {
          acquire();
          await work();
          release();
        }
      `)
    ).toEqual([]);
  });

  it('should not read a comment or a string as the shape', () => {
    expect(
      find(`
        let busy = false;
        async function run() {
          // busy = true; await work(); busy = false;
          const text = 'busy = true; await work(); busy = false;';
          return text;
        }
      `)
    ).toEqual([]);
  });

  it('should not read a binding an enclosing function declares as the module one', () => {
    expect(
      find(`
        let busy = false;
        function createRepl() {
          let busy = false;
          return async () => {
            busy = true;
            await work();
            busy = false;
          };
        }
      `)
    ).toEqual([]);
    expect(
      find(`
        const active = new Set();
        function make(active) {
          return async (id) => {
            active.add(id);
            await work();
            active.delete(id);
          };
        }
      `)
    ).toEqual([]);
  });

  it('should order a write by when it happens and not by where it starts', () => {
    // both writes come after the wait, though the first is written before it
    expect(
      find(`
        let cache;
        async function load() {
          cache = await fetchIt();
          cache = normalize(cache);
        }
        const seen = new Set();
        async function add() {
          seen.add(await next());
          seen.add(2);
        }
      `)
    ).toEqual([]);
    // and a write in the argument of the wait is before it
    expect(
      find(`
        let busy = false;
        async function run() {
          await work((busy = true));
          busy = false;
        }
      `)
    ).toHaveLength(1);
  });

  it('should find a write reached through a lookup, an import, a class or an await using', () => {
    expect(
      find(`
        const pending = new Map();
        async function run(key) {
          pending.get(key).add(1);
          await work();
          pending.get(key).delete(1);
        }
      `)
    ).toHaveLength(1);
    expect(
      find(`
        import { state } from './state.js';
        async function run() {
          state.busy = true;
          await work();
          state.busy = false;
        }
      `)
    ).toHaveLength(1);
    expect(
      find(`
        class Registry {
          static active = new Set();
          static async run(x) {
            Registry.active.add(x);
            await work();
            Registry.active.delete(x);
          }
        }
      `)
    ).toHaveLength(1);
    expect(
      find(`
        let busy = false;
        async function run() {
          busy = true;
          await using handle = open();
          busy = false;
        }
      `)
    ).toHaveLength(1);
  });

  it('should find a release written inside the write that takes the latch', () => {
    // the in-flight dedupe: the callback runs last though it ends first
    for (const body of [
      'inflight.set(key, work().finally(() => { inflight.delete(key); }))',
      'inflight.set(key, work().then(use, (e) => { inflight.delete(key); throw e; }))',
    ]) {
      expect(
        find(`
          const inflight = new Map();
          function get(key) { ${body}; }
        `).map((each) => each.binding),
        body
      ).toEqual(['inflight']);
    }
    expect(
      find(`
        let running;
        function run() { running = work().finally(() => { running = undefined; }); }
        let runtime;
        function load() { runtime ??= import('x').catch((e) => { runtime = undefined; throw e; }); }
      `)
    ).toHaveLength(2);
  });

  it('should order an expression that contains another after it', () => {
    // `x = await y` writes after the wait it holds, and a write in the argument of
    // an await is before it, though both end at the same place
    expect(
      find(`
        let busy = false;
        async function a() { busy = true; busy = await finish(); }
        let n = 0;
        async function b() { n = 0; n += await load(); }
        function* c() { busy = true; busy = yield 2; }
      `)
    ).toHaveLength(3);
    expect(
      find(`
        const store = new Map();
        async function a() { await store.set(1, 1); store.delete(1); }
        let n = 0;
        async function b() { await n++; n--; }
      `)
    ).toHaveLength(2);
  });

  it('should not take a callback that is only registered as a wait for the code after it', () => {
    expect(
      find(`
        let busy = false;
        function run() { busy = true; work().then(noop); busy = false; }
      `)
    ).toEqual([]);
  });

  it("should read a sibling function's names as nobody's but its own", () => {
    // `a` declares `busy` and has nothing to do with what is written in the function
    // returned beside it
    expect(
      find(`
        let busy = false;
        function outer() {
          function a() { let busy = 1; return busy; }
          return async () => { busy = true; await work(); busy = false; };
        }
      `)
    ).toHaveLength(1);
  });

  it('should not follow a latch released somewhere it cannot see, which is a limit', () => {
    expect(
      find(`
        let busy = false;
        const done = () => { busy = false; };
        function named() {
          busy = true;
          return work().finally(done);
        }
        function timer() {
          busy = true;
          setTimeout(() => { busy = false; }, 10);
        }
        function methodOfAnObject() {
          store.busy = true;
        }
        const store = {
          busy: false,
          async run() {
            this.busy = true;
            await work();
            this.busy = false;
          },
        };
      `)
    ).toEqual([]);
  });

  it('should refuse a file it cannot read rather than pass over it', () => {
    expect(() => find('const = ;')).toThrow(/does not parse/u);
  });

  it('should read TSX and JavaScript by their extensions', () => {
    const source = `
      let busy = false;
      async function run() {
        busy = true;
        await work();
        busy = false;
      }
    `;

    expect(latchesAcrossAwait('fixture.js', source)).toHaveLength(1);
    expect(latchesAcrossAwait('fixture.mjs', source)).toHaveLength(1);
    expect(latchesAcrossAwait('fixture.tsx', `${source}\nconst x = <div />;`)).toHaveLength(1);
  });
});

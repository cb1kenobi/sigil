import { demos, excused, pinnedEnvironment, relocated, root, scripts } from './demos.ts';
import { run, STACK } from './spawned.ts';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The demos import their packages by name, so they go through each one's
 * `exports` map and read `dist/` -- which is the one part of the surface no
 * other test covers. Nothing type-checks them, and a named import of an export
 * that no longer exists is not a lint error: it is a `SyntaxError` at the point
 * somebody runs the file, which is after it shipped.
 *
 * `06-ansi-and-wrap.js` went on importing `padCell()` for a whole pull request
 * after the component rewrite deleted it, and the suite was green the entire
 * time. This is the cheap half of the answer -- every named import a demo
 * makes has to be something the built package actually exports -- and it is
 * static, so it costs a read rather than 28 spawned processes.
 */

/** Where what the pinned demos draw is kept, one text file each, under the path the demo has. */
const DRAWN = resolve(dirname(fileURLToPath(import.meta.url)), 'demos');

/**
 * A specifier resolved the way the *demo* resolves it, rather than the way this
 * file would.
 *
 * `demos/` is a workspace member with a manifest of its own, so what it may
 * import is what that manifest declares -- and `@ttylabs/cli` declares a
 * different set. Resolving here would therefore have asked the wrong question
 * twice over: it answered for `@ttylabs/sigil` only because this package
 * happens to depend on it too, and it threw `ERR_MODULE_NOT_FOUND` for
 * `@ttylabs/config-xml`, which the demos declare and this package does not.
 *
 * So the check reads the demo's own `node_modules`, which is also the honest
 * statement of what it is checking: the import the demo makes, resolved the way
 * node will resolve it when `demos.test.ts` spawns the file below.
 */
const fromDemos = createRequire(join(demos, 'package.json'));

interface DemoImport {
  names: string[];
  specifier: string;
}

/**
 * The static imports a demo makes from a workspace package. Only the named ones
 * carry a promise this test can check; a namespace or default import merely
 * has to resolve, which importing the module proves on its own.
 *
 * Every `@ttylabs/` specifier rather than `@ttylabs/sigil` alone, because the
 * reason this check exists is true of any of them: `@ttylabs/config-xml` is a
 * second package the demos import by name, and a named import of an export it
 * no longer has is the same `SyntaxError` at the same moment.
 */
function imports(source: string): DemoImport[] {
  const found: DemoImport[] = [];
  const re = /import\s+([^'"]*?)\s*from\s*'(@ttylabs\/[^']+)'/g;
  for (const match of source.matchAll(re)) {
    const clause = match[1] ?? '';
    const braces = /\{([^}]*)\}/.exec(clause);
    const names = braces
      ? braces[1]
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean)
          // `a as b` is a promise about `a`, which is the exported name
          .map((part) => part.split(/\s+as\s+/)[0]!.trim())
      : [];
    found.push({ names, specifier: match[2]! });
  }
  return found;
}

describe('what a demo wrote, with the machine taken out', () => {
  it("should mask a temporary directory's random suffix where the path is backslashed", () => {
    // Windows: no `TMPDIR=/tmp` reaches the child, so it prints the real directory
    const tmp = 'C:\\Users\\you\\AppData\\Local\\Temp';
    const printed = `made ${tmp}\\sigil-path-demo-ab12cd\\src\\a.js\nand ${tmp}\\sigil-path-demo-Zy9x8W`;

    expect(relocated(printed, '<root>', tmp)).toBe(
      'made /tmp/sigil-path-demo-XXXXXX/src/a.js\nand /tmp/sigil-path-demo-XXXXXX'
    );
  });

  it('should mask the suffix where the path is already forward-slashed', () => {
    expect(
      relocated('/var/folders/x/T/sigil-file-picker-demo-q1W2e3/b', '<root>', '/var/folders/x/T')
    ).toBe('/tmp/sigil-file-picker-demo-XXXXXX/b');
  });
});

describe('the demos', () => {
  const files = scripts(demos);

  it('should have been found', () => {
    // a glob that matches nothing passes every assertion below it
    expect(files.length).toBeGreaterThan(20);
  });

  for (const file of files) {
    const name = relative(root, file);
    const declared = imports(readFileSync(file, 'utf-8'));
    if (declared.length === 0) {
      continue;
    }

    it(`should import what ${name} says it does`, async () => {
      for (const { names, specifier } of declared) {
        const file = pathToFileURL(fromDemos.resolve(specifier)).href;
        const module = (await import(file)) as Record<string, unknown>;
        for (const exported of names) {
          expect(Object.hasOwn(module, exported), `${specifier} exports ${exported}`).toBe(true);
        }
      }
    });
  }
});

/**
 * What a demo *does*, which the import check above cannot see.
 *
 * A demo that imports fine and then throws exits non-zero with a stack on
 * stderr, and nothing here would have known: the import check reads the file
 * and never runs it. So every demo is spawned, piped, and asked for its exit
 * code and its stderr.
 *
 * Piped is the interesting half rather than a limitation of CI. `demos/README.md`
 * documents what each one does without a terminal -- a spinner writes one line
 * per change, a bar one line every ten percent, a prompt fails rather than
 * waiting forever on a stdin that will never produce a keystroke -- and that is
 * the non-TTY rule the whole component layer rests on. Running them this way
 * checks the documented behaviour and needs no pty, which is what lets it run on
 * all nine of CI's node-and-os combinations.
 */

/**
 * An exact stderr, written as the lines it is.
 *
 * Two of these are several lines long, and a hand-written alternation of
 * `\r?\n` and escaped braces is a wall nobody reads or can edit safely -- so the
 * lines are the input and the escaping is this function's. Exact rather than
 * loose for the reason the whole file is: a pattern that matches almost any line
 * is the vacuous assertion this repository keeps deleting.
 *
 * `\r?` because a pipe on Windows is still whatever wrote to it.
 */
function lines(...out: string[]): RegExp {
  const escaped = out.map((line) => line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${escaped.join('\\r?\\n')}\\r?\\n$`);
}

/** What `runApp()` says where there is no terminal on one side or both. */
const REFUSED = lines(
  'Error: Cannot run an app because stdin or the output is not a terminal: it needs somebody to type and a screen to draw on'
);

/** A demo that does not exit `0` with nothing on stderr, and why. */
const EXPECTED: Record<string, { code: number; stderr: RegExp }> = {
  // the non-TTY rule, and `demos/README.md` prints this very line
  'demos/components/04-prompts.js': {
    code: 1,
    stderr: /^\s*Cannot prompt for "Project name" because the input is not a terminal\s*$/,
  },
  // the two demos written on `runApp()`, which refuses without a terminal on both
  // sides: nothing drawn, this one line on stderr, and 1 -- a frame of a
  // full-screen app in a pipe is not useful output, and a refusal a script can
  // detect is. `04-prompts.js` is the same rule for a prompt
  'demos/element/06-panes.js': {
    code: 1,
    stderr: lines(
      'Error: Cannot run an app because stdin or the output is not a terminal: it needs somebody to type and a screen to draw on'
    ),
  },
  'demos/renderer/01-app.js': {
    code: 1,
    stderr: lines(
      'Error: Cannot run an app because stdin or the output is not a terminal: it needs somebody to type and a screen to draw on'
    ),
  },
  // the three full-screen screens of the task guides, each written on `runApp()` and so each
  // refusing the way the two above do. What they do with a terminal is
  // `task-guides.test.ts`, which mounts them on a test terminal
  'demos/guides/01-list-detail.js': { code: 1, stderr: REFUSED },
  'demos/guides/02-form-saves.js': { code: 1, stderr: REFUSED },
  'demos/guides/03-load-data.js': { code: 1, stderr: REFUSED },
  // the three command-line guides walk a tour whose last step is the failure the guide is
  // about, so each prints that one error and the tour itself completes with `0`
  'demos/guides/04-prompt-progress.js': {
    code: 0,
    stderr: lines('Error: Cannot ask "Which set?" without a terminal; pass --set <all|core>'),
  },
  'demos/guides/05-settings.js': {
    code: 0,
    stderr: lines(
      'Error: Invalid value for "editor.theme" in user: Invalid value "mauve" for setting "editor.theme"'
    ),
  },
  'demos/guides/06-confirm.js': {
    code: 0,
    stderr: lines('Error: Cannot ask "Delete 3 files?" without a terminal; pass --yes'),
  },
  // the demo *about* errors. Its narrative is stdout; what reaches stderr is
  // what `main()` rendered and then what a handler of the app's own did with
  // the same error -- a message each time, and never a stack, which is the
  // rule `errorHandler()` exists to keep and which `STACK` re-checks
  'demos/parser/09-errors.js': {
    code: 0,
    stderr: lines(
      'Error: Missing required arguments: <host>',
      'sorry: Error: Missing required arguments: <host>'
    ),
  },
  // the demo about output formats, whose bare run walks every command line in its
  // header. Its stderr is part of what it shows rather than a failure: an unknown
  // format's message naming what the command *does* accept, then `report`'s own
  // human form -- which is the answer to "where does a command's own drawing go
  // once stdout belongs to the serializer" -- and then `boom`'s error through the
  // built-in and through the app's own serializer, as data both times. The exit
  // code is 0 because the tour completed; each failing step's own code is printed
  // to stdout and cleared, which is `09-errors.js`'s rule one demo along
  'demos/parser/12-formats.js': {
    code: 0,
    stderr: lines(
      'Error: Unknown output format "nope". This command accepts: json, csv, yaml',
      'alpha                12',
      'bravo                7',
      'charlie "big, loud"  31',
      '{',
      '  "error": {',
      '    "message": "nothing to list, \\"alpha\\" is gone",',
      '    "name": "TypeError"',
      '  }',
      '}',
      'error',
      '"nothing to list, ""alpha"" is gone"',
      'error:',
      '  message: "nothing to list, \\"alpha\\" is gone"'
    ),
  },
};

/**
 * The demos whose output *is* the claim, and what each of them is pinned to (SIG-777).
 *
 * The exit code and an empty stderr say a demo ran, and not that it drew what it is for:
 * with the first version of SIG-392's change `demos/element/02-overlay.js` drew its menu as
 * unstyled text on the border, `╰─openrenamedelete───╯`, and this file stayed green. So the
 * demos about drawing, styling, layout and overlays -- the three directories whose subject
 * that is, and the components below, each of which is a layout or an overlay -- are also
 * compared to what they drew when it was last looked at, under `test/demos/`. A demo about
 * behaviour is left to its exit code: what it prints is a narrative, and a narrative is
 * not worth a diff on every edit.
 *
 * A component demo is in the list only if it printed the same bytes on every run of forty
 * at once, which five that are about time did not: `39-tree`, `51-toast`, `52-tooltip`,
 * `64-tree-list-view` and `67-treemap` each differed on some run, and a pin that fails under
 * load is worse than none. `pnpm vitest run packages/cli/test/demos.test.ts -u` writes them again.
 */
const PINNED_DIRECTORIES = ['demos/canvas/', 'demos/element/', 'demos/style/'];

/**
 * Pinned directories' demos that print something the checkout decides, and so cannot be pinned.
 * `03-links.js` links its own file and then prints how many bytes that came to, which is the
 * length of the checkout's address: 898 in one directory and 975 in another. Replacing the
 * address in the text leaves the number, so it is the exit code's alone.
 */
const UNPINNED = new Set(['demos/canvas/03-links.js']);

const PINNED_COMPONENTS = new Set(
  [
    '03-table',
    '14-group',
    '17-note',
    '21-list',
    '27-charts',
    '30-badge',
    '31-rule',
    '36-select-row',
    '41-collapsible',
    '47-diff',
    '48-tabs',
    '49-modal',
    '54-markdown',
    '56-panels',
    '58-list-view',
    '60-live-charts',
    '61-menus',
    '62-slider',
    '63-data-table',
    '66-diff-view',
  ].map((name) => `demos/components/${name}.js`)
);

/** Whether a demo, by its repository path, is one whose drawing is pinned. */
function isPinned(name: string): boolean {
  return (
    !UNPINNED.has(name) &&
    (PINNED_DIRECTORIES.some((dir) => name.startsWith(dir)) || PINNED_COMPONENTS.has(name))
  );
}

/** Where a pinned demo's drawing is kept. */
function drawnFile(name: string): string {
  return join(DRAWN, name.replace(/^demos\//u, '').replace(/\.js$/u, '.txt'));
}

/** Every character a reader cannot see, or a diff cannot show, but a line break and a space. */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Zs}\p{Default_Ignorable_Code_Point}\u{2800}]/gu;

/**
 * What a demo wrote, as a file that can be committed and read in a diff.
 *
 * - The checkout's own address is a token, as a path and as a `file:` link: `03-links.js` links
 *   its own file, and the same demo is at another address on every machine.
 * - A line ending is `\n`, which a pipe on Windows is not guaranteed to hand over.
 * - What is not seen is written as an escape, which is what `sources.test.ts` holds the
 *   repository to -- the escape that starts a colour, a carriage return, the blank braille
 *   cell a sparkline is made of. Exact, so that the styling a demo draws is pinned along
 *   with its characters.
 */
function drawn(stdout: string): string {
  return relocated(stdout, '<root>', tmpdir()).replaceAll(UNSEEN, (char) => {
    if (char === ' ' || char === '\n') {
      return char;
    }
    const code = char.codePointAt(0) ?? 0;
    return `\\u${code.toString(16).padStart(4, '0')}`;
  });
}

/**
 * The words a demo says when the platform delivered no file event for a step, and when
 * a step published while its second watcher heard nothing, as `scripts/platform-skips.mjs`
 * reads them. A demo cannot import them, so it spells them out, and
 * `platform-skips.test.ts` fails when its spelling and these part. Read from the script
 * rather than imported, so that the test needs no declaration for a `.mjs` the build has
 * no other reason to compile.
 */
async function platformPhrases(): Promise<string[]> {
  const { CANARY_BLIND, PLATFORM_SILENT } = (await import(
    pathToFileURL(join(root, 'scripts', 'platform-skips.mjs')).href
  )) as { CANARY_BLIND: string; PLATFORM_SILENT: string };
  return [PLATFORM_SILENT, CANARY_BLIND];
}

describe('running the demos', () => {
  for (const file of scripts(demos)) {
    // the keys above are written the way the repository spells a path
    const name = relative(root, file).split(sep).join('/');
    const expected = EXPECTED[name];
    const pinned = isPinned(name);

    // `expect` from the test's own context, since a snapshot taken by a concurrent test
    // needs to know which test took it
    it.concurrent(`should run ${name}`, async ({ expect, task }) => {
      // a demo has no use for a runtime cache, and the suite refuses to start a node that is not
      // told which one is its own (SIG-1301), so a pinned demo keeps the one `test/setup.ts` made
      const env = pinned
        ? { ...pinnedEnvironment(), XDG_CACHE_HOME: process.env.XDG_CACHE_HOME }
        : {};
      const { code, stderr, stdout } = await run(file, root, [], env);

      expect(`${stdout}${stderr}`, 'a stack reached the output').not.toMatch(STACK);
      // kept with the test's duration, so that a CI job can say how many steps the
      // platform excused, and which the second watcher was blind for
      // (`scripts/platform-skips.mjs`)
      const notes = (await platformPhrases()).flatMap((phrase) => excused(stdout, phrase));
      if (notes.length > 0) {
        (task.meta as { notes?: string[] }).notes = notes;
      }
      expect(code, 'exit code').toBe(expected?.code ?? 0);
      if (expected) {
        expect(stderr).toMatch(expected.stderr);
      } else {
        expect(stderr, 'nothing was expected on stderr').toBe('');
      }
      if (pinned) {
        await expect(drawn(stdout), 'what it drew; if it should, run with -u').toMatchFileSnapshot(
          drawnFile(name)
        );
      }
    }, 45_000);
  }

  it('should have a drawing for every pinned demo, and for nothing else', () => {
    const names = scripts(demos).map((file) => relative(root, file).split(sep).join('/'));
    const pinned = names.filter(isPinned);

    // a pinned name that is not a demo is a typo, which pins nothing and says nothing
    for (const name of PINNED_COMPONENTS) {
      expect(names, name).toContain(name);
    }
    expect(pinned.length).toBeGreaterThan(30);
    expect(
      readdirSync(DRAWN, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
        .toSorted()
    ).toEqual(pinned.map(drawnFile).toSorted());
  });
});

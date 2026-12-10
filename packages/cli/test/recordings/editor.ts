import { load } from './examples.ts';
import { fixture } from './fixture.ts';
import { type Script } from './recorder.ts';
import { provideContext } from '@ttylabs/sigil/renderer';
import { ctrl, KEYS } from '@ttylabs/sigil/testing';

const README = `# Larkspur

A small hosting platform, and the notes for running it.

## Deploying

1. Push to \`main\`.
2. Wait for the checks.
3. Run \`larkspur deploy\`.

> A deploy that fails leaves the last one running.

- **Fast** builds, cached by content
- *Quiet* by default
`;

const SERVER = `import { createServer } from 'node:http';

const port = Number(process.env.PORT ?? 8080);

// Answers every request with the same page.
export function start(): void {
  createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/plain' });
    response.end(\`hello from \${request.url}\\n\`);
  }).listen(port);
}
`;

export const editor: Script = {
  name: 'editor',
  title: 'editor: a text editor with a Markdown preview',
  columns: 110,
  rows: 24,
  async run(rec) {
    const { App, stylesheet } = await load('editor', 'root.tsx');
    const { WorkspaceContext, createWorkspace } = await load<{
      WorkspaceContext: Parameters<typeof provideContext>[0];
      createWorkspace(root: string): unknown;
    }>('editor', 'workspace.ts');
    const { dir } = fixture('larkspur', {
      'README.md': README,
      'package.json': '{\n  "name": "larkspur",\n  "type": "module"\n}\n',
      'src/server.ts': SERVER,
    });
    const workspace = createWorkspace(dir);

    // the file tree reads each directory on the disk's own time, in real time, and a
    // key pressed on a tree that has not heard back from it opens nothing
    rec.waitsForDisk();
    await rec.start(() => provideContext(WorkspaceContext, workspace, App), {
      sheets: [stylesheet],
    });
    await rec.hold(1500);
    // a Markdown file, drawn beside its source
    await rec.press(KEYS.down, KEYS.down, KEYS.enter);
    rec.expect('Deploying');
    await rec.hold(2000);
    // typing changes the preview as it goes, and marks the tab until it is saved
    await rec.press(KEYS.tab, KEYS.down, KEYS.down, KEYS.down, KEYS.down, KEYS.end);
    await rec.type(' to production');
    await rec.hold(1500);
    await rec.press(ctrl('s'));
    await rec.hold(1200);
    rec.poster();
    // another file, in another tab, with its syntax coloured
    await rec.escape();
    await rec.press(KEYS.up, KEYS.right, KEYS.down, KEYS.enter);
    rec.expect('createServer');
    await rec.hold(2200);
    // the palette lists every command
    await rec.press(ctrl('p'));
    await rec.type('line');
    await rec.hold(1800);
    await rec.press(KEYS.enter);
    await rec.type('7');
    await rec.press(KEYS.enter);
    await rec.hold(2000);
  },
};

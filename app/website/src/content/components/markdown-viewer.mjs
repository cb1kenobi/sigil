import { runApp } from '@ttylabs/sigil/app';
import { MarkdownViewer } from '@ttylabs/sigil/components/markdown-viewer';

// a changelog of three hundred releases, one list under each heading: all of it
// is read, and a screenful of it is built
const source = Array.from({ length: 300 }, (_, i) => {
  const release = `v1.${299 - i}.0`;
  return [
    `## ${release}`,
    '',
    '- **Fixed** a `--port` flag that read its value as a flag',
    `- **Added** the \`build\` command's \`--watch\` option in ${release}`,
    '- Wrapped help at the width of the terminal, and not at eighty columns',
    '',
  ].join('\n');
}).join('\n');

const app = runApp(() => MarkdownViewer({ source, props: { 'flex-grow': 1 } }));

process.exitCode = await app.exited;

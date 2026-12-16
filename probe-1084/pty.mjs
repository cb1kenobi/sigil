// SIG-1084 item 4, under Bun: the same git, with a pty, in the host's session and in a session of its own.
import { readFileSync } from 'node:fs';
const env = JSON.parse(readFileSync(process.env.PROBE_SSH_ENV, 'utf8'));
const say = (o) => console.log(`PROBE4 ${JSON.stringify(o)}`);
const keep = /passphrase|tty|Permission denied|Authenticated|Could not|fatal|^[0-9a-f]{40}\s/i;

async function run(label, argv) {
  let seen = '';
  let typed = false;
  const started = Date.now();
  const proc = Bun.spawn(argv, {
    env: { ...process.env, GIT_SSH_COMMAND: env.sshCommand, GIT_TERMINAL_PROMPT: '0', SSH_AUTH_SOCK: '' },
    terminal: {
      cols: 120,
      rows: 30,
      data(term, data) {
        seen += new TextDecoder().decode(data);
        if (!typed && /passphrase/i.test(seen)) {
          typed = true;
          term.write('correct horse\n');
        }
      },
    },
  });
  const timer = setTimeout(() => proc.kill(9), 20000);
  const code = await proc.exited;
  clearTimeout(timer);
  say({ label, exit: code, ms: Date.now() - started, typed, seen: seen.split(/\r?\n/).filter((l) => keep.test(l)).map((l) => l.slice(0, 140)) });
}

await run('pty, host session', ['git', 'ls-remote', env.url]);
await run('pty, own session (setsid)', ['setsid', '-w', 'git', 'ls-remote', env.url]);
process.exit(0);

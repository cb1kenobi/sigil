// SIG-1084 item 4: temporary probe. A real sshd on 127.0.0.1, a key with a passphrase, and what a git
// started the way the installer starts a manager does about asking for it. Linux (and macOS).
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';

const root = process.env.PROBE_SSH_DIR ?? mkdtempSync(join(tmpdir(), 'probe4-'));
mkdirSync(root, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (o) => console.log(`PROBE4 ${JSON.stringify(o)}`);
const user = userInfo().username;
const PASS = 'correct horse';
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...opts });

const sshdPath = ['/usr/sbin/sshd', '/usr/bin/sshd'].find(existsSync);
say({ sshd: sshdPath, ssh: run('ssh', ['-V']).stderr.trim(), git: run('git', ['--version']).stdout.trim(), user, uname: run('uname', ['-sr']).stdout.trim() });
if (!sshdPath) {
  say({ error: 'no sshd' });
  process.exit(1);
}

const host = join(root, 'host');
const key = join(root, 'user');
run('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', host]);
run('ssh-keygen', ['-q', '-t', 'ed25519', '-N', PASS, '-f', key]);
writeFileSync(join(root, 'authorized_keys'), readFileSync(`${key}.pub`));
chmodSync(join(root, 'authorized_keys'), 0o600);
const port = 2222;
writeFileSync(
  join(root, 'sshd_config'),
  [`Port ${port}`, 'ListenAddress 127.0.0.1', `HostKey ${host}`, `PidFile ${join(root, 'sshd.pid')}`, `AuthorizedKeysFile ${join(root, 'authorized_keys')}`, 'PasswordAuthentication no', 'KbdInteractiveAuthentication no', 'UsePAM no', 'PerSourcePenalties no', 'MaxStartups 100:30:200', 'StrictModes no', 'LogLevel VERBOSE', ''].join('\n')
);
run('sudo', ['mkdir', '-p', '/run/sshd']);
const log = join(root, 'sshd.log');
const sshd = spawn(sshdPath, ['-D', '-e', '-f', join(root, 'sshd_config')], { detached: true, stdio: ['ignore', 'ignore', 'pipe'] });
let sshdErr = '';
sshd.stderr.on('data', (c) => (sshdErr += c));
await sleep(1500);
writeFileSync(log, sshdErr);
say({ sshdStarted: sshd.exitCode === null, sshdErr: sshdErr.slice(0, 300) });

// a repository the server holds: one package, `left`
const bare = join(root, 'left.git');
const work = join(root, 'work');
run('git', ['init', '-q', '--bare', bare]);
run('git', ['init', '-q', work]);
writeFileSync(join(work, 'package.json'), JSON.stringify({ name: 'left', version: '1.0.0' }));
const g = (...a) => execFileSync('git', ['-C', work, '-c', 'user.name=p', '-c', 'user.email=p@p', ...a], { encoding: 'utf8' });
g('add', '.');
g('commit', '-q', '-m', 'x');
g('push', '-q', bare, 'HEAD:refs/heads/main');
run('git', ['--git-dir', bare, 'symbolic-ref', 'HEAD', 'refs/heads/main']);
const url = `ssh://${user}@127.0.0.1:${port}${bare}`;

const askpass = join(root, 'askpass.sh');
const askLog = join(root, 'askpass.log');
writeFileSync(askpass, `#!/bin/sh\necho "$1" >> "${askLog}"\necho '${PASS}'\n`);
chmodSync(askpass, 0o755);
const sshCommand = `ssh -v -i ${key} -o IdentitiesOnly=yes -o IdentityAgent=none -o UserKnownHostsFile=${join(root, 'known')} -o StrictHostKeyChecking=no`;
writeFileSync(join(root, 'env.json'), JSON.stringify({ askpass, askLog, sshCommand: sshCommand.replace('ssh -v ', 'ssh '), url, port, root }));

const base = { ...process.env, GIT_SSH_COMMAND: sshCommand, GIT_TERMINAL_PROMPT: '0' };
delete base.SSH_AUTH_SOCK;
delete base.DISPLAY;
delete base.SSH_ASKPASS;
delete base.SSH_ASKPASS_REQUIRE;
const keep = /passphrase|askpass|DISPLAY|tty|Permission denied|Authenticated|Could not|fatal|Authentications that|^[0-9a-f]{40}\s|Offering|identity file/i;

async function experiment(label, env, spawnOptions = {}) {
  writeFileSync(askLog, '');
  const started = Date.now();
  const child = spawn('git', ['ls-remote', url], { env: { ...base, ...env }, stdio: ['ignore', 'pipe', 'pipe'], ...spawnOptions });
  let out = '';
  let err = '';
  child.stdout.on('data', (c) => (out += c));
  child.stderr.on('data', (c) => (err += c));
  const timer = setTimeout(() => child.kill('SIGKILL'), 20000);
  const [code, signal] = await new Promise((r) => child.once('close', (c, s) => r([c, s])));
  clearTimeout(timer);
  say({
    label,
    exit: code ?? signal,
    ms: Date.now() - started,
    refs: out.trim().split('\n').filter(Boolean).length,
    askpassCalls: readFileSync(askLog, 'utf8').trim().split('\n').filter(Boolean).map((l) => l.slice(0, 60)),
    stderr: err.split('\n').filter((l) => keep.test(l)).map((l) => l.slice(0, 140)),
  });
}

const A = { SSH_ASKPASS: askpass };
await experiment('detached, nothing', {}, { detached: true });
await experiment('detached, SSH_ASKPASS', A, { detached: true });
await experiment('detached, SSH_ASKPASS + DISPLAY', { ...A, DISPLAY: ':0' }, { detached: true });
await experiment('detached, SSH_ASKPASS + REQUIRE=force', { ...A, SSH_ASKPASS_REQUIRE: 'force' }, { detached: true });
await experiment('detached, SSH_ASKPASS + REQUIRE=prefer', { ...A, SSH_ASKPASS_REQUIRE: 'prefer' }, { detached: true });
await experiment('detached, SSH_ASKPASS + REQUIRE=never + DISPLAY', { ...A, SSH_ASKPASS_REQUIRE: 'never', DISPLAY: ':0' }, { detached: true });
await experiment('not detached, nothing (the step has no terminal either)', {});
await experiment('not detached, SSH_ASKPASS + REQUIRE=force', { ...A, SSH_ASKPASS_REQUIRE: 'force' });
await experiment('BatchMode, REQUIRE=force', { ...A, SSH_ASKPASS_REQUIRE: 'force', GIT_SSH_COMMAND: `${sshCommand} -o BatchMode=yes` }, { detached: true });
say({ done: true, root });
// sshd is left running for the next step
sshd.unref();
process.exit(0);

import { load } from './examples.ts';
import { type Script } from './recorder.ts';
import { provideContext } from '@ttylabs/sigil/renderer';
import { KEYS } from '@ttylabs/sigil/testing';

/** A process, as the sampler reads it. */
interface Process {
  cpu: number;
  mem: number;
  name: string;
  pid: number;
  rss: number;
  started: string;
  user: string;
}

/** What the monitor draws a sample from. */
interface Snapshot {
  cores: number[];
  memory: { total: number; used: number };
  net: { rx: number; tx: number };
  processes: Process[];
}

/** Gibibytes, in bytes. */
const GIB = 1024 ** 3;

/** The machine's processes, who they are and what each tends to cost. */
const PROCESSES: readonly { cpu: number; mem: number; name: string; user: string }[] = [
  { cpu: 38, mem: 4.1, name: 'node', user: 'dev' },
  { cpu: 22, mem: 2.2, name: 'postgres', user: 'postgres' },
  { cpu: 17, mem: 1.4, name: 'webpack', user: 'dev' },
  { cpu: 12, mem: 3.6, name: 'Code Helper', user: 'dev' },
  { cpu: 9, mem: 0.6, name: 'nginx', user: 'www' },
  { cpu: 7, mem: 0.9, name: 'redis-server', user: 'redis' },
  { cpu: 5, mem: 1.8, name: 'dockerd', user: 'root' },
  { cpu: 4, mem: 0.3, name: 'sshd', user: 'root' },
  { cpu: 3, mem: 2.9, name: 'firefox', user: 'dev' },
  { cpu: 3, mem: 0.2, name: 'tmux', user: 'dev' },
  { cpu: 2, mem: 0.4, name: 'zsh', user: 'dev' },
  { cpu: 2, mem: 0.7, name: 'containerd', user: 'root' },
  { cpu: 1, mem: 0.1, name: 'cron', user: 'root' },
  { cpu: 1, mem: 0.5, name: 'rsyslogd', user: 'syslog' },
  { cpu: 1, mem: 0.2, name: 'dbus-daemon', user: 'messagebus' },
  { cpu: 0.5, mem: 0.1, name: 'systemd', user: 'root' },
  { cpu: 0.4, mem: 0.3, name: 'cupsd', user: 'root' },
  { cpu: 0.3, mem: 0.1, name: 'ntpd', user: 'ntp' },
  { cpu: 0.2, mem: 0.1, name: 'agetty', user: 'root' },
  { cpu: 0.1, mem: 0.2, name: 'sleep', user: 'dev' },
];

/**
 * A number that wanders between 0 and 1, the same one for the same `n`.
 *
 * Sines of unrelated periods rather than a generator: it needs no seed and no
 * state, so a sample is a function of its index alone and the recording cannot
 * depend on how many times anything was asked.
 */
function wander(n: number, seed: number): number {
  const wave =
    Math.sin(n * 0.31 + seed) * 0.5 +
    Math.sin(n * 0.113 + seed * 2.3) * 0.35 +
    Math.sin(n * 0.7 + seed * 5.1) * 0.15;
  return Math.min(1, Math.max(0, 0.5 + wave / 2));
}

/** Sample `n` of a made-up eight-core machine, with nothing in it that is this one's. */
function snapshot(n: number): Snapshot {
  return {
    cores: Array.from({ length: 8 }, (_, core) => wander(n, core * 1.7) * (core < 3 ? 1 : 0.7)),
    memory: { total: 32 * GIB, used: (14.5 + wander(n, 9) * 1.2) * GIB },
    net: {
      rx: 40_000 + wander(n, 11) * 2_400_000 * (wander(n, 3) > 0.6 ? 1 : 0.1),
      tx: 12_000 + wander(n, 13) * 600_000 * (wander(n, 5) > 0.55 ? 1 : 0.1),
    },
    processes: PROCESSES.map((p, index) => {
      const cpu = Math.round(p.cpu * (0.4 + 1.2 * wander(n, index * 3.3)) * 10) / 10;
      return {
        cpu,
        mem: p.mem,
        name: p.name,
        pid: 412 + index * 97,
        rss: Math.round((p.mem / 100) * 32 * GIB),
        started: 'at boot',
        user: p.user,
      };
    }),
  };
}

export const systemMonitor: Script = {
  name: 'system-monitor',
  title: 'system-monitor: a btop-shaped monitor',
  columns: 110,
  rows: 32,
  env: { TERM: 'xterm-256color' },
  async run(rec) {
    const { App, stylesheet } = await load('system-monitor', 'root.js');
    const { SystemContext } = await load<{ SystemContext: Parameters<typeof provideContext>[0] }>(
      'system-monitor',
      'system.js'
    );
    let n = 0;
    const system = {
      clock: {
        every(ms: number, fn: () => void) {
          const id = setInterval(fn, ms);
          return () => clearInterval(id);
        },
      },
      interval: 1000,
      kill: () => {},
      pid: 1,
      sampler: () => ({
        sample: () => Promise.resolve(snapshot(n++)),
        stop() {},
      }),
    };

    await rec.start(() => provideContext(SystemContext, system, App), { sheets: [stylesheet] });
    await rec.hold(6000);
    rec.expect('─ processes');
    await rec.press(KEYS.down, KEYS.down, 'j');
    await rec.hold(1200);
    await rec.press('s');
    await rec.hold(1500);
    await rec.press('s');
    await rec.hold(1500);
    // the filter, then the confirm that stands in front of a kill
    await rec.press('/');
    await rec.type('post');
    await rec.press(KEYS.enter);
    rec.expect('1 of 20');
    await rec.hold(1500);
    await rec.press('x');
    rec.expect('Send SIGTERM to postgres');
    await rec.hold(1800);
    await rec.press(KEYS.enter);
    await rec.hold(800);
    await rec.press('t');
    await rec.hold(2000);
  },
};

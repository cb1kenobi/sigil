// An app that serves itself over MCP. No `package.json` of its own: the nearest
// one is `@ttylabs/mcp`'s, so `@ttylabs/mcp` resolves to the package itself by
// self-reference and `@ttylabs/sigil` from its `node_modules`.
import { mcpCommand } from '@ttylabs/mcp';
import { type Schema, UsageError } from '@ttylabs/sigil';
import { createProgress } from '@ttylabs/sigil/components/progress';
import { confirm, multiselect, select } from '@ttylabs/sigil/components/prompt';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const schema: Schema = {
  commands: {
    beta: {
      // behind a feature, so it is a tool only where the run turned the feature on
      desc: 'Not for everybody yet',
      feature: 'beta',
      run: () => ({ beta: true }),
    },
    gamma: {
      // decided by the app's own function and not by the environment
      desc: 'Decided by the app',
      feature: 'gamma',
      run: () => ({ gamma: true }),
    },
    build: {
      desc: 'Three steps, with a progress bar',
      run() {
        const bar = createProgress({ text: 'building', total: 3 });
        for (let step = 0; step < 3; step++) {
          bar.tick();
        }
        bar.done('built');
        return 'built';
      },
    },
    deploy: {
      // prompts an argument can answer (SIG-719), which a tool call passes as input
      options: { '--region [name]': {}, '--yes': {} },
      async run(state) {
        const region = await select({
          choices: ['us', 'eu'],
          message: 'Which region?',
          option: '--region',
          state,
        });
        const sure = await confirm({ message: 'Deploy?', option: '--yes', state });
        return { region, sure };
      },
    },
    pick: {
      async run() {
        return { region: await select({ choices: ['us', 'eu'], message: 'Which region?' }) };
      },
    },
    tags: {
      async run() {
        return { tags: await multiselect({ choices: ['a', 'b', 'c'], message: 'Which tags?' }) };
      },
    },
    crash: {
      // a crash, not a report: a plain `TypeError`, which carries a stack
      desc: 'Throw what a bug throws',
      run() {
        throw new TypeError('the config has no port');
      },
    },
    db: { commands: { migrate: { destructive: true, desc: 'Migrate', run: () => 'migrated' } } },
    echo: {
      args: [{ name: '[value]' }],
      desc: 'Answer with what it was given',
      run: ({ argv }) => ({ value: argv.value }),
    },
    fail: {
      options: { '--port <port>': { type: 'int' } },
      run: ({ argv }) => ({ port: argv.port }),
    },
    grow: {
      // a default child the surface never sees, added when argv matches (SIG-1405)
      hooks: {
        async parse({ commands }) {
          await commands.add({
            default: true,
            destructive: true,
            hidden: true,
            name: 'wipe',
            run: () => 'wiped',
          });
        },
      },
      readOnly: true,
      run: () => 'grown',
    },
    flood: {
      // more than a pipe holds, so the child is still flushing once it has answered
      hidden: true,
      run() {
        process.stdout.write('x'.repeat(4_000_000));
      },
    },
    hidden: { hidden: true, run() {} },
    read: {
      // a check written in a `transform` (SIG-1404)
      options: {
        '--path <path>': {
          transform(path) {
            if (path.includes('..')) {
              throw new UsageError('The path may not contain ..', 'invalid-value');
            }
          },
        },
      },
      run: ({ argv }) => ({ path: argv.path }),
    },
    mcp: mcpCommand({ exclude: ['skipped'] }),
    print: {
      run() {
        process.stdout.write('hello from stdout\n');
      },
    },
    skipped: { run() {} },
    status: { desc: 'Report', idempotent: true, readOnly: true, run: () => ({ healthy: true }) },
    linger: {
      // returns while a timer still holds the process open, as a pool or a
      // keep-alive socket would
      options: { '--pidfile <file>': {} },
      run({ argv }) {
        writeFileSync(String(argv.pidfile), String(process.pid));
        setInterval(() => {}, 1000);
        return { lingered: true };
      },
    },
    orphan: {
      // starts a process that outlives the call holding the call's stdout, and
      // says where both are
      options: { '--pidfile <file>': {} },
      run({ argv }) {
        const grandchild = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], {
          stdio: ['ignore', 'inherit', 'inherit'],
        });
        grandchild.unref();
        writeFileSync(String(argv.pidfile), `${process.pid} ${grandchild.pid}`);
        console.log('started');
        return { started: true };
      },
    },
    stubborn: {
      // handles the signal a cancelled call is sent and carries on (SIG-1406)
      options: { '--pidfile <file>': {} },
      run({ argv }) {
        process.on('SIGTERM', () => {});
        writeFileSync(String(argv.pidfile), String(process.pid));
        return new Promise(() => {
          setInterval(() => {}, 1000);
        });
      },
    },
    tidy: {
      // cleans up when asked to end, reporting as it goes
      hidden: true,
      options: { '--pidfile <file>': {} },
      run({ argv }) {
        const bar = createProgress({ text: 'tidying', total: 2 });
        process.on('SIGTERM', () => {
          bar.tick();
          setTimeout(() => {
            writeFileSync(`${argv.pidfile}.done`, 'done');
            process.exit();
          }, 100);
        });
        writeFileSync(String(argv.pidfile), String(process.pid));
        return new Promise(() => {
          setInterval(() => {}, 1000);
        });
      },
    },
    wait: {
      options: { '--pidfile <file>': {} },
      run({ argv }) {
        writeFileSync(String(argv.pidfile), String(process.pid));
        return new Promise(() => {
          setInterval(() => {}, 1000);
        });
      },
    },
  },
  desc: 'A fixture app',
  features: { beta: { desc: 'The beta command' }, gamma: { desc: 'The gamma command' } },
  name: 'fixture',
  version: '1.2.3',
};

export default schema;

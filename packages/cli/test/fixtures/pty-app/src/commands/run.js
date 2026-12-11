import { spawn } from '@ttylabs/pty';

// node by name, with an argument that needs no quoting on any platform's command line
export default {
  desc: 'Run node under a pty and say how it exited',
  async run() {
    const pty = spawn('node', ['-e', 'process.exit(3)']);
    process.stdout.write(`${JSON.stringify(await pty.exited)}\n`);
  },
};

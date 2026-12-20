// What `hold.mjs` starts: it does nothing for as long as it is let. `pid` says its own, for a
// test whose parent is a shell and so cannot print it.
if (process.argv.includes('ignore')) {
  process.on('SIGHUP', () => {});
  process.on('SIGTERM', () => {});
}
process.stdout.write(process.argv.includes('pid') ? `held ${process.pid}\r\n` : 'ready');
// ends by itself after two minutes, so a test that fails to kill it leaves nothing for ever
setTimeout(() => process.exit(0), 120_000);

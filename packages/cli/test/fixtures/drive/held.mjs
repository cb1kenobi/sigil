// What `hold.mjs` starts: it does nothing for as long as it is let.
if (process.argv[2] === 'ignore') {
  process.on('SIGHUP', () => {});
  process.on('SIGTERM', () => {});
}
// ends by itself after two minutes, so a test that fails to kill it leaves nothing for ever
setTimeout(() => process.exit(0), 120_000);

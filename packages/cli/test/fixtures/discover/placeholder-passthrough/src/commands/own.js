export default {
  passthrough: true,
  run({ passthrough }) {
    process.stdout.write(`own got ${JSON.stringify(passthrough)}\n`);
  },
};

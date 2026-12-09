export default {
  run({ passthrough }) {
    process.stdout.write(`tool got ${JSON.stringify(passthrough)}\n`);
  },
};

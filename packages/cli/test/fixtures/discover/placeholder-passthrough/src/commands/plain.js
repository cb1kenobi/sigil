export default {
  run({ argv }) {
    process.stdout.write(`plain got ${JSON.stringify(argv.verbose)}\n`);
  },
};

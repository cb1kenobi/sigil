export default {
  desc: 'say hello',
  run({ argv }) {
    process.stdout.write(argv.loud ? 'HELLO\n' : 'hello\n');
  },
};

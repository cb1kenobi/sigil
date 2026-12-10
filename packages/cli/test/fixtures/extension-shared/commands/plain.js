// holds nothing of the runtime, so both forms of the extension write the same chunk under one name
export default {
  desc: 'say it plainly',
  run() {
    process.stdout.write('plain\n');
  },
};

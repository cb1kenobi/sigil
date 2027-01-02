export default {
  desc: 'Say hello to somebody',
  args: ['[who]'],
  options: { '--loud': 'Shout it' },
  run({ argv }) {
    const greeting = `Hello, ${argv.who ?? 'extension'}!`;
    console.log(argv.loud ? greeting.toUpperCase() : greeting);
  },
};

export default {
  desc: 'Has a bug',
  run() {
    throw new TypeError("Cannot read properties of undefined (reading 'x')");
  },
};

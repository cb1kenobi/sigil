// nothing beside this `index`, so the directory has no subcommands to contradict (SIG-1489)
export default {
  passthrough: true,
  run({ passthrough }) {
    console.log(passthrough.join(' '));
  },
};

// A schema exported through a `let`, whose only `commands` is a getter (SIG-738).
// The build does not take a `let` for the schema, since it can be reassigned
// before the module runs, so the getter is not claimed -- and `sigil check` has to
// say where it is and why it was not read, not that the module has no commands.
let schema = {
  get commands() {
    return { a: './commands/a.js' };
  },
  name: 'let-getter',
};

export default schema;

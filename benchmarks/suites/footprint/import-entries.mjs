// What a program that uses a stack pays to load it: import each specifier it is
// given, one after another, and exit. Copied into an install directory by the
// footprint suite, so that the specifiers resolve through that install's own
// `node_modules`. Plain JavaScript, for the reason every spawned fixture is.
for (const specifier of process.argv.slice(2)) {
  await import(specifier);
}

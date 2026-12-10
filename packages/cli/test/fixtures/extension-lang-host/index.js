// The host the translation test builds and runs. The test writes this file for each
// way an extension is mounted, so what is here is what they share.
export default {
  baseDir: import.meta.dirname,
  commands: './commands',
  desc: 'An app that mounts another',
  extensions: process.env.EXT_DIR ? { ext: process.env.EXT_DIR } : {},
  locales: {
    de: () => import('./locales/de.json', { with: { type: 'json' } }),
  },
  name: 'langhost',
};

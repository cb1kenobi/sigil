import { main } from '@ttylabs/sigil';

await main({
  schema: {
    name: 'module-alias',
    commands: {
      // a module's own alias is read when it loads, where an invalid one throws, so
      // a build that baked it is an app that cannot run the command (SIG-703)
      spaced: { load: () => import('./commands/spaced.js') },
      hidden: { load: () => import('./commands/hidden.js') },
      // an alias the rules accept
      fine: { load: () => import('./commands/fine.js') },
      // a value the source does not hold is not a literal, so it is warned about
      computed: { load: () => import('./commands/computed.js') },
      // a name string's own aliases are outside the rules, and so is a module repeating one
      'build, b/c': { load: () => import('./commands/build.js') },
    },
  },
});

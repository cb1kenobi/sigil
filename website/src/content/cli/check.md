`sigil check` finds what would stop your app from building, without building it. It type-checks the app with your own `tsconfig.json`, finds every command, and reads each description.

Errors make it exit with `1`. A warning, such as a description it could not read, does not. [`sigil build`](build.md) runs the same checks first, so an app that passes here gets past them there too.

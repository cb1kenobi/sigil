`sigil add` copies a component's source into your app. The copy is yours to edit, and it no longer changes when you upgrade sigil.

Most apps don't need it. You can import every component from `@ttylabs/sigil`, and restyle it with a stylesheet. Copy one when you want to change how it works or how it is built.

It prints what it will write and asks before writing. Without a terminal there is nobody to ask, so it needs `--yes`. It does not overwrite a file you already have unless you pass `--force`.

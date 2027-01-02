/**
 * Themes sigil ships, as the CSS an app hands to `themedCascade({ theme })`.
 *
 * A theme here is a value for each of the seven roles and nothing else, which is
 * the whole of what the role layer is for: `FRAMEWORK_CSS` puts every declaration
 * two built-ins share on a role, so seven declarations restyle a surface wearing a
 * dozen component classes.
 *
 * ## Two palettes per colour theme, picked by the terminal rather than by the app
 *
 * Each of the four colour themes names the basic sixteen first and then a richer
 * set inside `@media (min-color-level: 2)`, per scheme. So a 16-colour terminal
 * gets the user's own palette, a 256-colour one gets the shade the theme actually
 * wanted, and a light background gets a value picked for white -- with no `if`
 * anywhere in the app, because the cascade already answers all three questions.
 *
 * `MONO` is the one with a single half, and that is what it is rather than an
 * omission: it names no colour, so there is no shade for a richer terminal to
 * improve on. Its light half is about `dim`, which is the one declaration whose
 * legibility depends on which way the background goes.
 *
 * That is why there is no `VIOLET_256` beside `VIOLET`. A pair of exports makes
 * the app choose, which means reading `ansi.level` and the scheme at startup and
 * getting it wrong on a terminal it did not anticipate; one theme carrying both
 * cannot be chosen wrongly. It also costs nothing extra to ship, since the two
 * halves are one string.
 *
 * ## Why the base half is palette indices
 *
 * At sixteen colours a shipped theme cannot know what it is drawn against, and the
 * tension is arithmetic rather than aesthetic: a colour bright enough to read on
 * black is usually too light to read on white. Measured with WCAG contrast against
 * both `#000` and `#fff`, every truecolor palette anybody reaches for has entries
 * below 3:1 on one side -- `#ffd166` is 1.44:1 on white and `#1a1a1a` is 1.21:1 on
 * black.
 *
 * The basic sixteen are not colours, which is what gets round it: they are indices
 * the user's own terminal theme resolves, so the choice is delegated to the only
 * actor that knows the background. The richer half can name a value precisely
 * *because* it is written per scheme -- it knows which background it is for.
 *
 * ## What each of these sets
 *
 * All seven roles, every time. Switching themes at runtime **replaces** the sheet
 * (`app.setTheme()`, or `cascade.replace()`), so a role a theme leaves out is the
 * framework's default rather than the previous theme's. It is still worth setting
 * all seven, because a theme overrides per *property*: one that sets only a colour
 * on `.sigil-muted` inherits the framework's `dim: true` and comes out dim and
 * coloured.
 *
 * And `dim` is the one attribute that owes the other scheme a rule: SGR 2 blends
 * the foreground *towards* the background, so it is grey on black one way and grey
 * on white the other. Only `MONO` uses it, and it carries the light half the
 * framework's own sheet carries for the same reason.
 *
 * ## There is deliberately no map of them
 *
 * An enumeration would be convenient for an app offering a `--theme` option, and
 * it is refused because it defeats the one thing this module is shaped for.
 * Measured: with a frozen `Record` of all of them beside them, an app importing
 * `VIOLET` alone bundled **every one**, because the map references each and so
 * nothing is unreachable. With it gone, the same app bundles `VIOLET` and drops
 * the rest.
 *
 * So an app that offers a choice writes its own map of the themes it chose to
 * offer, and bundles exactly those -- which is the honest version anyway, since
 * which themes an app offers is the app's decision rather than this module's.
 */
/**
 * No colour at all: the seven roles told apart by attribute.
 *
 * For an app that wants a restrained surface rather than a different palette, and
 * the one theme here that is unchanged by a terminal's own colours -- so it has no
 * richer half, because there is no richer version of "not coloured". At colour
 * level 0 it collapses to plain text like everything else.
 *
 * Nothing here is `inverse`, and that is a rule rather than a coincidence: the
 * terminal's two colours swapped is `.sigil-focus`, the badge, a search match and a
 * caret, so a role drawn that way is indistinguishable from each of them -- a
 * crashing row from the focused one, an error badge from a neutral one. The error
 * is bold italic instead, a pair no other role here says, so it is told apart from
 * all six and still reads under a focus, which adds `inverse` to whatever the row
 * already was. It is the `bold` longhand and not `font-weight: bold`, because that
 * shorthand resets `dim` and a disabled row carrying `sigil-muted` and this role
 * would lose the one thing that says it is disabled.
 */
export declare const MONO = "\n.sigil-accent { color: initial; font-weight: bold }\n.sigil-muted { color: initial; dim: true }\n.sigil-heading { color: initial; font-weight: bold; text-decoration: underline }\n.sigil-success { color: initial; font-weight: bold }\n.sigil-error { color: initial; bold: true; italic: true }\n.sigil-warn { color: initial; text-decoration: underline }\n.sigil-info { color: initial; italic: true }\n\n@media (prefers-color-scheme: light) {\n  .sigil-muted { color: gray; dim: false }\n}\n";
/**
 * Green on black, the way a monochrome monitor did it.
 *
 * Named for the coating rather than the colour: P1 phosphor is what made those
 * screens green, and `AMBER` below is the other one they came in.
 */
export declare const PHOSPHOR = "\n.sigil-accent { color: green }\n.sigil-muted { color: gray; dim: false }\n.sigil-heading { color: brightGreen }\n.sigil-success { color: brightGreen }\n.sigil-error { color: red }\n.sigil-warn { color: yellow }\n.sigil-info { color: cyan }\n\n@media (min-color-level: 2) {\n  .sigil-accent { color: palette(46) }\n  .sigil-muted { color: palette(243) }\n  .sigil-heading { color: palette(83) }\n  .sigil-success { color: palette(46) }\n  .sigil-error { color: palette(203) }\n  .sigil-warn { color: palette(227) }\n  .sigil-info { color: palette(51) }\n}\n\n@media (min-color-level: 2) and (prefers-color-scheme: light) {\n  .sigil-accent { color: palette(28) }\n  .sigil-muted { color: palette(241) }\n  .sigil-heading { color: palette(22) }\n  .sigil-success { color: palette(28) }\n  .sigil-error { color: palette(160) }\n  .sigil-warn { color: palette(130) }\n  .sigil-info { color: palette(30) }\n}\n";
/**
 * Magenta where the defaults are cyan.
 */
export declare const VIOLET = "\n.sigil-accent { color: magenta }\n.sigil-muted { color: gray; dim: false }\n.sigil-heading { color: brightMagenta }\n.sigil-success { color: green }\n.sigil-error { color: red }\n.sigil-warn { color: yellow }\n.sigil-info { color: blue }\n\n@media (min-color-level: 2) {\n  .sigil-accent { color: palette(171) }\n  .sigil-muted { color: palette(243) }\n  .sigil-heading { color: palette(183) }\n  .sigil-success { color: palette(120) }\n  .sigil-error { color: palette(203) }\n  .sigil-warn { color: palette(221) }\n  .sigil-info { color: palette(111) }\n}\n\n@media (min-color-level: 2) and (prefers-color-scheme: light) {\n  .sigil-accent { color: palette(127) }\n  .sigil-muted { color: palette(241) }\n  .sigil-heading { color: palette(90) }\n  .sigil-success { color: palette(28) }\n  .sigil-error { color: palette(160) }\n  .sigil-warn { color: palette(130) }\n  .sigil-info { color: palette(26) }\n}\n";
/**
 * Amber on black, the other colour a monochrome monitor came in -- with the rest
 * of the roles warmed to match.
 */
export declare const AMBER = "\n.sigil-accent { color: yellow }\n.sigil-muted { color: gray; dim: false }\n.sigil-heading { color: brightYellow }\n.sigil-success { color: green }\n.sigil-error { color: brightRed }\n.sigil-warn { color: brightYellow }\n.sigil-info { color: magenta }\n\n@media (min-color-level: 2) {\n  .sigil-accent { color: palette(214) }\n  .sigil-muted { color: palette(243) }\n  .sigil-heading { color: palette(222) }\n  .sigil-success { color: palette(148) }\n  .sigil-error { color: palette(203) }\n  .sigil-warn { color: palette(220) }\n  .sigil-info { color: palette(176) }\n}\n\n@media (min-color-level: 2) and (prefers-color-scheme: light) {\n  .sigil-accent { color: palette(166) }\n  .sigil-muted { color: palette(241) }\n  .sigil-heading { color: palette(130) }\n  .sigil-success { color: palette(28) }\n  .sigil-error { color: palette(160) }\n  .sigil-warn { color: palette(94) }\n  .sigil-info { color: palette(97) }\n}\n";
/**
 * Magenta and cyan, which is what a build log looks like when it is having fun.
 *
 * Two accents rather than one: the bracketed labels and timestamps a tool prints
 * down the left take `heading`, and the things they are *about* -- versions, file
 * names, URLs -- take `accent`. Modelled on a dumber/BrowserSync log, where that
 * split is what makes a wall of output skimmable.
 */
export declare const NEON = "\n.sigil-accent { color: brightMagenta }\n.sigil-muted { color: gray; dim: false }\n.sigil-heading { color: brightCyan }\n.sigil-success { color: brightGreen }\n.sigil-error { color: brightRed }\n.sigil-warn { color: brightYellow }\n.sigil-info { color: cyan }\n\n@media (min-color-level: 2) {\n  .sigil-accent { color: palette(201) }\n  .sigil-muted { color: palette(243) }\n  .sigil-heading { color: palette(51) }\n  .sigil-success { color: palette(118) }\n  .sigil-error { color: palette(203) }\n  .sigil-warn { color: palette(227) }\n  .sigil-info { color: palette(45) }\n}\n\n@media (min-color-level: 2) and (prefers-color-scheme: light) {\n  .sigil-accent { color: palette(162) }\n  .sigil-muted { color: palette(241) }\n  .sigil-heading { color: palette(31) }\n  .sigil-success { color: palette(28) }\n  .sigil-error { color: palette(160) }\n  .sigil-warn { color: palette(130) }\n  .sigil-info { color: palette(24) }\n}\n";
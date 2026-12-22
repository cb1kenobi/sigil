/**
 * Themes: the stylesheet origin between the framework's defaults and the app.
 *
 * Every built-in -- the spinner, the progress bar, the table, the prompts, and
 * the help screen -- draws itself with classes and no colours of its own, and
 * this module holds the sheet that gives those classes their colours. It is
 * parsed at origin `framework`, which is where a browser's user-agent stylesheet
 * sits, and that answers the question the ticket left open: **the defaults are a
 * framework origin rather than an app one.** An app that writes
 * `.sigil-spinner-frame { color: magenta }` beats them with an ordinary rule, no
 * `!important` and no specificity contest, because its own sheet is a later
 * origin -- which is only true because these are not.
 *
 * ```js
 * import { table } from '@ttylabs/sigil/components/table';
 *
 * table(rows, { theme: '.sigil-table-head { color: magenta }' });
 * ```
 *
 * A theme sits between the two: it may restyle every built-in without touching
 * what an app said about its own components, and an app may still override the
 * theme. That is one axis of the cascade doing all three jobs, rather than three
 * mechanisms that have to be kept in agreement.
 */

import type { Ansi, ColorLevel } from '../ansi/index.js';
import {
  Cascade,
  type ColorScheme,
  DEFAULT_MEDIA,
  parseStylesheet,
  type ReducedMotion,
  schemeFromEnv,
  type Stylesheet,
} from '../style/index.js';
import { forcedMotion } from '../style/motion.js';

/**
 * The classes every built-in is drawn with, and nothing else.
 *
 * Read it as the list of names a theme may restyle. Two rules hold it together
 * and both matter. Nothing here sets a *layout* property that the component did
 * not already ask for in props -- a theme that changed a prompt's padding would
 * move the caret, and the component is what knows where that goes -- so this
 * sheet is colours and attributes. And no built-in carries a colour in its
 * props: a prop beats a sheet per property, so a colour written into a template
 * is one a theme cannot reach without `!important`, which is the trap
 * `!important` exists to get out of rather than a thing to walk into.
 *
 * The same rule is a *theme's* to keep, and nothing enforces it: a theme is
 * ordinary CSS over an ordinary cascade, so it may set any property it likes.
 * Where a built-in worked its own geometry out -- the table's column widths, the
 * prompt's caret -- a layout property from a theme is a number the component
 * never heard about. `box-sizing` starts at `border-box` here, so
 * `.sigil-table-cell { padding-left: 3 }` takes three columns *out of* a width
 * the table measured, and a narrow column comes out empty. That is what CSS does
 * with a border-box width, and it is the theme author's to get right; what this
 * sheet can promise is only that the defaults do not do it.
 *
 * The state classes are spelled `is-*` because they are states rather than
 * kinds: `:focus` and `:hover` are the cascade's own and are used where they
 * apply, and these are the ones a terminal has no pseudo-class for.
 */
export const FRAMEWORK_CSS = `
/*
 * The roles. Every declaration a built-in shares with another built-in is here
 * and nowhere else, so an app restyles its whole surface once rather than per
 * component: .sigil-muted { color: blue } reaches a help note, a prompt hint, a
 * placeholder, an answer, a choice hint and a decrypt's cipher cells, which were
 * six rules to find and write before. A role is a single class, so a theme or an
 * app beats it with a single class -- and beats it by *origin* rather than by
 * specificity, which is what makes that enough: every rule in this sheet but the
 * treemap's :focus one is (0,1,0), so a one-class theme rule meets a one-class
 * default and the origin is the only axis left to decide it -- and the origin
 * decides before specificity is asked, so the one (0,2,0) rule loses to a theme's
 * one-class rule too. The compound (0,2,0) colour rules this used
 * to say it beat -- .sigil-symbol.is-success and its siblings -- are gone, because
 * the role is where that colour went.
 *
 * An element carries its component class and its role class together, and a
 * property is set by one or the other and never by both: two rules of equal
 * specificity in one origin are decided by source order, which is not a thing to
 * make a built-in's colour depend on. So the role rules below are the whole of
 * what the framework says about them, and the component rules under them are what
 * is left -- the declarations with exactly one site.
 *
 * Seven roles, and which seven is the evidence's to say rather than the ticket's.
 * It named label, description and hint: hint is de-emphasis, which is
 * muted, and the other two carry no declaration anywhere in this sheet -- a
 * role nothing sets is the empty rule this file already refuses one line down. It
 * did not name accent, which is the most repeated colour there is: the question
 * mark, the spinner's frame, the progress bar's fill, the active choice and the
 * scroll thumb are all cyan because they are all the live part of a frame, and
 * "make my CLI magenta" is the most obvious thing a theme is for.
 *
 * The four state roles set border-color beside color. A border colour does not
 * inherit, so a bordered box that wants a state's colour on its edge has to carry
 * the role class itself -- and a role is the only site this sheet lets a
 * declaration live, so the pair is one rule rather than a compound selector.
 *
 * The eighth is .sigil-focus, and it is the part of a control that says the keys
 * go there: a collapsible's title, the active tab of a focused row, a text
 * field's caret. Those were three :focus rules saying inverse three times, which
 * is this sheet's own definition of a role. A component puts the class on the one
 * part that shows its focus, from the element's onFocusChange, rather than a
 * selector finding it -- a descendant of :focus would also find the same part of
 * every control nested inside a focused one. Inverse, because it was already the
 * answer three times and is an attribute, so it is right on a light terminal and
 * a dark one alike. At colour level 0 it is dropped like every attribute, and what
 * shows a focus there is content the component draws. The three retired rules
 * were the sixth, eighth and ninth of the exceptions below, which are numbered in
 * the order they were added; the rest keep their numbers, because that is how
 * AGENTS.md and the history name them.
 */
.sigil-accent { color: cyan }
.sigil-muted { dim: true }
.sigil-heading { font-weight: bold }
.sigil-success { color: green; border-color: green }
.sigil-error { color: red; border-color: red }
.sigil-warn { color: yellow; border-color: yellow }
.sigil-info { color: blue; border-color: blue }
.sigil-focus { inverse: true }

/*
 * The classes that carry no default and are here to be written against:
 *   .sigil-symbol
 *   .sigil-spinner  .sigil-spinner-text
 *   .sigil-progress  .sigil-progress-label  .sigil-progress-percent
 *   .sigil-progress-detail  .sigil-multiprogress
 *   .sigil-clock
 *   .sigil-table  .sigil-table-row  .sigil-table-cell  .sigil-table-head
 *   .sigil-prompt  .sigil-prompt-line  .sigil-prompt-field
 *   .sigil-prompt-message  .sigil-prompt-hint  .sigil-prompt-answer
 *   .sigil-prompt-placeholder  .sigil-prompt-error  .sigil-prompt-multiline
 *   .sigil-prompt-number  .sigil-prompt-keys
 *   .sigil-prompt-gutter  .sigil-prompt-gutter-active  .sigil-prompt-count
 *   .sigil-token  and a .sigil-token-NAME per token a highlight names, of which
 *   the names in TOKEN_ROLE also carry a role: .sigil-token-comment
 *   .sigil-token-function  .sigil-token-invalid  .sigil-token-keyword
 *   .sigil-token-number  .sigil-token-string  .sigil-token-type
 *   .sigil-token-code  .sigil-token-constant  .sigil-token-deleted
 *   .sigil-token-heading  .sigil-token-hunk  .sigil-token-inserted
 *   .sigil-token-link  .sigil-token-meta  .sigil-token-property
 *   .sigil-token-regexp  .sigil-token-variable
 *   .sigil-choice  .sigil-choice-pointer  .sigil-choice-mark  .sigil-choice-hint
 *   .sigil-choice-heading  .sigil-choice-separator  .sigil-choice-description
 *   .sigil-choice-group
 *   .sigil-choice-key
 *   .sigil-spinner-frame  .sigil-progress-bar  .sigil-scroll-thumb
 *   .sigil-scroll  .sigil-scroll-row  .sigil-scroll-viewport  .sigil-scroll-content
 *   .sigil-scroll-bar  .sigil-scroll-slot  .sigil-scroll-spacer
 *   .sigil-list  .sigil-list-scroll  .sigil-list-row  .sigil-list-pointer
 *   .sigil-list-mark  .sigil-list-content  .sigil-list-text  .sigil-list-empty
 *   .sigil-data-table  .sigil-data-table-head  .sigil-data-table-inset
 *   .sigil-data-table-body
 *   .sigil-collapsible  .sigil-collapsible-title  .sigil-collapsible-marker
 *   .sigil-collapsible-label  .sigil-collapsible-body
 *   .sigil-tabs  .sigil-tabs-row  .sigil-tabs-labels  .sigil-tabs-tab
 *   .sigil-tabs-active  .sigil-tabs-more  .sigil-tabs-more-left  .sigil-tabs-more-right
 *   .sigil-tabs-filler  .sigil-tabs-rules  .sigil-tabs-rule
 *   .sigil-tabs-panels  .sigil-tabs-panel
 *   .sigil-pager  .sigil-pager-line  .sigil-pager-number  .sigil-pager-text
 *   .sigil-pager-status  .sigil-pager-message  .sigil-pager-query
 *   .sigil-pager-count  .sigil-pager-error  .sigil-pager-position  .sigil-pager-cursor
 *   .sigil-typewriter  .sigil-typewriter-text
 *   .sigil-large-text  .sigil-large-text-body
 *   .sigil-decrypt  .sigil-decrypt-plain  .sigil-decrypt-cipher
 *   .sigil-qrcode  .sigil-qrcode-body
 *   .sigil-image
 *   .sigil-treemap
 *   .sigil-terminal-view
 *   .sigil-help  .sigil-help-heading  .sigil-help-note
 *   .sigil-session
 *   .sigil-palette  .sigil-palette-list  .sigil-palette-row
 *   .sigil-palette-pointer  .sigil-palette-label  .sigil-palette-match
 *   .sigil-palette-desc  .sigil-palette-empty
 *   .sigil-note  .sigil-note-frame  .sigil-note-body  .sigil-note-title
 *   .sigil-note-note  .sigil-note-info  .sigil-note-success
 *   .sigil-note-warning  .sigil-note-error
 *   .sigil-panel  .sigil-panel-title  .sigil-panel-annotation  .sigil-panel-body
 *   .sigil-panel-footer  .sigil-panel-footer-annotation
 *   .sigil-pane  .sigil-pane-body  .sigil-pane-edge
 *   .sigil-badge  .sigil-badge-neutral  .sigil-badge-success
 *   .sigil-badge-warning  .sigil-badge-error  .sigil-badge-info
 *   .sigil-badge-padded  .sigil-badge-bracketed
 *   .sigil-key-help  .sigil-key-help-key  .sigil-key-help-desc
 *   .sigil-key-help-sep  .sigil-key-help-more  .sigil-key-help-group
 *   .sigil-key-help-row
 *   .sigil-autocomplete  .sigil-autocomplete-list  .sigil-autocomplete-label
 *   .sigil-autocomplete-match  .sigil-autocomplete-status  .sigil-autocomplete-tally
 *   .sigil-path  .sigil-path-list  .sigil-path-row  .sigil-path-pointer
 *   .sigil-path-label  .sigil-path-empty
 *   .sigil-filepicker  .sigil-filepicker-dir  .sigil-filepicker-list
 *   .sigil-filepicker-row  .sigil-filepicker-pointer  .sigil-filepicker-label
 *   .sigil-filepicker-empty
 *   .sigil-sort  .sigil-sort-list  .sigil-sort-place  .sigil-sort-label
 *   .sigil-sort-carried
 *   .sigil-toggle  .sigil-toggle-option
 *   .sigil-table-select  .sigil-table-select-head  .sigil-table-select-list
 *   .sigil-table-position
 *   .sigil-tasklog  .sigil-tasklog-line  .sigil-tasks  .sigil-tasks-more
 *   .sigil-paginator  .sigil-paginator-dots  .sigil-paginator-active
 *   .sigil-paginator-inactive  .sigil-paginator-numeric
 *   .sigil-outline  .sigil-outline-list  .sigil-outline-item
 *   .sigil-outline-marker  .sigil-outline-body  .sigil-outline-text
 *   .sigil-outline-nested
 *   .sigil-tree  .sigil-tree-line  .sigil-tree-guide  .sigil-tree-marker
 *   .sigil-tree-label  .sigil-tree-select  .sigil-tree-list  .sigil-tree-row
 *   .sigil-tree-pointer  .sigil-tree-toggle  .sigil-tree-loading
 *   .sigil-tree-list-view  .sigil-tree-node  .sigil-tree-error
 *   .sigil-calendar  .sigil-calendar-title  .sigil-calendar-weekdays
 *   .sigil-calendar-week  .sigil-calendar-day  .sigil-calendar-highlight
 *   .sigil-calendar-selected  .sigil-calendar-disabled
 *   .sigil-debug-head  .sigil-debug-title  .sigil-debug-stats
 *   .sigil-debug-log  .sigil-debug-list  .sigil-debug-entry
 *   .sigil-log  .sigil-log-symbol  .sigil-log-body  .sigil-log-text
 *   .sigil-log-time  .sigil-log-fields  .sigil-log-line
 *   .sigil-chart  .sigil-chart-sparkline  .sigil-chart-bar  .sigil-chart-line
 *   .sigil-chart-gauge  and a -row and a -part of each
 *   .sigil-chart-body  .sigil-chart-sizer  .sigil-chart-legend
 *   .sigil-chart-series-1 and up, one a line on a line chart
 *   .sigil-chart-area, a line chart's shade, beside its series' classes
 *   .sigil-chart-crosshair, the rule at the sample under the pointer, with
 *   .sigil-chart-crosshair-focus and .sigil-accent beside it while the chart has the focus
 *   .sigil-chart-pin and .sigil-warn, the marker on the plot and the axis at a pinned
 *   sample the rule is not on
 *   .sigil-rule  .sigil-rule-line  .sigil-rule-label
 *   .sigil-diff  .sigil-diff-file  .sigil-diff-hunk  .sigil-diff-row
 *   .sigil-diff-number  .sigil-diff-marker  .sigil-diff-text  .sigil-diff-change
 *   .sigil-diff-separator  .sigil-diff-add  .sigil-diff-remove  .sigil-diff-context
 *   .sigil-diff-more, the ellipsis on a line cut at the edge
 *   .sigil-diff-view  .sigil-diff-view-scroll  .sigil-diff-view-line  .sigil-diff-view-mark
 *   .sigil-diff-view-line-mark, the second column of marks, with lines
 *   .sigil-code-view  .sigil-code-row  .sigil-code  .sigil-code-gutter
 *   .sigil-modal  .sigil-modal-backdrop  .sigil-modal-fill  .sigil-modal-title
 *   .sigil-modal-body  .sigil-modal-actions  .sigil-modal-action
 *   .sigil-text-field  .sigil-text-field-before  .sigil-text-field-caret
 *   .sigil-text-field-after  .sigil-text-field-placeholder
 *   .sigil-repl  .sigil-repl-held  .sigil-repl-held-line  .sigil-repl-line
 *   .sigil-repl-prompt  .sigil-repl-field  .sigil-repl-before  .sigil-repl-caret
 *   .sigil-repl-after  .sigil-repl-popup  .sigil-repl-item  .sigil-repl-pointer
 *   .sigil-repl-label  .sigil-repl-match  .sigil-repl-hint  .sigil-repl-notice
 *   .sigil-repl-footer  .sigil-repl-footer-text  .sigil-repl-keys
 *   .sigil-repl-usage-box  .sigil-repl-usage  .sigil-repl-usage-current
 *   .sigil-repl-usage-desc  .sigil-repl-usage-detail  .sigil-repl-usage-label
 *   .sigil-button  .sigil-button-bracket  .sigil-button-label
 *   .sigil-checkbox  .sigil-checkbox-pointer  .sigil-checkbox-mark
 *   .sigil-checkbox-label
 *   .sigil-switch  .sigil-switch-pointer  .sigil-switch-label  .sigil-switch-state
 *   .sigil-radio-set  .sigil-radio  .sigil-radio-pointer  .sigil-radio-mark
 *   .sigil-radio-label  .sigil-radio-hint
 *   .sigil-slider  .sigil-slider-track  .sigil-slider-fill  .sigil-slider-thumb
 *   .sigil-slider-rest  .sigil-slider-value
 *   .sigil-text-area  .sigil-text-area-body  .sigil-text-area-text
 *   .sigil-text-area-caret  .sigil-text-area-selection  .sigil-text-area-placeholder
 *   .sigil-text-area-gutter  .sigil-text-area-gutter-active
 *   .sigil-toast  .sigil-toast-stack  .sigil-toast-fill  .sigil-toast-title
 *   .sigil-toast-message  .sigil-toast-note  .sigil-toast-info
 *   .sigil-toast-success  .sigil-toast-warning  .sigil-toast-error
 *   .sigil-tooltip  .sigil-tooltip-fill  .sigil-tooltip-text
 *   .sigil-menu  .sigil-menu-backdrop  .sigil-menu-fill  .sigil-menu-list
 *   .sigil-menu-item  .sigil-menu-pointer  .sigil-menu-label  .sigil-menu-mnemonic
 *   .sigil-menu-hint  .sigil-menu-arrow  .sigil-menu-separator  .sigil-menu-mark
 *   .sigil-menubar  .sigil-menubar-title  .sigil-menubar-face  .sigil-menubar-label
 *   .sigil-menubar-bracket
 *   .sigil-dropdown  .sigil-dropdown-face  .sigil-dropdown-label  .sigil-dropdown-arrow
 *   .sigil-dropdown-bracket
 *   .sigil-markdown  .sigil-markdown-paragraph  .sigil-markdown-heading
 *   .sigil-markdown-h1  .sigil-markdown-h2  .sigil-markdown-h3
 *   .sigil-markdown-h4  .sigil-markdown-h5  .sigil-markdown-h6
 *   .sigil-markdown-code  .sigil-markdown-code-block  .sigil-markdown-code-row
 *   .sigil-markdown-quote  .sigil-markdown-quote-bar  .sigil-markdown-quote-body
 *   .sigil-markdown-list  .sigil-markdown-ol  .sigil-markdown-ul  .sigil-markdown-item
 *   .sigil-markdown-item-body  .sigil-markdown-marker  .sigil-markdown-url
 *   .sigil-markdown-url-bare  .sigil-markdown-hyperlinked
 *   .sigil-markdown-image  .sigil-markdown-table  .sigil-markdown-table-rule
 *   .sigil-markdown-cell  .sigil-markdown-strike-marker  .sigil-markdown-task
 *   .sigil-markdown-task-done  .sigil-markdown-footnote-ref  .sigil-markdown-footnotes
 *   .sigil-markdown-footnote  .sigil-markdown-footnote-marker
 *   .sigil-markdown-footnote-body  .sigil-markdown-viewer  .sigil-markdown-unit
 * A class with no rule is still a hook; giving it an empty rule would be a
 * declaration that says nothing and a line for somebody to wonder about. Most of
 * them are here because a role carries what they used to say, which is the point
 * -- they stay as the narrower hook, for a theme that wants one site rather than
 * every site of a role.
 */

/*
 * prompts: a cursor, drawn on the one prompt there is whether or not anything has
 * the focus -- so not .sigil-focus, though it is the same declaration, because a
 * theme restyling the focus must not move the cursor
 */
.sigil-caret { inverse: true }

/*
 * scroll box
 *
 * The thumb is .sigil-accent, with the component class left as the narrower
 * hook; the track is the one grey here that is *not* de-emphasised text, so it
 * is not .sigil-muted -- that role is dim on a dark terminal, and a dim
 * track is not what a track is. Both are palette indices, so neither needs a
 * light half: 8 is the one a light theme has to render text in, so it is dark
 * there and grey here, and cyan is whatever the user chose it to be.
 */
.sigil-scroll-track { color: gray }

/*
 * a pager
 *
 * A match is inverse, which is the seventh declared exception to the role rule and
 * the same declaration as the caret and the badge. The one role that is a
 * reversal is .sigil-focus, and a match is not the focus -- a theme restyling the
 * focus must not move every highlight -- while a reversal is what a search
 * highlight has been in every pager since more(1): standout, in termcap's word. It reads on any background and at any colour
 * level above zero, because it is the terminal's own two colours swapped rather
 * than a colour somebody picked. The current match carries .sigil-accent beside
 * it, so it is the accent reversed: a cyan block among the plain ones, and a
 * theme moves it by restyling the accent. The line numbers are .sigil-muted and
 * the status line is roles throughout, so neither needs a rule here.
 */
.sigil-pager-match { inverse: true }

/*
 * a text field
 *
 * The caret of a focused field is .sigil-focus, and a placeholder and a disabled
 * field are .sigil-muted, so none of them needs a rule here.
 *
 * The tenth exception is the field's background, and it is what says the thing is a field
 * at all: without it an unfocused field is its value and nothing else, the same
 * bytes as a label beside it. A background rather than an underline, because an
 * underline marks the characters and leaves the room to the right of them
 * unmarked, and that room is where the typing goes. No role is a background, so
 * no role could carry it -- the overlay's reason, below. It is not the overlay's
 * pair, because the overlay has to be opaque over the app and a field has to be
 * distinct from the box around it: index 0 is the terminal's own background in
 * most dark themes, so a field on it would vanish. Gray, index 8, on a dark
 * terminal, and white, index 7, in the light half. Focus does not change it, since
 * the caret already says which field the keys go to, and a disabled field keeps
 * it, since a field that cannot be edited now is still a field. At colour level 0
 * it is dropped, and a field at rest is its value again.
 */
.sigil-text-field { background-color: gray }

/*
 * markdown
 *
 * The eleventh to the fourteenth declared exceptions to the role rule, and one
 * reason for all four: they are what the words *mean* rather than a colour
 * anybody chose. An emphasis is italic, a strong emphasis is bold, a link is
 * underlined and a strikethrough is struck through because that is what the
 * author wrote, which is the user-agent sheet's answer to the same question --
 * and no role is any of them. The strikethrough is the longhand rather than
 * text-decoration, which would set underline too and take a struck link's
 * underline away; and its tildes are drawn beside it whatever the terminal does
 * with the line, since nothing says whether it drew one. The bold one
 * is not .sigil-heading, which also says bold: a theme that made headings magenta
 * would have made every strong word in a paragraph magenta with them. Everything
 * else markdown draws is a role -- a heading is .sigil-heading, code and a link
 * are .sigil-accent, a list marker, a quote bar, a shown URL, an open task box
 * and a footnote reference are .sigil-muted, a ticked box is .sigil-success --
 * so these four are the whole of what it adds. At colour level 0 the
 * attributes are dropped with every other one, and a link says where it goes in
 * words instead.
 */
.sigil-markdown-em { font-style: italic }
.sigil-markdown-strong { font-weight: bold }
.sigil-markdown-link { text-decoration: underline }
.sigil-markdown-strike { strikethrough: true }

/*
 * and which form of a link takes space, by the level the renderer draws at.
 * A link in a view holds both: the words as a hyperlink, and the words with the
 * URL in parentheses after them. At level 0 no escape sequence is written, so the
 * hyperlink goes nowhere and the URL is what says where the link points -- which
 * the level the *view* was built at cannot say, because a view is built before the
 * renderer that draws it (SIG-644). A layout choice and not a look, so an
 * exception rather than a role.
 */
@media (color-level: 0) {
  .sigil-markdown-hyperlinked { display: none }
}
.sigil-markdown-url-bare { display: none }
@media (color-level: 0) {
  .sigil-markdown-url-bare { display: flex }
}

/*
 * a panel
 *
 * The fifteenth declared exception to the role rule, and the one that is a layout
 * default and not a look: a panel is a region that fills its slot, so it grows. It
 * is here rather than in the component's props because a prop beats a sheet, and a
 * panel used as a card in a column has to be able to say it does not -- with
 * .card { flex-grow: 0 } as much as with props. The border's colour is not here: a
 * border colour is the theme's, and the default is the terminal's foreground.
 */
.sigil-panel { flex-grow: 1 }

/*
 * a treemap
 *
 * The sixteenth declared exception to the role rule, and the one keyed on a state
 * again, as the retired sixth was: a focused map's outline is green. The outline is
 * the current tile's, drawn in the map's border-color, and it is bright white
 * where nothing sets one -- so the focus is a colour, and only a colour, because a
 * thicker outline or a frame of box characters made the tiles inside jump. Not the
 * focus role, which is inverse and means nothing to a half-block outline; not
 * .sigil-success, which says a thing went well and is not a focus. Green because
 * the disk usage example's panels go green on :focus-within, so the map's focused
 * outline matches the panel it is in. A palette index, like every colour here, so
 * it is the user's own green and needs no light half. At colour level 0 there is
 * no colour to change, and a focused map looks like an unfocused one.
 */
.sigil-treemap:focus { border-color: green }

/*
 * the debug overlay
 *
 * One declaration, and it is a background rather than a colour: the pane is
 * position: fixed over the app's own content, and a box with no background
 * paints nothing in its empty cells -- so without this the app shows through
 * between the words and the pane is unreadable. Everything else in it draws in a
 * role, which is why there is nothing else here: a level is de-emphasis, a
 * warning or an error, and each of those already has exactly one site. An
 * ordinary console.log line draws in **no** role, because the ordinary case is
 * the default foreground -- so it is the one part of the pane a role rule does
 * not reach, and .sigil-debug-entry is the hook for it. (No backtick in this
 * comment, for the reason this file records: the sheet is a template literal,
 * and one here ends it twenty lines further down than the character that caused
 * it. Which is what happened while this sentence was being written.)
 *
 * Index 0 with a light half of index 7, which is the narrowest pair that works
 * on both: the text in the pane is the terminal's own default foreground, so
 * black behind it on a dark terminal and white behind it on a light one is in
 * both cases the background that foreground was chosen to be legible against.
 * No hex, for the reason every colour in this sheet is an index.
 *
 * It is transparent at colour level 0, which is degradation working rather than
 * a gap -- the same thing the panes demo records, where an overlay whose only
 * opacity is a background has none at level 0. What is left there is the pane's
 * border, which is box-drawing characters and survives, with the app's content
 * showing between the lines. The two ways to reach level 0 are a pipe, which has
 * no overlay to toggle, and a user who asked for no colour.
 */
.sigil-debug { background-color: black }

/*
 * a badge
 *
 * The fifth declared exception to the role rule -- the QR code's, below, is the
 * fourth, in the order they were added -- and the same declaration as the first:
 * inverse, which is .sigil-focus's too and means something else there. A badge is a few characters on a coloured
 * background, and the colour is the variant's role -- success, error, warn or
 * info -- so inverting a text that already has the role's colour puts that colour
 * behind it and the terminal's own background in front. That is the whole of how
 * a role becomes a background here, and it is why this sets no colour of its own:
 * a theme restyles a badge by restyling the role, and the neutral variant, which
 * carries no role, is the terminal's foreground inverted. A background colour
 * declared here instead would be a second place a theme had to be told about each
 * of the four.
 *
 * It has no effect at colour level 0, where attributes are dropped, which is why
 * the component draws brackets there instead of padding.
 */
.sigil-badge { inverse: true }

/*
 * and which of a badge's two forms takes space. A badge holds both: the label
 * padded with a column each side, which the inverse above paints, and the label
 * in brackets, which is what sets it apart where there is no inverse. Which
 * characters are drawn is content, and the level that decides it is the
 * renderer's rather than the one the badge was built at (SIG-644), so the sheet
 * chooses by @media (color-level: 0). Both are two columns, so which one is
 * shown moves nothing.
 */
.sigil-badge-bracketed { display: none }
@media (color-level: 0) {
  .sigil-badge-padded { display: none }
  .sigil-badge-bracketed { display: flex }
}

/*
 * a QR code
 *
 * The fourth declared exception to the role rule, and the only one in this sheet
 * that is a *pair*: a scanner expects dark modules on a light background, and a
 * terminal is usually light-on-dark, so a code drawn in the terminal's own
 * foreground is an inverted one -- which most modern readers take and some do
 * not. So the body paints both of its colours rather than borrowing either, and
 * neither of them is de-emphasis, a state or an accent, so no role could carry
 * them. Both are palette indices, which is the rule every colour here follows:
 * the basic sixteen are whatever the user's terminal theme says they are, and a
 * theme has to render text in black and in white, so whatever it renders them as
 * has the contrast a camera needs.
 *
 * It needs no light half, because the two colours are not read against the
 * terminal's background at all -- the background *is* one of them. And it has no
 * answer at level 0, where the colours are dropped: the component draws whichever
 * modules match the terminal's own foreground there instead, which on a dark
 * terminal is the light ones and on a light terminal is the dark ones -- so the
 * scheme is read along with the level and a pipe is not unconditionally inverted.
 * Which glyph is drawn is content, so a painted code carries the borrowed form as
 * well, in a box of its own, and the level block below swaps the two: the painted
 * body above level 0 and the borrowed box at 0. A code the caller inverted has no
 * borrowed form to swap to, so it wears the paint class and not the painted one. That is the renderer's own level
 * rather than the one the view was built at, so the two cannot disagree (SIG-629).
 *
 * Content, so a code that nobody pinned carries both polarities as two bodies and
 * the sheet shows the one that matches the scheme -- the dark one by default, and
 * the light one inside the media block below. That is the one place a tree can ask
 * what the scheme is *now* without a renderer to hand: setColorScheme() on the
 * renderer writes the media context, the restyle that follows is what swaps the bodies, and
 * nothing in the component listens. Four selectors that decide which form takes space,
 * and none is a look, which is why they are exceptions rather than a role.
 */
.sigil-qrcode-paint { color: black; background-color: white }
.sigil-qrcode-on-light { display: none }
.sigil-qrcode-borrowed { display: none }
@media (color-level: 0) {
  .sigil-qrcode-painted { display: none }
  .sigil-qrcode-borrowed { display: flex }
}

/*
 * And the light half, which is three rules now and was six declarations.
 *
 * Nearly nothing above needs one: every colour in this sheet is a palette index,
 * and the basic sixteen are whatever the user's terminal theme says they are -- so
 * a colour like cyan is one they already chose to be legible against their own
 * background. That rule is why this sheet has so little to fix, and it is also
 * exactly why an *app* or a *theme* needs the feature: a #666 somebody wants for
 * de-emphasis is legible on one background and invisible on the other, and nothing
 * about the sixteen helps there.
 *
 * What does not follow the theme is the dim attribute, which is the one declaration
 * here whose legibility depends on which way the background goes. SGR 2 is rendered
 * by blending the foreground *towards the background*, so on a dark terminal dim
 * grey sits on black and on a light one it sits on white -- and grey on white is
 * the unreadable parenthetical this feature was asked for. The light half carries
 * the de-emphasis on a palette index instead, so it is still the user's own colour
 * and it is still legible: gray is index 8, which a light theme renders dark
 * because it has to render *text* in it.
 *
 * The de-emphasis is one rule because de-emphasis is one role, and the overlay's
 * background is the second: that one is not a foreground at all, so no role could
 * carry it, and it is the only thing in this sheet that needs a different *index*
 * rather than a different attribute -- 0 behind the terminal's own default
 * foreground on a dark terminal and 7 on a light one.
 *
 * The text field's background is the third, and for the overlay's reason: it is a
 * background, and index 8 is a dark grey on a light terminal -- a slab of dark
 * under dark text. Index 7 is the light grey there. The field's placeholder is
 * .sigil-muted, and so is gray on that white.
 *
 * The de-emphasis was six declarations -- a hint, an answer,
 * a placeholder, a choice hint, a cipher cell and a help note, each saying the same
 * thing -- which is a rule said six times and therefore a rule that can be said
 * wrongly, and TOOLCHAIN_CSS said it zero times: the toolchain's own location
 * prefixes, entries and notes were dim in both schemes, which is grey on white in
 * the framework's own acceptance test. That is what a role buys over a convention.
 *
 * Conservative on purpose: the states, the accents and the bars are left alone,
 * because a palette colour is already the right answer for them and changing one
 * here would be inventing a problem to solve.
 *
 * No backtick and no dollar-brace anywhere in this string, because it is a template
 * literal: a backtick in a comment ends the sheet, which is a syntax error twenty
 * lines further down than the character that caused it.
 */
@media (prefers-color-scheme: light) {
  .sigil-muted { dim: false; color: gray }
  .sigil-debug { background-color: white }
  .sigil-text-field { background-color: white }
  .sigil-qrcode-on-dark { display: none }
  .sigil-qrcode-on-light { display: flex }
}

`;

/**
 * The framework's own sheet, parsed once.
 *
 * Once because a `Stylesheet` is frozen and a `Cascade` only reads it: parsing
 * it per spinner would be the same work per component per process, and there is
 * nothing about it that can differ between two callers.
 */
let framework: Stylesheet | undefined;

/**
 * The stylesheet every built-in is drawn with.
 *
 * @returns The sheet, at origin `framework`.
 */
export function frameworkSheet(): Stylesheet {
  framework ??= parseStylesheet(FRAMEWORK_CSS, { origin: 'framework' });
  return framework;
}

/**
 * The role a syntax token draws in, which is how a theme colours code without a
 * highlighter knowing a single colour.
 *
 * A highlighter names tokens and a component puts each on its cells as the class
 * `sigil-token-<token>` -- and, for the names here, the role beside it. **A role
 * rather than a declaration**, which is the rule the framework sheet keeps
 * everywhere: a declaration two built-ins share lives on a role, and the component
 * class beside it is the narrower hook. So a keyword is the accent because a theme
 * that recoloured the accent meant it, `.sigil-token-keyword` is there for a sheet
 * that wants keywords alone, and nothing here is a rule in `FRAMEWORK_CSS`.
 *
 * Seven are the names every highlighter emits under one spelling or another, each
 * in the role that reads right for it -- de-emphasis for a comment, the error role
 * for what the highlighter could not parse. The rest are what `highlightCode()`
 * emits beyond them, each in the role of the thing it is most like: a `constant` and
 * a `number` are both literal values, a `regexp` is a string, a `property` and a
 * `link` are names to look at, `code` is drawn as markdown draws code, `heading`
 * and `meta` are bold, and a patch's lines are the diff view's own roles -- added,
 * removed, and a hunk header. Anything else, Markdown's `emphasis` and `strong`
 * among them, is a hook with no default.
 *
 * A `Map`, for the reason a registry's lookup table is null-prototype: a token
 * is a name an app chose, and `constructor` reads back truthy off a plain object.
 */
export const TOKEN_ROLE: ReadonlyMap<string, string> = new Map([
  ['comment', 'sigil-muted'],
  ['function', 'sigil-heading'],
  ['invalid', 'sigil-error'],
  ['keyword', 'sigil-accent'],
  ['number', 'sigil-info'],
  ['string', 'sigil-success'],
  ['type', 'sigil-warn'],
  // what highlightCode() emits beyond the seven
  ['code', 'sigil-accent'],
  ['constant', 'sigil-info'],
  ['deleted', 'sigil-error'],
  ['heading', 'sigil-heading'],
  ['hunk', 'sigil-info'],
  ['inserted', 'sigil-success'],
  ['link', 'sigil-accent'],
  ['meta', 'sigil-heading'],
  ['property', 'sigil-accent'],
  ['regexp', 'sigil-success'],
  ['variable', 'sigil-warn'],
]);

/**
 * A theme, from its source.
 *
 * @param css - The rules.
 * @returns The sheet, at origin `theme`.
 */
export function parseTheme(css: string): Stylesheet {
  return parseStylesheet(css, { origin: 'theme' });
}

/** What everything that draws a built-in accepts, for restyling it. */
export interface ThemeOptions {
  /**
   * Extra rules, at origin `app`, which beat both the defaults and the theme.
   *
   * For a caller that has sheets of its own already parsed. Source text is read
   * as an app sheet too, since that is where a rule somebody wrote by hand
   * belongs.
   */
  sheets?: readonly (Stylesheet | string)[];
  /**
   * A theme: rules at origin `theme`, over the framework's defaults and under
   * the app's own.
   */
  theme?: Stylesheet | string;
}

/**
 * What everything that draws a built-in accepts, for restyling it and for
 * saying how much colour the destination can render.
 *
 * The two go together because they are the two halves of "what does this look
 * like": the sheets say what colour something is and the level says how much of
 * that survives. A caller that has neither gets the framework's defaults at
 * whatever the process's own styler detected.
 */
export interface StyledOptions extends ThemeOptions {
  /**
   * Whether the output is read against a light background or a dark one.
   *
   * Defaults to what the environment knew -- `SIGIL_COLOR_SCHEME`, then
   * `COLORFGBG` -- and to dark when it knew nothing. A built-in drawn through
   * `mountLive()` has this refined by an OSC 11 reply where the app called
   * `Renderer.detect()`; a built-in printed as a string does not, because a string
   * being built has no screen to ask about.
   */
  colorScheme?: ColorScheme;
  /**
   * The styler whose colour level to draw at. Defaults to the process's.
   *
   * Only the level is read. Colour is a stylesheet's now, so what is left of an
   * `Ansi` here is the one thing it answers that the cascade cannot work out.
   */
  ansi?: Ansi;
  /** How much colour to resolve for. Defaults to the styler's level. */
  colorLevel?: ColorLevel;
  /**
   * Whether animations run. Defaults to `SIGIL_REDUCED_MOTION`, else nothing
   * said -- and a built-in drawn through `mountLive()` has the renderer answer
   * for the terminal on top of that, since whether there is a screen to animate
   * on is not something a cascade can know.
   */
  reducedMotion?: ReducedMotion;
}

/**
 * The cascade a built-in draws itself through.
 *
 * Built per call rather than cached, because the sheets differ per call and a
 * `Cascade` holds a bucket index over the ones it was given. What is cached is
 * the parse, which is the part that costs anything.
 *
 * @param opts - The theme and any app sheets.
 * @returns The cascade: framework defaults, then the theme, then the app's.
 */
export function themedCascade(opts: StyledOptions = {}): Cascade {
  const sheets: Stylesheet[] = [frameworkSheet()];

  if (opts.theme !== undefined) {
    sheets.push(typeof opts.theme === 'string' ? parseTheme(opts.theme) : opts.theme);
  }

  for (const sheet of opts.sheets ?? []) {
    sheets.push(typeof sheet === 'string' ? parseStylesheet(sheet) : sheet);
  }

  // the media context is set here rather than left at `DEFAULT_MEDIA`, because
  // this is the one place every built-in's cascade comes from and the scheme is
  // free to learn: an environment read, no round trip, available before anything
  // mounts. Without it `table()` and the help screen would resolve the sheet above
  // at the frozen default and a light terminal would get the dark half, which is
  // the bug this feature is for arriving through the door nobody watched
  return new Cascade(sheets, {
    ...DEFAULT_MEDIA,
    colorScheme: opts.colorScheme ?? schemeFromEnv() ?? DEFAULT_MEDIA.colorScheme,
    // the same reasoning one feature along, and the terminal is deliberately not
    // in it: this call is reached by `renderToString()` as well as by a mount,
    // and a string render has no terminal to ask about. `render()` is where the
    // screen joins the chain
    reducedMotion: opts.reducedMotion ?? forcedMotion() ?? DEFAULT_MEDIA.reducedMotion,
  });
}

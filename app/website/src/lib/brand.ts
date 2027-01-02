/**
 * The brand's colours, for the places CSS cannot reach: an `ImageResponse`
 * (satori has no cascade and no `var()`), a PNG, a standalone SVG.
 *
 * `globals.css` is where a colour is declared. These are copies of its
 * tokens, named for the token they copy, and `test/brand-assets.test.ts` reads
 * the stylesheet and fails if one of them has moved on its own.
 */

/** `--color-bg`: the page, and the social card. */
export const BG = '#0d0915';

/** `--color-terminal`: the ground under the avatar and the app icons. */
export const ICON_GROUND = '#0c0718';

/** `--color-brand`: the seal. */
export const BRAND = '#ff2d95';

/** `--color-brand-fg`: text on `BRAND`. */
export const BRAND_FG = '#1a0210';

/** `--color-fg-strong`: the wordmark on a dark ground. */
export const FG_STRONG = '#f4f2f8';

/** `--color-fg`: text where there is no stylesheet. */
export const FG = '#edebf3';

/** `--color-muted`: secondary text on the card. */
export const MUTED = '#ab9dc9';

/**
 * The wordmark on a light ground (GitHub's light README, `#f6f5f9`). The site
 * has no light theme, so this is not a token; it is SIG-102's value for it.
 */
export const INK = '#17161d';

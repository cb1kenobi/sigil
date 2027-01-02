import { n as ElementProps, t as Element } from "./index-3696d4eb.mjs";
import { t as BorderAlign } from "./border-label-9cc9e457.mjs";
import { t as NoteBorder } from "./note-eb34c5dc.mjs";
/** A label: the text, or a function that says it and is re-read when what it reads changes. */
type PanelLabel = string | (() => string);
interface PanelProps {
  /**
   * Draw the border with ASCII only. Defaults to what `unicodeSupported()` says,
   * which is the rule `note()` and the modal keep.
   */
  ascii?: boolean;
  /** Set into the top border at its right end. Dropped first where the border is narrow. */
  annotation?: PanelLabel;
  /** The border's character set. Defaults to `round`, or `ascii` where `ascii` says so. */
  border?: NoteBorder;
  /** Extra classes for the panel, beside `sigil-panel`. */
  class?: string;
  /** The content, for a template, which passes it here rather than as arguments. */
  children?: Element | readonly Element[];
  /** Set into the bottom border at its left end. */
  footer?: PanelLabel;
  /** Set into the bottom border at its right end. Dropped first where the border is narrow. */
  footerAnnotation?: PanelLabel;
  /** The panel's own props: a size, a margin, a flex factor. They win over the defaults. */
  props?: ElementProps;
  /** Set into the top border. */
  title?: PanelLabel;
  /** Where the title sits in the top border. Defaults to `left`. */
  titleAlign?: BorderAlign;
}
/**
 * Builds a panel.
 *
 * It grows to fill its slot, as a panel in a layout nearly always means to. That is
 * a rule in the framework sheet (`.sigil-panel { flex-grow: 1 }`), so a stylesheet
 * says otherwise as well as `props: { 'flex-grow': 0 }` does -- a panel used as a card
 * in a column is `.card { flex-grow: 0 }`.
 *
 * @param props - The labels, the border, and the host's own props.
 * @param children - What goes inside.
 * @returns The panel.
 */
declare function Panel(props?: PanelProps, ...children: Element[]): Element;
export { PanelLabel as n, PanelProps as r, Panel as t };
import { r as ElementPropsWithout, t as Element } from "./index-3696d4eb.mjs";
import { C as State } from "./index-309d18b2.mjs";
import { t as MarkdownOptions } from "./markdown-3071989a.mjs";
interface MarkdownViewerProps extends Omit<MarkdownOptions, "stream" | "width"> {
  /** The host box's own props: the height it is given, a border, a class. */
  props?: ElementPropsWithout<"onKey" | "onMouse">;
  /** Whether to draw a scrollbar. Defaults to `true`. */
  scrollbar?: boolean;
  /**
   * The Markdown to draw, or `undefined` for nothing.
   *
   * Anything with a `get()` -- a `State`, a `Computed` -- or a function is read
   * inside an effect, so the viewer reads the document again when it changes. It
   * keeps its place when it does: the piece at the top of the view stays at the
   * top, where it is still in the new document, and the heights it has measured
   * for the pieces that did not change are kept.
   */
  source: string | undefined | {
    get(): string | undefined;
  } | (() => string | undefined);
  /**
   * Stay on the end of the document, the way `ScrollBox`'s `tail` does.
   *
   * While the reader is at the bottom, a document that grows keeps the bottom in
   * view: a streamed reply, a log written as Markdown. Scrolling up stops following,
   * so what is being read stays where it is while text arrives below it, and reaching
   * the end again resumes. `true` follows from the start. A `State` is whether the
   * viewer is following now: it is written as the reader scrolls, and writing `true`
   * goes to the end and follows while `false` stops.
   *
   * The end it follows is the document's, and not the end of what has been drawn:
   * see "A Markdown viewer" in `AGENTS.md`.
   */
  tail?: boolean | State<boolean>;
}
/**
 * Builds the viewer.
 *
 * @param props - The document, and what a `markdownView()` and a scroll box take.
 * @returns The scroll box, which takes the focus to scroll with the keys.
 */
declare function MarkdownViewer(props: MarkdownViewerProps): Element;
export { MarkdownViewerProps as n, MarkdownViewer as t };
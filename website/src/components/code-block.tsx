import { CopyButton, type CopyEvent } from '@/components/copy-button';
import { highlight } from '@/lib/highlight';

export interface CodeBlockProps {
  /** The code, exactly as it is copied. */
  readonly code: string;
  /** What copying it sends, when it is not `command_copied`. */
  readonly event?: CopyEvent;
  /** The fence's language, which decides the highlighting. */
  readonly lang?: string;
  /** What the title bar names: `src/index.ts`. Defaults to the language. */
  readonly title?: string;
}

/**
 * A file: source code, highlighted at build time, with its name and a copy
 * button in a title bar.
 *
 * The same window as a `TerminalBlock`, told apart by what it says: a file name
 * for its label where a terminal has a directory, a shell and a size, and source
 * in `fg-code` with no prompt in it.
 *
 * The body is a `<pre>` with newlines, which is what a file is; it is the
 * terminal that needs one element per row. It scrolls sideways **inside** the
 * block and is focusable, so a keyboard can scroll it too, and the page never
 * does.
 */
export function CodeBlock({ code, event, lang, title }: CodeBlockProps) {
  const lines = highlight(code, lang);
  const name = title ?? lang;

  return (
    <figure aria-label={name ?? 'Code'} className="window mt-5" data-copy-block="">
      <div className="window-bar justify-between">
        <span className="window-label min-w-0 truncate">{name ?? 'code'}</span>
        <CopyButton
          event={event}
          label={title ? `Copy ${title}` : 'Copy the code'}
          language={lang}
          location="code_block"
          text={code}
        />
      </div>
      <pre
        // a region that scrolls is reachable by keyboard only if it can be
        // focused; the figure's label is what names it
        className="overflow-x-auto px-5 pt-[18px] pb-[22px] font-mono text-code text-fg-code focus-visible:-outline-offset-2"
        data-copy-body=""
        tabIndex={0}
      >
        <code>
          {lines
            ? lines.map((line, at) => (
                // keyed by position, which is stable: the lines never reorder
                <span key={at}>
                  {line.map((token, index) =>
                    token.color || token.italic ? (
                      <span
                        className={token.italic ? 'italic' : undefined}
                        key={index}
                        style={token.color ? { color: token.color } : undefined}
                      >
                        {token.text}
                      </span>
                    ) : (
                      token.text
                    )
                  )}
                  {at < lines.length - 1 ? '\n' : null}
                </span>
              ))
            : code}
        </code>
      </pre>
    </figure>
  );
}

import { Fragment } from 'react';

/**
 * A demo's sentence, with the code in backticks set as code.
 *
 * A header comment is Markdown and its first paragraph goes where a plain string is
 * wanted -- a lede, a card -- so the one thing in it that would otherwise show as
 * punctuation is the backtick pair. Nothing else of Markdown is read here.
 *
 * @param props.text - The sentence as the file wrote it.
 */
export function InlineCode({ text }: { text: string }) {
  return text.split('`').map((part, at) =>
    at % 2 === 1 ? (
      // eslint-disable-next-line react/no-array-index-key -- the parts are in a fixed order
      <code className="rounded-[4px] bg-surface-2 px-1 font-mono text-[0.88em]" key={at}>
        {part}
      </code>
    ) : (
      // eslint-disable-next-line react/no-array-index-key -- the parts are in a fixed order
      <Fragment key={at}>{part}</Fragment>
    )
  );
}

import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * The words of a demo's header comment, below its first sentence.
 *
 * Written as Markdown -- backticks, bold, a dashed list -- because that is how the
 * comment was written, and drawn with the docs' prose styling. A paragraph here is
 * the file's own: nothing about a demo is written on the site, so the page cannot
 * disagree with the file it shows.
 *
 * @param props.text - The prose, as Markdown.
 */
export function DemoProse({ text }: { text: string }) {
  return (
    <div className="prose-sigil min-w-0 max-w-[44rem]">
      <Markdown remarkPlugins={[remarkGfm]}>{text}</Markdown>
    </div>
  );
}

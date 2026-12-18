import { CORPORA, corpusForSegment, corpusSegment } from '@/lib/corpora';
import { corpusTxt } from '@/lib/llms';
import { CORPUS_CACHE_CONTROL } from '@/lib/markdown-copy';

/**
 * One area's docs in one file, `/llms-full/<id>.txt` (SIG-1269).
 *
 * `/llms-full.txt` lists them. Which pages are in which and why there is more
 * than one is `lib/corpora.ts`.
 *
 * ## The `.txt` is in the segment
 *
 * Next matches a whole segment and not a part of one, so there is no
 * `[corpus].txt`: the segment is `cli.txt`, `generateStaticParams()` names each
 * as it is spelled, and `corpusForSegment()` reads the id back off it.
 * Prerendered like the other corpus routes, and `dynamicParams = false` so a
 * segment that is not a corpus is a 404 at the router.
 */

export const dynamic = 'force-static';

export const dynamicParams = false;

export function generateStaticParams() {
  return CORPORA.map((corpus) => ({ corpus: corpusSegment(corpus.id) }));
}

export async function GET(_request: Request, ctx: RouteContext<'/llms-full/[corpus]'>) {
  const { corpus } = await ctx.params;
  const id = corpusForSegment(corpus);

  if (id === undefined) {
    return new Response('Not found.\n', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }

  return new Response(corpusTxt(id), {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': CORPUS_CACHE_CONTROL,
    },
  });
}

import { llmsFullTxt } from '@/lib/llms';
import { CORPUS_CACHE_CONTROL } from '@/lib/markdown-copy';

/**
 * The list of the docs' full-text corpora, one per area (SIG-267, SIG-1269).
 *
 * It was every page in one file, and was too large for an agent to read whole;
 * the address still answers, with the corpora and what each is for. They are at
 * `/llms-full/<id>.txt`, and `lib/llms.ts` says why this is a list. On every
 * host and static for the reason `llms.txt` is; see that route.
 */

export const dynamic = 'force-static';

export function GET() {
  return new Response(llmsFullTxt(), {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': CORPUS_CACHE_CONTROL,
    },
  });
}

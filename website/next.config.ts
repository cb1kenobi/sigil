import type { NextConfig } from 'next';

/**
 * `<path>.md` beside `<path>`, for the machine-readable corpus (SIG-267).
 *
 * Ported from titaniumsdk.com (TI-57). A `route.ts` may not share a segment
 * with a `page.tsx`, and `/docs/[slug]` is a page, so nothing can be filed at
 * `/docs/parser.md`. These map the suffix onto `app/md/[...path]`, and
 * `src/proxy.ts` refuses anything that arrived at the destination directly, so
 * each document keeps one address.
 *
 * `beforeFiles` rather than `afterFiles`: the docs routes declare
 * `dynamicParams = false`, and an `afterFiles` rewrite is consulted after
 * static files but before dynamic routes, which is fine in principle. The
 * earlier hook is used because it does not depend on that ordering staying
 * true.
 *
 * Two rules rather than one pattern with an optional tail: `/reference.md` has
 * no separator to make optional, and a regex that tried to cover both would be
 * the kind of thing nobody can safely edit later.
 */
const markdownSuffix = [
  { source: '/:root(docs|reference).md', destination: '/md/:root' },
  { source: '/:root(docs|reference)/:path*.md', destination: '/md/:root/:path*' },
];

/**
 * Sent with every page and file, since the host in front of the site adds none (SIG-271).
 *
 * `includeSubDomains` and `preload` are left off: `.dev` is preloaded by the
 * browsers as a whole, so they would add nothing. There is no
 * `Content-Security-Policy` yet, because Next writes inline scripts into every
 * page and a policy has to be tried against all of them.
 */
const securityHeaders = [
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
];

const unusedByServer = [
  '../node_modules/.pnpm/@img+*/**/*',
  '../node_modules/.pnpm/sharp@*/**/*',
  '../packages/sigil/registry/**/*',
  '../packages/sigil/src/**/*',
  '../packages/sigil/test/**/*',
];

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,

  /**
   * Nothing here uses `next/image`, and the optimizer is otherwise a public
   * `/_next/image` that resizes and caches on request (SIG-1413).
   */
  images: { unoptimized: true },

  /**
   * `.next/standalone` is a server with only the files it needs, which is what
   * `.github/workflows/website.yml` deploys. What is left out below is traced and
   * never read: `sharp` is the image optimizer's, which is off, and the pages made
   * from the runtime package are all written at build time.
   */
  output: 'standalone',
  outputFileTracingExcludes: {
    '/*': unusedByServer,
    'next-server': unusedByServer,
  },

  /**
   * `/docs` is not a page, it is the docs: the first guide is where it goes.
   * Temporary rather than permanent, because what is first is a decision that
   * moves (the components and About pages are on their way) and a browser
   * keeps a 308 for good.
   */
  async redirects() {
    return [{ source: '/docs', destination: '/docs/getting-started', permanent: false }];
  },

  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },

  async rewrites() {
    return { beforeFiles: markdownSuffix, afterFiles: [], fallback: [] };
  },
};

export default nextConfig;

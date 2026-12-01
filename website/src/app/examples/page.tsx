import { Breadcrumb } from '@/components/breadcrumb';
import { Glow } from '@/components/glow';
import { RecordingPlayer } from '@/components/recording-player';
import {
  exampleRepoPath,
  GALLERY,
  GALLERY_HREF,
  GALLERY_LEDE,
  recordingHref,
  startCommand,
} from '@/lib/gallery';
import { type Recording, recordings } from '@/lib/gallery-data';
import { pageMetadata } from '@/lib/seo';
import { repoFileUrl } from '@/lib/site';

export const metadata = pageMetadata({
  path: GALLERY_HREF,
  title: 'Examples',
  description: GALLERY_LEDE,
});

/**
 * `/examples`: a recording of every full-screen example (SIG-298).
 *
 * An example is interactive, so it cannot run on a page, and what a page can do
 * is play what it did: each section is one scripted session, recorded on the
 * testing terminal and committed under `public/recordings/`. A recording that no
 * longer matches its example fails `packages/cli/test/recordings.test.ts`, so
 * what plays here is what the example draws.
 *
 * Outside the `(sidebar)` group, like the components index: a gallery is a page
 * of its own and not a step in the docs' reading order. The page is made at build
 * time, and each recording is fetched only when its section is about to be seen
 * (`RecordingPlayer`).
 */
export default function Examples() {
  const sizes = recordings();

  return (
    <div className="relative flex flex-1 flex-col">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[460px]">
        <Glow alpha={0.24} at="20% 0%" size="40% 70%" variant="radial" />
      </div>

      <div className="layout-page relative flex flex-col gap-14 pt-16 pb-24">
        <div className="flex flex-col gap-5">
          <Breadcrumb crumbs={[{ label: 'Examples' }]} />
          <h1 className="text-[40px] leading-[1.05] tracking-[-0.03em] sm:text-page-wide">
            Examples
          </h1>
          <p className="lede max-w-[40em] text-[18px]">{GALLERY_LEDE}</p>
        </div>

        {GALLERY.map((entry) => {
          // `recordings()` throws for a missing file, so there is always one
          const size = sizes.get(entry.slug) as Recording;

          return (
            <section
              aria-labelledby={`${entry.slug}-title`}
              className="flex scroll-mt-24 flex-col gap-5"
              id={entry.slug}
              key={entry.slug}
            >
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-line pb-3.5">
                <h2 className="font-mono text-docs-h2" id={`${entry.slug}-title`}>
                  {entry.title}
                </h2>
                <p className="text-[15px] text-muted">Written in {entry.syntax}</p>
              </div>
              <p className="max-w-[44em] text-[16px] text-fg-body">{entry.blurb}</p>
              <RecordingPlayer
                columns={size.columns}
                label={`A recording of the ${entry.title} example`}
                poster={entry.poster}
                rows={size.rows}
                src={recordingHref(entry.slug)}
              />
              <p className="flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-muted">
                <code className="font-mono">{startCommand(entry.slug)}</code>
                <a
                  className="text-link hover:text-white"
                  href={repoFileUrl(exampleRepoPath(entry.slug))}
                  rel="noreferrer"
                  target="_blank"
                >
                  Source on GitHub
                </a>
              </p>
            </section>
          );
        })}
      </div>
    </div>
  );
}

import { PageHead } from '@/components/page-head';
import { RecordingPlayer } from '@/components/recording-player';
import { TerminalBlock } from '@/components/terminal-block';
import { type FeatureScreen, featureScreen } from '@/lib/feature-screens';
import {
  FEATURE_GROUPS,
  FEATURED_EXAMPLE,
  FEATURED_EXAMPLE_HREF,
  FEATURES_HREF,
  FEATURES_LEDE,
  type FeatureGroupId,
} from '@/lib/features';
import { recordingHref } from '@/lib/gallery';
import { type Recording, recordings } from '@/lib/gallery-data';
import { pageMetadata } from '@/lib/seo';
import Link from 'next/link';

export const metadata = pageMetadata({
  path: FEATURES_HREF,
  title: 'Features',
  description: FEATURES_LEDE,
});

/** What a group looks like when it runs: a recording for the terminal UI, and a captured screen for the rest. */
function Proof({ id }: { id: FeatureGroupId }) {
  if (id === 'terminal-ui') {
    // `recordings()` throws for a missing file, so there is always one
    const { columns, poster, rows } = recordings().get(FEATURED_EXAMPLE) as Recording;
    return (
      <div className="min-w-0">
        <RecordingPlayer
          columns={columns}
          label={`A recording of the ${FEATURED_EXAMPLE} example`}
          poster={poster}
          rows={rows}
          src={recordingHref(FEATURED_EXAMPLE)}
        />
        <p className="mt-4 text-small text-muted">
          The{' '}
          <Link className="text-link underline hover:text-brand" href={FEATURED_EXAMPLE_HREF}>
            dashboard example
          </Link>
          , recorded from the real app.
        </p>
      </div>
    );
  }

  const screen: FeatureScreen = featureScreen(id);
  return (
    <div className="min-w-0 [&>figure]:mt-0">
      <TerminalBlock cwd={screen.cwd} label={screen.label} rows={screen.rows} wrap />
    </div>
  );
}

/**
 * `/features`: what sigil does, for a reader deciding whether it does what they need.
 *
 * Five groups and not one grid. Each opens with what it looks like when it runs, then lists its
 * features as text on a rule, each one a link to the page that documents it. The windows are for
 * what ran; a feature is not in a box.
 */
export default function Features() {
  return (
    <div className="flex flex-1 flex-col">
      <PageHead crumbs={[{ label: 'Features' }]}>
        <h1 className="text-[40px] leading-[1.05] sm:text-page-wide">Features</h1>
        <p className="lede-docs max-w-[40em]">{FEATURES_LEDE}</p>
        <nav aria-label="Feature groups" className="mt-2">
          <ul className="flex flex-wrap gap-x-6 gap-y-2 font-mono text-[14px]">
            {FEATURE_GROUPS.map((group) => (
              <li key={group.id}>
                <a className="text-link hover:text-brand" href={`#${group.id}`}>
                  {group.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </PageHead>

      <div className="layout-page flex flex-col gap-20 pt-14 pb-28 sm:gap-28 sm:pt-20">
        {FEATURE_GROUPS.map((group) => (
          <section
            aria-labelledby={`${group.id}-title`}
            className="flex scroll-mt-24 flex-col gap-12"
            id={group.id}
            key={group.id}
          >
            <div className="grid grid-cols-1 items-start gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)]">
              <div className="flex min-w-0 flex-col gap-4">
                <h2 className="text-[34px] leading-[1.05] sm:text-section" id={`${group.id}-title`}>
                  {group.title}
                </h2>
                <p className="lede max-w-[26em]">{group.blurb}</p>
              </div>
              <Proof id={group.id} />
            </div>
            <ul className="grid grid-cols-1 gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
              {group.features.map((feature) => (
                <li className="flex border-t border-line" key={feature.title}>
                  <Link className="group flex w-full flex-col gap-1.5 py-5" href={feature.href}>
                    <span className="text-[17px] font-semibold text-link group-hover:text-brand">
                      {feature.title}
                    </span>
                    <span className="text-[15px] leading-[1.5] text-fg-body">{feature.body}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

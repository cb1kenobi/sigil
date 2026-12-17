import { Breadcrumb } from '@/components/breadcrumb';
import { CodeBlock } from '@/components/code-block';
import { DemoProse } from '@/components/demo-prose';
import { Glow } from '@/components/glow';
import { InlineCode } from '@/components/inline-code';
import { RecordingPlayer } from '@/components/recording-player';
import { TerminalBlock } from '@/components/terminal-block';
import {
  demoCapture,
  demoEntry,
  demos,
  demosIn,
  demoSession,
  sessionHref,
  type Demo,
} from '@/lib/demo-data';
import { demoHref, demoRepoPath, demoTitle, FOLDERS, plainSentence, runCommand } from '@/lib/demos';
import { GALLERY_HREF } from '@/lib/gallery';
import { pageMetadata } from '@/lib/seo';
import { sgrRows } from '@/lib/sgr';
import { repoFileUrl } from '@/lib/site';
import { commandRow, tighten, type Row } from '@/lib/terminal-rows';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

/**
 * One page per demo, from the files under `demos/` (SIG-272).
 *
 * A demo is a file that explains itself, so this is made of the file: its header
 * comment is the words, its text is the source, and what it printed -- when it was
 * run, with the colour the site draws -- is the output. Nothing about a demo is
 * written on the site, which is also why a demo with no header fails the build rather
 * than getting a page with nothing on it. `dynamicParams` is off so that a name
 * that is not a demo is a 404.
 *
 * Outside the `(sidebar)` group, like the gallery: it is a page of its own and not a
 * step in the docs' reading order.
 */
export const dynamicParams = false;

export function generateStaticParams() {
  return demos().map((demo) => ({ folder: demo.folder, name: demo.name }));
}

export async function generateMetadata({
  params,
}: PageProps<'/examples/[folder]/[name]'>): Promise<Metadata> {
  const { folder, name } = await params;
  const demo = demoEntry(folder, name);

  return demo
    ? pageMetadata({
        path: demoHref(demo.folder, demo.name),
        title: `${demoTitle(demo.name)} · ${FOLDERS.find((it) => it.slug === demo.folder)?.title ?? demo.folder}`,
        description: plainSentence(demo.sentence),
      })
    : {};
}

/** A section of the page, with an `h2`. */
function Section({ children, id, title }: { children: ReactNode; id: string; title: string }) {
  return (
    <section aria-labelledby={id} className="mt-12">
      <h2 className="scroll-mt-24 text-docs-h2 text-fg-strong" id={id}>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** A screen as rows. */
function screenRows(output: string): Row[] {
  return tighten(sgrRows(output));
}

/** A dim row: a note the block makes about its own output, which the demo did not print. */
function noteRow(text: string): Row {
  return { spans: [{ className: 'text-dim', text }] };
}

/**
 * What the demo printed, as a terminal: the command, stdout, and stderr under a note where it wrote any.
 *
 * The two streams were piped separately, so the order they interleaved in is not known and stdout comes
 * first; the note says which is which.
 */
function outputRows(demo: Demo): Row[] {
  const { code, screen, stderr } = demoCapture(demo);

  return [
    commandRow(runCommand(demo.folder, demo.name)),
    ...(screen ? screenRows(screen) : []),
    ...(stderr ? [noteRow('# stderr'), ...screenRows(stderr)] : []),
    ...(code === 0 ? [] : [noteRow(`# exit code ${code}`)]),
  ];
}

/** A command a header lists: the command, and the note beside it where there is one. */
function listedRow(line: string): Row {
  const at = line.search(/\s+(?:<-|#\s)/u);
  if (at === -1) {
    return commandRow(line, false);
  }
  return {
    command: line.slice(0, at),
    spans: [
      { className: 'text-dim', text: '$ ' },
      { text: line.slice(0, at) },
      { className: 'text-dim', text: line.slice(at) },
    ],
  };
}

export default async function DemoPage({ params }: PageProps<'/examples/[folder]/[name]'>) {
  const { folder: folderSlug, name } = await params;
  const demo = demoEntry(folderSlug, name);

  if (!demo) {
    notFound();
  }

  const folder = FOLDERS.find((it) => it.slug === demo.folder);
  const session = demoSession(demo);
  const run = runCommand(demo.folder, demo.name);
  const path = demoRepoPath(demo.folder, demo.name);
  // the commands the header lists, less the one this page already gives
  const listed = demo.commands.filter((command) => command !== run);
  const siblings = demosIn(demo.folder);

  return (
    <div className="relative flex flex-1 flex-col">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[460px]">
        <Glow alpha={0.24} at="20% 0%" size="40% 70%" variant="radial" />
      </div>

      <div className="layout-page relative pt-16 pb-24">
        <div className="max-w-[820px]">
          <Breadcrumb
            crumbs={[
              { label: 'Examples', href: GALLERY_HREF },
              { label: folder?.title ?? demo.folder, href: `${GALLERY_HREF}#demos-${demo.folder}` },
              { label: demoTitle(demo.name) },
            ]}
          />

          <h1 className="mt-5 font-mono text-[30px] leading-[1.1] font-bold tracking-[-0.02em] break-words text-fg-strong sm:text-[44px]">
            {demoTitle(demo.name)}
          </h1>
          <p className="lede-docs mt-5 max-w-[40em]">
            <InlineCode text={demo.sentence} />
          </p>
          <p className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-muted">
            <code className="font-mono">{path}</code>
            <a
              className="text-link hover:text-white"
              href={repoFileUrl(path)}
              rel="noreferrer"
              target="_blank"
            >
              Source on GitHub
            </a>
          </p>

          {demo.prose ? (
            <Section id="what" title="What it shows">
              <div className="mt-4">
                <DemoProse text={demo.prose} />
              </div>
            </Section>
          ) : null}

          <Section id="run" title="Run it">
            <p className="mt-3 text-[15px] leading-[1.6] text-fg-body">
              The demos import the built package, so build once from a clone of the repository.
            </p>
            <TerminalBlock
              cwd="~/sigil"
              label={`How to run ${path}`}
              language="sh"
              rows={[commandRow('pnpm build', false), commandRow(run, false)]}
            />
            {listed.length > 0 ? (
              <>
                <p className="mt-5 text-[15px] leading-[1.6] text-fg-body">
                  The header of the file lists these as well:
                </p>
                <TerminalBlock
                  cwd="~/sigil"
                  label={`More ways to run ${path}`}
                  language="sh"
                  rows={listed.map(listedRow)}
                />
              </>
            ) : null}
          </Section>

          <Section id="output" title={session ? 'In a terminal' : 'What it prints'}>
            {session ? (
              <>
                <p className="mt-3 mb-4 text-[15px] leading-[1.6] text-fg-body">
                  This one needs a terminal: it reads keys or the mouse. The recording is the real
                  demo, driven by a script and played back; the screens in it are the ones it drew.
                </p>
                {/* the player draws a few dozen pixels taller than the box it reserves, so what follows is held clear of it */}
                <div className="pb-12">
                  <RecordingPlayer
                    columns={session.columns}
                    label={`A recording of ${path}`}
                    poster={session.poster}
                    rows={session.rows}
                    src={sessionHref(demo)}
                  />
                </div>
                <p className="text-[15px] leading-[1.6] text-fg-body">
                  Without a terminal it says so and stops:
                </p>
              </>
            ) : (
              <p className="mt-3 text-[15px] leading-[1.6] text-fg-body">
                What the demo wrote when it was run with its output piped, which is how the demos
                are tested.
              </p>
            )}
            <TerminalBlock
              cwd="~/sigil"
              label={`What ${run} printed`}
              language="sh"
              rows={outputRows(demo)}
            />
          </Section>

          <Section id="source" title="Source">
            <CodeBlock code={demo.source.trimEnd()} lang="javascript" title={path} />
          </Section>

          {siblings.length > 1 ? (
            <Section id="more" title={`More ${folder ? `in ${folder.title.toLowerCase()}` : ''}`}>
              <ul className="mt-4 grid gap-x-6 gap-y-1.5 font-mono text-[13px] sm:grid-cols-2">
                {siblings.map((sibling) => (
                  <li key={sibling.name}>
                    {sibling.name === demo.name ? (
                      <span aria-current="page" className="text-fg-strong">
                        {demoTitle(sibling.name)}
                      </span>
                    ) : (
                      <Link
                        className="text-link hover:text-white"
                        href={demoHref(sibling.folder, sibling.name)}
                      >
                        {demoTitle(sibling.name)}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

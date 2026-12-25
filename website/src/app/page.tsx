import { CodeBlock } from '@/components/code-block';
import { ComponentCard } from '@/components/component-card';
import { ExamplesPlayer } from '@/components/examples-player';
import { Halftone } from '@/components/halftone';
import { HeroPlayer } from '@/components/hero-player';
import { HomeScreen } from '@/components/home-screen';
import { InstallCommand } from '@/components/install-command';
import { TerminalBlock } from '@/components/terminal-block';
import { COMPONENTS_HREF } from '@/lib/components';
import { GALLERY_HREF } from '@/lib/gallery';
import {
  ACCESSIBLE_MODE_HREF,
  AGENT_SETUP_HREF,
  agentRows,
  COMMAND_FILES,
  DEPLOY_FILE,
  deploySource,
  GENERATED,
  heroRecording,
  HOME_COMPONENTS,
  HOME_FACTS,
  HOME_LEDE,
  homeExamples,
} from '@/lib/home';
import { jsonLd, pageMetadata, softwareSourceCode } from '@/lib/seo';
import Link from 'next/link';
import type { ReactNode } from 'react';

export const metadata = pageMetadata({ path: '/', description: HOME_LEDE });

/** The word in the lede a narrow column would break at its hyphen. */
const KEPT_WHOLE = 'full-screen';

/** Inline code on the agents band, where the docs' chip would be a box on a box. */
function Code({ children }: { children: ReactNode }) {
  return <code className="font-mono text-[0.9em] text-brand-soft">{children}</code>;
}

/** The heading and lede that open a section. */
function SectionIntro({
  children,
  id,
  title,
}: {
  children?: ReactNode;
  id: string;
  title: string;
}) {
  return (
    <div className="flex max-w-[720px] min-w-0 flex-col gap-5">
      <h2 className="text-[34px] leading-[1.05] sm:text-section" id={id}>
        {title}
      </h2>
      {children ? <p className="lede">{children}</p> : null}
    </div>
  );
}

/** A section's way on. */
const SECONDARY =
  'inline-flex h-[52px] items-center justify-center self-start bg-surface-2 px-7 text-[15px] font-bold text-fg-strong hover:bg-brand-soft hover:text-brand-fg';

const SECTION = 'layout-page flex flex-col gap-11 py-16 sm:py-24';

/** What sigil does for an agent, beside the command that shows it. */
const AGENT_NOTES: readonly { body: ReactNode; title: string }[] = [
  {
    body: (
      <>
        Add <Code>mcpCommand()</Code> and each one becomes a tool an agent can call.
      </>
    ),
    title: 'Your commands, over MCP',
  },
  {
    body: (
      <>
        <Code>sigil mcp</Code> lets an agent run one, press keys and read the screen.
      </>
    ),
    title: 'Full-screen apps, too',
  },
  {
    body: (
      <>
        <Code>sigil reference --skill</Code> writes it from your commands.
      </>
    ),
    title: 'A skill for your app',
  },
  {
    body: (
      <>
        Sigil ships its own skills, so an agent writes code for the version you have.{' '}
        <Link className="text-link underline hover:text-fg-strong" href={AGENT_SETUP_HREF}>
          Set up your agent
        </Link>
      </>
    ),
    title: 'Agents can build with it',
  },
];

/**
 * The home page: the framework, running; then what it does for an agent, for the
 * person writing the commands, and for the person using them.
 *
 * Every terminal on it is something the repository produced: the hero and the
 * examples are recordings (`packages/cli/test/recordings/`), the other screens are
 * captures (`src/transcripts/`), and the command is the one in the guide that
 * documents it. Nothing here is typed output. The page renders inside the layout's
 * `<main>`.
 */
export default function Home() {
  const [before, after] = HOME_LEDE.split(KEPT_WHOLE);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(softwareSourceCode()) }}
      />

      {/* The halftone runs up behind the header, which is clear until the page scrolls. */}
      <section aria-labelledby="hero-title" className="relative -mt-[65px] overflow-hidden">
        <Halftone variant="glow" />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[140px] bg-linear-to-b from-transparent to-bg"
        />
        <div className="layout-page relative grid grid-cols-1 items-center gap-11 pt-[113px] pb-14 min-[1121px]:grid-cols-[minmax(0,470px)_minmax(0,1fr)] min-[1121px]:pt-[124px] min-[1121px]:pb-[72px]">
          <div className="flex max-w-[680px] min-w-0 flex-col">
            <h1
              className="text-[clamp(40px,8vw,60px)] leading-none tracking-[-0.02em] min-[1121px]:text-[clamp(42px,3.65vw,53px)]"
              id="hero-title"
            >
              The terminal framework built for humans and AI agents.
            </h1>
            <p className="lede-hero mt-5 text-balance">
              {before}
              <span className="whitespace-nowrap">{KEPT_WHOLE}</span>
              {after}
            </p>
            <div className="mt-7 flex">
              <InstallCommand location="home-hero" package="cli" />
            </div>
            <ul
              aria-label="Highlights"
              className="mt-6 flex flex-wrap gap-x-2 gap-y-2 font-mono text-[12px] text-fg-body"
            >
              {HOME_FACTS.map((fact, i) => (
                <li className="flex gap-2" key={fact}>
                  {fact}
                  {i < HOME_FACTS.length - 1 ? (
                    <span aria-hidden="true" className="text-line-strong">
                      /
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
          <HeroPlayer
            {...heroRecording()}
            label="A full-screen sigil app: the sigil logo, sparklines, progress bars, a line chart, a data table and a bar chart"
          />
        </div>
      </section>

      <section aria-label="Examples" className="layout-page pt-2 pb-16 sm:pb-20">
        <ExamplesPlayer examples={homeExamples()} moreHref={GALLERY_HREF} />
      </section>

      <section aria-labelledby="agents-title" className="checkered my-6 bg-band">
        <div className={SECTION}>
          <SectionIntro id="agents-title" title="The same command works for people and agents.">
            In a terminal, it asks. With no terminal, it says which option to pass, and{' '}
            <Code>--json</Code> returns data instead of text.
          </SectionIntro>
          <div className="grid grid-cols-1 gap-9 lg:grid-cols-2 [&_figure]:h-full [&>div>div]:h-full">
            <div className="min-w-0 [&_.window-label]:bg-brand [&_.window-label]:text-brand-fg">
              <HomeScreen
                cwd="human"
                id="human"
                label="my-cli deploy, run by a person: it asks for the region, then to confirm"
                wrap
              />
            </div>
            <div className="min-w-0 [&_.window-label]:bg-term-yellow [&_.window-label]:text-brand-fg [&>figure]:mt-0">
              <TerminalBlock
                cwd="agent"
                label="my-cli deploy, run by an agent: it names the missing option, then returns JSON"
                rows={agentRows()}
                shell="no terminal"
                wrap
              />
            </div>
          </div>
          <div className="grid grid-cols-1 items-start gap-x-11 gap-y-12 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
            <div className="min-w-0 [&>figure]:mt-0">
              <CodeBlock code={deploySource()} lang="typescript" title={DEPLOY_FILE} />
            </div>
            <ul className="grid gap-7 sm:max-lg:grid-cols-2">
              {AGENT_NOTES.map((note) => (
                <li key={note.title}>
                  <h3 className="text-[19px] text-fg-strong">{note.title}</h3>
                  <p className="mt-1.5 text-base leading-[1.55] text-fg">{note.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section aria-labelledby="commands-title">
        <div className={SECTION}>
          <SectionIntro id="commands-title" title="Add a file. Get a command.">
            Your folder is your command tree. sigil handles the routing, parsing, types, help and
            completion, so what you write is the part that’s yours.
          </SectionIntro>
          <div className="grid grid-cols-1 gap-9 font-mono text-[14px] leading-[1.5] lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
            <div className="window">
              <div className="window-bar">
                <span className="window-label">src</span>
              </div>
              <ul className="divide-y divide-line-term px-5 py-2.5">
                {COMMAND_FILES.map((it) => (
                  <li
                    className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-3.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1.35fr)]"
                    key={it.file}
                  >
                    <span className="text-term-yellow" style={{ paddingLeft: it.depth * 22 }}>
                      {it.file}
                    </span>
                    <span className="font-bold text-fg-strong">{it.command}</span>
                    <span className="text-muted max-sm:hidden">{it.note}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="window">
              <div className="window-bar">
                <span className="window-label">generated</span>
              </div>
              <dl className="divide-y divide-line-term px-5 py-2.5">
                {GENERATED.map((it) => (
                  <div className="py-2.5" key={it.name}>
                    <dt className="font-bold text-brand">{it.name}</dt>
                    <dd className="text-fg-body">{it.what}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="components-title">
        <div className={SECTION}>
          <div className="flex flex-wrap items-end justify-between gap-7">
            <SectionIntro id="components-title" title="More than 80 terminal components.">
              From a single question to an app that fills the screen, with flexbox layout,
              stylesheets, signals, mouse and focus. Copy any component into your app and it’s
              yours.
            </SectionIntro>
            <Link className={SECONDARY} href={COMPONENTS_HREF}>
              All components
            </Link>
          </div>
          <ul className="grid grid-cols-1 gap-9 sm:grid-cols-2 lg:grid-cols-3">
            {HOME_COMPONENTS.map((slug) => (
              <li className="flex min-w-0" key={slug}>
                <ComponentCard size="home" slug={slug} />
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section aria-labelledby="cli-title">
        <div className="layout-page grid grid-cols-1 items-center gap-x-16 gap-y-11 py-16 sm:py-24 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <div className="flex min-w-0 flex-col gap-8">
            <SectionIntro id="cli-title" title="From new project to single executable.">
              The sigil command scaffolds the app, checks it, builds it into a bundle with no
              dependencies, and packages it as a binary people can just run.
            </SectionIntro>
            <Link className={SECONDARY} href="/reference">
              CLI reference
            </Link>
          </div>
          <HomeScreen cwd="~" id="cli" label="The sigil command's help screen" />
        </div>
      </section>

      <section aria-labelledby="a11y-title">
        <div className={`${SECTION} sm:pb-28`}>
          <SectionIntro id="a11y-title" title="Humans who use a screen reader, too.">
            With accessible mode on, each prompt asks on plain lines: the question, the choices,
            then one line of input.{' '}
            <a className="text-link underline hover:text-brand" href={ACCESSIBLE_MODE_HREF}>
              Read about accessible mode
            </a>
          </SectionIntro>
          <div className="grid grid-cols-1 gap-9 md:grid-cols-2 [&>*>figure]:h-full">
            <HomeScreen cwd="rendered" id="rendered" label="The prompt, rendered" wrap />
            <HomeScreen
              cwd="accessible"
              id="accessible"
              label="The prompt, in accessible mode"
              wrap
            />
          </div>
        </div>
      </section>
    </>
  );
}

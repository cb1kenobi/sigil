import { COMPONENTS, COMPONENTS_HREF, familyHref } from './components.ts';
import { GALLERY_HREF } from './gallery.ts';
import { moduleHref } from './modules.ts';
import { guideHref } from './nav.ts';
import { referenceHref } from './reference.ts';

/**
 * What the Features page says: every part of sigil a reader may be looking for, in the five groups
 * they look for it in, each with the page that documents it.
 *
 * Here and not in the page, so that `test/features.test.ts` can follow every link, fragment
 * included. A feature is a sentence about what it does for the app and a link; how it works is the
 * linked page's to say.
 */

/** Where the page is, which is where the header's Features item goes. */
export const FEATURES_HREF = '/features';

export const FEATURES_LEDE =
  'Everything a terminal app needs, from reading its arguments to shipping a single file. The runtime has zero dependencies, and you import only the parts you use.';

export interface Feature {
  readonly title: string;
  readonly body: string;
  readonly href: string;
}

export type FeatureGroupId = 'commands' | 'terminal-ui' | 'app-services' | 'ship' | 'agents';

export interface FeatureGroup {
  readonly id: FeatureGroupId;
  readonly title: string;
  readonly blurb: string;
  readonly features: readonly Feature[];
}

/** A section of the parser reference. */
const parser = (section: string): string => `${guideHref('parser')}#${section}`;

export const FEATURE_GROUPS: readonly FeatureGroup[] = [
  {
    id: 'commands',
    title: 'Commands',
    blurb: 'Describe a command and sigil parses it, documents it and completes it.',
    features: [
      {
        title: 'Hierarchical parser',
        body: 'Nest subcommands as deep as you like. A parent’s options still work after the subcommand.',
        href: guideHref('parser'),
      },
      {
        title: 'File-based routing',
        body: 'A folder of files is your command tree. Each command loads only when it runs.',
        href: parser('lazy-loading'),
      },
      {
        title: 'Typed options and arguments',
        body: 'TypeScript reads the types from the option strings you already wrote.',
        href: parser('typed-argv'),
      },
      {
        title: 'Defaults and environment variables',
        body: 'Give an option an environment variable, a default, a list of choices or your own check.',
        href: parser('value-precedence'),
      },
      {
        title: 'Generated help',
        body: 'Every command gets a help screen that fits the terminal. Add sections or restyle it.',
        href: moduleHref('help'),
      },
      {
        title: 'Shell completion',
        body: 'Tab completion for bash and zsh, from the same declarations.',
        href: parser('the-completion-command'),
      },
      {
        title: 'Hooks',
        body: 'Run code before or after parsing, after a command finishes, or when one fails.',
        href: parser('hooks'),
      },
      {
        title: 'Extensions',
        body: 'Let people install more commands into your app: another sigil app, a script or a binary.',
        href: guideHref('extensions'),
      },
      {
        title: 'Feature flags',
        body: 'Ship a command that stays hidden until you turn it on.',
        href: guideHref('features'),
      },
    ],
  },
  {
    id: 'terminal-ui',
    title: 'Terminal UI',
    blurb: 'Ask one question, or build a TUI that fills the screen.',
    features: [
      {
        title: `${Math.floor(COMPONENTS.length / 10) * 10}+ components`,
        body: 'Tables, charts, trees, menus, editors and more. Copy any of them into your app to change it.',
        href: COMPONENTS_HREF,
      },
      {
        title: 'Prompts',
        body: 'Text, select, multiselect, confirm, date and search, with validation.',
        href: familyHref('prompts'),
      },
      {
        title: 'Full-screen apps',
        body: 'One call takes over the terminal, and puts it back when the app exits or crashes.',
        href: guideHref('full-screen-apps'),
      },
      {
        title: 'Signals',
        body: 'Change a value and only the parts of the screen that read it are updated.',
        href: moduleHref('signals'),
      },
      {
        title: 'Stylesheets and themes',
        body: 'Style with selectors, transitions and keyframes. Colors adapt to what the terminal supports.',
        href: moduleHref('style'),
      },
      {
        title: 'Flexbox layout',
        body: 'Rows, columns, gaps and wrapping, measured in terminal cells.',
        href: moduleHref('layout'),
      },
      {
        title: 'JSX or tagged templates',
        body: 'Write JSX, or use the ui tag and skip the build step.',
        href: moduleHref('template'),
      },
      {
        title: 'Keyboard, mouse and focus',
        body: 'Key bindings, a focus order, mouse events, text selection and the clipboard.',
        href: moduleHref('input'),
      },
      {
        title: 'Embedded terminal',
        body: 'Run another program inside a pane of your app and pass it keys.',
        href: moduleHref('vt'),
      },
    ],
  },
  {
    id: 'app-services',
    title: 'App services',
    blurb: 'The parts every CLI ends up needing after the first release.',
    features: [
      {
        title: 'Config files',
        body: 'Merge defaults, files and environment variables into one typed view, and save changes back.',
        href: moduleHref('config'),
      },
      {
        title: 'Update checks',
        body: 'Tell people when a new version is out, without slowing the command down.',
        href: guideHref('update-check'),
      },
      {
        title: 'Error handling',
        body: 'Clear messages for mistakes, a stack trace for a crash while you develop, and the right exit code for each.',
        href: parser('errors'),
      },
      {
        title: 'Paths',
        body: 'Find the right config, cache and data directory on macOS, Linux and Windows.',
        href: moduleHref('paths'),
      },
      {
        title: 'Trash',
        body: 'Move files to the system trash instead of deleting them, and put them back.',
        href: moduleHref('trash'),
      },
      {
        title: 'Translation',
        body: 'Write in English, add a catalog for each language, and get plurals right.',
        href: moduleHref('i18n'),
      },
    ],
  },
  {
    id: 'ship',
    title: 'Build and ship',
    blurb: 'One toolchain, from an empty folder to a file people can run.',
    features: [
      {
        title: 'New projects',
        body: 'Start an app, or add one to a monorepo, with tests and a release workflow in place.',
        href: referenceHref('new'),
      },
      {
        title: 'Bundling',
        body: 'Build your app and its dependencies into files that need only Node.js.',
        href: referenceHref('build'),
      },
      {
        title: 'Single executables',
        body: 'Package one file with Node.js or Bun inside, for several platforms from one machine.',
        href: referenceHref('package'),
      },
      {
        title: 'Testing',
        body: 'Run a command, type into a prompt, press keys and read the screen, all from a test.',
        href: guideHref('testing'),
      },
      {
        title: 'Screenshots',
        body: 'Save any screen as an SVG or PNG for a README, a bug report or a visual test.',
        href: `${guideHref('packages')}#screenshots`,
      },
      {
        title: 'Command reference',
        body: 'Generate Markdown docs from your commands, and fail CI when they fall behind.',
        href: referenceHref('reference'),
      },
    ],
  },
  {
    id: 'agents',
    title: 'AI agents',
    blurb: 'An agent can run your app, and help you write it.',
    features: [
      {
        title: 'JSON output',
        body: 'Return data from a command and --json prints it. People still get text.',
        href: `${guideHref('agent-friendly')}#return-data-and-let---json-present-it`,
      },
      {
        title: 'Prompts that never hang',
        body: 'With no terminal, a prompt fails at once and names the option to pass.',
        href: `${guideHref('agent-friendly')}#never-wait-on-a-prompt-name-the-option-that-answers-it`,
      },
      {
        title: 'Command schemas',
        body: 'Every command describes its input as JSON Schema.',
        href: `${guideHref('agent-friendly')}#describe-the-input-the-schema-command`,
      },
      {
        title: 'MCP server',
        body: 'Add one command, and your app’s commands become tools an agent can call.',
        href: `${guideHref('agent-friendly')}#serve-it-over-mcp-ttylabsmcp`,
      },
      {
        title: 'Agent skills',
        body: 'Generate a skill that teaches an agent your app. sigil ships its own, too.',
        href: `${guideHref('agent-friendly')}#ship-a-skill-sigil-reference---skill`,
      },
      {
        title: 'Eyes on your TUI',
        body: 'An agent can start your full-screen app, press keys and see the screen.',
        href: referenceHref('mcp'),
      },
    ],
  },
];

/** The example whose recording plays beside the terminal UI's features. */
export const FEATURED_EXAMPLE = 'dashboard';

/** Where that recording's own section is. */
export const FEATURED_EXAMPLE_HREF = `${GALLERY_HREF}#${FEATURED_EXAMPLE}`;

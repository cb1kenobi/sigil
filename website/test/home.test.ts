import { componentEntry, componentHref } from '../src/lib/components.ts';
import {
  AGENT_COMMANDS,
  AGENT_SETUP_HREF,
  agentRows,
  COMMAND_FILES,
  deploySource,
  heroRecording,
  HOME_COMPONENTS,
  HOME_LEDE,
  HOME_SCREENS,
  homeExamples,
  homeRows,
  homeScreens,
} from '../src/lib/home.ts';
import { TAGLINE } from '../src/lib/site.ts';
import { plainText } from '../src/lib/terminal-rows.ts';
import { strip } from '@ttylabs/sigil/ansi';
import * as components from '@ttylabs/sigil/components';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

/** What a screen printed, without its colour. */
function printed(id: string): string {
  return homeScreens()
    [id]!.runs.map((run) => strip(run.output))
    .join('\n');
}

describe('the home page', () => {
  it('should describe itself with the hero lede, which is not the tagline', () => {
    assert.ok(HOME_LEDE.startsWith('Build commands, prompts and full-screen TUIs'));
    assert.notEqual(HOME_LEDE, TAGLINE);
  });

  it('should have a captured screen for everything it draws', () => {
    for (const id of HOME_SCREENS) {
      assert.ok(homeRows(id).rows.length > 0, `${id} has rows`);
    }
    assert.deepEqual(Object.keys(homeScreens()).sort(), [...HOME_SCREENS].sort());
  });

  it('should draw real colour, not the glyph rules, in a screen that was captured with it', () => {
    const colour = (id: Parameters<typeof homeRows>[0]) =>
      homeRows(id).rows.some((row) => row.spans.some((span) => span.className));

    for (const id of ['human', 'rendered'] as const) {
      assert.ok(colour(id), `${id} has colour`);
    }
  });

  it('should play a hero recording and five examples, each with a poster', () => {
    const hero = heroRecording();
    assert.equal(hero.src, '/home/hero.cast');
    for (const recording of [hero, ...homeExamples()]) {
      assert.ok(recording.columns > 0 && recording.rows > 0, `${recording.src} has a size`);
      assert.ok(recording.poster > 0, `${recording.src} has a poster`);
    }
    assert.equal(homeExamples().length, 5);
  });
});

describe('the components section', () => {
  it('should show six components, each one in the components list', () => {
    const exported = components as Record<string, unknown>;

    assert.equal(HOME_COMPONENTS.length, 6);
    for (const slug of HOME_COMPONENTS) {
      const entry = componentEntry(slug);
      assert.ok(entry, `${slug} is in src/lib/components.ts`);
      assert.ok(entry.exports[0]! in exported, `${entry.exports[0]} is exported`);
    }
  });

  it('should link each card to its component page under /docs/components', () => {
    assert.deepEqual(
      HOME_COMPONENTS.map((slug) => componentHref(slug)),
      [
        '/docs/components/select',
        '/docs/components/table',
        '/docs/components/log',
        '/docs/components/tasks',
        '/docs/components/markdown',
        '/docs/components/diff',
      ]
    );
  });
});

describe('the agents section', () => {
  it('should link to the agent section of Getting started', () => {
    assert.equal(AGENT_SETUP_HREF, '/docs/getting-started#agents');
  });

  it('should ask a person what the command beside it asks', () => {
    const [asked, confirmed] = homeScreens().human!.runs;

    assert.match(deploySource(), /message: 'Which region\?'/);
    assert.match(deploySource(), /choices: \['us', 'eu'\]/);
    assert.match(deploySource(), /message: `Ship to \$\{region\}\?`/);
    assert.equal(strip(asked!.output), '? Which region?\n  us\n❯ eu');
    assert.match(strip(confirmed!.output), /^\? Which region\? eu\n\? Ship to eu\? \(Y\/n\)$/);
  });

  it('should tell an agent which option is missing and then return data', () => {
    const shown = plainText(agentRows());

    for (const command of AGENT_COMMANDS) {
      assert.ok(shown.includes(`$ ${command}`), command);
    }
    assert.match(shown, /--region/);
    assert.match(shown, /"region": "eu"/);
  });
});

describe('the commands section', () => {
  it('should show a file per command, named for it', () => {
    for (const { command, file } of COMMAND_FILES) {
      if (file !== 'index.ts' && command) {
        assert.equal(command.split(' ').at(-1), file.replace(/(?:\.ts|\/)$/u, ''));
      }
    }
  });
});

describe('accessible mode', () => {
  it('should draw the same prompt both ways: a repainted list and plain numbered lines', () => {
    assert.match(printed('rendered'), /^\? Components$/m);
    assert.match(printed('rendered'), /◉ Prompts/);
    assert.match(printed('accessible'), /^ {2}1\. Prompts$/m);
    assert.match(printed('accessible'), /^Chosen: Prompts, Spinners$/m);
  });
});

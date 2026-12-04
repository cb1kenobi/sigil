import { cloudSchema, createWorld, FULL_ZONE, type World } from '../src/cloud.ts';
import { type CommandLine, commandLine } from '@ttylabs/sigil/components';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * The command tree on its own, run the way the shell runs it: through
 * `commandLine()`, with the output of a line caught rather than written. No screen
 * here -- what the shell draws of an answer is `app.test.ts`'s.
 */

const open: CommandLine[] = [];

afterEach(() => {
  for (const line of open.splice(0)) {
    line.dispose();
  }
});

/** A command line over a world, and what its lines said. */
async function shell(world: World = createWorld()) {
  const line = await commandLine({
    schema: cloudSchema({ world }),
    session: { exit() {}, history: () => [] },
  });
  open.push(line);

  return {
    line,
    world,
    /** Runs a line and answers with what it wrote, how it ended, and what its command returned. */
    async run(text: string) {
      let stdout = '';
      let stderr = '';
      const { exitCode, format, value } = await line.run(text, {
        stderr: { write: (chunk) => void (stderr += chunk) },
        stdout: { write: (chunk) => void (stdout += chunk) },
      });
      return { code: exitCode, format, stderr, stdout, value };
    },
  };
}

/** What the popup would list for a line with the cursor at its end, once the tree has been read. */
async function offered(line: CommandLine, text: string): Promise<string[]> {
  const range = await line.completer(text, text.length, new AbortController().signal);
  return range?.items.map((item) => (typeof item === 'string' ? item : item.label)) ?? [];
}

describe('the command tree', () => {
  it('should hand a list command answer back from run(), and print nothing itself', async () => {
    const { run } = await shell();

    const ran = await run('compute instances list');

    expect(ran).toMatchObject({ code: 0, format: undefined, stderr: '', stdout: '' });
    expect(ran.value).toEqual([
      expect.objectContaining({ name: 'web-1', status: 'RUNNING' }),
      expect.objectContaining({ name: 'web-2', status: 'RUNNING' }),
      expect.objectContaining({ name: 'batch-1', status: 'TERMINATED' }),
    ]);
  });

  it('should give the same answer as JSON on stdout, and name the format, when --json asks', async () => {
    const { run } = await shell();

    const ran = await run('compute instances list --json');

    expect(ran.code).toBe(0);
    expect(JSON.parse(ran.stdout)).toEqual([
      expect.objectContaining({ name: 'web-1' }),
      expect.objectContaining({ name: 'web-2' }),
      expect.objectContaining({ name: 'batch-1' }),
    ]);
    // the value comes back too, with the format that wrote it, so the shell draws nothing more
    expect(ran.format).toBe('json');
    expect(ran.value).toEqual(JSON.parse(ran.stdout));
  });

  it('should filter a list by an option that has choices', async () => {
    const { run } = await shell();

    const ran = await run('compute instances list --status TERMINATED');

    expect(ran.value).toEqual([expect.objectContaining({ name: 'batch-1' })]);
  });

  it('should refuse a value outside the choices, naming the option', async () => {
    const { run } = await shell();

    const ran = await run('compute instances list --zone mars');

    expect(ran.code).toBe(2);
    expect(ran.stderr).toContain('--zone');
    expect(ran.value).toBeUndefined();
  });

  it('should name the required option and the required argument that are missing', async () => {
    const { run } = await shell();

    expect((await run('compute instances create web-3')).stderr).toContain('--zone');
    expect((await run('compute instances create --zone us-central1-a')).stderr).toContain('name');
  });

  it('should move an instance to a zone with room, and fail for one that is full', async () => {
    const { run, world } = await shell();

    const moved = await run('compute instances migrate web-1 --zone europe-west1-b');
    expect(moved.code).toBe(0);
    expect(world.instances.find((i) => i.name === 'web-1')?.zone).toBe('europe-west1-b');

    const full = await run(`compute instances migrate web-2 --zone ${FULL_ZONE}`);
    expect(full.code).toBe(1);
    expect(full.stderr).toContain('does not have enough resources');
    expect(world.instances.find((i) => i.name === 'web-2')?.zone).toBe('us-central1-b');
  });

  it('should create what it was asked to and show it in the list after', async () => {
    const { run, world } = await shell();

    const created = await run(
      'compute instances create web-3 --zone europe-west1-b --machine-type e2-small'
    );

    expect(world.instances.map((i) => i.name)).toEqual(['web-1', 'web-2', 'batch-1', 'web-3']);
    expect(created.value).toEqual(
      expect.objectContaining({ machineType: 'e2-small', name: 'web-3', zone: 'europe-west1-b' })
    );
    const listed = await run('compute instances list --zone europe-west1-b');
    expect(listed.value).toEqual([
      expect.objectContaining({ name: 'batch-1' }),
      expect.objectContaining({ name: 'web-3' }),
    ]);
  });

  it('should say what is missing in plain words, with the exit code of a failure', async () => {
    const { run } = await shell();

    const ran = await run('compute instances describe nope');

    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('The instance "nope" was not found.');
  });

  it('should run a hidden command that no list offers', async () => {
    const { line, run, world } = await shell();
    await run('storage buckets delete acme-logs');
    expect(world.buckets.map((b) => b.name)).not.toContain('acme-logs');

    const ran = await run('reset');

    expect(ran.code).toBe(0);
    expect(world.buckets).toEqual(createWorld().buckets);
    expect(await offered(line, '')).not.toContain('reset');
    expect((await run('help')).stdout).not.toContain('reset');
  });

  it('should offer the options of a command and the choices of a value', async () => {
    const { line } = await shell();

    expect(await offered(line, 'compute instances create x --')).toEqual(
      expect.arrayContaining(['--zone', '--machine-type'])
    );
    expect(await offered(line, 'compute instances create x --machine-type ')).toEqual([
      'e2-micro',
      'e2-small',
      'e2-medium',
      'n2-standard-4',
    ]);
    expect(await offered(line, 'config set ')).toEqual(['project', 'region', 'zone']);
  });

  it.each(['describe', 'start', 'stop', 'migrate', 'delete'])(
    'should complete the name of an instance after %s, from the world as it is',
    async (verb) => {
      const { line, run } = await shell();
      const at = `compute instances ${verb} `;

      expect(await offered(line, at)).toEqual(['web-1', 'web-2', 'batch-1']);
      // what is typed narrows it, and the word after the name has nothing to complete
      expect(await offered(line, `${at}w`)).toEqual(['web-1', 'web-2']);
      expect(await offered(line, `${at}web-1 `)).toEqual([]);

      // the list is read each time it is asked, which `choices` could not do
      await run('compute instances create db-1 --zone us-central1-a');
      expect(await offered(line, at)).toEqual(['web-1', 'web-2', 'batch-1', 'db-1']);
      await run('compute instances delete web-2');
      expect(await offered(line, at)).toEqual(['web-1', 'batch-1', 'db-1']);
    }
  );

  it("should show each instance's zone and status beside its name, as the world has them now", async () => {
    const { line, run } = await shell();
    const at = 'compute instances describe ';
    const hints = async (text: string): Promise<(string | undefined)[][]> => {
      const range = await line.completer(text, text.length, new AbortController().signal);
      return (range?.items ?? []).map((item) =>
        typeof item === 'string' ? [item] : [item.label, item.hint]
      );
    };

    expect(await hints(at)).toEqual([
      ['web-1', 'us-central1-a RUNNING'],
      ['web-2', 'us-central1-b RUNNING'],
      ['batch-1', 'europe-west1-b TERMINATED'],
    ]);
    // a status that changes is shown as it is now, since the source is asked each time
    await run('compute instances stop web-2');
    expect((await hints(`${at}web-2`))[0]).toEqual(['web-2', 'us-central1-b TERMINATED']);
  });

  it("should suggest an instance name and not require it, so a name that does not exist is still the command's error", async () => {
    const { line, run } = await shell();

    expect(await offered(line, 'compute instances describe ')).not.toContain('nope');
    expect((await run('compute instances describe nope')).stderr).toContain(
      'The instance "nope" was not found.'
    );
    // and a command that names no instance offers none
    expect(await offered(line, 'compute instances list ')).toEqual([]);
    expect(await offered(line, 'compute instances create ')).toEqual([]);
  });

  it('should list three levels of commands, and only the commands of the app', async () => {
    const { line } = await shell();

    expect(await offered(line, 'compute ')).toContain('instances');
    expect(await offered(line, 'compute instances ')).toEqual(
      expect.arrayContaining(['list', 'describe', 'create', 'start', 'stop', 'migrate', 'delete'])
    );
    // the parser's own `completion` and `schema` commands are for a shell script and for
    // a program, and a cloud shell has neither
    const root = await offered(line, '');
    expect(root).not.toContain('completion');
    expect(root).not.toContain('schema');
    expect(root).toEqual(expect.arrayContaining(['compute', 'storage', 'iam', 'config', 'exit']));
  });
});

/**
 * The simulated cloud the shell runs commands against, and the command tree over it.
 *
 * Nothing here knows about a screen. `createWorld()` is a small world -- some
 * instances, some buckets, a few service accounts -- and `cloudSchema()` is a
 * schema over it: three levels of commands, `choices` on options and arguments,
 * required arguments, and a hidden command. The shell hands that schema to
 * `commandLine()` and the line editor, the popup and the help pane are all read
 * off it, so adding a command here is the whole of teaching the shell about it.
 *
 * Every command **returns data** and the `list` and `describe` ones declare
 * `format: true`, so `--json` gives their answer as JSON on stdout, which the
 * transcript shows as text. Without it `commandLine().run()` hands the same value
 * back to the shell, which draws an array of records as a real table. That is
 * "run() returns data, a serializer presents it" with the one difference that the
 * presenter is the host rather than a serializer: a serializer returns a string,
 * and a table in a transcript is an element. The schema knows nothing of it.
 *
 * The world moves only when a command moves it, and nothing reads a clock or a
 * random number, so a test knows what a `list` prints.
 */

import { CLIError, type ParseState, type Schema } from '@ttylabs/sigil';

/** A virtual machine. */
export interface Instance {
  readonly externalIp: string;
  readonly internalIp: string;
  readonly machineType: string;
  readonly name: string;
  status: 'PROVISIONING' | 'RUNNING' | 'TERMINATED';
  readonly zone: string;
}

/** A storage bucket. */
export interface Bucket {
  readonly name: string;
  readonly location: string;
  readonly storageClass: string;
}

/** A service account. */
export interface ServiceAccount {
  readonly disabled: boolean;
  readonly displayName: string;
  readonly email: string;
}

/** What the commands read and change. */
export interface World {
  buckets: Bucket[];
  instances: Instance[];
  properties: Record<string, string>;
  serviceAccounts: ServiceAccount[];
}

export const ZONES = ['us-central1-a', 'us-central1-b', 'europe-west1-b', 'asia-east1-a'] as const;
/** The zone that has no room, so a command that moves an instance there fails once it has tried. */
export const FULL_ZONE = 'asia-east1-a';
export const MACHINE_TYPES = ['e2-micro', 'e2-small', 'e2-medium', 'n2-standard-4'] as const;
export const LOCATIONS = ['US', 'EU', 'ASIA', 'us-central1', 'europe-west1'] as const;
export const STORAGE_CLASSES = ['STANDARD', 'NEARLINE', 'COLDLINE', 'ARCHIVE'] as const;
export const STATUSES = ['PROVISIONING', 'RUNNING', 'TERMINATED'] as const;
export const PROPERTIES = ['project', 'region', 'zone'] as const;

/**
 * The world a session starts in.
 *
 * @returns A fresh one, so a `reset` and a second session each have their own.
 */
export function createWorld(): World {
  return {
    buckets: [
      { name: 'acme-assets', location: 'US', storageClass: 'STANDARD' },
      { name: 'acme-backups', location: 'EU', storageClass: 'COLDLINE' },
      { name: 'acme-logs', location: 'us-central1', storageClass: 'NEARLINE' },
    ],
    instances: [
      {
        externalIp: '34.68.12.4',
        internalIp: '10.128.0.2',
        machineType: 'e2-medium',
        name: 'web-1',
        status: 'RUNNING',
        zone: 'us-central1-a',
      },
      {
        externalIp: '34.68.12.9',
        internalIp: '10.128.0.3',
        machineType: 'e2-medium',
        name: 'web-2',
        status: 'RUNNING',
        zone: 'us-central1-b',
      },
      {
        externalIp: '-',
        internalIp: '10.132.0.2',
        machineType: 'n2-standard-4',
        name: 'batch-1',
        status: 'TERMINATED',
        zone: 'europe-west1-b',
      },
    ],
    properties: { project: 'acme-demo', region: 'us-central1', zone: 'us-central1-a' },
    serviceAccounts: [
      { disabled: false, displayName: 'Deployer', email: 'deployer@acme-demo.iam' },
      { disabled: false, displayName: 'Log writer', email: 'logs@acme-demo.iam' },
      { disabled: true, displayName: 'Old CI', email: 'ci-2022@acme-demo.iam' },
    ],
  };
}

/** What the world is told by the host that runs it. */
export interface CloudOptions {
  /**
   * How long a command that changes something takes, in milliseconds: long
   * enough that the prompt is seen to be held while it runs. `0` for a test.
   */
  latency?: number;
  /** The world to run against. Defaults to a new one. */
  world?: World;
}

/**
 * What a command's `argv` holds, as the command declared it. The parser's own type
 * for a command declared inline is not the declaration, so each command says what
 * it expects once, here.
 *
 * @param state - What the command was handed.
 * @returns Its `argv`.
 */
function argvOf<T>(state: ParseState): T {
  return state.argv as T;
}

/**
 * An instance as a command answers with it: the same fields in the same order
 * wherever it is listed, described or just created, which is the order a table
 * and a record read best in.
 *
 * @param i - The instance.
 * @returns A copy, so that what a command returns cannot change the world.
 */
function instanceRow(i: Instance): Record<string, string> {
  return {
    name: i.name,
    zone: i.zone,
    machineType: i.machineType,
    internalIp: i.internalIp,
    externalIp: i.externalIp,
    status: i.status,
  };
}

/**
 * Looks something up by name, or says what is missing, in the words a cloud CLI
 * would use.
 *
 * @param things - Where to look.
 * @param kind - What it is, for the message.
 * @param name - What was typed.
 * @param key - Which property is the name.
 * @returns The thing.
 * @throws If there is none.
 */
function find<T extends object>(things: readonly T[], kind: string, name: string, key: keyof T): T {
  const found = things.find((thing) => thing[key] === name);
  if (found === undefined) {
    throw new CLIError(`The ${kind} "${name}" was not found.`);
  }
  return found;
}

/**
 * Waits as long as a command that changes something does.
 *
 * @param ms - How long.
 * @returns When it has.
 */
function wait(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

/**
 * The command tree over a world.
 *
 * @param opts - The world, and how long commands take.
 * @returns The schema, which the shell runs with `commandLine()`.
 */
export function cloudSchema(opts: CloudOptions = {}): Schema {
  const { latency = 0 } = opts;
  const world = opts.world ?? createWorld();

  /**
   * The names an instance argument completes to, asked for when the cursor is on
   * it (SIG-753). `choices` is a list read once, when the schema is built, so it
   * could not follow `create` and `delete`; a source is called each time and reads
   * the world as it is. It suggests only: `describe nope` is still the error the
   * command raises, because the instance is looked up when it runs.
   *
   * Each name carries its zone and status beside it (SIG-782), which is what a
   * person choosing between `web-1` and `web-2` wants to see: the popup shows it
   * as the hint and zsh's menu beside the value.
   */
  const instanceNames = (): { description: string; value: string }[] =>
    world.instances.map((i) => ({ description: `${i.zone} ${i.status}`, value: i.name }));

  return {
    name: 'cloud',
    desc: 'A simulated cloud, to run commands against',
    // a cloud CLI has no use for either in a session: one prints a script for the
    // user's own shell and the other the commands' input as JSON Schema
    completion: false,
    schema: false,
    // a hidden command is typed and run and never listed, in help or in the popup
    commands: {
      compute: {
        desc: 'Virtual machines and what they run on',
        commands: {
          instances: {
            desc: 'Create, inspect and stop virtual machine instances',
            commands: {
              list: {
                desc: 'List the instances in the project',
                format: true,
                options: {
                  '--status [status]': {
                    desc: 'Only the instances in this state',
                    choices: [...STATUSES],
                  },
                  '--zone [zone]': { desc: 'Only the instances in this zone', choices: [...ZONES] },
                },
                run(state: ParseState) {
                  const argv = argvOf<{ status?: string; zone?: string }>(state);
                  return world.instances
                    .filter((i) => argv.status === undefined || i.status === argv.status)
                    .filter((i) => argv.zone === undefined || i.zone === argv.zone)
                    .map(instanceRow);
                },
              },
              describe: {
                desc: 'Show everything about one instance',
                format: true,
                args: [
                  { name: '<name>', desc: 'The instance to describe', complete: instanceNames },
                ],
                run(state: ParseState) {
                  const argv = argvOf<{ name: string }>(state);
                  return instanceRow(find(world.instances, 'instance', argv.name, 'name'));
                },
              },
              create: {
                desc: 'Create an instance',
                args: [{ name: '<name>', desc: 'What to call the new instance' }],
                options: {
                  '--zone <zone>': {
                    desc: 'Where to create the instance',
                    choices: [...ZONES],
                  },
                  '--machine-type [type]': {
                    desc: 'How big the instance is',
                    choices: [...MACHINE_TYPES],
                    default: 'e2-medium',
                  },
                },
                async run(state: ParseState) {
                  const argv = argvOf<{ machineType: string; name: string; zone: string }>(state);
                  if (world.instances.some((i) => i.name === argv.name)) {
                    throw new CLIError(`The instance "${argv.name}" already exists.`);
                  }
                  await wait(latency);
                  const n = world.instances.length + 2;
                  const created: Instance = {
                    externalIp: `34.68.13.${n}`,
                    internalIp: `10.128.0.${n}`,
                    machineType: argv.machineType,
                    name: argv.name,
                    status: 'RUNNING',
                    zone: argv.zone,
                  };
                  world.instances.push(created);
                  return instanceRow(created);
                },
              },
              start: {
                desc: 'Start a stopped instance',
                args: [{ name: '<name>', desc: 'The instance to start', complete: instanceNames }],
                async run(state: ParseState) {
                  const argv = argvOf<{ name: string }>(state);
                  const instance = find(world.instances, 'instance', argv.name, 'name');
                  await wait(latency);
                  instance.status = 'RUNNING';
                  return `Started [${instance.name}].`;
                },
              },
              stop: {
                desc: 'Stop a running instance',
                args: [{ name: '<name>', desc: 'The instance to stop', complete: instanceNames }],
                async run(state: ParseState) {
                  const argv = argvOf<{ name: string }>(state);
                  const instance = find(world.instances, 'instance', argv.name, 'name');
                  await wait(latency);
                  instance.status = 'TERMINATED';
                  return `Stopped [${instance.name}].`;
                },
              },
              migrate: {
                desc: 'Move an instance to another zone',
                args: [{ name: '<name>', desc: 'The instance to move', complete: instanceNames }],
                options: {
                  '--zone <zone>': {
                    desc: 'Where to move the instance',
                    choices: [...ZONES],
                  },
                },
                async run(state: ParseState) {
                  const argv = argvOf<{ name: string; zone: string }>(state);
                  const instance = find(world.instances, 'instance', argv.name, 'name');
                  await wait(latency);
                  // the cloud finds out after it has tried, as a real one does: a zone
                  // that is out of capacity is the one failure that arrives late
                  if (argv.zone === FULL_ZONE) {
                    throw new CLIError(
                      `The zone "${argv.zone}" does not have enough resources available to fulfill the request.`
                    );
                  }
                  world.instances = world.instances.map((i) =>
                    i === instance ? { ...i, zone: argv.zone } : i
                  );
                  return `Migrated [${instance.name}] to [${argv.zone}].`;
                },
              },
              delete: {
                desc: 'Delete an instance for good',
                args: [{ name: '<name>', desc: 'The instance to delete', complete: instanceNames }],
                async run(state: ParseState) {
                  const argv = argvOf<{ name: string }>(state);
                  const instance = find(world.instances, 'instance', argv.name, 'name');
                  await wait(latency);
                  world.instances = world.instances.filter((i) => i !== instance);
                  return `Deleted [${instance.name}].`;
                },
              },
            },
          },
        },
      },
      storage: {
        desc: 'Buckets and the objects in them',
        commands: {
          buckets: {
            desc: 'Create, list and delete buckets',
            commands: {
              list: {
                desc: 'List the buckets in the project',
                format: true,
                options: {
                  '--location [location]': {
                    desc: 'Only the buckets in this location',
                    choices: [...LOCATIONS],
                  },
                },
                run(state: ParseState) {
                  const argv = argvOf<{ location?: string }>(state);
                  return world.buckets
                    .filter((b) => argv.location === undefined || b.location === argv.location)
                    .map((b) => ({ ...b }));
                },
              },
              create: {
                desc: 'Create a bucket',
                args: [{ name: '<name>', desc: 'The bucket name, which is global' }],
                options: {
                  '--location <location>': {
                    desc: 'Where the bucket keeps its data',
                    choices: [...LOCATIONS],
                  },
                  '--storage-class [class]': {
                    desc: 'How the data is stored, and what it costs to read',
                    choices: [...STORAGE_CLASSES],
                    default: 'STANDARD',
                  },
                },
                async run(state: ParseState) {
                  const argv = argvOf<{ location: string; name: string; storageClass: string }>(
                    state
                  );
                  if (world.buckets.some((b) => b.name === argv.name)) {
                    throw new CLIError(`The bucket "${argv.name}" already exists.`);
                  }
                  await wait(latency);
                  const created: Bucket = {
                    name: argv.name,
                    location: argv.location,
                    storageClass: argv.storageClass,
                  };
                  world.buckets.push(created);
                  return { ...created };
                },
              },
              delete: {
                desc: 'Delete an empty bucket',
                args: [{ name: '<name>', desc: 'The bucket to delete' }],
                async run(state: ParseState) {
                  const argv = argvOf<{ name: string }>(state);
                  const bucket = find(world.buckets, 'bucket', argv.name, 'name');
                  await wait(latency);
                  world.buckets = world.buckets.filter((b) => b !== bucket);
                  return `Deleted [${bucket.name}].`;
                },
              },
            },
          },
        },
      },
      iam: {
        desc: 'Who may do what',
        commands: {
          'service-accounts': {
            desc: 'Accounts that programs, rather than people, act as',
            commands: {
              list: {
                desc: 'List the service accounts in the project',
                format: true,
                options: { '--all': 'Include the disabled ones' },
                run(state: ParseState) {
                  const argv = argvOf<{ all: boolean }>(state);
                  return world.serviceAccounts
                    .filter((a) => argv.all || !a.disabled)
                    .map((a) => ({ ...a }));
                },
              },
            },
          },
        },
      },
      config: {
        desc: 'The properties of the project',
        commands: {
          list: {
            desc: 'Show every property',
            format: true,
            run() {
              return { ...world.properties };
            },
          },
          set: {
            desc: 'Change a property',
            args: [
              { name: '<property>', desc: 'Which property to change', choices: [...PROPERTIES] },
              { name: '<value>', desc: 'What to change it to' },
            ],
            run(state: ParseState) {
              const argv = argvOf<{ property: string; value: string }>(state);
              world.properties[argv.property] = argv.value;
              return `Updated property [${argv.property}] to [${argv.value}].`;
            },
          },
        },
      },
      // put the world back as it started; hidden because it is for the demo, not the user
      '!reset': {
        desc: 'Put the simulated cloud back as it started',
        run() {
          // in place, so that whoever holds the world sees it put back too
          Object.assign(world, createWorld());
          return 'The simulated cloud is back as it started.';
        },
      },
    },
  };
}

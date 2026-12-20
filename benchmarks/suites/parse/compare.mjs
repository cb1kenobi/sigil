/**
 * Running a framework on a scenario, and checking that it did the same work as
 * the rest. `verify()` is what the benchmark runs before it times anything and
 * what the correctness test runs too, so the two cannot come to mean different
 * things.
 *
 * Two modes, because a program is built once in an app and parsed against many
 * times:
 *
 * - `build` times `build()` and `parse()` together, on every call. This is the
 *   one every framework can do, sigil included.
 * - `prebuilt` builds the program once, outside the timed function, and times
 *   `parse()` alone. sigil has no entry for it (see `frameworks/sigil.mjs`).
 */
import * as scenarios from './scenarios.mjs';
import { canonical, scenarioNames } from './scenarios.mjs';

/** @typedef {'build' | 'prebuilt'} Mode */

/**
 * The scenario's spec in a framework, or undefined where it is n/a.
 *
 * @param {any} framework
 * @param {string} scenario
 * @param {Mode} mode
 */
export function specFor(framework, scenario, mode) {
  if (mode === 'prebuilt' && framework.prebuilt === false) {
    return undefined;
  }
  return framework.scenarios[scenario];
}

/**
 * What the benchmark times for one framework on one scenario.
 *
 * @param {any} framework
 * @param {string} scenario
 * @param {Mode} mode
 * @returns {{ name: string, run: () => unknown }}
 */
export function contender(framework, scenario, mode) {
  const spec = specFor(framework, scenario, mode);
  if (!spec) {
    throw new Error(`${framework.name} has no ${scenario} (${mode})`);
  }
  const { argv } = scenarios[scenarioKey(scenario)];
  const prebuilt = mode === 'prebuilt' ? spec.build() : undefined;
  const program = () => (mode === 'prebuilt' ? prebuilt : spec.build());
  if (scenario === 'errors') {
    return { name: framework.name, run: () => caught(() => spec.parse(program(), argv)) };
  }
  return { name: framework.name, run: () => spec.parse(program(), argv) };
}

/**
 * The error `attempt` threw, as the value of the call. It stays synchronous for
 * a framework whose parse is, so that a framework is not charged a promise it
 * did not ask for.
 *
 * @param {() => unknown} attempt
 * @returns {unknown}
 */
function caught(attempt) {
  const unexpected = () => {
    throw new Error('the parse succeeded, and an error was expected');
  };
  let outcome;
  try {
    outcome = attempt();
  } catch (error) {
    return error;
  }
  return outcome instanceof Promise ? outcome.then(unexpected, (error) => error) : unexpected();
}

/**
 * @param {string} scenario - A scenario name such as `wide-tree`.
 * @returns {string} The export that holds it.
 */
export function scenarioKey(scenario) {
  return scenario === 'wide-tree' ? 'wideTree' : scenario;
}

/**
 * Throws unless every framework that takes the scenario produced the scenario's
 * values, on the first argv and, for a program that is reused, on a second one
 * and then on the first again.
 *
 * @param {any[]} list - The frameworks.
 * @param {string} scenario
 * @param {Mode} mode
 * @returns {Promise<void>}
 */
export async function verify(list, scenario, mode = 'build') {
  const { argv, expected, other, names } = scenarios[scenarioKey(scenario)];
  for (const framework of list) {
    const spec = specFor(framework, scenario, mode);
    if (!spec) {
      continue;
    }
    if (scenario === 'errors') {
      // a program that is reused must refuse the same way every time
      const runner = contender(framework, scenario, mode);
      for (let call = 0; call < (mode === 'prebuilt' ? 3 : 1); call++) {
        const error = await runner.run();
        const message = String(/** @type {any} */ (error)?.message ?? error);
        if (!(error instanceof Error) || !message.includes(names)) {
          throw new Error(
            `${framework.name} did not report ${names} on call ${call + 1}: ${message}`
          );
        }
      }
      continue;
    }
    const program = spec.build();
    const attempts =
      mode === 'prebuilt'
        ? [
            [argv, expected],
            [other.argv, other.expected],
            [argv, expected],
          ]
        : [[argv, expected]];
    for (const [args, wanted] of attempts) {
      const raw = await spec.parse(program, args);
      const got = canonical(spec.shape(raw, program));
      if (got !== canonical(wanted)) {
        throw new Error(
          `${framework.name} read ${args.join(' ').slice(0, 80)} as ${got}, not ${canonical(wanted)}`
        );
      }
    }
  }
}

/**
 * Throws unless every framework that declares `choices` refuses a value outside
 * them. A framework that does not check one is n/a for `typed`, and this is why:
 * accepting `--mode bogus` is not the same work.
 *
 * @param {any[]} list
 * @returns {Promise<string[]>} The names of the frameworks that were checked.
 */
export async function verifyRefusals(list) {
  const checked = [];
  for (const framework of list) {
    const spec = framework.scenarios.typed;
    if (!spec) {
      continue;
    }
    const program = spec.build({ rejecting: true });
    let refused;
    try {
      await spec.parse(program, scenarios.typed.badArgv);
    } catch (error) {
      refused = error;
    }
    if (!(refused instanceof Error) || !String(refused.message).includes('bogus')) {
      throw new Error(`${framework.name} accepted a value outside its choices`);
    }
    checked.push(framework.name);
  }
  return checked;
}

export { scenarioNames };

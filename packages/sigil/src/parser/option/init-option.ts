import { Internal, InternalOption, InternalState, Option } from '../../types.js';
import { assertSectionTitle } from '../../util/assert-label.js';
import { assertProducibleChoices } from '../../util/assert-producible.js';
import { camelCase } from '../../util/camel-case.js';
import { copyDeclaration } from '../../util/copy-declaration.js';
import { diagnostic } from '../../util/diagnostic.js';
import { envNames } from '../../util/env-names.js';
import { escapeControls } from '../../util/escape-controls.js';
import { lockDerived } from '../../util/lock-derived.js';
import { resolveDesc } from '../../util/resolve-desc.js';
import { OPTION_DATA_TYPES } from '../../util/transform.js';

/**
 * "all"
 * "-a"
 * "-a, --all"
 * "-a --all"
 * "-p, --path <hint>"
 * "--opt <value>"
 * "--opt [value]"
 */

const optionAliasSplitRE = /[ ,|]+/;
const optionHintRE = /^(\[(?=.+\]$)|<(?=.+>$))(.+?)[\]>]$/;
const optionLongLikeRE = /^--(.*)$/;
export const optionLongRE: RegExp = /^--(\w[\w-]*)$/;
const optionLongMaybeDashesRE = /^(?:--)?(\w[\w-]*)$/;
const optionNameRE = /^\w[\w-]*$/;
const optionNegateRE = /^no-(\w[\w-]*)$/;
const optionShortRE = /^-\w$/;
const optionSplitRE = /[ ,|=]+/;

/**
 * Builds an internal option from a declaration. Everything the format string
 * implies — the name, hint, requiredness, negation, data type, and default —
 * is written to a new object this library owns, never back onto the caller's
 * declaration, so the same declaration always parses the same way.
 *
 * @param it - The option declaration, or an already initialized option.
 * @returns A new internal option.
 */
export async function initOption(it: Option | InternalOption): Promise<InternalOption> {
  return initOptionSync(it);
}

/**
 * `initOption()` without the promise: nothing in it waits for anything, so a caller that is
 * building a whole command's options (SIG-1337) asks for the option rather than for a
 * promise of it and a turn of the microtask queue per option. `initOption()` is this inside an
 * `async` function, so a refusal is still a rejection to whoever awaits that.
 *
 * @param it - The option declaration, or an already initialized option.
 * @param owned - Whether `it` is a copy nobody else holds, arrays copied, which is what
 * `optionDeclarations()` yields: it is then built from as it stands instead of being copied
 * again.
 * @param defer - Whether to leave the locking of its derived properties to the caller, who
 * then calls `lockOption()` before anybody else can hold the option (SIG-1345).
 * @returns A new internal option.
 */
export function initOptionSync(
  it: Option | InternalOption,
  owned = false,
  defer = false
): InternalOption {
  if (typeof it === 'object' && Internal in it && it[Internal].state === InternalState.OK) {
    return it as InternalOption;
  }

  // copy the declaration instead of decorating it so the caller's object is
  // never written to
  const opt: Option = owned ? (it as Option) : copyDeclaration(it);

  const long = new Set<string>();
  const short = new Set<string>();
  // whether the format carries a value hint, `<value>` or `[value]`: the one thing that makes an
  // option take a value. A declaration cannot add one the format lacks (SIG-1154)
  let isFlag = true;

  if (opt.format !== undefined) {
    const parts = opt.format && typeof opt.format === 'string' && opt.format.split(optionSplitRE);
    if (!parts) {
      throw diagnostic(
        TypeError,
        'SIGIL_OPTION_FORMAT_INVALID',
        'Expected option format to be a non-empty string'
      );
    }

    for (const p of parts) {
      // `test()` and a slice rather than `match()`, which allocates a result array per token
      // to hand back what the pattern already said: a long spelling is `--` and its name
      // (SIG-1337)
      if (optionLongLikeRE.test(p)) {
        if (!optionLongRE.test(p)) {
          throw diagnostic(
            TypeError,
            'SIGIL_OPTION_FORMAT_INVALID',
            `Invalid option format: ${escapeControls(p)}`
          );
        }
        long.add(p);
        opt.name ??= p.slice(2);
        continue;
      }

      if (optionShortRE.test(p)) {
        short.add(p);
      } else {
        const m = p.match(optionHintRE);
        if (m) {
          // we have an option, not a flag
          opt.hint ??= m[2];
          isFlag = false;
          if (m[1] === '<') {
            opt.required ??= true;
          }
        } else if (!optionNameRE.test(p)) {
          // not a long name, a short name, or a hint, so the only thing
          // left it can be is a bare name; anything else is malformed
          // and would otherwise become an untypable option
          throw diagnostic(
            TypeError,
            'SIGIL_OPTION_FORMAT_INVALID',
            `Invalid option format: ${escapeControls(p)}`
          );
        } else if (!opt.name) {
          opt.name = p;
          long.add(`--${opt.negate ? 'no-' : ''}${opt.name}`);
        }
      }
    }

    opt.name ??= short[Symbol.iterator]().next().value?.slice(1);
    // a format that is only a hint, `<v>`, says what the value is and spells nothing, so the
    // name is the spelling, as it is with no format at all. It is how an option declared by
    // `name` takes a value, now that `hint` on a flag is refused (SIG-1154); without it the
    // option had no spelling, so argv could not reach it and its label was empty
    if (opt.name && long.size === 0 && short.size === 0) {
      long.add(`--${opt.name}`);
    }
  } else if (opt.name) {
    long.add(`--${opt.name}`);
  }

  if (!opt.name) {
    throw diagnostic(
      TypeError,
      'SIGIL_OPTION_FORMAT_INVALID',
      'Expected option name to be a non-empty string'
    );
  }

  if (isFlag) {
    // `choices`, `hint` and `complete` each say what the option's value is, and a flag has none.
    // They used to turn a flag into a valued option with an implied hint, which no type can see
    // while the declaration is being typed, so the format is where an option says it takes one
    const stray = (['choices', 'hint', 'complete'] as const).filter((k) => opt[k] !== undefined);
    if (stray.length > 0) {
      const name = escapeControls(opt.name);
      // the example is the format the author wrote with a hint on the end, and a hint that
      // would be refused next, or is empty, is not the one to suggest
      const declared = opt.hint && !opt.hint.endsWith('...') ? opt.hint : 'value';
      const hint = escapeControls(declared);
      const written = escapeControls(
        typeof opt.format === 'string' && opt.format ? opt.format : `--${opt.name}`
      );
      throw diagnostic(
        TypeError,
        'SIGIL_CONTRADICTORY_DECLARATION',
        `Option "${name}" declares ${stray.map((k) => `\`${k}\``).join(' and ')} but its format has no value: put <${hint}> or [${hint}] in the format, as in \`${written} <${hint}>\``
      );
    }
  }

  if (opt.hint?.endsWith('...')) {
    // a variadic hint promises `--tag a b c`, which an option never does;
    // only a positional argument can consume consecutive values
    throw diagnostic(
      TypeError,
      'SIGIL_CONTRADICTORY_DECLARATION',
      `Option "${escapeControls(opt.name)}" hint cannot be variadic; use \`multiple: true\` to collect repeated uses into an array`
    );
  }

  if (opt.type && !OPTION_DATA_TYPES.has(opt.type)) {
    throw diagnostic(
      Error,
      'SIGIL_DATA_TYPE_UNSUPPORTED',
      `Option "${escapeControls(opt.name)}" has unsupported data type "${escapeControls(opt.type)}"`
    );
  }

  // a description may have been written as a thunk, which is what makes one
  // translatable: see `DescThunk`. Resolved here, so that `InternalOption.desc`
  // is a string and help -- the only reader -- meets no function
  //
  // only where the declaration had one, because normalizing must not *add* a
  // key the caller never wrote: the copy echoes the declaration, and `hidden`
  // always reading back a boolean is a declared exception rather than the rule
  if (opt.desc !== undefined) {
    opt.desc = resolveDesc(opt.desc, () => `the "${escapeControls(opt.name!)}" option`);
  }

  // parse negate
  const m = opt.name.startsWith('no-') ? opt.name.match(optionNegateRE) : null;
  if (m && isFlag && opt.negate !== false) {
    opt.negate = true;
    opt.name = m[1];
    long.add(`--${opt.name}`); // add non-negated value
  }

  opt.type ||= isFlag ? 'bool' : 'string';

  // a default the parser supplied is weaker than one the schema declared: it
  // gives way to the twin that shares its destination, if there is one
  let impliedDefault = false;

  if (isFlag) {
    if (opt.type === 'auto' || opt.type === 'yesno') {
      opt.type = 'bool';
    } else if (opt.type !== 'bool' && opt.type !== 'count') {
      throw diagnostic(
        Error,
        'SIGIL_CONTRADICTORY_DECLARATION',
        "Option flags must have type of 'auto', 'bool', 'count', or 'yesno'"
      );
    }
    if (opt.type === 'count' && opt.multiple) {
      // a counter already collects repeated uses -- into a number rather than an
      // array -- so `multiple` asks for nothing it does not do, and the two are
      // read by different code paths that disagree: the counting path ignores
      // `multiple` when the flag is used, and the fallback wraps the default in
      // an array when it is not, so the value changes shape depending on argv
      throw diagnostic(
        TypeError,
        'SIGIL_CONTRADICTORY_DECLARATION',
        `Option "${escapeControls(opt.name)}" cannot be a counter and collect; \`type: 'count'\` already counts repeated uses`
      );
    }
    if (opt.default === undefined) {
      opt.default = opt.type === 'count' ? 0 : !!opt.negate;
      impliedDefault = true;
    }
  } else if (opt.type === 'count') {
    throw diagnostic(Error, 'SIGIL_CONTRADICTORY_DECLARATION', 'Only flags can be of type "count"');
  }

  if (opt.alias !== undefined) {
    let aliases;
    if (typeof opt.alias === 'string') {
      aliases = new Set(opt.alias.split(optionAliasSplitRE));
    } else if (Array.isArray(opt.alias)) {
      aliases = new Set(
        opt.alias.flatMap((a) => {
          if (typeof a !== 'string') {
            throw diagnostic(
              TypeError,
              'SIGIL_DECLARATION_TYPE',
              'Expected option alias to be a string or list of strings'
            );
          }
          return a.split(optionAliasSplitRE);
        })
      );
    } else {
      throw diagnostic(
        TypeError,
        'SIGIL_DECLARATION_TYPE',
        'Expected option alias to be a string or list of strings'
      );
    }

    for (const alias of aliases) {
      let m = alias.match(optionShortRE);
      if (m) {
        short.add(m[0]);
        continue;
      }

      m = alias.match(optionLongMaybeDashesRE);
      if (m) {
        long.add(`--${m[1]}`);
        continue;
      }

      throw diagnostic(
        TypeError,
        'SIGIL_OPTION_FORMAT_INVALID',
        `Invalid option alias "${escapeControls(alias)}"`
      );
    }
  }

  const envs = envNames(opt.env, 'option');

  if (opt.choices !== undefined) {
    if (!Array.isArray(opt.choices)) {
      throw diagnostic(
        TypeError,
        'SIGIL_DECLARATION_TYPE',
        'Expected option choices to be an array'
      );
    }
  }

  // a source suggests a value, which only an option that takes one has
  if (opt.complete !== undefined) {
    if (typeof opt.complete !== 'function') {
      throw diagnostic(
        TypeError,
        'SIGIL_DECLARATION_TYPE',
        'Expected option complete to be a function'
      );
    }
  }

  if (opt.transform && typeof opt.transform !== 'function') {
    throw diagnostic(
      TypeError,
      'SIGIL_DECLARATION_TYPE',
      'Expected option transform function to be a function'
    );
  }

  // the group becomes a heading of its own, so it is checked here rather than
  // where it is printed: a bad declaration is worth rejecting while the schema is
  // being built, not when somebody asks for help
  if (opt.group !== undefined) {
    opt.group = assertSectionTitle(opt.group, `option "${escapeControls(opt.name)}" group`);
  }

  const label = long[Symbol.iterator]().next().value || short[Symbol.iterator]().next().value;

  assertProducibleChoices(opt, `option ${label}`);

  // the option is a plain object: `choices`, `default`, `multiple`,
  // `required`, `transform`, and `type` are read on every parse, so changing
  // one of those changes what the parser reads
  const internal = Object.defineProperty(opt, Internal, {
    configurable: true,
    value: {
      dest: camelCase(opt.name),
      envs,
      impliedDefault,
      isFlag,
      label,
      format: label + (isFlag ? '' : opt.required ? `=<${opt.hint}>` : `=[${opt.hint}]`),
      long,
      short,
      skipDefault: false,
      state: InternalState.OK,
    },
  }) as InternalOption;

  if (!defer) {
    lockOption(internal);
  }

  return internal;
}

/**
 * Makes what an option's build read once read-only.
 *
 * Everything was read out of the format string and the alias and environment lists to
 * build the spellings the registry indexes and the destination the value lands on, so none
 * of those can move afterwards. Split from `initOptionSync()` so that a command whose
 * options nobody has asked for yet can leave it until somebody does (SIG-1345).
 *
 * @param internal - An option `initOptionSync()` built with `defer`.
 */
export function lockOption(internal: InternalOption): void {
  // read now and not when somebody assigns: the label is not a locked property
  const { label } = internal[Internal];

  lockDerived(
    internal,
    ['alias', 'env', 'format', 'name', 'negate'],
    (prop) =>
      `Cannot set "${prop}" on the initialized "${escapeControls(label)}" option: it built the option's spellings, destination, and environment fallbacks, so declare another option and add it to the registry instead`
  );
}

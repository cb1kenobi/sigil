import {
  Schema,
  visit,
  type Document,
  type Scalar,
  type DocumentOptions,
  type ParseOptions,
  type ScalarTag,
  type SchemaOptions,
} from 'yaml';
import { stringifyString } from 'yaml/util';

/**
 * The schema this store reads every file with, pinned rather than defaulted.
 *
 * ## YAML 1.1 and YAML 1.2 disagree about what a scalar means
 *
 * This is the one place a YAML store can silently disagree with the rest of the
 * library, so it is settled here rather than discovered in a bug report. Every
 * row below is measured against `yaml` 2.9.1 rather than read off a spec:
 *
 * | in the file | 1.2 core | 1.1 |
 * | -- | -- | -- |
 * | `verbose: yes` | string `'yes'` | boolean `true` |
 * | `verbose: no` | string `'no'` | boolean `false` |
 * | `verbose: on` / `off` | string | boolean |
 * | `mode: 017` | **number 17** | **number 15** |
 * | `at: 12:30` | string `'12:30'` | **number 750** |
 * | `at: 1:2:3` | string | **number 3723** |
 * | `size: 1_000` | string `'1_000'` | number 1000 |
 * | `when: 2026-10-19` | string | a `Date` |
 * | `a: 0o17` | number 15 | string `'0o17'` |
 *
 * The famous one is the first -- the Norway problem, `NO` for Norway becoming
 * `false` -- and it is **not** the one that would bite a CLI config here. The
 * two that would are `017` and `12:30`: a file mode written the way every shell
 * writes one is a different number under the two versions, and a time or a
 * version-ish string is a number under 1.1. Both are silent.
 *
 * ## On this library's own `bool` the two versions happen to agree
 *
 * `transformValue()`'s `bool` takes `true`/`t`/`yes`/`y`/`on`/`1` and their
 * negatives, so `verbose: yes` reaches a `bool` setting as `true` whether the
 * parser handed over the string `'yes'` or the boolean `true`. Measured through
 * a real `createConfigSync()`, under "what a scalar reaches a setting as" in
 * `test/options.test.ts` -- this used to cite a `test/version.test.ts` that has
 * never existed in this package, which is the dead-instruction class AGENTS.md
 * keeps an entry about: a comment naming a file a reader then goes looking for.
 *
 * That agreement is **luck rather than design**, which is the argument for
 * pinning rather than leaving it to the parser's default: the two vocabularies
 * were settled independently, and a narrower `bool` -- minimist's "anything but
 * `'false'`", or yargs-parser's "only `'true'`", both of which AGENTS.md records
 * refusing -- would have made the YAML version decide what `verbose: no` means.
 * Nothing stops a word being added to one of them and not the other.
 *
 * ## What the pin costs, which is nothing today
 *
 * `yaml` 2.9.1 already defaults to `version: '1.2'` with the core schema, so the
 * pin changes no answer -- measured. What it buys is that a `yaml` major that
 * moved its default would not move what a user's file means, which is the one
 * thing a store must not let a dependency decide.
 *
 * ## One thing is *not* 1.2 core, and it is deliberate
 *
 * The `<<` merge key is enabled, by `MERGE` below, and the 1.2 core schema does
 * not have it. Without it a `<<` is a literal key spelled `<<` -- a file that reads
 * **wrong** rather than a file that errors, which is the worst of the three
 * outcomes available. Reading it is the whole reason to enable it; writing
 * through one is refused in `write.ts`, with three measured reasons.
 */
const VERSION = '1.2';

/** `yaml`'s own merge key tag, which it does not export by itself. */
const YAML_MERGE = new Schema({ merge: true, schema: 'core' }).tags.find(
  (tag) => tag.tag === 'tag:yaml.org,2002:merge'
) as ScalarTag;

/**
 * The scalars a file writes as a plain `<<` under a tag that makes it a string,
 * `!!str` or `!`, which `markStringMerges()` found.
 */
const STRING_MERGES = new WeakSet<object>();

/**
 * Makes a `<<` the file tags as a string read as one (SIG-1522).
 *
 * `yaml` merges any **plain** scalar key spelled `<<`, whatever its tag, and
 * then writes the key quoted, so it was a merge until the first save and an
 * ordinary key after it. A node that is not plain is not merged, so each is
 * marked quoted for the read, and remembered so that it is written as it was.
 *
 * @param doc - The parsed document, which is modified.
 */
export function markStringMerges(doc: Document): void {
  visit(doc, {
    Scalar(_key, node) {
      if (
        node.value === '<<' &&
        node.type === 'PLAIN' &&
        (node.tag === '!' || node.tag === 'tag:yaml.org,2002:str')
      ) {
        node.type = 'QUOTE_DOUBLE';
        STRING_MERGES.add(node);
      }
    },
  });
}

/**
 * A tag's `stringify`, with a marked string written plain again. The writer
 * changes a node's value in place, so a marked node given another one is put
 * back to plain, which is how the file had it.
 */
function asWritten(stringify: NonNullable<ScalarTag['stringify']>): ScalarTag['stringify'] {
  return (item: Scalar, ...rest) => {
    if (STRING_MERGES.has(item)) {
      if (item.value === '<<') {
        return '<<';
      }
      item.type = 'PLAIN';
    }
    return stringify(item, ...rest);
  };
}

/**
 * The merge key, without `yaml`'s habit of writing every string `<<` as one.
 *
 * Its own `stringify` answers `<<` for any scalar holding that text, so a
 * quoted `"<<"` key, which is an ordinary key, was written bare and read back
 * as a merge (SIG-1502). A merge key parses to a symbol, and a plain scalar
 * spelled `<<` in the file was a value, so those two are written as they
 * were. Anything else is a string, written as `yaml` writes one, which keeps
 * its quotes and quotes a new one.
 */
const MERGE: ScalarTag = {
  ...YAML_MERGE,
  stringify: (item, ctx, onComment, onChompKeep) =>
    typeof item.value === 'symbol' || (item.type === 'PLAIN' && item.source === '<<')
      ? '<<'
      : stringifyString(item, { ...ctx, actualString: true }, onComment, onChompKeep),
};

/**
 * What every parse in this package reads with.
 *
 * `version` and `schema` were written down as a **declared sabotage survivor**
 * -- `yaml` 2.9.1 already defaults to 1.2 with the core schema, so removing
 * either was said to change no answer. That is false, and a review round
 * measured it: a document that names its **own** version is what separates
 * them. With `%YAML 1.1` at the top and `schema` removed, `Document.setSchema`
 * takes the directive and installs `yaml-1.1`, after which `yes` is `true`,
 * `017` is `15`, `12:30` is `750` and a date is a `Date` -- which is the whole
 * Norway family this pin exists to refuse, arriving through a door the pin
 * was thought not to need. So it is a real guard, `should keep 1.2 core over a
 * document that names its own version` is the test it had none of, and the
 * figure in AGENTS.md's sabotage tally moved with it.
 *
 * `version` on its own really is the default restated, and it stays for the
 * reason the entry above gives: a `yaml` major that moved its default would
 * move what a user's file means, which is the one thing a store must not let a
 * dependency decide.
 */
export const PARSE_OPTIONS: DocumentOptions & ParseOptions & SchemaOptions = {
  // `yaml` writes every `NaN` as `.nan`, and one the file already holds is left
  // as it is spelled (SIG-1459)
  customTags: (tags) =>
    [...tags, MERGE].map((tag) => {
      // the two that write a string `<<`: `!!str` picks the string tag, and
      // `!` picks by the value, which is the merge tag
      if (typeof tag === 'object' && !tag.collection && tag.stringify) {
        if (tag.tag === 'tag:yaml.org,2002:str' || tag === MERGE) {
          return { ...tag, stringify: asWritten(tag.stringify) };
        }
      }
      if (typeof tag !== 'object' || !('test' in tag) || !tag.test?.test('.nan')) {
        return tag;
      }
      return {
        ...tag,
        stringify: (item, ...rest) =>
          typeof item.source === 'string' && tag.test!.test(item.source) && Number.isNaN(item.value)
            ? item.source
            : tag.stringify!(item, ...rest),
      };
    }),
  // where a repeated key is reported is worked out from these, in `read.ts`
  keepSourceTokens: true,
  // `MERGE`, in `customTags`, is the merge key; `true` would add `yaml`'s own
  merge: false,
  schema: 'core',
  // duplicate keys are found by `assertReadable()` instead: `yaml`'s own check
  // compares every pair of keys in a mapping, so a large one took quadratic time
  // (SIG-1410). Its default is the same check, so this has to say `false`
  uniqueKeys: false,
  version: VERSION,
};

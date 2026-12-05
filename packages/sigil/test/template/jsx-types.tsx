/**
 * What the host prop types accept and refuse, asserted by the type checker.
 *
 * Nothing here runs. It is checked by `tsconfig.jsx.json`, which the package's
 * `type-check` script runs after the ordinary pass -- so `pnpm check` fails if
 * any of it stops holding.
 *
 * It exists because `test/template/props.test.ts` cannot do this job. That test
 * pins the one hand-written list in `props.ts` and nothing else, so restoring
 * the defect these assertions were written for -- `Authored<>` keyed on the
 * value type, where `Color` is `number` and swallowed every numeric property --
 * would leave `pnpm test` green with `<box paddingTop={1} />` rejected and
 * `<box color={39} />` accepted, which is both answers backwards.
 *
 * A separate tsconfig rather than the package's own, for one reason: JSX needs
 * `jsxImportSource`, and pointing that at `@ttylabs/sigil` would make this
 * package's type-check depend on its own `dist/`. The `paths` mapping there
 * sends it to `src/` instead, so a source edit is checked without a build.
 *
 * Every `@ts-expect-error` must stay an error and everything without one must
 * keep compiling; TypeScript reports an unused directive, so both directions
 * fail loudly.
 */

import { Button } from '../../src/components/button.js';
import { type Element, HANDLER_PROPS, type HandlerProp } from '../../src/element/index.js';
import { For, Loading, Show } from '../../src/renderer/index.js';
import { Computed, resource, State } from '../../src/signals/index.js';
import type { ReservedProps } from '../../src/template/props.js';
import type { HostProps } from '../../src/template/runtime.js';

// --- the host element vocabulary ---

// @ts-expect-error -- not one of the three host types
const unknownElement = <txet>nope</txet>;

// @ts-expect-error -- a longhand that does not exist
const misspelledLonghand = <box padddding="1" />;

// @ts-expect-error -- a shorthand that does not exist
const misspelledShorthand = <box bordr="round" />;

// @ts-expect-error -- a keyword union stays itself
const badKeyword = <box display="grid" />;

// @ts-expect-error -- and in the kebab spelling, which is the same property
const badKeywordKebab = <box flex-direction="sideways" />;

// --- the reactivity rule, which is the thing a tagged template cannot check ---

// @ts-expect-error -- `when` is a thunk; a value is not reactive and never fires
const notAThunk = <Show when={'not a thunk'}>{() => <text>x</text>}</Show>;

const thunk = <Show when={() => true}>{() => <text>x</text>}</Show>;
const list = <For each={() => ['a']}>{(item: string) => <text>{item}</text>}</For>;

// `Loading` is handed the resource, and its children are handed the value it holds
const names = resource(
  () => 'a',
  (key) => Promise.resolve([key]),
  { initial: [] as string[] }
);
const loaded = (
  <Loading resource={names} fallback={() => <text>loading</text>}>
    {(value) => <text>{() => value().join(',')}</text>}
  </Loading>
);
const notAResource = (
  // @ts-expect-error -- a resource is what it watches, and a bare value is not one
  <Loading resource={'a'} fallback={() => <text>x</text>}>
    {() => <text>x</text>}
  </Loading>
);

// --- a control's `disabled` is read, so anything that reads as a boolean will do ---

const valid = new State(false);
const disabledByThunk = <Button disabled={() => !valid.get()} label="Save" />;
const disabledByComputed = <Button disabled={new Computed(() => !valid.get())} label="Save" />;

// @ts-expect-error -- a string is refused, `'false'` above all
const disabledByString = <Button disabled="false" label="Save" />;

// --- a colour is spelled, never counted ---

// @ts-expect-error -- parseColor refuses "39"; it wants red, #ff8800, palette(39)
const numericColor = <box color={39} />;

// @ts-expect-error -- the same rule through the props type rather than through JSX
const numericColorProp: HostProps['color'] = 39;

const namedColor = <box color="red" backgroundColor="#ff8800" borderColor="palette(39)" />;

// --- and a count is counted, which is what the colour branch used to break ---

const numericLonghands = <box paddingTop={1} flex-grow={1} order={0} z-index={2} />;
const numericProp: HostProps['paddingTop'] = 1;
const lengths = <box width={10} max-width="50%" />;

// --- a shorthand is written in either spelling, because the runtime takes both ---

const shorthandsKebab = <box flex-flow="column" font-weight="bold" text-decoration="underline" />;
const shorthandsCamel = <box flexFlow="column" fontWeight="bold" textDecoration="underline" />;

// --- the seven hooks are props, typed by the fields they set ---

// every hook has a prop, and its type is the field's: a hook `Element` gains and
// `ReservedProps` does not fails here as a missing key. `HANDLER_PROPS` is read
// so that the list this checks is the list the runtime branches on
type EveryHookIsAProp = { [K in HandlerProp]: HostProps[K] };
const hookNames: readonly HandlerProp[] = HANDLER_PROPS;

// and `ReservedProps` carries these names and no others -- written out because an
// interface cannot be enumerated at run time, and checked against `RESERVED` by
// `props.test.ts`, which routes each of them through `setProp()`. Mutual
// assignability, so a name added to either side fails here
type ReservedNames =
  | 'class'
  | 'focusable'
  | 'href'
  | 'id'
  | 'key'
  | 'selectable'
  | 'tabindex'
  | HandlerProp;
type ReservedIsExactlyThose = [keyof ReservedProps] extends [ReservedNames]
  ? [ReservedNames] extends [keyof ReservedProps]
    ? true
    : never
  : never;
export const reservedIsExactlyThose: ReservedIsExactlyThose = true;

const keyed = <box onKey={(event) => event.stop()} focusable />;
const hooked = (
  <box
    onMouse={(event) => event.stop()}
    onPaste={(event) => void event.text}
    onFocusChange={(element, focused) => void (element.type + String(focused))}
    onScroll={(viewport) => void viewport.type}
    onResize={(element) => element.box === undefined}
    onLayout={() => false}
  />
);
const clearedHook = <box onKey={undefined} />;

// @ts-expect-error -- a wrong signature is a type error rather than a silent no-op
const wrongKeySignature = <box onKey={(count: number) => count} />;

// @ts-expect-error -- onResize answers whether it changed the tree
const wrongResizeReturn = <box onResize={() => 'changed'} />;

// @ts-expect-error -- a static value could only ever be a mistake
const staticHandler = <box onKey="x" />;

// --- a link is on a text, and may follow a signal (SIG-633) ---

const linkSignal = new State('https://example.com');
const linkStatic = <text href="https://example.com">docs</text>;
const linkReactive = <text href={() => linkSignal.get()}>docs</text>;
const linkCleared = <text href={undefined}>docs</text>;
const linkCondition = <text href={linkSignal.get() && 'https://a'}>docs</text>;
const linkNull = <text href={() => (linkSignal.get() ? 'https://a' : null)}>docs</text>;

// @ts-expect-error -- a URL is a string, not a number
const linkNumber = <text href={1}>docs</text>;

// @ts-expect-error -- a box draws no words of its own for a link to cover
const linkOnBox = <box href="https://example.com" />;

const linkMeasure = () => ({ height: 1, width: 1 });
const linkPaint = () => {};
// @ts-expect-error -- nor does a raw, which paints its own cells
const linkOnRaw = <raw href="https://a" measure={linkMeasure} paint={linkPaint} />;

// --- a ref is a callback and nothing else ---

const held = new State<Element | undefined>(undefined);
const refCallback = <box ref={(el) => el.addClass('row')} />;
const refToState = <text ref={(el) => held.set(el)}>x</text>;

// @ts-expect-error -- a State is `ref={(el) => node.set(el)}`, not the State itself
const refState = <box ref={held} />;

// @ts-expect-error -- a value is not a callback
const refValue = <box ref="x" />;

// --- a raw may be tracked, and only by a flag ---

const rawMeasure = () => ({ height: 1, width: 1 });
const rawPaint = () => {};
const trackedRawFlag = <raw tracked measure={rawMeasure} paint={rawPaint} />;
const trackedRawOff = <raw tracked={false} measure={rawMeasure} paint={rawPaint} />;
// @ts-expect-error -- a flag is read once, so a function would only look reactive
const trackedByThunk = <raw tracked={() => true} measure={rawMeasure} paint={rawPaint} />;

export type Checked = typeof unknownElement &
  typeof misspelledLonghand &
  typeof misspelledShorthand &
  typeof badKeyword &
  typeof badKeywordKebab &
  typeof notAThunk &
  typeof thunk &
  typeof list &
  typeof loaded &
  typeof notAResource &
  typeof numericColor &
  typeof numericColorProp &
  typeof namedColor &
  typeof numericLonghands &
  typeof numericProp &
  typeof lengths &
  typeof shorthandsKebab &
  typeof shorthandsCamel &
  typeof keyed &
  typeof hooked &
  typeof clearedHook &
  typeof wrongKeySignature &
  typeof wrongResizeReturn &
  typeof staticHandler &
  typeof linkStatic &
  typeof linkReactive &
  typeof linkCleared &
  typeof linkCondition &
  typeof linkNull &
  typeof linkNumber &
  typeof linkOnBox &
  typeof linkOnRaw &
  typeof refCallback &
  typeof refToState &
  typeof refState &
  typeof refValue &
  typeof trackedRawFlag &
  typeof trackedRawOff &
  typeof trackedByThunk &
  typeof disabledByThunk &
  typeof disabledByComputed &
  typeof disabledByString &
  EveryHookIsAProp &
  typeof hookNames;

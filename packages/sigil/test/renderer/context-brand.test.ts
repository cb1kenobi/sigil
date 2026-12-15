import {
  createContext,
  provideContext,
  useContext,
  type Context,
} from '../../src/renderer/index.js';
import { describe, expect, it } from 'vitest';

/**
 * Checked by `pnpm type-check`, which covers the test tree: each `@ts-expect-error`
 * below is an assertion, and one that stops erroring fails the build as surely as
 * one that starts.
 */
describe('a context', () => {
  // the published declarations dropped `id` as `@internal` (SIG-1110), after which
  // `Context<T>` was structural and `{ defaultValue }` type-checked as one, and then
  // failed at run time because it never went through `createContext()` (SIG-1228)
  it('should refuse a plain object where a context is expected', () => {
    // @ts-expect-error a literal is not a context
    const asContext: Context<string> = { defaultValue: 'plain' };
    // @ts-expect-error `provideContext()` takes what `createContext()` returned
    provideContext({ defaultValue: 'plain' }, 'x', () => 0);
    // @ts-expect-error nor does `useContext()`
    useContext({ defaultValue: 'plain' });
    expect(asContext.defaultValue).toBe('plain');
  });

  // in the source `id` is a required member too, which would refuse a literal without
  // the brand; the published declarations have no `id`, so it is a literal that has
  // one and nothing else that shows the brand is the thing doing the refusing
  it('should refuse a literal that has the internal id and no brand', () => {
    // @ts-expect-error the brand is what makes a context, whatever else it carries
    const forged: Context<string> = { defaultValue: 'plain', id: Symbol('forged') };
    expect(forged.defaultValue).toBe('plain');
  });

  it('should refuse a context of another type', () => {
    const theme = createContext('plain');
    // @ts-expect-error a number is not what a string context provides
    provideContext(theme, 1, () => 0);
    // @ts-expect-error a string context is not a number context
    const count: Context<number> = theme;
    expect(count).toBe(theme);
  });

  it('should still accept what createContext() returned, everywhere it did', () => {
    const theme: Context<string> = createContext('plain');
    const inferred = createContext(0, 'count');
    const named = createContext<string | undefined>(undefined);
    const seen = provideContext(theme, 'dark', () => useContext(theme));
    expect(seen).toBe('dark');
    expect(provideContext(inferred, 3, () => useContext(inferred))).toBe(3);
    expect(provideContext(named, 'x', () => useContext(named))).toBe('x');
    expect(useContext(inferred)).toBe(0);
  });
});

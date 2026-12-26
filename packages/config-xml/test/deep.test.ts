import { xml } from '../src/index.js';
import { file, read } from './helpers.js';
import { createConfig, createConfigSync } from '@ttylabs/sigil/config';
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// past the stack of a test worker, which 10,000 overflows and 7,000 does not, and no
// further: 100,000 took a Windows runner more than ten seconds a test
const DEPTH = 30_000;
const DEEP = `<config>${'<a>'.repeat(DEPTH)}1${'</a>'.repeat(DEPTH)}</config>`;

describe('a deeply nested file threw a bare RangeError (SIG-1533)', () => {
  it('should name the file, from either read', async () => {
    const path = file(DEEP);
    const refusal = `Failed to read ${path}: it is nested too deeply`;

    expect(() => xml(path).readSync()).toThrow(refusal);
    await expect(xml(path).read()).rejects.toThrow(refusal);
    expect(() => createConfigSync({ layers: [{ name: 'u', store: xml(path) }] })).toThrow(refusal);
    await expect(createConfig({ layers: [{ name: 'u', store: xml(path) }] })).rejects.toThrow(
      refusal
    );
  }, 30_000);

  it('should name the file from a save that reads it again, and leave it', async () => {
    const path = file('<config><b>1</b></config>');
    const config = createConfigSync({ layers: [{ name: 'u', store: xml(path) }] });
    config.set('b', '2');
    writeFileSync(path, DEEP);

    expect(() => config.saveSync()).toThrow(`Failed to read ${path}: it is nested too deeply`);
    await expect(config.save()).rejects.toThrow(`Failed to read ${path}: it is nested too deeply`);
    expect(() => xml(path).writeSync({ b: '2' })).toThrow(
      `Cannot write ${path}: the value, or what the file holds, is nested too deeply`
    );
    expect(read(path) === DEEP).toBe(true);
  }, 30_000);
});

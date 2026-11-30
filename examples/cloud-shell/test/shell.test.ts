import { cloudSchema } from '../src/cloud.ts';
import { describeValue, headerOf, paneOf, plain } from '../src/shell.ts';
import { commandLine } from '@ttylabs/sigil/components';
import { describe, expect, it } from 'vitest';

/** The pieces of the shell that are functions of data, which need no screen to be asked. */

describe('describeValue', () => {
  it('should make a table of an array of records, with a heading for every key of any row', () => {
    expect(
      describeValue([
        { name: 'a', machineType: 'e2' },
        { name: 'b', extra: 1 },
      ])
    ).toEqual({
      columns: [
        { header: 'NAME', key: 'name' },
        { header: 'MACHINE TYPE', key: 'machineType' },
        { header: 'EXTRA', key: 'extra' },
      ],
      kind: 'table',
      rows: [
        { name: 'a', machineType: 'e2' },
        { name: 'b', extra: 1 },
      ],
    });
  });

  it('should make a record of one object, with the names as wide as the longest and two over', () => {
    expect(describeValue({ a: 'x', longer: true, n: 3 })).toEqual({
      fields: [
        ['a', 'x'],
        ['longer', 'true'],
        ['n', '3'],
      ],
      kind: 'record',
      width: 8,
    });
  });

  it('should say that an empty list is empty, rather than draw a table with no rows', () => {
    expect(describeValue([])).toEqual({ kind: 'text', stream: 'out', text: 'Listed 0 items.' });
  });

  it('should show a string as it is and anything else as JSON', () => {
    expect(describeValue('Stopped [web-1].')).toEqual({
      kind: 'text',
      stream: 'out',
      text: 'Stopped [web-1].',
    });
    expect(describeValue(42)).toEqual({ kind: 'text', stream: 'out', text: '42' });
    // an array of things that are not records is not a table
    expect(describeValue(['a', 'b'])).toEqual({ kind: 'text', stream: 'out', text: '["a","b"]' });
  });
});

describe('headerOf', () => {
  it('should split a camel case key into words and put them in capitals', () => {
    expect(headerOf('machineType')).toBe('MACHINE TYPE');
    expect(headerOf('name')).toBe('NAME');
  });
});

describe('plain', () => {
  it('should take the colour out of what a command wrote, and the newline off its end', () => {
    // help is written in colour where the terminal has it, and a text element
    // draws an escape sequence's characters rather than obeying it
    expect(plain('\u001b[1mUsage:\u001b[22m cloud\r\n\r\n')).toBe('Usage: cloud');
  });
});

describe('paneOf', () => {
  /** The pane for a line, once the tree has read what the line names. */
  async function pane(text: string) {
    const line = await commandLine({ schema: cloudSchema() });
    try {
      line.at(text, text.length);
      // the command a line names is loaded after a pause, and `at()` is asked again
      // once it has: an inline command has no module to wait for, so it is the same answer
      const place = line.at(text, text.length);
      const typed = text.slice(text.lastIndexOf(' ') + 1);
      return paneOf({ place, typed });
    } finally {
      line.dispose();
    }
  }

  it('should say nothing of a line that names no command yet', async () => {
    expect(await pane('comp')).toEqual({});
  });

  it('should mark the part of the usage the cursor is on, and say what it is for', async () => {
    const view = await pane('compute instances create ');

    expect(view.usage?.filter((part) => part.current).map((part) => part.text)).toEqual(['<name>']);
    expect(view.desc).toBe('Create an instance');
    expect(view.detail).toEqual({
      desc: 'What to call the new instance',
      label: '<name>',
      note: 'required',
    });
    expect(view.choices).toBeUndefined();
  });

  it('should list the choices of an option once the cursor is on its value, and mark those the word begins', async () => {
    const view = await pane('compute instances create web-3 --machine-type e2-med');

    expect(view.choices).toEqual([
      { label: 'e2-micro', match: false },
      { label: 'e2-small', match: false },
      { label: 'e2-medium', match: true },
      { label: 'n2-standard-4', match: false },
    ]);
    expect(view.detail?.note).toBe('default e2-medium');
  });

  it('should not list the choices of an option while its own spelling is being typed', async () => {
    const view = await pane('compute instances create web-3 --machine-type');

    // the detail is the option's, and its choices are for the value that comes after it
    expect(view.detail?.label).toBe('--machine-type');
    expect(view.choices).toBeUndefined();
  });

  it('should list the choices of an argument too', async () => {
    const view = await pane('config set ');

    expect(view.choices?.map((choice) => choice.label)).toEqual(['project', 'region', 'zone']);
  });
});

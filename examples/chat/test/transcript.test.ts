import type { Assistant, Message, Note, User } from '../src/chat.ts';
import { estimateRows, messageAt, placeMessages, windowMessages } from '../src/transcript.ts';
import { State } from '@ttylabs/sigil/signals';
import { describe, expect, it } from 'vitest';

const user = (id: number, text: string): User => ({ id, kind: 'user', text });
const note = (id: number, text: string): Note => ({ id, kind: 'note', text, tone: 'info' });
const reply = (id: number, text: string): Assistant => ({
  id,
  kind: 'assistant',
  model: 'sigil-1',
  status: new State<'done' | 'streaming' | 'stopped'>('done'),
  text: new State(text),
});

describe('placeMessages()', () => {
  it('should say where each message starts and how tall they all are', () => {
    expect(placeMessages([3, 5, 2])).toEqual([0, 3, 8, 10]);
    expect(placeMessages([])).toEqual([0]);
  });
});

describe('messageAt()', () => {
  it('should find the message a row falls in, on a start and between two', () => {
    const tops = placeMessages([3, 5, 2]);
    expect([0, 2, 3, 7, 8, 9].map((row) => messageAt(tops, row))).toEqual([0, 0, 1, 1, 2, 2]);
    // past the end is the last, and nothing is the first
    expect(messageAt(tops, 99)).toBe(2);
    expect(messageAt(placeMessages([]), 4)).toBe(0);
  });
});

describe('windowMessages()', () => {
  const tops = placeMessages(Array.from({ length: 100 }, () => 10));

  it('should hold the view and a page of messages either side of it', () => {
    // rows 300 to 340 are in view, so 260 to 380 are wanted: messages 26 to 37
    expect(windowMessages(tops, 300, 40)).toEqual({ end: 38, first: 26 });
  });

  it('should stop at the first message and at the last', () => {
    expect(windowMessages(tops, 0, 40)).toEqual({ end: 8, first: 0 });
    expect(windowMessages(tops, 960, 40)).toEqual({ end: 100, first: 92 });
  });

  it('should build a message taller than the view whole', () => {
    const tall = placeMessages([200, 10]);
    expect(windowMessages(tall, 100, 20)).toEqual({ end: 1, first: 0 });
  });

  it('should hold nothing for no messages', () => {
    expect(windowMessages(placeMessages([]), 0, 24)).toEqual({ end: 0, first: 0 });
  });
});

describe('estimateRows()', () => {
  it('should take the source lines at the bubble width, with its label, borders and gap', () => {
    // 60 columns: the bubble's room is 60 - 2 = 58 * 0.8 = 46, less 4 and 1 = 41
    const lines = ['a'.repeat(10), '', 'b'.repeat(90)].join('\n');
    // one row, a blank row, three rows, and 3 of chrome and 1 of gap
    expect(estimateRows(reply(1, lines) as Message, 60)).toBe(1 + 1 + 3 + 3 + 1);
    expect(estimateRows(user(2, 'hello'), 60)).toBe(1 + 3 + 1);
  });

  it('should give a reply with nothing yet a row to say so', () => {
    expect(estimateRows(reply(1, ''), 60)).toBe(1 + 3 + 1);
  });

  it('should give a note its lines at the width it has', () => {
    expect(estimateRows(note(3, 'one\ntwo'), 60)).toBe(2 + 1);
  });
});

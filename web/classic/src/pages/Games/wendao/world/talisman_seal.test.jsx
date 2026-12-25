/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

import React from 'react';
import { act, create } from 'react-test-renderer';
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../../i18n/locales/en.json';
import TalismanSealCard from './TalismanSealCard';

const i18n = i18next.createInstance();
const board = {
  day: '2024-01-01',
  initial_mask: 238,
  par: 3,
  done: false,
  solves: 0,
  milestones: [1, 3, 7, 15].map((at) => ({ at, lit: false })),
};
const perfect = {
  ...board,
  done: true,
  solves: 1,
  milestones: board.milestones.map(({ at }) => ({ at, lit: at === 1 })),
  moves: [0, 4, 8],
  reference_moves: [8, 4, 0],
  grade: 'supreme',
  reward: { stone: 68, herb: 34, essence: 9 },
};
const response = { talisman_seal_result: perfect, res: { stone: 78 } };
const text = (node) =>
  typeof node === 'string' ? node : node.children.map(text).join('');
const cells = () =>
  tree.root.findAll((node) => node.props['data-cell'] != null);
const mask = () =>
  cells().reduce(
    (bits, cell, i) => bits | (Number(cell.props['aria-pressed']) << i),
    0,
  );
const button = (label) =>
  tree.root.findAllByType('button').find((node) => text(node) === label);
const tap = (i) =>
  act(() => {
    cells()[i].props.onClick();
  });
const click = (label) =>
  act(async () => {
    const control = button(label);
    expect(control, label).toBeDefined();
    expect(control.props.disabled, label).toBeFalsy();
    await control.props.onClick();
  });
let tree;

beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en }, initImmediate: false }),
);
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

async function openCard(options = {}) {
  const props = {
    load: mock(async () => ({ data: board })),
    settle: mock(async () => ({ data: response })),
    onUpdate: mock(() => {}),
    onRecover: mock(() => {}),
    ...options,
  };
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <TalismanSealCard {...props} />
      </I18nextProvider>,
    );
  });
  const toggle = tree.root.findByProps({ className: 'wd-seal-toggle' });
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(props.load).not.toHaveBeenCalled();
  await act(async () => toggle.props.onClick());
  return props;
}

test('each seal flips precisely its orthogonal cross, trials stay local and undo/reset preserve the initial board', async () => {
  const { load, settle } = await openCard();
  expect(cells()).toHaveLength(9);
  expect(mask()).toBe(238);
  expect(button('Seal').props.disabled).toBe(true);
  expect(text(tree.root)).toContain('Lit 6/9');
  expect(text(tree.root)).toContain('Best 3');
  expect(text(tree.root)).not.toContain('Optimal moves');
  for (let i = 0; i < 9; i++) {
    tap(i);
    cells().forEach((cell, j) => {
      const distance =
        Math.abs((i % 3) - (j % 3)) +
        Math.abs(Math.floor(i / 3) - Math.floor(j / 3));
      expect(cell.props.type).toBe('button');
      expect(cell.props['aria-label']).toBe('Talisman ' + j);
      expect(cell.props['aria-pressed']).toBe(
        Boolean(238 & (1 << j)) !== distance <= 1,
      );
    });
    await click('Undo');
    expect(mask()).toBe(238);
  }
  for (let i = 0; i < 9; i++) tap(i);
  expect(cells().every((c) => c.props.disabled)).toBe(true);
  expect(text(tree.root)).toContain('Moves 9/9');
  await click('Reset');
  expect(mask()).toBe(238);
  expect(button('Undo').props.disabled).toBe(true);
  expect(load).toHaveBeenCalledTimes(1);
  expect(settle).not.toHaveBeenCalled();
});

test('confirmation sends one frozen sequence, awards and reference replay use the server report', async () => {
  let resolve;
  const pending = new Promise((r) => {
    resolve = r;
  });
  const { settle, load, onUpdate } = await openCard({
    settle: mock(() => pending),
  });
  tap(0);
  await click('Seal');
  expect(text(tree.root)).toContain('Some seals are dark');
  await click('Keep practicing');
  tap(4);
  tap(8);
  expect(mask()).toBe(511);
  await click('Seal');
  expect(text(tree.root)).toContain('All nine are lit');
  expect(settle).not.toHaveBeenCalled();
  const confirm = button('Confirm seal').props.onClick;
  let submitted;
  act(() => {
    submitted = confirm();
    confirm();
  });
  expect(settle).toHaveBeenCalledTimes(1);
  expect(settle.mock.calls[0][0]).toEqual({
    request_id: expect.any(String),
    expected_day: board.day,
    moves: [0, 4, 8],
  });
  expect(cells().every((c) => c.props.disabled)).toBe(true);
  await act(async () => {
    resolve({ data: response });
    await submitted;
  });
  expect(load).toHaveBeenCalledTimes(1);
  expect(onUpdate).toHaveBeenCalledWith(response);
  expect(text(tree.root)).toContain('Divine Seal');
  expect(text(tree.root)).toContain(
    'Spirit stones +68 · Artifact essence +9 · Spirit herbs +34',
  );
  expect(text(tree.root)).toContain('Optimal moves 8 → 4 → 0');
  expect(
    cells()
      .filter((c) => c.props.className === 'is-reference')
      .map((c) => c.props['data-cell']),
  ).toEqual([0, 4, 8]);
  expect(cells()[8].props['aria-label']).toContain('Optimal step 1');
  expect(
    tree.root.findAllByProps({ role: 'img', className: 'is-lit' }),
  ).toHaveLength(1);
  expect(button('Seal')).toBeUndefined();
  await click('Replay from the start');
  expect(mask()).toBe(238);
  for (const i of perfect.reference_moves) await click('Next · Flip ' + i);
  expect(mask()).toBe(511);
  await click('Back to report');
  expect(settle).toHaveBeenCalledTimes(1);
});

test('response lost after submission pulls the daily report and syncs inventory without posting twice', async () => {
  const load = mock(async () => ({ data: perfect })).mockResolvedValueOnce({
    data: board,
  });
  const { settle, onUpdate, onRecover } = await openCard({
    load,
    settle: mock(async () => ({ network: true, error: 'lost' })),
  });
  perfect.moves.forEach(tap);
  await click('Seal');
  await click('Confirm seal');
  expect(load).toHaveBeenCalledTimes(2);
  expect(settle).toHaveBeenCalledTimes(1);
  expect(onUpdate).not.toHaveBeenCalled();
  expect(onRecover).toHaveBeenCalledTimes(1);
  expect(text(tree.root)).toContain('Optimal moves');
  expect(button('Seal')).toBeUndefined();
});

test('two offline responses retain the draft and receipt id, a new UTC day clears the draft', async () => {
  const tomorrow = { ...board, day: '2024-01-02' };
  const load = mock(async () => ({ data: tomorrow }))
    .mockResolvedValueOnce({ data: board })
    .mockImplementationOnce(async () => {
      throw new Error('offline');
    });
  const { settle } = await openCard({
    load,
    settle: mock(async () => {
      throw new Error('offline');
    }),
  });
  tap(4);
  await click('Seal');
  await click('Confirm seal');
  expect(tree.root.findByProps({ role: 'alert' })).toBeDefined();
  expect(mask()).toBe(238 ^ 186);
  await click('Seal');
  await click('Confirm seal');
  expect(settle.mock.calls[1][0]).toEqual(settle.mock.calls[0][0]);
  expect(text(tree.root)).toContain(tomorrow.day);
  expect(mask()).toBe(238);
  expect(button('Seal').props.disabled).toBe(true);
});

test('invalid opening or forged result never displays an answer and the refresh control remains usable', async () => {
  const load = mock(async () => ({ data: board }))
    .mockResolvedValueOnce({ data: { ...board, reference_moves: [0, 4, 8] } })
    .mockResolvedValueOnce({ data: { ...perfect, reference_moves: [2, 3, 4] } })
    .mockResolvedValueOnce({ data: { ...perfect, grade: 'plain' } })
    .mockResolvedValueOnce({
      data: { ...perfect, reward: { ...perfect.reward, stone: 69 } },
    });
  await openCard({ load });
  for (let i = 0; i < 4; i++) {
    expect(cells()).toHaveLength(0);
    expect(text(tree.root)).not.toContain('Optimal moves');
    expect(text(tree.root)).not.toContain('Divine Seal');
    await click('Refresh today’s seals');
  }
  expect(cells()).toHaveLength(9);
});

test('a completed plain report shows capped gains and no editing controls', async () => {
  const done = {
    ...perfect,
    grade: 'plain',
    moves: [4],
    reward: { stone: 1, essence: 0, herb: 0, capped: true },
  };
  await openCard({ load: mock(async () => ({ data: done })) });
  expect(text(tree.root)).toContain('First Insight');
  expect(text(tree.root)).toContain('Storage was limited');
  expect(text(tree.root)).toContain('Spirit stones +1');
  expect(button('Undo')).toBeUndefined();
  expect(cells().every((c) => c.props.disabled)).toBe(true);
});

test('a longer solution can repeat a cell, and a stale read cannot reopen the completed board', async () => {
  const done = {
    ...perfect,
    solves: board.solves,
    milestones: board.milestones,
    moves: [4, 4, 0, 4, 8],
    grade: 'fine',
    reward: { stone: 40, herb: 20, essence: 5 },
  };
  const { settle } = await openCard({
    settle: mock(async () => ({ data: { talisman_seal_result: done } })),
  });
  done.moves.forEach(tap);
  expect(mask()).toBe(511);
  await click('Seal');
  await click('Confirm seal');
  expect(settle.mock.calls[0][0].moves).toEqual(done.moves);
  expect(text(tree.root)).toContain('Masterful Seal');
  await click('Replay from the start');
  await click('Refresh today’s seals');
  expect(text(tree.root)).toContain('Masterful Seal');
  expect(button('Seal')).toBeUndefined();
});

test('unmount aborts the pending read, ignoring even a transport that resolves after abort', async () => {
  const deferred = Promise.withResolvers();
  const load = mock(() => deferred.promise).mockResolvedValueOnce({
    data: board,
  });
  const { onRecover, onUpdate } = await openCard({ load });
  let read;
  act(() => {
    read = button('Refresh today’s seals').props.onClick();
  });
  const { signal } = load.mock.calls[1][1];
  expect(signal.aborted).toBe(false);
  act(() => tree.unmount());
  expect(signal.aborted).toBe(true);
  deferred.resolve({ data: perfect });
  await read;
  expect(onRecover).not.toHaveBeenCalled();
  expect(onUpdate).not.toHaveBeenCalled();
});

test.each(['success', 'offline'])(
  'unmounted writes have no store or recovery effects on %s',
  async (outcome) => {
    const deferred = Promise.withResolvers();
    const { load, onRecover, onUpdate } = await openCard({
      settle: mock(() => deferred.promise),
    });
    perfect.moves.forEach(tap);
    await click('Seal');
    let submitted;
    act(() => {
      submitted = button('Confirm seal').props.onClick();
    });
    act(() => tree.unmount());
    deferred.resolve(
      outcome === 'success' ? { data: response } : { network: true },
    );
    await submitted;
    expect(load).toHaveBeenCalledTimes(1);
    expect(onRecover).not.toHaveBeenCalled();
    expect(onUpdate).not.toHaveBeenCalled();
  },
);

test('going online automatically reconciles a lost write once and keeps inventory in sync', async () => {
  const original = globalThis.window;
  const target = new EventTarget();
  globalThis.window = target;
  try {
    const load = mock(async () => ({ data: perfect }))
      .mockResolvedValueOnce({ data: board })
      .mockResolvedValueOnce({ network: true });
    const { settle, onRecover, onUpdate } = await openCard({
      load,
      settle: mock(async () => ({ network: true })),
    });
    perfect.moves.forEach(tap);
    await click('Seal');
    await click('Confirm seal');
    expect(mask()).toBe(511);
    expect(text(tree.root)).not.toContain('Optimal moves');
    await act(async () => {
      target.dispatchEvent(new Event('online'));
      target.dispatchEvent(new Event('online'));
    });
    expect(text(tree.root)).toContain('Optimal moves 8 → 4 → 0');
    expect(onRecover).toHaveBeenCalledTimes(1);
    expect(onUpdate).not.toHaveBeenCalled();
    expect(settle).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
    target.dispatchEvent(new Event('online'));
    expect(load).toHaveBeenCalledTimes(3);
  } finally {
    if (original === undefined) delete globalThis.window;
    else globalThis.window = original;
  }
});

test.each(['valid', 'damaged', 'missing'])(
  'a cross-day replay with a %s current board never reveals yesterday’s answer',
  async (mode) => {
    const tomorrow = { ...board, day: '2024-01-02' };
    const data = {
      ...response,
      replayed: true,
      hero: { now: Date.parse(tomorrow.day) / 1000 },
    };
    if (mode === 'valid') data.talisman_seal = tomorrow;
    if (mode === 'damaged')
      data.talisman_seal = { ...tomorrow, solution: [0, 4, 8] };
    const load = mock(async () => ({ data: tomorrow })).mockResolvedValueOnce({
      data: board,
    });
    const { onUpdate, onRecover } = await openCard({
      load,
      settle: mock(async () => ({ data })),
    });
    perfect.moves.forEach(tap);
    await click('Seal');
    await click('Confirm seal');
    expect(load).toHaveBeenCalledTimes(mode === 'valid' ? 1 : 2);
    expect(onUpdate).not.toHaveBeenCalled();
    expect(onRecover).toHaveBeenCalledTimes(1);
    expect(text(tree.root)).not.toContain('Optimal moves');
    expect(text(tree.root)).toContain(tomorrow.day);
    expect(mask()).toBe(board.initial_mask);
    expect(button('Seal').props.disabled).toBe(true);
  },
);

test('a first write arriving after UTC midnight cannot patch yesterday even before the midnight timer fires', async () => {
  const tomorrow = { ...board, day: '2024-01-02' };
  const time = spyOn(Date, 'now').mockReturnValue(
    Date.parse(tomorrow.day) - 20000,
  );
  try {
    const deferred = Promise.withResolvers();
    const fresh = Promise.withResolvers();
    const load = mock(() => fresh.promise).mockResolvedValueOnce({
      data: board,
    });
    const { onUpdate, onRecover } = await openCard({
      load,
      settle: mock(() => deferred.promise),
    });
    perfect.moves.forEach(tap);
    await click('Seal');
    let submitted;
    act(() => {
      submitted = button('Confirm seal').props.onClick();
    });
    time.mockReturnValue(Date.parse(tomorrow.day));
    await act(async () => {
      deferred.resolve({ data: response });
    });
    expect(load).toHaveBeenCalledTimes(2);
    expect(onUpdate).not.toHaveBeenCalled();
    expect(text(tree.root)).not.toContain('Optimal moves');
    expect(text(tree.root)).not.toContain(board.day);
    await act(async () => {
      fresh.resolve({ data: tomorrow });
      await submitted;
    });
    expect(onRecover).toHaveBeenCalledTimes(1);
    expect(text(tree.root)).toContain(tomorrow.day);
    expect(mask()).toBe(board.initial_mask);
  } finally {
    time.mockRestore();
  }
});

test('a newer server snapshot during a write blocks late answers even if the next GET is also stale', async () => {
  const tomorrow = { ...board, day: '2024-01-02' };
  const deferred = Promise.withResolvers();
  const load = mock(async () => ({ data: tomorrow }))
    .mockResolvedValueOnce({ data: board })
    .mockResolvedValueOnce({ data: perfect });
  const props = await openCard({ load, settle: mock(() => deferred.promise) });
  perfect.moves.forEach(tap);
  await click('Seal');
  let submitted;
  act(() => {
    submitted = button('Confirm seal').props.onClick();
  });
  act(() =>
    tree.update(
      <I18nextProvider i18n={i18n}>
        <TalismanSealCard {...props} serverDay={tomorrow.day} />
      </I18nextProvider>,
    ),
  );
  await act(async () => {
    deferred.resolve({ data: response });
    await submitted;
  });
  expect(props.onUpdate).not.toHaveBeenCalled();
  expect(text(tree.root)).not.toContain('Optimal moves');
  expect(cells()).toHaveLength(0);
  await click('Refresh today’s seals');
  expect(text(tree.root)).toContain(tomorrow.day);
  expect(mask()).toBe(board.initial_mask);
});

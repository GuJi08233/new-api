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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../../i18n/locales/en.json';
import { WendaoClockContext } from '../context';
import LeylineGatherCard from './LeylineGatherCard';

const i18n = i18next.createInstance();
const board = {
  day: '2024-01-01',
  nodes: [
    { element: 4, abundance: 3 },
    { element: 0, abundance: 1 },
    { element: 1, abundance: 1 },
    { element: 2, abundance: 2 },
    { element: 3, abundance: 2 },
  ],
  claimed: false,
  count: 9,
  perfect: 4,
  milestones: [
    { at: 3, lit: true },
    { at: 10, lit: false },
    { at: 25, lit: false },
  ],
};
let card;
beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en }, initImmediate: false }),
);
afterEach(() => {
  act(() => card?.unmount());
  card = null;
});

function render({ view = board, clock = null, ...props }) {
  const tree = (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <LeylineGatherCard view={view} {...props} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (card) card.update(tree);
    else card = create(tree);
  });
}

const buttons = () => card.root.findAllByType('button');
const content = () => JSON.stringify(card.toJSON());
function pick(...indices) {
  const nodes = buttons();
  act(() => {
    for (const i of indices) nodes[i].props.onClick();
  });
}

test('previews ordered links, abundance and rounded yields, with reset and duplicate protection', () => {
  const send = mock();
  render({ act: send });
  expect(buttons()).toHaveLength(7);
  expect(buttons()[0].props['aria-label']).toBe('Node 1 · Earth · Abundance 3');
  expect(buttons()[6].props.disabled).toBe(true);
  expect(content()).toContain('Metal → Water → Wood → Fire → Earth → Metal');
  pick(0, 0, 1);
  expect(buttons()[0].props.disabled).toBe(true);
  expect(buttons()[6].props.disabled).toBe(true);
  expect(content()).toContain('Leyline resonance');
  expect(content()).toContain('Total abundance 4');
  pick(3, 4);
  expect(content()).toContain('Threefold harmony');
  expect(content()).toContain(
    'Spirit stones +79 · Herbs +50 · Dark iron +30 · Artifact essence +10',
  );
  expect(buttons()[6].props.disabled).toBe(false);
  pick(5);
  expect(buttons()[6].props.disabled).toBe(true);
  expect(
    buttons()
      .slice(0, 5)
      .every((b) => !b.props['aria-pressed']),
  ).toBe(true);
  pick(3, 1, 0);
  expect(content()).toContain('Base harvest');
  expect(content()).toContain(
    'Spirit stones +48 · Herbs +30 · Dark iron +18 · Artifact essence +6',
  );
  pick(5);
  pick(3, 0, 1);
  expect(content()).toContain('Leyline resonance');
  expect(content()).toContain(
    'Spirit stones +65 · Herbs +41 · Dark iron +24 · Artifact essence +8',
  );
  expect(send).not.toHaveBeenCalled();
});

test('metal, water, wood, fire and earth form the same cycle as the daily server board', () => {
  render({ act: mock() });
  for (const [picks, yields] of [
    [
      [1, 3, 2],
      [53, 33, 20, 7],
    ],
    [
      [3, 2, 4],
      [66, 41, 25, 8],
    ],
    [
      [2, 4, 0],
      [79, 50, 30, 10],
    ],
    [
      [4, 0, 1],
      [79, 50, 30, 10],
    ],
    [
      [0, 1, 3],
      [79, 50, 30, 10],
    ],
  ]) {
    pick(...picks);
    expect(content()).toContain('Threefold harmony');
    const [stone, herb, ore, essence] = yields;
    expect(content()).toContain(
      `Spirit stones +${stone} · Herbs +${herb} · Dark iron +${ore} · Artifact essence +${essence}`,
    );
    pick(5);
  }
});

test('full storage blocks submission until the server reports space, preserving the route', async () => {
  const send = mock();
  render({ act: send });
  pick(0, 1, 3);
  render({ act: send, view: { ...board, full: true } });
  expect(content()).toContain('Storage is full.');
  expect(buttons()[6].props.disabled).toBe(true);
  await buttons()[6].props.onClick();
  expect(send).not.toHaveBeenCalled();
  render({ act: send });
  expect(buttons()[6].props.disabled).toBe(false);
  await buttons()[6].props.onClick();
  expect(send.mock.calls[0][1].picks).toEqual([0, 1, 3]);
});

test('submits only three distinct indices, preserves the retry id and locks pending actions', async () => {
  let finish;
  const send = mock(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  render({ act: send });
  pick(0, 1, 3);
  const submit = buttons()[6].props.onClick;
  const first = submit();
  await submit();
  pick(5);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith('leyline_gather', {
    expected_day: board.day,
    picks: [0, 1, 3],
    request_id: expect.stringMatching(/^.{1,64}$/),
  });
  finish();
  await first;
  render({ act: send, busy: true });
  expect(buttons().every((b) => b.props.disabled)).toBe(true);
  render({ act: send, view: { ...board } });
  const retry = buttons()[6].props.onClick();
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  finish();
  await retry;
});

test('renders the saved order, actual capped receipts and permanent seals even with zero gains', () => {
  const view = {
    ...board,
    claimed: true,
    count: 10,
    perfect: 5,
    milestones: board.milestones.map(({ at }) => ({ at, lit: at <= 10 })),
    result: {
      day: board.day,
      picks: [0, 1, 3],
      links: 2,
      bonus_pct: 65,
      gain: { stone: 2 },
      essence: 1,
      capped: true,
    },
  };
  render({ view, act: mock() });
  expect(content()).toContain('Harvested today');
  expect(content()).toContain('Threefold harmony');
  expect(content()).toContain(
    'Spirit stones +2 · Herbs +0 · Dark iron +0 · Artifact essence +1',
  );
  expect(content()).toContain('Storage limit reached');
  expect(content()).toContain('Harvests 10 · Perfect chains 5');
  expect(
    card.root
      .findAllByProps({ role: 'img' })
      .map((node) => node.props['aria-label']),
  ).toEqual([
    '3 harvests · Leyline seal unlocked',
    '10 harvests · Leyline seal unlocked',
    'Unlock this leyline seal after 25 harvests',
  ]);
  expect(buttons().map((b) => b.props['aria-pressed'])).toEqual([
    true,
    true,
    false,
    true,
    false,
  ]);
  expect(buttons().every((b) => b.props.disabled)).toBe(true);
  render({
    view: { ...view, result: { ...view.result, gain: {}, essence: 0 } },
  });
  expect(content()).toContain(
    'Spirit stones +0 · Herbs +0 · Dark iron +0 · Artifact essence +0',
  );
});

test('the shared clock retires picks at UTC midnight and requests one new board', () => {
  let now = Date.parse('2024-01-01T23:59:58Z') / 1000;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  const onRefresh = mock();
  const send = mock();
  const props = { clock, onRefresh, act: send };
  render(props);
  pick(2, 4);
  const original = buttons()[0].props.onClick;
  const tick = () =>
    act(() => {
      now++;
      listeners.forEach((fn) => fn());
    });
  tick();
  expect(buttons()[0].props.onClick).toBe(original);
  expect(onRefresh).not.toHaveBeenCalled();
  tick();
  tick();
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(onRefresh).toHaveBeenCalledWith({ summary: true });
  expect(buttons()).toHaveLength(1);
  expect(content()).toContain('Refresh today’s leylines');
  render({ ...props, view: { ...board, day: '2024-01-02' } });
  expect(buttons()[6].props.disabled).toBe(true);
  expect(content()).toContain('Harvest (0/3)');
  pick(0);
  now += 86400;
  render({ ...props, view: { ...board, day: '2024-01-03' } });
  expect(content()).toContain('Harvest (0/3)');
  expect(send).not.toHaveBeenCalled();
});

test('a board from the future is unavailable on clock rollback', () => {
  const clock = {
    getSnapshot: () => Date.parse('2023-12-31T23:59:59Z') / 1000,
    subscribe: () => () => {},
  };
  const onRefresh = mock();
  render({ clock, act: mock(), onRefresh });
  expect(buttons()).toHaveLength(1);
  expect(content()).toContain('Refresh today’s leylines');
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

test('unavailable and malformed daily boards cannot submit', () => {
  for (const view of [
    null,
    { ...board, day: 'not-a-day' },
    { ...board, day: '2024-02-31' },
    { ...board, claimed: undefined },
    { ...board, nodes: board.nodes.slice(1) },
    { ...board, nodes: [board.nodes[1], ...board.nodes.slice(1)] },
    {
      ...board,
      nodes: [{ element: 0, abundance: 4 }, ...board.nodes.slice(1)],
    },
    { ...board, claimed: true },
  ]) {
    render({ view });
    expect(card.toJSON()).toBeNull();
  }
});

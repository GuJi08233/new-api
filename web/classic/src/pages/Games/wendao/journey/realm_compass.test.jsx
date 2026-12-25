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
import RealmCompassCard from './RealmCompassCard';

const i18n = i18next.createInstance();
const board = {
  day: '2024-01-01',
  attempts: [],
  done: false,
  solved: false,
  solves: 9,
  milestones: [3, 10, 25].map((at) => ({ at, lit: at <= 9 })),
};
const treasure = { row: 1, col: 1 };
const veins = [
  { row: 2, col: 0 },
  { row: 0, col: 3 },
];
const first = { row: 3, col: 1, dist: 2, dir: 'N', vein_hit: false };
const spring = { ...veins[0], dist: 2, dir: 'NE', vein_hit: true };
const miss = { row: 1, col: 3, dist: 2, dir: 'W', vein_hit: false };
const last = { ...veins[1], dist: 3, dir: 'SW', vein_hit: true };
const hit = { ...treasure, dist: 0, dir: 'HIT', vein_hit: false };
let card;

beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en }, initImmediate: false }),
);
afterEach(() => {
  act(() => card?.unmount());
  card = null;
});

function render({ view = board, clock = null, onRender = () => {}, ...props }) {
  const tree = (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <React.Profiler id='compass' onRender={onRender}>
          <RealmCompassCard view={view} {...props} />
        </React.Profiler>
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (card) card.update(tree);
    else card = create(tree);
  });
}

const tiles = () =>
  card.root
    .findAllByType('button')
    .filter((node) => node.props['data-cell'] != null);
const content = () => JSON.stringify(card.toJSON());
const probe = async (i) =>
  act(async () => {
    await tiles()[i].props.onClick();
  });

test('one tap sends only the selected coordinates, locks all tiles immediately and retries the same ID', async () => {
  let finish;
  const send = mock(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  render({ act: send });
  expect(tiles()).toHaveLength(16);
  expect(tiles().every((node) => !node.props.disabled)).toBe(true);
  const grid = tiles();
  let request;
  act(() => {
    request = grid[0].props.onClick();
    grid[0].props.onClick();
    grid[15].props.onClick();
  });
  expect(tiles().every((node) => node.props.disabled)).toBe(true);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith('realm_compass', {
    expected_day: board.day,
    row: 0,
    col: 0,
    request_id: expect.stringMatching(/^.{1,64}$/),
  });
  await act(async () => {
    finish(null);
    await request;
  });
  expect(content()).toContain('Result unconfirmed');
  render({ act: send, view: structuredClone(board) });
  expect(tiles()[0].props['aria-pressed']).toBe(true);
  act(() => {
    request = tiles()[0].props.onClick();
  });
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  await act(async () => {
    finish(null);
    await request;
  });
  act(() => {
    request = tiles()[15].props.onClick();
  });
  expect(send.mock.calls[2][1]).toMatchObject({ row: 3, col: 3 });
  expect(send.mock.calls[2][1].request_id).not.toBe(
    send.mock.calls[0][1].request_id,
  );
  await act(async () => {
    finish({});
    await request;
  });
  expect(content()).not.toContain('Result unconfirmed');
});

test('an interrupted request keeps the retry ID even when the refresh also fails', async () => {
  const send = mock()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({});
  const onRefresh = mock().mockRejectedValueOnce(new Error('offline'));
  render({ act: send, onRefresh });
  await probe(4);
  expect(onRefresh).toHaveBeenCalledWith({ summary: true });
  expect(tiles()[4].props['aria-pressed']).toBe(true);
  await probe(4);
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  expect(tiles()[4].props['aria-pressed']).toBe(false);
});

test('history displays distance, direction and only the discovered spring before settlement', async () => {
  const send = mock();
  render({
    act: send,
    view: {
      ...board,
      attempts: [first, spring],
      treasure,
      veins,
      reward: { bonus_pct: 70 },
    },
  });
  expect(tiles().filter((tile) => tile.props.disabled)).toHaveLength(2);
  expect(tiles()[13].props['aria-label']).toContain('North · Distance 2');
  expect(tiles()[8].props['aria-label']).toContain('Spirit spring');
  expect(tiles()[8].props['aria-label']).toContain('Northeast · Distance 2');
  expect(tiles()[8].findByType('b').children.join('')).toBe('↗2');
  expect(tiles()[5].props['data-kind']).toBe('mist');
  expect(tiles()[3].props['data-kind']).toBe('mist');
  expect(card.root.findAllByType('li')).toHaveLength(2);
  expect(content()).not.toContain('Celestial windfall');
  await probe(8);
  await probe(13);
  expect(send).not.toHaveBeenCalled();
});

test('full storage and parent lock block new probes without discarding an unconfirmed fourth tile', async () => {
  const send = mock(async () => null);
  const onRefresh = mock();
  const props = {
    act: send,
    onRefresh,
    view: { ...board, attempts: [first, spring, miss] },
  };
  render(props);
  await probe(5);
  render({ ...props, view: { ...props.view, full: true } });
  expect(content()).toContain('Storage is full');
  expect(tiles().every((node) => node.props.disabled)).toBe(true);
  await probe(5);
  act(() => {
    card.root.findAllByType('button').at(-1).props.onClick();
  });
  expect(onRefresh).toHaveBeenCalledWith({ summary: true });
  render({ ...props, busy: true });
  await probe(5);
  expect(send).toHaveBeenCalledTimes(1);
  render(props);
  await probe(5);
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
});

test.each([
  [[hit], 70, 'Celestial windfall'],
  [[spring, hit], 85, 'Celestial windfall'],
  [[first, spring, hit], 50, 'Ley line bounty'],
  [[first, spring, miss, hit], 15, 'Realm harvest'],
  [[first, spring, miss, last], 30, 'Spirit fragments'],
])(
  'settled map shows both springs and the correct tier for %j',
  async (attempts, bonus, title) => {
    const solved = attempts.at(-1) === hit;
    const solves = solved ? 10 : 9;
    const send = mock();
    render({
      act: send,
      view: {
        ...board,
        attempts,
        done: true,
        solved,
        solves,
        treasure,
        veins,
        reward: {
          gain: { ore: 2 },
          essence: 0,
          capped: true,
          bonus_pct: bonus,
        },
        milestones: board.milestones.map(({ at }) => ({
          at,
          lit: at <= solves,
        })),
      },
    });
    expect(tiles()).toHaveLength(16);
    expect(tiles().every((tile) => tile.props.disabled)).toBe(true);
    expect(tiles()[5].props['data-kind']).toBe('treasure');
    expect(tiles()[8].props['data-kind']).toBe('spring');
    expect(tiles()[3].props['data-kind']).toBe('spring');
    expect(content()).toContain(title);
    expect(content()).toContain(`+${bonus}%`);
    expect(content()).toContain('Dark iron +2');
    expect(content()).toContain('Only stored rewards are shown');
    expect(content()).toContain(`Treasures found · ${solves}`);
    expect(
      card.root
        .findAllByProps({ role: 'img' })
        .map((node) => node.props.className),
    ).toEqual(['is-lit', solved ? 'is-lit' : '', '']);
    await probe(12);
    expect(send).not.toHaveBeenCalled();
  },
);

test('heartbeats skip rendering until UTC midnight and retire yesterday’s selection and ID', async () => {
  let now = Date.parse('2024-01-01T23:59:58Z') / 1000;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  const tick = () =>
    act(() => {
      now++;
      listeners.forEach((fn) => fn());
    });
  const onRefresh = mock();
  const onRender = mock();
  const send = mock(async () => null);
  const props = { clock, onRefresh, onRender, act: send };
  render(props);
  await probe(1);
  onRender.mockClear();
  tick();
  expect(onRender).not.toHaveBeenCalled();
  expect(tiles()[1].props['aria-pressed']).toBe(true);
  expect(onRefresh).not.toHaveBeenCalled();
  tick();
  tick();
  render({ ...props, busy: true });
  render(props);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(onRefresh).toHaveBeenCalledWith({ summary: true });
  expect(tiles()).toHaveLength(0);
  expect(content()).toContain('Refresh compass');
  render({ ...props, view: { ...board, day: '2024-01-02' } });
  expect(tiles()[1].props['aria-pressed']).toBe(false);
  await probe(1);
  expect(send.mock.calls[1][1].expected_day).toBe('2024-01-02');
  expect(send.mock.calls[1][1].request_id).not.toBe(
    send.mock.calls[0][1].request_id,
  );
  now -= 86400;
  tick();
  expect(tiles()).toHaveLength(0);
});

test('invalid and incomplete snapshots remain inert across loading and reactivation', () => {
  for (const view of [
    null,
    { ...board, day: '2024-02-31' },
    { ...board, milestones: [] },
    { ...board, attempts: [null] },
    { ...board, attempts: [{ ...first, col: 4 }] },
    { ...board, attempts: [{ ...first, dir: 'bad' }] },
    { ...board, attempts: [hit] },
    { ...board, attempts: [first, first] },
    { ...board, done: true },
    { ...board, done: true, solved: true, attempts: [hit], treasure, veins },
    {
      ...board,
      done: true,
      solved: true,
      attempts: [hit],
      treasure: veins[0],
      veins,
      reward: { bonus_pct: 70, gain: {}, essence: 2 },
    },
    {
      ...board,
      done: true,
      solved: true,
      attempts: [{ ...first, dir: 'E' }, hit],
      treasure,
      veins,
      reward: { bonus_pct: 70, gain: {}, essence: 2 },
    },
  ]) {
    render({ view, act: mock() });
    expect(card.toJSON()).toBeNull();
    render({ act: mock() });
    expect(tiles()).toHaveLength(16);
  }
});

test('only a consistent settlement reveals the map, including an uncapped first hit', () => {
  const final = {
    ...board,
    attempts: [hit],
    treasure,
    veins,
    done: true,
    solved: true,
  };
  const reward = {
    bonus_pct: 70,
    gain: { stone: 68, herb: 34, ore: 20 },
    essence: 9,
  };
  for (const invalid of [
    { ...reward, capped: 'false' },
    { ...reward, capped: true },
    { ...reward, essence: 10 },
    { ...reward, gain: { ...reward.gain, rep: 1 } },
    { ...reward, gain: { ...reward.gain, ore: null } },
    { ...reward, gain: {}, essence: 0, capped: true },
    { ...reward, gain: { ore: 1 } },
  ]) {
    render({ view: { ...final, reward: invalid } });
    expect(card.toJSON()).toBeNull();
  }
  render({ view: { ...final, reward, full: true } });
  expect(card.toJSON()).toBeNull();
  render({ view: { ...final, reward } });
  expect(tiles()[5].props['data-kind']).toBe('treasure');
  expect(content()).toContain('Artifact essence +9');
  expect(content()).not.toContain('Only stored rewards are shown');
});

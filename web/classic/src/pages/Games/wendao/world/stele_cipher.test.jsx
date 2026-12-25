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
import SteleCipherCard from './SteleCipherCard';

const i18n = i18next.createInstance();
const board = {
  day: '2024-01-01',
  attempts: [],
  solved: false,
  done: false,
  solves: 9,
  milestones: [3, 10, 25].map((at) => ({ at, lit: at <= 9 })),
};
const answer = [0, 1, 2, 3];
const miss = { guess: [2, 0, 1, 3], bulls: 1, cows: 3 };
const other = { guess: [1, 0, 3, 4], bulls: 0, cows: 3 };
const hit = { guess: answer, bulls: 4, cows: 0 };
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
        <React.Profiler id='stele' onRender={onRender}>
          <SteleCipherCard view={view} {...props} />
        </React.Profiler>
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
const runes = (label) =>
  card.root
    .findByProps({ 'aria-label': label })
    .findAllByType('span')
    .map((node) => node.props['data-element']);
function pick(...indices) {
  const controls = buttons();
  act(() => {
    for (const i of indices) controls[i].props.onClick();
  });
}

test('four slots preserve order, reject duplicates and reset together', () => {
  const send = mock();
  render({ act: send });
  expect(buttons()).toHaveLength(7);
  expect(runes('Current inscription')).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
  expect(buttons()[5].props.disabled).toBe(true);
  pick(2, 2, 0);
  expect(buttons()[2].props.disabled).toBe(true);
  expect(content()).toContain('Submit (2/4)');
  expect(buttons()[6].props.disabled).toBe(true);
  pick(1, 3, 4);
  expect(runes('Current inscription')).toEqual(miss.guess);
  expect(
    buttons()
      .slice(0, 5)
      .every((b) => b.props.disabled),
  ).toBe(true);
  expect(buttons()[6].props.disabled).toBe(false);
  pick(5);
  expect(content()).toContain('Submit (0/4)');
  expect(
    buttons()
      .slice(0, 5)
      .every((b) => !b.props['aria-pressed']),
  ).toBe(true);
  expect(send).not.toHaveBeenCalled();
});

test('locks in flight, reuses the retry id and gives an identical next guess a new id', async () => {
  let finish;
  const send = mock(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  render({ act: send });
  pick(...miss.guess);
  const submit = buttons()[6].props.onClick;
  let first;
  act(() => {
    first = submit();
    submit();
  });
  pick(5);
  expect(buttons().every((b) => b.props.disabled)).toBe(true);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith('stele_cipher', {
    expected_day: board.day,
    guess: miss.guess,
    request_id: expect.stringMatching(/^.{1,64}$/),
  });
  await act(async () => {
    finish();
    await first;
  });
  render({ act: send, busy: true });
  expect(buttons().every((b) => b.props.disabled)).toBe(true);
  render({ act: send, view: { ...board } });
  let retry;
  act(() => {
    retry = buttons()[6].props.onClick();
  });
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  await act(async () => {
    finish();
    await retry;
  });
  render({ act: send, view: { ...board, attempts: [miss] } });
  expect(content()).toContain('Submit (0/4)');
  expect(content()).toContain('Attempt 2 of 4');
  pick(...miss.guess);
  let next;
  act(() => {
    next = buttons()[6].props.onClick();
  });
  expect(send.mock.calls[2][1].request_id).not.toBe(
    send.mock.calls[0][1].request_id,
  );
  await act(async () => {
    finish();
    await next;
  });
});

test('full storage blocks early attempts, keeps the draft and reuses only the same ordered guess', async () => {
  const send = mock(async () => {});
  const onRefresh = mock();
  const props = { act: send, onRefresh };
  render(props);
  pick(...miss.guess);
  await act(async () => buttons()[6].props.onClick());
  const first = send.mock.calls[0][1];
  render({ ...props, view: { ...board, full: true } });
  expect(buttons()[6].props.disabled).toBe(true);
  await act(async () => buttons()[6].props.onClick());
  expect(send).toHaveBeenCalledTimes(1);
  pick(7);
  expect(onRefresh).toHaveBeenCalledWith({ summary: true });
  render(props);
  expect(runes('Current inscription')).toEqual(miss.guess);
  await act(async () => buttons()[6].props.onClick());
  expect(send.mock.calls[1][1]).toEqual(first);
  pick(5);
  pick(...answer);
  await act(async () => buttons()[6].props.onClick());
  const reordered = send.mock.calls[2][1];
  expect(reordered.request_id).not.toBe(first.request_id);
  render({ ...props, view: { ...board, day: '2024-01-02' } });
  expect(content()).toContain('Submit (0/4)');
  pick(...answer);
  await act(async () => buttons()[6].props.onClick());
  expect(send.mock.calls[3][1].request_id).not.toBe(reordered.request_id);
});

test('history shows exact gold and jade counts without revealing an unfinished answer', () => {
  render({
    view: {
      ...board,
      attempts: [miss, other],
      answer,
      reward: { bonus_pct: 70 },
    },
    act: mock(),
  });
  expect(runes('Attempt 1 of 4')).toEqual(miss.guess);
  expect(runes('Attempt 2 of 4')).toEqual(other.guess);
  const rows = card.root.findAllByType('li');
  expect(
    rows.map((row) =>
      row.findByProps({ className: 'wd-stele-gold' }).children.join(''),
    ),
  ).toEqual(['◆ Gold 1', '◆ Gold 0']);
  expect(
    rows.map((row) =>
      row.findByProps({ className: 'wd-stele-jade' }).children.join(''),
    ),
  ).toEqual(['● Jade 3', '● Jade 3']);
  expect(content()).not.toContain('True inscription');
  expect(content()).not.toContain('Profound awakening');
});

test('storage can fill before settlement and clearing space keeps the fourth guess', async () => {
  const send = mock();
  const view = { ...board, attempts: [miss, other, miss] };
  render({ view: { ...view, full: true }, act: send });
  pick(...answer);
  expect(content()).toContain('Storage is full');
  expect(buttons()[6].props.disabled).toBe(true);
  await act(async () => buttons()[6].props.onClick());
  expect(send).not.toHaveBeenCalled();
  render({ view, act: send });
  await act(async () => buttons()[6].props.onClick());
  expect(send.mock.calls[0][1].guess).toEqual(answer);
});

test.each([
  [[hit], 70, 'Profound awakening'],
  [[miss, hit], 70, 'Profound awakening'],
  [[miss, other, hit], 35, 'Keen insight'],
  [[miss, other, miss, hit], 0, 'Inscription deciphered'],
  [[miss, other, miss, other], 0, 'Reward for reflection'],
])('reveals the answer and actual reward after %j', (attempts, bonus, tier) => {
  const solved = attempts.at(-1) === hit;
  const solves = solved ? 10 : 9;
  const view = {
    ...board,
    attempts,
    solved,
    solves,
    done: true,
    answer,
    milestones: board.milestones.map(({ at }) => ({ at, lit: at <= solves })),
    reward: { bonus_pct: bonus, gain: { ore: 1 }, essence: 0, capped: true },
  };
  render({ view, act: mock() });
  expect(buttons()).toHaveLength(0);
  expect(runes('True inscription')).toEqual(answer);
  expect(content()).toContain(tier);
  if (bonus) expect(content()).toContain(`+${bonus}%`);
  expect(content()).toContain(
    'Spirit stones +0 · Herbs +0 · Dark iron +1 · Artifact essence +0',
  );
  expect(content()).toContain('Storage limit reached');
  expect(content()).toContain(`Inscriptions solved · ${solves}`);
  expect(
    card.root.findAllByProps({ role: 'img' }).map((n) => n.props['aria-label']),
  ).toEqual([
    '3 solved · Stele seal unlocked',
    solved
      ? '10 solved · Stele seal unlocked'
      : 'Solve 10 inscriptions to unlock this stele seal',
    'Solve 25 inscriptions to unlock this stele seal',
  ]);
});

test('the shared clock leaves the input alone until UTC midnight and retires stale choices', () => {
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
  const onRender = mock();
  const props = { clock, onRefresh, act: mock(), onRender };
  render(props);
  pick(3, 4);
  const select = buttons()[0].props.onClick;
  const tick = () =>
    act(() => {
      now++;
      listeners.forEach((fn) => fn());
    });
  onRender.mockClear();
  tick();
  expect(onRender).not.toHaveBeenCalled();
  render({ ...props, view: structuredClone(board) });
  expect(buttons()[0].props.onClick).toBe(select);
  expect(onRefresh).not.toHaveBeenCalled();
  tick();
  tick();
  render({ ...props, busy: true });
  render(props);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(onRefresh).toHaveBeenCalledWith({ summary: true });
  expect(buttons()).toHaveLength(1);
  expect(content()).toContain('Refresh today’s scroll');
  render({ ...props, view: { ...board, day: '2024-01-02' } });
  expect(content()).toContain('Submit (0/4)');
  pick(1);
  now += 86400;
  render({ ...props, view: { ...board, day: '2024-01-03' } });
  expect(content()).toContain('Submit (0/4)');
  now -= 86400;
  tick();
  expect(buttons()).toHaveLength(1);
  expect(props.act).not.toHaveBeenCalled();
});

test('missing or malformed boards stay inert across loading and reactivation', () => {
  for (const view of [
    null,
    { ...board, day: '2024-02-31' },
    { ...board, done: true },
    { ...board, attempts: [null] },
    { ...board, attempts: [{ ...miss, guess: [0, 0, 1, 2] }] },
    { ...board, attempts: [{ ...miss, cows: 4 }] },
    { ...board, attempts: [{ ...miss, bulls: 3, cows: 1 }] },
    { ...board, attempts: [hit] },
    { ...board, attempts: [miss, miss, miss, miss] },
    { ...board, milestones: [] },
    { ...board, done: true, solved: true, attempts: [hit], answer },
    {
      ...board,
      done: true,
      solved: true,
      attempts: [hit],
      answer: miss.guess,
      reward: { gain: { stone: 68 }, essence: 9, bonus_pct: 70 },
    },
  ]) {
    render({ view, act: mock() });
    expect(card.toJSON()).toBeNull();
    render({ act: mock() });
    expect(buttons()).toHaveLength(7);
  }
});

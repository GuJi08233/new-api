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
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { UserContext } from '../../../../context/User';
import { USER_DATA_EVENT } from '../../../../helpers/data';
import en from '../../../../i18n/locales/en.json';
import zh from '../../../../i18n/locales/zh-CN.json';
import YinYangFlipCard from './YinYangFlipCard';
import {
  replayYinYangFlip,
  validYinYangFlipView,
  yinYangFlipRequest,
} from './yin_yang_flip';

const i18n = i18next.createInstance();
const path = '/api/game/wendao/yin-yang-flip';
const initial = [0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 1, 1, 1, 0];
const moves = [
  [0, 0],
  [1, 2],
  [3, 3],
];
const alternate = [
  [1, 1],
  [1, 2],
  [1, 3],
  [2, 0],
  [2, 2],
];
const today = { day: '2026-12-29', initial, done: false, solves: 0 };
const done = { ...today, done: true, steps: 3, solves: 1, reward: { exp: 10 } };
const next = {
  ...today,
  day: '2026-12-30',
  initial: [1, 0, 0, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1],
  solves: 1,
  history: done,
};
const success = { data: { yin_yang_flip_result: done } };
let tree;

beforeAll(() =>
  i18n.init({
    lng: 'en',
    resources: { en, 'zh-CN': zh },
    initImmediate: false,
  }),
);
afterEach(async () => {
  act(() => tree?.unmount());
  tree = null;
  await i18n.changeLanguage('en');
});

function render(props, id) {
  const page = (
    <I18nextProvider i18n={i18n}>
      <UserContext.Provider value={id === undefined ? [] : [{ user: { id } }]}>
        <YinYangFlipCard {...props} />
      </UserContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page);
  });
}

const byClass = (name) =>
  tree.root.findByProps({ className: 'cv-flip-' + name });
const all = (name) =>
  tree.root.findAllByProps({ className: 'cv-flip-' + name });
const cells = () => byClass('grid').findAllByType('button');
const board = () => cells().map((cell) => cell.props['data-yang']);
const click = (button) =>
  act(async () => {
    button.props.onClick();
  });
async function open(props, id) {
  render(props, id);
  await click(byClass('toggle'));
}
function play(sequence = moves) {
  act(() => {
    for (const [r, c] of sequence) cells()[r * 4 + c].props.onClick();
  });
}

test('角、边和中格只影响自身与盘内斜邻，拒绝越界、重复及残缺坐标', () => {
  const zeros = Array(16).fill(0);
  for (const [move, indices] of [
    [
      [0, 0],
      [0, 5],
    ],
    [
      [0, 2],
      [2, 5, 7],
    ],
    [
      [1, 2],
      [1, 3, 6, 9, 11],
    ],
    [
      [3, 3],
      [10, 15],
    ],
  ]) {
    expect(replayYinYangFlip(zeros, [move])).toEqual(
      zeros.map((_, i) => Number(indices.includes(i))),
    );
  }
  expect(zeros).toEqual(Array(16).fill(0));
  for (const invalid of [
    null,
    [null],
    [[0]],
    [[1, 2, 3]],
    [[-1, 0]],
    [[4, 0]],
    [[1, 4]],
    [[-0, 0]],
    [[1, '2']],
    [[1, 2.5]],
    [
      [2, 1],
      [2, 1],
    ],
    Array(17).fill([0, 0]),
  ])
    expect(replayYinYangFlip(initial, invalid)).toEqual([]);
  expect(replayYinYangFlip(initial, alternate)).toEqual(Array(16).fill(1));
  expect(replayYinYangFlip(initial, moves.toReversed())).toEqual(
    Array(16).fill(1),
  );
  expect(yinYangFlipRequest(today.day, moves.toReversed()).request_id).not.toBe(
    yinYangFlipRequest(today.day, moves).request_id,
  );
});

test('公开盘面限最短 3–5 步，战报校验非最短解、实收、历史与道印连续性', () => {
  expect(validYinYangFlipView(today)).toBe(true);
  expect(validYinYangFlipView(done, today, moves)).toBe(true);
  expect(validYinYangFlipView({ ...done, steps: 5 }, today, alternate)).toBe(
    true,
  );
  expect(
    validYinYangFlipView(done, today, [
      [1, 0],
      [1, 2],
      [3, 3],
    ]),
  ).toBe(false);
  expect(validYinYangFlipView(done, today, alternate)).toBe(false);
  expect(validYinYangFlipView(next, done)).toBe(true);
  expect(validYinYangFlipView(next, today)).toBe(true);
  expect(validYinYangFlipView(today, done)).toBe(false);
  expect(validYinYangFlipView(today, next)).toBe(false);
  expect(validYinYangFlipView({ ...today, initial: next.initial }, today)).toBe(
    false,
  );
  expect(validYinYangFlipView({ ...next, history: undefined }, done)).toBe(
    false,
  );
  expect(
    validYinYangFlipView({ ...next, history: { ...done, steps: 5 } }, done),
  ).toBe(false);
  for (const bad of [
    { day: '2026-02-30' },
    { done: 0 },
    { solves: -1 },
    { solves: 1.5 },
    { full: 1 },
    { reward: { exp: 10 } },
    { steps: 3 },
    { history: done },
    { solution: moves },
    { initial: Array(16) },
    { initial: initial.slice(1) },
    { initial: initial.concat(0) },
    { initial: Array(16).fill(1) },
    { initial: initial.with(0, -0) },
    { initial: initial.with(0, '0') },
    { initial: initial.with(0, 1) },
    { initial: replayYinYangFlip(Array(16).fill(1), moves.slice(1)) },
  ])
    expect(validYinYangFlipView({ ...today, ...bad })).toBe(false);
  for (const bad of [
    { steps: 4 },
    { steps: 17 },
    { steps: '3' },
    { solves: 0 },
    { full: true },
    { reward: { exp: 11 } },
    { reward: { exp: 10, stone: 1 } },
    { history: done },
  ])
    expect(validYinYangFlipView({ ...done, ...bad })).toBe(false);
});

test('折叠零请求，翻转、抵消、撤销、重置只在本地执行，全阳后才可结算', async () => {
  const get = mock(async () => ({ data: today }));
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const onRefresh = mock(async () => true);
  const props = { get, post, onRefresh };
  render(props, null);
  expect(all('toggle')).toHaveLength(0);
  render(props);
  expect(get).not.toHaveBeenCalled();
  expect(byClass('toggle').props['aria-expanded']).toBe(false);
  await click(byClass('toggle'));
  expect(get.mock.calls[0][0]).toBe(path);
  expect(board()).toEqual(initial);
  expect(cells()[0].props['aria-label']).toBe('Row 1, column 1, Yin');
  expect(byClass('submit').props.disabled).toBe(true);
  await click(byClass('submit'));
  play([[0, 0]]);
  expect(cells()[0].props['aria-pressed']).toBe(true);
  expect(cells()[0].props['aria-label']).toBe('Row 1, column 1, Yang');
  expect(board()).toEqual(initial.with(0, 1).with(5, 1));
  play([[0, 0]]);
  expect(board()).toEqual(initial);
  play(moves.slice(0, 2));
  await click(byClass('actions').findAllByType('button')[0]);
  expect(board()).toEqual(initial.with(0, 1).with(5, 1));
  await click(byClass('actions').findAllByType('button')[1]);
  expect(board()).toEqual(initial);
  play();
  expect(board()).toEqual(Array(16).fill(1));
  expect(byClass('submit').props.disabled).toBe(false);
  expect(post).not.toHaveBeenCalled();
  await act(async () => i18n.changeLanguage('zh-CN'));
  expect(byClass('submit').children).toEqual(['全阳领奖']);
  expect(get).toHaveBeenCalledTimes(1);
  const submit = byClass('submit').props.onClick;
  act(() => {
    submit();
    submit();
  });
  expect(post).toHaveBeenCalledTimes(1);
  expect(cells().every((cell) => cell.props.disabled)).toBe(true);
  const [url, body, config] = post.mock.calls[0];
  expect(url).toBe(path + '/solve');
  expect(body).toEqual({
    request_id: expect.any(String),
    expected_day: today.day,
    moves,
  });
  expect(body.request_id.length).toBeLessThanOrEqual(64);
  expect(config.signal.aborted).toBe(false);
  await act(async () => request.resolve(success));
  expect(byClass('won').children).toEqual(['全盘归阳！3 步完成，修为 +10']);
  expect(all('grid')).toHaveLength(0);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledTimes(1);
});

test('容量不足可刷新，忙碌期间不能落子，已完成的 GET 不重复发奖', async () => {
  const get = mock(async () => ({ data: today })).mockResolvedValueOnce({
    data: { ...today, full: true },
  });
  const post = mock();
  const onRefresh = mock();
  const props = { get, post, onRefresh };
  await open({ ...props, busy: true });
  expect(all('grid')).toHaveLength(0);
  expect(
    byClass('session').findByProps({ role: 'alert' }).children[0],
  ).toContain('10');
  await click(byClass('session').findByType('button'));
  expect(cells()[0].props.disabled).toBe(true);
  play();
  expect(board()).toEqual(initial);
  render(props);
  expect(cells()[0].props.disabled).toBe(false);
  get.mockResolvedValueOnce({ data: done });
  await click(byClass('toggle'));
  await click(byClass('toggle'));
  expect(byClass('won').children[0]).toContain('+10');
  expect(onRefresh).toHaveBeenCalledTimes(1);
  get.mockResolvedValueOnce({ data: done });
  await click(byClass('toggle'));
  await click(byClass('toggle'));
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(post).not.toHaveBeenCalled();
});

test('异常结算先读回，不自动重发，手动重试沿用编号，同步失败只重读', async () => {
  const get = mock(async () => ({ data: today }));
  const post = mock()
    .mockResolvedValueOnce({
      data: { yin_yang_flip_result: { ...done, steps: 5 } },
    })
    .mockImplementationOnce(async () => {
      throw new Error('offline');
    });
  const onRefresh = mock(async () => true).mockResolvedValueOnce(false);
  await open({ get, post, onRefresh });
  play();
  await click(byClass('submit'));
  expect(all('won')).toHaveLength(0);
  expect(get).toHaveBeenCalledTimes(2);
  expect(onRefresh).not.toHaveBeenCalled();
  expect(post).toHaveBeenCalledTimes(1);
  get.mockResolvedValueOnce({ data: done });
  await click(byClass('submit'));
  expect(post.mock.calls[1][1]).toEqual(post.mock.calls[0][1]);
  expect(byClass('won').children[0]).toContain('+10');
  expect(onRefresh).toHaveBeenCalledTimes(1);
  get.mockResolvedValueOnce({ data: done });
  await click(byClass('session').findByType('button'));
  expect(onRefresh).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(2);
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
});

test('折叠中止未完成的读盘，重开不接收旧盘，卸载后不刷新角色', async () => {
  const stale = Promise.withResolvers();
  const get = mock(async () => ({ data: today })).mockImplementationOnce(
    () => stale.promise,
  );
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const onRefresh = mock();
  await open({ get, post, onRefresh });
  await click(byClass('toggle'));
  expect(get.mock.calls[0][2].signal.aborted).toBe(true);
  await click(byClass('toggle'));
  await act(async () => stale.resolve({ data: done }));
  expect(board()).toEqual(initial);
  play();
  await click(byClass('submit'));
  act(() => tree.unmount());
  await act(async () => request.resolve(success));
  expect(post.mock.calls[0][2].signal.aborted).toBe(true);
  expect(onRefresh).not.toHaveBeenCalled();
});

test('切换账号后不提交或确认旧结果，只读回当前账号的跨标签页通知', async () => {
  const win = globalThis.window;
  const storage = globalThis.localStorage;
  const events = new EventTarget();
  globalThis.window = events;
  let id = 41;
  globalThis.localStorage = { getItem: () => JSON.stringify({ id }) };
  const request = Promise.withResolvers();
  const get = mock(async () => ({ data: today }));
  const post = mock(() => request.promise);
  const onRefresh = mock();
  const props = { get, post, onRefresh };
  const storageEvent = (account) =>
    Object.assign(new Event('storage'), {
      key: 'wendao:yin-yang-flip:' + account,
      newValue: 'untrusted',
    });
  try {
    await open(props, id);
    play();
    await click(byClass('submit'));
    id = 42;
    await act(async () => request.resolve(success));
    expect(post.mock.calls[0][2].signal.aborted).toBe(true);
    expect(all('won')).toHaveLength(0);
    expect(onRefresh).not.toHaveBeenCalled();
    await open(props, id);
    play();
    id = 43;
    await click(byClass('submit'));
    expect(post).toHaveBeenCalledTimes(1);
    await open(props, id);
    act(() => {
      events.dispatchEvent(storageEvent(42));
    });
    expect(get).toHaveBeenCalledTimes(3);
    get.mockResolvedValueOnce({ data: done });
    await act(async () => {
      events.dispatchEvent(storageEvent(id));
    });
    expect(get).toHaveBeenCalledTimes(4);
    expect(byClass('won').children[0]).toContain('+10');
    expect(onRefresh).toHaveBeenCalledTimes(1);
    id = 44;
    act(() => {
      events.dispatchEvent(new Event(USER_DATA_EVENT));
    });
    expect(all('won')).toHaveLength(0);
    expect(get.mock.calls.at(-1)[2].signal.aborted).toBe(true);
  } finally {
    act(() => tree?.unmount());
    if (win === undefined) delete globalThis.window;
    else globalThis.window = win;
    if (storage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = storage;
  }
});

test('UTC 换日后拒绝旧提交与未切日的 GET，只由新盘昨日战报触发同步', async () => {
  const clock = spyOn(Date, 'now').mockReturnValue(
    Date.parse(today.day + 'T23:59:58Z'),
  );
  const doc = globalThis.document;
  globalThis.document = new EventTarget();
  const request = Promise.withResolvers();
  const get = mock(async () => ({ data: today }));
  const post = mock(() => request.promise);
  const onRefresh = mock();
  try {
    await open({ get, post, onRefresh });
    play();
    await click(byClass('submit'));
    clock.mockReturnValue(Date.parse(next.day + 'T00:00:01Z'));
    await act(async () => {
      globalThis.document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(get).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[0][2].signal.aborted).toBe(true);
    expect(all('grid')).toHaveLength(0);
    get.mockResolvedValueOnce({ data: next });
    await click(byClass('session').findByType('button'));
    await act(async () => request.resolve(success));
    expect(board()).toEqual(next.initial);
    expect(byClass('submit').props.disabled).toBe(true);
    expect(
      byClass('session')
        .findAllByType('p')
        .some((p) =>
          p.children[0]?.includes('Yesterday · 3 moves · +10 cultivation'),
        ),
    ).toBe(true);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
    clock.mockRestore();
    if (doc === undefined) delete globalThis.document;
    else globalThis.document = doc;
  }
});

test('跨标签页 A→B→A 即使通知迟到也要废弃旧提交，同账号资料更新不影响棋局', async () => {
  const win = globalThis.window;
  const storage = globalThis.localStorage;
  const events = new EventTarget();
  globalThis.window = events;
  const owner = JSON.stringify({ id: 41 });
  const other = JSON.stringify({ id: 42 });
  globalThis.localStorage = { getItem: () => owner };
  const change = (oldValue, newValue) =>
    events.dispatchEvent(
      Object.assign(new Event('storage'), { key: 'user', oldValue, newValue }),
    );
  const request = Promise.withResolvers();
  const get = mock(async () => ({ data: today }));
  const post = mock(() => request.promise);
  const onRefresh = mock();
  try {
    await open({ get, post, onRefresh }, 41);
    play();
    act(() => {
      change(owner, JSON.stringify({ id: 41, name: 'A' }));
    });
    await click(byClass('submit'));
    expect(post).toHaveBeenCalledTimes(1);
    act(() => {
      change(owner, other);
      change(other, owner);
    });
    await act(async () => request.resolve(success));
    expect(post.mock.calls[0][2].signal.aborted).toBe(true);
    expect(all('won')).toHaveLength(0);
    expect(onRefresh).not.toHaveBeenCalled();
    events.dispatchEvent(new Event('online'));
    expect(get).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
    if (win === undefined) delete globalThis.window;
    else globalThis.window = win;
    if (storage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = storage;
  }
});

test('UTC 零点后先于定时器抵达的旧 401 不得终止新一天的读盘', async () => {
  const clock = spyOn(Date, 'now').mockReturnValue(Date.parse(today.day));
  const stale = Promise.withResolvers();
  const get = mock(async () => ({ data: next })).mockImplementationOnce(
    () => stale.promise,
  );
  try {
    await open({ get, post: mock() });
    clock.mockReturnValue(Date.parse(next.day));
    await act(async () => stale.resolve({ auth: true }));
    expect(get.mock.calls[0][2].signal.aborted).toBe(true);
    expect(get).toHaveBeenCalledTimes(2);
    expect(board()).toEqual(next.initial);
    expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
    clock.mockRestore();
  }
});

test('折叠后断网跨日重开，保留昨日战报的实际 UTC 日期，不能冒充今日完成', async () => {
  const clock = spyOn(Date, 'now').mockReturnValue(Date.parse(next.day));
  const get = mock(async () => ({ network: true })).mockResolvedValueOnce({
    data: next,
  });
  try {
    await open({ get, post: mock() });
    await click(byClass('toggle'));
    clock.mockReturnValue(Date.parse(next.day) + 86400000);
    await click(byClass('toggle'));
    expect(all('grid')).toHaveLength(0);
    expect(byClass('won').children[0]).toContain('+10');
    expect(byClass('session').findByType('time').children.join('')).toBe(
      today.day + ' UTC',
    );
    expect(byClass('session').findByType('button').children).toEqual([
      'Refresh',
    ]);
  } finally {
    act(() => tree?.unmount());
    clock.mockRestore();
  }
});

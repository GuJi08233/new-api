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
import { UserContext } from '../../../../context/User';
import en from '../../../../i18n/locales/en.json';
import QiSlideCard from './QiSlideCard';
import {
  qiSlideDistance,
  qiSlideRequest,
  replayQiSlide,
  validQiSlideView,
} from './qi_slide';

const day = '2026-12-29';
const initial = [0, 1, 3, 4, 2, 6, 7, 5, 8];
const moves = [1, 4, 7, 8];
const done = {
  day,
  initial,
  par: 4,
  solves: 1,
  done: true,
  steps: 4,
  final: [1, 2, 3, 4, 5, 6, 7, 8, 0],
  reward: { exp: 10 },
};

const start = { day, initial, par: 4, solves: 0, done: false };
const tomorrow = { ...start, day: '2026-12-30', solves: 1, history: done };
const success = { data: { qi_slide_result: done } };
const path = '/api/game/wendao/qi-slide';

test('replays only orthogonal tile moves and finds the four-step solution', () => {
  expect(qiSlideDistance(initial)).toBe(4);
  expect(replayQiSlide(initial, moves)).toEqual(done.final);
  for (const bad of [[-1], [9], [-0], [1.5], ['1'], [0, 0], Array(9)]) {
    expect(replayQiSlide(initial, bad)).toBeNull();
  }
  expect(qiSlideRequest(day, moves)).toEqual({
    request_id: 'qi-slide:2026-12-29:1478',
    expected_day: day,
    moves,
  });
});

test('validates the optimal result and rejects changed fields', () => {
  expect(validQiSlideView(start)).toBe(true);
  expect(validQiSlideView(done, start, moves)).toBe(true);
  expect(validQiSlideView({ ...done, steps: 5 }, start, moves)).toBe(false);
  expect(validQiSlideView({ ...start, par: 5 })).toBe(false);
  expect(
    validQiSlideView({ ...start, initial: [1, 1, 2, 3, 4, 5, 6, 7, 0] }),
  ).toBe(false);
});

test('按行列独立穷举四至八步盘面，校验逆序奇偶、最短解和每个方向的移动', () => {
  const queue = [{ board: done.final, solution: [] }];
  const seen = new Set([done.final.join()]);
  const counts = Array(9).fill(0);
  for (const { board, solution } of queue) {
    const par = solution.length;
    counts[par]++;
    expect(qiSlideDistance(board)).toBe(par);
    expect(validQiSlideView({ ...start, initial: board, par })).toBe(par >= 4);
    if (par >= 4) {
      let inversions = 0;
      board.forEach((value, i) => {
        inversions += board.slice(i + 1).filter((n) => n && n < value).length;
      });
      expect(inversions % 2).toBe(0);
      expect(replayQiSlide(board, solution)).toEqual(done.final);
    }
    const blank = board.indexOf(0);
    for (let i = 0; i < 9; i++) {
      const dx = (i % 3) - (blank % 3);
      const dy = Math.floor(i / 3) - Math.floor(blank / 3);
      const legal = Math.abs(dx) + Math.abs(dy) === 1;
      const next = board.slice();
      [next[i], next[blank]] = [next[blank], next[i]];
      if (par >= 4)
        expect(replayQiSlide(board, [i])).toEqual(legal ? next : null);
      if (!legal || par === 8 || seen.has(next.join())) continue;
      seen.add(next.join());
      queue.push({ board: next, solution: [blank, ...solution] });
    }
  }
  expect(counts).toEqual([1, 2, 4, 8, 16, 20, 39, 62, 116]);
});

test('拒绝畸形、不可解或已完成的初盘以及伪造的终盘、日期、累计和实收', () => {
  for (const board of [
    done.final,
    [2, 1, 3, 4, 5, 6, 7, 8, 0],
    [-0, ...initial.slice(1)],
    [, ...initial.slice(1)],
    [null, ...initial.slice(1)],
    ['0', ...initial.slice(1)],
  ]) {
    expect(validQiSlideView({ ...start, initial: board })).toBe(false);
    expect(replayQiSlide(board, moves)).toBeNull();
  }
  for (const final of [
    {},
    '123456780',
    done.final.map(String),
    [...done.final.slice(0, 8), -0],
  ]) {
    expect(validQiSlideView({ ...done, final }, start, moves)).toBe(false);
  }
  for (const fields of [
    { day: '2026-02-29' },
    { day: tomorrow.day },
    { full: true },
    { solves: 2 },
    { reward: { exp: 11 } },
    { reward: { exp: 10, stone: 1 } },
    { history: done },
    { secret: 1 },
  ])
    expect(validQiSlideView({ ...done, ...fields }, start, moves)).toBe(false);
  expect(validQiSlideView(done, start, [1, 4, 7, 4])).toBe(false);
  expect(validQiSlideView(done, start, [1, 0, ...moves])).toBe(false);
  expect(validQiSlideView(tomorrow, done)).toBe(true);
  expect(validQiSlideView({ ...tomorrow, history: undefined }, done)).toBe(
    false,
  );
  expect(
    validQiSlideView(
      { ...tomorrow, history: { ...done, day: '2026-12-28' } },
      done,
    ),
  ).toBe(false);
  expect(validQiSlideView(start, tomorrow)).toBe(false);
});

const i18n = i18next.createInstance();
beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en }, initImmediate: false }),
);
let tree, clock;
const originals = new Map();
function override(key, value) {
  originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { configurable: true, value });
}
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
  clock?.mockRestore();
  clock = null;
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
  originals.clear();
});

const find = (name) =>
  tree.root.findByProps({ className: 'cv-qi-slide-' + name });
const all = (name) =>
  tree.root.findAllByProps({ className: 'cv-qi-slide-' + name });
const cells = () => find('grid').findAllByType('button');
const click = (button, event) =>
  act(async () => {
    button.props.onClick(event);
  });
const toggle = () => click(find('toggle'));
const solve = () => moves.forEach((i) => act(() => cells()[i].props.onClick()));
function renderCard(props, id, createNodeMock) {
  const page = (
    <I18nextProvider i18n={i18n}>
      <UserContext.Provider value={id === undefined ? [] : [{ user: { id } }]}>
        <QiSlideCard {...props} />
      </UserContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page, { createNodeMock });
  });
}

test('键盘移动、步数耗尽、撤销和重置都有可用焦点，提交只发一次且聚焦实收', async () => {
  const get = mock(async () => ({ data: start }));
  const post = mock(async () => success);
  const onRefresh = mock(async () => true);
  let focused;
  const focusReceipt = mock();
  renderCard({ get, post, onRefresh }, undefined, ({ props }) => {
    if (props.className === 'cv-qi-slide-board')
      return {
        querySelector: (selector) => ({
          focus: () => {
            focused = selector;
          },
        }),
      };
    if (props.className === 'cv-qi-slide-receipt')
      return { focus: focusReceipt };
    return null;
  });
  expect(get).not.toHaveBeenCalled();
  await toggle();
  expect(get.mock.calls[0][0]).toBe(path);
  expect(focused).toBeUndefined();
  const key = (key) => {
    const cell = cells().find((c) => c.props.tabIndex === 0);
    expect(cell.props.disabled).toBe(false);
    act(() => cell.props.onKeyDown({ key, preventDefault() {} }));
  };
  key('ArrowLeft');
  expect(focused).toBeUndefined();
  key('Enter');
  expect(focused).toBe("[data-cell='0']");
  key(' ');
  key('ArrowRight');
  key('ArrowLeft');
  expect(cells().every((c) => c.props.disabled)).toBe(true);
  expect(find('submit').props.disabled).toBe(true);
  expect(focused).toBe('.cv-qi-slide-undo');
  await click(find('undo'));
  expect(focused).toBe("[data-cell='0']");
  expect(cells()[0].props.disabled).toBe(false);
  await click(find('actions').findAllByType('button')[1]);
  expect(focused).toBe("[data-cell='1']");
  expect(cells().map((c) => Number(c.children[0] || 0))).toEqual(initial);
  key('ArrowRight');
  await click(find('undo'));
  expect(focused).toBe("[data-cell='1']");
  for (const direction of [
    'ArrowRight',
    'ArrowDown',
    'ArrowDown',
    'ArrowRight',
  ])
    key(direction);
  expect(focused).toBe('.cv-qi-slide-submit');
  const button = find('submit');
  expect(button.props.disabled).toBe(false);
  const body = {};
  const event = {
    detail: 0,
    currentTarget: { ownerDocument: { body, activeElement: body } },
  };
  await act(async () => {
    button.props.onClick(event);
    button.props.onClick(event);
  });
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0].slice(0, 2)).toEqual([
    path + '/solve',
    qiSlideRequest(day, moves),
  ]);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(focusReceipt).toHaveBeenCalledTimes(1);
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  expect(JSON.stringify(tree.toJSON())).not.toContain('games.wendao.qiSlide.');
});

test('异常回包只读回，重试沿用编号，等待时已移开的焦点不被夺回', async () => {
  const get = mock(async () => ({ data: start }));
  const post = mock(async () => success).mockResolvedValueOnce({
    data: { qi_slide_result: { ...done, final: {} } },
  });
  const focus = mock();
  renderCard({ get, post }, undefined, ({ props }) =>
    props.className === 'cv-qi-slide-receipt' ? { focus } : null,
  );
  await toggle();
  solve();
  await click(find('submit'));
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
  expect(all('receipt')).toHaveLength(0);
  expect(tree.root.findByProps({ role: 'alert' }).children[0]).toBe(
    i18n.t('games.wendao.qiSlide.retry'),
  );
  await click(find('submit'), {
    detail: 0,
    currentTarget: { ownerDocument: { body: {}, activeElement: {} } },
  });
  expect(post.mock.calls[1][1]).toEqual(post.mock.calls[0][1]);
  expect(all('receipt')).toHaveLength(1);
  expect(focus).not.toHaveBeenCalled();
});

test.each([
  [41, 42],
  [42, 41],
])(
  '跨页切号 %i → %i 时拒绝旧提交，忽略其他存储区和账号的通知',
  async (oldId, newId) => {
    const win = new EventTarget();
    const user = (id) => JSON.stringify({ id });
    const setItem = mock();
    const local = { getItem: () => user(41), setItem };
    override('window', win);
    override('localStorage', local);
    const storage = (key, storageArea = local) =>
      win.dispatchEvent(
        Object.assign(new Event('storage'), {
          key,
          storageArea,
          oldValue: user(oldId),
          newValue: user(newId),
        }),
      );
    const request = Promise.withResolvers();
    const post = mock(() => request.promise);
    const get = mock(async () => ({ data: start }));
    const onRefresh = mock(async () => true);
    renderCard({ get, post, onRefresh }, 41);
    await toggle();
    act(() => {
      storage('user', {});
      storage('wendao:qi-slide:42');
      storage('wendao:qi-slide:41', {});
    });
    expect(get).toHaveBeenCalledTimes(1);
    solve();
    await click(find('submit'));
    act(() => {
      storage('user');
    });
    expect(post.mock.calls[0][2].signal.aborted).toBe(true);
    await act(async () => request.resolve(success));
    expect(all('session')).toHaveLength(0);
    expect(onRefresh).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    await toggle();
    await toggle();
    get.mockResolvedValueOnce({ data: done });
    await act(async () => {
      storage('wendao:qi-slide:41');
    });
    expect(get).toHaveBeenCalledTimes(3);
    expect(find('receipt').children[0]).toContain('+10');
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledTimes(1);
    renderCard({ get, post, onRefresh }, 42);
    expect(onRefresh.mock.calls[0][0].signal.aborted).toBe(true);
    expect(find('toggle').props['aria-expanded']).toBe(false);
  },
);

test('旧 GET 的 401 先于午夜定时器到达，拒绝过期盘面，当日 401 仍然失效', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day + 'T23:59:50Z'));
  const request = Promise.withResolvers();
  const get = mock(async () => ({ data: start })).mockReturnValueOnce(
    request.promise,
  );
  renderCard({ get });
  await toggle();
  clock.mockReturnValue(Date.parse(tomorrow.day + 'T00:00:01Z'));
  await act(async () => request.resolve({ auth: true }));
  expect(get).toHaveBeenCalledTimes(2);
  expect(get.mock.calls[0][2].signal.aborted).toBe(true);
  expect(all('board')).toHaveLength(0);
  get.mockResolvedValueOnce({ data: tomorrow });
  await click(find('session').findByType('button'));
  expect(all('board')).toHaveLength(1);
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  await toggle();
  get.mockResolvedValueOnce({ auth: true });
  await toggle();
  expect(all('session')).toHaveLength(0);
  expect(tree.root.findByProps({ role: 'alert' }).children[0]).toBe(
    i18n.t('登录已过期，请重新登录'),
  );
});

test('跨日 POST 401 只重读新盘，折叠后离线重开保留战报的 UTC 日期', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day + 'T23:59:50Z'));
  const request = Promise.withResolvers();
  const get = mock(async () => ({ data: tomorrow })).mockResolvedValueOnce({
    data: start,
  });
  const post = mock(() => request.promise);
  const onRefresh = mock(async () => true);
  renderCard({ get, post, onRefresh });
  await toggle();
  solve();
  await click(find('submit'));
  clock.mockReturnValue(Date.parse(tomorrow.day + 'T00:00:01Z'));
  await act(async () => request.reject({ response: { status: 401 } }));
  expect(post.mock.calls[0][2].signal.aborted).toBe(true);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(all('board')).toHaveLength(1);
  await toggle();
  clock.mockReturnValue(Date.parse('2027-01-02T10:00:00Z'));
  get.mockRejectedValueOnce(new Error('offline'));
  await toggle();
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  expect(all('board')).toHaveLength(0);
  expect(post).toHaveBeenCalledTimes(1);
});

test('折叠后排队的旧 storage 事件不会清除已签收的离线战报', async () => {
  const win = new EventTarget();
  const listen = spyOn(win, 'addEventListener');
  const local = { getItem: () => JSON.stringify({ id: 41 }), setItem: mock() };
  override('window', win);
  override('localStorage', local);
  const get = mock(async () => ({ data: done }));
  try {
    renderCard({ get }, 41);
    await toggle();
    const [, onStorage] = listen.mock.calls.find(
      ([event]) => event === 'storage',
    );
    await toggle();
    expect(get.mock.calls[0][2].signal.aborted).toBe(true);
    act(() => onStorage({ storageArea: local, key: null }));
    get.mockRejectedValueOnce(new Error('offline'));
    await toggle();
    expect(find('receipt').children[0]).toContain(day + ' UTC');
    expect(all('board')).toHaveLength(0);
    expect(get).toHaveBeenCalledTimes(2);
  } finally {
    listen.mockRestore();
  }
});

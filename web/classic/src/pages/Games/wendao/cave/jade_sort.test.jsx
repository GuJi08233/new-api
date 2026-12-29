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
import { USER_DATA_EVENT } from '../../../../helpers/data';
import en from '../../../../i18n/locales/en.json';
import JadeSortCard from './JadeSortCard';
import {
  jadeSortInversions,
  jadeSortRequest,
  replayJadeSort,
  validJadeSortView,
} from './jade_sort';

const i18n = i18next.createInstance();
const path = '/api/game/wendao/jade-sort';
const day = '2026-12-29';
const initial = {
  day,
  initial: [3, 2, 1, 5, 4],
  par: 4,
  done: false,
  solves: 0,
};
const swaps = [0, 1, 0, 3];
const done = {
  ...initial,
  done: true,
  solves: 1,
  steps: 4,
  final: [1, 2, 3, 4, 5],
  reward: { exp: 10 },
};
const tomorrow = {
  ...initial,
  day: '2026-12-30',
  initial: [4, 3, 1, 2, 5],
  par: 5,
  solves: 1,
  history: done,
};
const success = { data: { jade_sort_result: done } };

test('相邻交换按左下标重放，逆序数给出最少步数，不修改初盘', () => {
  const board = Object.freeze([5, 4, 3, 2, 1]);
  expect(jadeSortInversions(board)).toBe(10);
  const longest = [0, 1, 2, 3, 0, 1, 2, 0, 1, 0];
  expect(replayJadeSort(board, longest)).toEqual(done.final);
  expect(replayJadeSort(initial.initial, swaps)).toEqual(done.final);
  expect(replayJadeSort(initial.initial, [3])).toEqual([3, 2, 1, 4, 5]);
  for (const invalid of [
    null,
    [-1],
    [4],
    [-0],
    [1.5],
    ['0'],
    [null],
    Array(1),
    [...longest, 0],
  ]) {
    expect(replayJadeSort(board, invalid)).toBeNull();
  }
  expect(jadeSortRequest(day, swaps)).toEqual({
    request_id: 'jade:2026-12-29:0103',
    expected_day: day,
    swaps,
  });
  expect(jadeSortRequest(day, [3, 0, 1, 0]).request_id).not.toBe(
    jadeSortRequest(day, swaps).request_id,
  );
});

test('校验排列、最短步数、手顺、实收与连续的累计次数', () => {
  expect(validJadeSortView(initial)).toBe(true);
  expect(validJadeSortView(done, initial, swaps)).toBe(true);
  expect(validJadeSortView(done, initial, [3, 1, 0, 1])).toBe(true);
  expect(validJadeSortView(done, initial, [0, 0, 1, 3])).toBe(false);
  expect(validJadeSortView(initial, initial, swaps)).toBe(false);
  expect(validJadeSortView(tomorrow, done)).toBe(true);
  expect(validJadeSortView(tomorrow, initial)).toBe(true);
  expect(validJadeSortView(initial, done)).toBe(false);
  expect(validJadeSortView(done, tomorrow)).toBe(false);
  for (const bad of [
    { day: '2026-02-30' },
    { day: '+012345-12' },
    { day: '-000001-09' },
    { initial: [3, 2, 1, 4, 4] },
    { initial: [1, 2, 3, 4, 5], par: 0 },
    { par: 5 },
    { solves: -1 },
    { solves: -0 },
    { full: 1 },
    { reward: done.reward },
    { final: done.final },
    { steps: 0 },
    { history: done },
    { extra: true },
  ])
    expect(validJadeSortView({ ...initial, ...bad })).toBe(false);
  for (const bad of [
    { steps: 5 },
    { full: true },
    { reward: { exp: 11 } },
    { reward: { exp: 10, stone: 1 } },
    { final: initial.initial },
    { solves: 2 },
    { initial: [5, 1, 2, 3, 4] },
  ])
    expect(validJadeSortView({ ...done, ...bad }, initial)).toBe(false);
  for (const history of [
    undefined,
    { ...done, day: '2026-12-28' },
    { ...done, initial: [5, 1, 2, 3, 4] },
    { ...done, solves: 2 },
  ]) {
    expect(validJadeSortView({ ...tomorrow, history }, done)).toBe(false);
  }
});

let tree;
const originals = new Map();
function override(key, value) {
  originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { configurable: true, value });
}
let clock;
beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en }, initImmediate: false }),
);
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

function render(props, id) {
  const page = (
    <I18nextProvider i18n={i18n}>
      <UserContext.Provider value={id === undefined ? [] : [{ user: { id } }]}>
        <JadeSortCard {...props} />
      </UserContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page);
  });
}

const byClass = (key) => tree.root.findByProps({ className: 'cv-jade-' + key });
const all = (key) => tree.root.findAllByProps({ className: 'cv-jade-' + key });
const click = (button) =>
  act(async () => {
    button.props.onClick();
  });
const swap = (i) =>
  act(() => byClass('swaps').findAllByType('button')[i].props.onClick());
const order = () =>
  byClass('slips')
    .findAllByType('li')
    .map((li) => Number(li.children[0]));
const solve = () => swaps.forEach(swap);
const toggle = () => click(byClass('toggle'));
async function open(props, id) {
  render(props, id);
  await toggle();
}

test('折叠不读盘，错步可撤销、重置，忙碌和未达标不能提交，双击只结算一次', async () => {
  const get = mock(async () => ({ data: initial }));
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const onRefresh = mock(async () => true);
  const props = { get, post, onRefresh };
  render(props);
  expect(get).not.toHaveBeenCalled();
  await toggle();
  expect(get.mock.calls[0][0]).toBe(path);
  expect(order()).toEqual(initial.initial);
  const controls = () => byClass('actions').findAllByType('button');
  expect(byClass('swaps').findAllByType('button')[2].props['aria-label']).toBe(
    'Swap 1 and 5',
  );
  swap(2);
  expect(order()).toEqual([3, 2, 5, 1, 4]);
  expect(all('warning')).toHaveLength(1);
  await click(controls()[0]);
  expect(order()).toEqual(initial.initial);
  [2, 2, 2, 2].forEach(swap);
  expect(byClass('swaps').findAllByProps({ disabled: true })).toHaveLength(4);
  expect(byClass('submit').props.disabled).toBe(true);
  await click(byClass('submit'));
  await click(controls()[1]);
  solve();
  expect(order()).toEqual(done.final);
  render({ ...props, busy: true });
  await click(byClass('submit'));
  expect(post).not.toHaveBeenCalled();
  render(props);
  const button = byClass('submit');
  expect(button.props.disabled).toBe(false);
  act(() => {
    button.props.onClick();
    button.props.onClick();
  });
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0].slice(0, 2)).toEqual([
    path + '/solve',
    jadeSortRequest(day, swaps),
  ]);
  expect(controls().every((btn) => btn.props.disabled)).toBe(true);
  await act(async () => request.resolve(success));
  expect(all('board')).toHaveLength(0);
  expect(byClass('receipt').children[0]).toContain('2026-12-29 UTC');
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

test('容量不足可读回，异常战报不入账，手动重试沿用同一编号，断网后只 GET 校准', async () => {
  const get = mock(async () => ({ data: initial })).mockResolvedValueOnce({
    data: { ...initial, full: true },
  });
  const post = mock(async () => {
    throw new Error('offline');
  }).mockResolvedValueOnce({
    data: { jade_sort_result: { ...done, reward: { exp: 99 } } },
  });
  const onRefresh = mock(async () => true).mockResolvedValueOnce(false);
  await open({ get, post, onRefresh });
  expect(all('board')).toHaveLength(0);
  await click(byClass('session').findByType('button'));
  solve();
  await click(byClass('submit'));
  expect(get).toHaveBeenCalledTimes(3);
  expect(onRefresh).not.toHaveBeenCalled();
  expect(all('receipt')).toHaveLength(0);
  get.mockResolvedValue({ data: done });
  await click(byClass('submit'));
  expect(post).toHaveBeenCalledTimes(2);
  expect(post.mock.calls[0][1]).toEqual(post.mock.calls[1][1]);
  expect(byClass('receipt').children[0]).toContain('+10');
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
  await click(byClass('session').findByType('button'));
  expect(onRefresh).toHaveBeenCalledTimes(2);
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  expect(post).toHaveBeenCalledTimes(2);
});

test('折叠中止读盘，卸载中止提交，迟到请求不刷新主角', async () => {
  const read = Promise.withResolvers();
  const write = Promise.withResolvers();
  const get = mock(async () => ({ data: initial })).mockReturnValueOnce(
    read.promise,
  );
  const post = mock(() => write.promise);
  const onRefresh = mock();
  await open({ get, post, onRefresh });
  await toggle();
  expect(get.mock.calls[0][2].signal.aborted).toBe(true);
  await toggle();
  await act(async () => read.resolve({ data: done }));
  solve();
  await click(byClass('submit'));
  act(() => tree.unmount());
  tree = null;
  expect(post.mock.calls[0][2].signal.aborted).toBe(true);
  await act(async () => write.resolve(success));
  expect(get).toHaveBeenCalledTimes(2);
  expect(onRefresh).not.toHaveBeenCalled();
});

test('跨页 A → B → A 仍中止旧提交，异号通知忽略，同号完成只读回，当前页登出立即失效', async () => {
  const win = new EventTarget();
  let id = 41;
  const user = (id) => JSON.stringify({ id });
  const setItem = mock();
  override('window', win);
  override('localStorage', { getItem: () => user(id), setItem });
  const storage = (key, oldValue, newValue) =>
    win.dispatchEvent(
      Object.assign(new Event('storage'), { key, oldValue, newValue }),
    );
  const get = mock(async () => ({ data: initial }));
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const onRefresh = mock(async () => true);
  await open({ get, post, onRefresh }, id);
  act(() => {
    storage('wendao:jade-sort:42', null, day);
    storage('user', user(41), JSON.stringify({ id, name: 'A' }));
  });
  expect(get).toHaveBeenCalledTimes(1);
  solve();
  await click(byClass('submit'));
  act(() => {
    storage('user', user(41), user(42));
    storage('user', user(42), user(41));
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
    storage('wendao:jade-sort:41', null, 'untrusted');
  });
  expect(get).toHaveBeenCalledTimes(3);
  expect(byClass('receipt').children[0]).toContain('+10');
  expect(onRefresh).toHaveBeenCalledTimes(1);
  id = 42;
  act(() => win.dispatchEvent(new Event(USER_DATA_EVENT)));
  expect(all('receipt')).toHaveLength(0);
  expect(onRefresh.mock.calls[0][0].signal.aborted).toBe(true);
  render({ get, post }, id);
  expect(byClass('toggle').props['aria-expanded']).toBe(false);
  render({ get, post }, null);
  expect(all('toggle')).toHaveLength(0);
});

test('UTC 午夜后先到的旧 GET 401 触发换日，旧日期拒收，当日 401 仍然失效', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day + 'T23:59:50Z'));
  const request = Promise.withResolvers();
  const get = mock(async () => ({ data: initial })).mockReturnValueOnce(
    request.promise,
  );
  await open({ get });
  clock.mockReturnValue(Date.parse(tomorrow.day + 'T00:00:01Z'));
  await act(async () => request.resolve({ auth: true }));
  expect(get).toHaveBeenCalledTimes(2);
  expect(get.mock.calls[0][2].signal.aborted).toBe(true);
  expect(all('board')).toHaveLength(0);
  get.mockResolvedValueOnce({ data: tomorrow });
  await click(byClass('session').findByType('button'));
  expect(order()).toEqual(tomorrow.initial);
  expect(byClass('receipt').children[0]).toContain(day + ' UTC');
  await toggle();
  get.mockResolvedValueOnce({ auth: true });
  await toggle();
  expect(all('session')).toHaveLength(0);
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
});

test('跨日迟到的 POST 401 不影响新日，按服务器昨日实收同步，离线重开保留原 UTC 日期', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day + 'T23:59:50Z'));
  const request = Promise.withResolvers();
  const get = mock(async () => ({ data: tomorrow })).mockResolvedValueOnce({
    data: initial,
  });
  const post = mock(() => request.promise);
  const onRefresh = mock(async () => true);
  await open({ get, post, onRefresh });
  solve();
  await click(byClass('submit'));
  clock.mockReturnValue(Date.parse(tomorrow.day + 'T00:00:01Z'));
  await act(async () => request.reject({ response: { status: 401 } }));
  expect(post.mock.calls[0][2].signal.aborted).toBe(true);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(order()).toEqual(tomorrow.initial);
  await toggle();
  clock.mockReturnValue(Date.parse('2027-01-02T10:00:00Z'));
  get.mockRejectedValueOnce(new Error('offline'));
  await toggle();
  expect(byClass('receipt').children[0]).toContain(day + ' UTC');
  expect(all('board')).toHaveLength(0);
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
  expect(post).toHaveBeenCalledTimes(1);
});

test('主角同步的 401 跨过 UTC 午夜后只重读新盘，旧回调不能写回或登出', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day + 'T23:59:50Z'));
  const sync = Promise.withResolvers();
  const get = mock(async () => ({ data: tomorrow })).mockResolvedValueOnce({
    data: initial,
  });
  const post = mock(async () => success);
  const onRefresh = mock(async () => true).mockReturnValueOnce(sync.promise);
  await open({ get, post, onRefresh });
  solve();
  await click(byClass('submit'));
  const old = onRefresh.mock.calls[0][0];
  clock.mockReturnValue(Date.parse(tomorrow.day + 'T00:00:01Z'));
  await act(async () => {
    expect(old.isCurrent({ auth: true })).toBe(false);
    sync.resolve(false);
  });
  expect(old.signal.aborted).toBe(true);
  expect(old.isCurrent({ auth: true })).toBe(false);
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
  expect(onRefresh).toHaveBeenCalledTimes(2);
  expect(order()).toEqual(tomorrow.initial);
  expect(byClass('receipt').children[0]).toContain(day + ' UTC');
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
});

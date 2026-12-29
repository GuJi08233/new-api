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
import { createHmac } from 'node:crypto';
import vectors from '../../../../../../pkg/wendao/testdata/lotus_balance.json';
import { act, create } from 'react-test-renderer';
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { UserContext } from '../../../context/User';
import en from '../../../i18n/locales/en.json';
import LotusBalanceCard from './LotusBalanceCard';
import {
  lotusBalanceProgress,
  lotusBalancePuzzle,
  validLotusBalanceView,
} from './lotus_balance';

const path = '/api/game/wendao/lotus-balance';
const day = '2026-12-29';
const start = { day, initial: vectors[0].initial, solves: 0, done: false };
const done = { ...start, done: true, solves: 1, reward: { exp: 10 } };
const tomorrow = {
  ...start,
  initial: vectors[1].initial,
  day: '2026-12-30',
  solves: 1,
  history: done,
};
const success = { data: { lotus_balance_result: done } };
function testGrid(mask) {
  return Array.from({ length: 4 }, (_, r) =>
    Array.from({ length: 4 }, (_, c) => (mask >> (r * 4 + c)) & 1),
  );
}
const grid = testGrid(42300);

// 仅测试用固定密钥复算服务端题面，客户端无须知道生成时选择的完整阵。
function testBoard(userId, date) {
  const seed = createHmac('sha256', 'lotus-balance-test')
    .update(`wendao:lotus-balance:v1:board:${userId}:${date}`)
    .digest();
  let offset = 0;
  function shuffled(size) {
    const order = Array.from({ length: size }, (_, i) => i);
    for (let i = size - 1; i > 0; i--) {
      const j = seed[offset++] % (i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
  }
  const rows = shuffled(4);
  const cols = shuffled(4);
  const board = rows.map(() => Array(4).fill(-1));
  const kept = [0, 0];
  for (const i of shuffled(16)) {
    const r = i >> 2;
    const c = i % 4;
    const symbol = [0, 0, 1, 1][(rows[r] + cols[c]) % 4];
    if (kept[symbol]++ < 3) board[r][c] = symbol;
  }
  return board;
}

test('Go 与 JS 逐盘复算题面并穷举 65536 种阴阳排列，完整解集一致', () => {
  expect(vectors.some((v) => v.solutions.length > 1)).toBe(true);
  expect(vectors.some((v) => v.solutions.length === 1)).toBe(true);
  for (const { userId, day, initial, solutions } of vectors) {
    expect(testBoard(userId, day)).toEqual(initial);
    const accepted = [];
    for (let mask = 0; mask < 65536; mask++) {
      if (lotusBalanceProgress(initial, testGrid(mask)).solved)
        accepted.push(mask);
    }
    expect(accepted).toEqual(solutions);
    expect(accepted.length).toBeGreaterThan(0);
    const view = { ...start, day, initial };
    expect(validLotusBalanceView(view)).toBe(true);
    for (const mask of accepted) {
      expect(
        validLotusBalanceView({ ...done, day, initial }, view, testGrid(mask)),
      ).toBe(true);
    }
  }
});

test('同一解的请求编号与提交快照一致，不同解的编号不同', () => {
  const draft = structuredClone(grid);
  const request = lotusBalancePuzzle.request(day, draft);
  draft[0][0] = 1;
  expect(Object.isFrozen(request)).toBe(true);
  expect(Object.isFrozen(request.grid)).toBe(true);
  expect(Object.isFrozen(request.grid[0])).toBe(true);
  expect(request).toEqual({
    request_id: 'lotus-balance:2026-12-29:0011110010100101',
    expected_day: day,
    grid,
  });
  expect(lotusBalancePuzzle.request(day, testGrid(44085)).request_id).not.toBe(
    request.request_id,
  );
});

test('固定提示、行列平衡和查重分别生效，未填完的相同行不会误报', () => {
  const duplicate = lotusBalanceProgress(start.initial, testGrid(49980));
  expect(duplicate).toMatchObject({
    excess: false,
    duplicate: true,
    conflicts: 65535,
    solved: false,
  });
  const triple = [[1, 1, 1, 0], ...start.initial.slice(1)];
  expect(lotusBalanceProgress(start.initial, triple)).toMatchObject({
    excess: true,
    conflicts: 0b0111,
  });
  const partial = structuredClone(start.initial);
  partial[2] = [-1, 1, 0, 0];
  expect(lotusBalanceProgress(start.initial, partial).duplicate).toBe(false);
  for (const mask of [42300 ^ 1, 42300 ^ 8]) {
    expect(lotusBalanceProgress(start.initial, testGrid(mask))).toMatchObject({
      excess: true,
      solved: false,
    });
  }
  expect(lotusBalanceProgress(start.initial, testGrid(14700))).toMatchObject({
    duplicate: false,
    excess: false,
    solved: false,
  });
});

test('拒绝非法阵形、无解提示、伪造的实收和回退的进度', () => {
  for (const invalid of [
    null,
    grid.flat(),
    grid.slice(0, 3),
    [...grid, grid[0]],
    [grid[0], , grid[2], grid[3]],
    ...[
      [0, 0, 1],
      [0, 0, 1, 1, 0],
      [-0, 0, 1, 1],
      [null, 0, 1, 1],
      [2, 0, 1, 1],
      ['0', 0, 1, 1],
      [, 0, 1, 1],
      [-1, 0, 1, 1],
      [NaN, 0, 1, 1],
      [Infinity, 0, 1, 1],
    ].map((row) => [row, ...grid.slice(1)]),
  ]) {
    expect(validLotusBalanceView(done, start, invalid)).toBe(false);
    expect(lotusBalancePuzzle.request(day, invalid)).toBeNull();
  }
  for (const initial of [
    null,
    [],
    start.initial.slice(1),
    [...start.initial, grid[0]],
    grid,
    [, ...start.initial.slice(1)],
    [
      [1, 1, 1, -1],
      [0, 0, 0, -1],
      [-1, -1, -1, -1],
      [-1, -1, -1, -1],
    ],
    ...[null, -0, -2, 2, '1', 0.5, 0].map((value) => [
      [-1, -1, value, -1],
      ...start.initial.slice(1),
    ]),
  ])
    expect(validLotusBalanceView({ ...start, initial })).toBe(false);
  for (const patch of [
    { day: '2026-02-29' },
    { day: tomorrow.day },
    { done: false },
    { full: true },
    { solves: 2 },
    { solves: -0 },
    { reward: { exp: 11 } },
    { reward: { exp: 10, stone: 1 } },
    { history: done },
    { seed: 3 },
    { grid },
    { initial: tomorrow.initial },
  ])
    expect(validLotusBalanceView({ ...done, ...patch }, start, grid)).toBe(
      false,
    );
  expect(validLotusBalanceView(tomorrow, done)).toBe(true);
  expect(validLotusBalanceView({ ...tomorrow, history: undefined }, done)).toBe(
    false,
  );
  expect(
    validLotusBalanceView(
      { ...tomorrow, history: { ...done, day: '2026-12-28' } },
      done,
    ),
  ).toBe(false);
  expect(validLotusBalanceView(start, tomorrow)).toBe(false);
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

const find = (name) => tree.root.findByProps({ className: 'sc-lotus-' + name });
const all = (name) =>
  tree.root.findAllByProps({ className: 'sc-lotus-' + name });
const cells = () =>
  tree.root.findAll((node) => Number.isInteger(node.props['data-cell']));
const click = (button, event) =>
  act(async () => {
    button.props.onClick(event);
  });
const toggle = () => click(find('toggle'));
const solve = () =>
  grid.flat().forEach((value, i) => {
    if (start.initial.flat()[i] !== -1) return;
    act(() =>
      cells()[i].props.onKeyDown({
        key: String(value),
        preventDefault: mock(),
      }),
    );
  });
function renderCard(props, id, createNodeMock) {
  const page = (
    <I18nextProvider i18n={i18n}>
      <UserContext.Provider value={id === undefined ? [] : [{ user: { id } }]}>
        <LotusBalanceCard {...props} />
      </UserContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page, { createNodeMock });
  });
}

test('键盘与点击保留单一焦点，保护固定提示并标记冲突，提交锁只发一次并聚焦战报', async () => {
  const get = mock(async () => ({ data: start }));
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const onRefresh = mock(async () => true);
  const body = {};
  const ownerDocument = { body, activeElement: body };
  const waiting = { ownerDocument, focus: mock() };
  const receipt = { ownerDocument, focus: mock() };
  let focused;
  renderCard({ get, post, onRefresh }, undefined, ({ props }) => {
    if (Number.isInteger(props['data-cell']))
      return {
        focus: () => {
          focused = props['data-cell'];
        },
      };
    if (props.className === 'sc-lotus-session')
      return {
        contains: (target) => target === waiting && all('loading').length > 0,
        querySelector: () => (all('loading').length ? waiting : receipt),
      };
    return null;
  });
  expect(get).not.toHaveBeenCalled();
  await toggle();
  expect(get.mock.calls[0][0]).toBe(path);
  expect(cells()).toHaveLength(16);
  expect(all('cell')).toHaveLength(16);
  expect(cells().filter((c) => c.props['data-fixed'])).toHaveLength(6);
  expect(focused).toBeUndefined();
  const key = (key, flags) => {
    const active = cells().filter((c) => c.props.tabIndex === 0);
    expect(active).toHaveLength(1);
    const preventDefault = mock();
    act(() => active[0].props.onKeyDown({ key, preventDefault, ...flags }));
    expect(preventDefault).toHaveBeenCalledTimes(1);
  };
  key('ArrowLeft');
  expect(focused).toBeUndefined();
  key('Enter');
  expect(focused).toBe(0);
  expect(cells()[0].props['data-value']).toBe(0);
  key(' ');
  expect(cells()[0].props['data-value']).toBe(1);
  await click(cells()[0]);
  expect(cells()[0].props['data-value']).toBe(-1);
  key('0');
  key('Backspace');
  expect(cells()[0].props['data-value']).toBe(-1);
  key('z', { ctrlKey: true });
  expect(cells()[0].props['data-value']).toBe(0);
  key('ArrowRight');
  key('1');
  key('d');
  expect(focused).toBe(2);
  expect(cells()[2].props['aria-disabled']).toBe(true);
  expect(cells()[2].props['aria-label']).toBe(
    'Row 1, column 3, fixed clue, yang 1',
  );
  key('0');
  await click(cells()[2]);
  expect(cells()[2].props['data-value']).toBe(1);
  key('s');
  expect(focused).toBe(6);
  key('w');
  key('ArrowRight');
  key('1');
  expect(cells()[2].props['data-conflict']).toBe(true);
  expect(cells()[3].props['aria-invalid']).toBe(true);
  expect(find('progress').children[0]).toContain('9 / 16');
  expect(find('submit').props.disabled).toBe(true);
  await click(find('actions').findAllByType('button')[0]);
  expect(focused).toBe(3);
  expect(cells()[2].props['data-conflict']).toBe(false);
  await click(find('actions').findAllByType('button')[1]);
  expect(cells().map((c) => c.props['data-value'])).toEqual(
    start.initial.flat(),
  );
  solve();
  expect(cells().map((c) => c.props['data-value'])).toEqual(grid.flat());
  const button = find('submit');
  expect(button.props.disabled).toBe(false);
  const event = { currentTarget: { ownerDocument } };
  await act(async () => {
    button.props.onClick(event);
    button.props.onClick(event);
  });
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0].slice(0, 2)).toEqual([
    path + '/solve',
    lotusBalancePuzzle.request(day, grid),
  ]);
  expect(find('submit').props.disabled).toBe(true);
  await click(cells()[0]);
  expect(cells()[0].props['data-value']).toBe(0);
  expect(waiting.focus).toHaveBeenCalledTimes(1);
  await act(async () => request.resolve(success));
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(receipt.focus).toHaveBeenCalledTimes(1);
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  expect(all('board')).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).not.toContain(
    'games.wendao.lotusBalance.',
  );
});

test('未知回包只读回，保留棋盘和请求编号，用户已移开焦点时不抢回', async () => {
  const get = mock(async () => ({ data: start }));
  const post = mock(async () => success).mockResolvedValueOnce({
    data: { lotus_balance_result: { ...done, grid } },
  });
  const focus = mock();
  renderCard({ get, post }, undefined, ({ props }) =>
    props.className === 'sc-lotus-session'
      ? { querySelector: () => ({ focus }) }
      : null,
  );
  await toggle();
  solve();
  await click(find('submit'));
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
  expect(find('submit').props.disabled).toBe(false);
  expect(tree.root.findByProps({ role: 'alert' }).children[0]).toBe(
    i18n.t('games.wendao.lotusBalance.retry'),
  );
  await click(find('submit'), {
    currentTarget: { ownerDocument: { body: {}, activeElement: {} } },
  });
  expect(post.mock.calls[0][1]).toEqual(post.mock.calls[1][1]);
  expect(focus).not.toHaveBeenCalled();
  expect(find('receipt').children[0]).toContain('+10');
});

test('容量不足时不展示可编辑盘面，刷新可重新开盘', async () => {
  const get = mock(async () => ({ data: start })).mockResolvedValueOnce({
    data: { ...start, full: true },
  });
  renderCard({ get });
  await toggle();
  expect(all('board')).toHaveLength(0);
  expect(tree.root.findByProps({ role: 'alert' }).children[0]).toContain('10');
  await click(find('session').findByType('button'));
  expect(cells()).toHaveLength(16);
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
      storage('wendao:lotus-balance:42');
      storage('wendao:lotus-balance:41', {});
    });
    expect(get).toHaveBeenCalledTimes(1);
    solve();
    await click(find('submit'));
    act(() => {
      storage('user');
    });
    expect(post.mock.calls[0][2].signal.aborted).toBe(true);
    await act(async () => request.resolve(success));
    expect(all('board')).toHaveLength(0);
    expect(onRefresh).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    await toggle();
    await toggle();
    get.mockResolvedValueOnce({ data: done });
    await act(async () => {
      storage('wendao:lotus-balance:41');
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

test.each([true, false])(
  'UTC 换日收起旧盘，只有焦点仍在卡片内时才回到展开按钮（卡片内 %s）',
  async (inside) => {
    clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day + 'T23:59:50Z'));
    const doc = new EventTarget();
    override('document', doc);
    const get = mock(async () => ({ data: start }));
    const focus = mock();
    const cell = {};
    const ownerDocument = { activeElement: inside ? cell : {} };
    renderCard({ get }, undefined, ({ props }) => {
      if (props.className === 'sc-lotus-toggle') return { focus };
      if (props.className === 'sc-lotus')
        return { ownerDocument, contains: (target) => target === cell };
      return null;
    });
    await toggle();
    await click(cells()[0]);
    expect(cells()[0].props['data-value']).toBe(0);
    clock.mockReturnValue(Date.parse(tomorrow.day + 'T00:00:01Z'));
    await act(async () => {
      doc.dispatchEvent(new Event('visibilitychange'));
    });
    expect(find('toggle').props['aria-expanded']).toBe(false);
    expect(cells()).toHaveLength(0);
    expect(focus).toHaveBeenCalledTimes(inside ? 1 : 0);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][2].signal.aborted).toBe(true);
    get.mockResolvedValueOnce({ data: { ...start, day: tomorrow.day } });
    await toggle();
    expect(get).toHaveBeenCalledTimes(2);
    expect(cells()).toHaveLength(16);
    expect(cells().map((c) => c.props['data-value'])).toEqual(
      start.initial.flat(),
    );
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
  expect(get.mock.calls[0][2].signal.aborted).toBe(true);
  expect(find('toggle').props['aria-expanded']).toBe(false);
  expect(get).toHaveBeenCalledTimes(1);
  await toggle();
  expect(get).toHaveBeenCalledTimes(2);
  expect(all('board')).toHaveLength(0);
  get.mockResolvedValueOnce({ data: tomorrow });
  await click(find('session').findByType('button'));
  expect(all('board')).toHaveLength(1);
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  await toggle();
  get.mockResolvedValueOnce({ auth: true });
  await toggle();
  expect(all('board')).toHaveLength(0);
  expect(tree.root.findByProps({ role: 'alert' }).children[0]).toBe(
    i18n.t('登录已过期，请重新登录'),
  );
});

test('跨日 POST 401 收起后重开只读新盘，折叠后离线重开保留战报的 UTC 日期', async () => {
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
  expect(find('toggle').props['aria-expanded']).toBe(false);
  expect(get).toHaveBeenCalledTimes(1);
  expect(onRefresh).not.toHaveBeenCalled();
  await toggle();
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

test('网络中断后只 GET 核实已落账的解，刷新失败可重试同步且不再提交', async () => {
  const get = mock(async () => ({ data: done })).mockResolvedValueOnce({
    data: start,
  });
  const post = mock(async () => {
    throw new Error('offline');
  });
  const onRefresh = mock(async () => true).mockResolvedValueOnce(false);
  renderCard({ get, post, onRefresh });
  await toggle();
  solve();
  await click(find('submit'));
  expect(get).toHaveBeenCalledTimes(2);
  expect(find('receipt').children[0]).toContain('+10');
  expect(tree.root.findByProps({ role: 'alert' }).children[0]).toBe(
    i18n.t('同步失败，请重试'),
  );
  await click(find('session').findByType('button'));
  expect(onRefresh).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
});

test('提交和首次读回均断网，重连确认实收后只通知其他标签页一次', async () => {
  const win = new EventTarget();
  const setItem = mock();
  override('window', win);
  override('localStorage', {
    getItem: () => JSON.stringify({ id: 41 }),
    setItem,
  });
  const offline = async () => {
    throw new Error('offline');
  };
  const get = mock(async () => ({ data: done }))
    .mockResolvedValueOnce({ data: start })
    .mockImplementationOnce(offline);
  const post = mock(offline);
  const onRefresh = mock(async () => true);
  renderCard({ get, post, onRefresh }, 41);
  await toggle();
  solve();
  await click(find('submit'));
  expect(get).toHaveBeenCalledTimes(2);
  expect(setItem).not.toHaveBeenCalled();
  expect(onRefresh).not.toHaveBeenCalled();
  await act(async () => {
    win.dispatchEvent(new Event('online'));
  });
  expect(find('receipt').children[0]).toContain('+10');
  expect(setItem.mock.calls).toEqual([
    ['wendao:lotus-balance:41', JSON.stringify(day)],
  ]);
  await act(async () => {
    win.dispatchEvent(new Event('online'));
  });
  expect(setItem).toHaveBeenCalledTimes(1);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledTimes(1);
});

test('离线跨日后从昨日战报确认实收，只通知昨日一次，重试同步不重复通知', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day + 'T23:59:50Z'));
  const win = new EventTarget();
  const setItem = mock();
  override('window', win);
  override('localStorage', {
    getItem: () => JSON.stringify({ id: 41 }),
    setItem,
  });
  const offline = async () => {
    throw new Error('offline');
  };
  const post = mock(offline);
  const get = mock(async () => ({ data: tomorrow }))
    .mockResolvedValueOnce({ data: start })
    .mockImplementationOnce(offline);
  const onRefresh = mock(async () => true).mockResolvedValueOnce(false);
  renderCard({ get, post, onRefresh }, 41);
  await toggle();
  solve();
  await click(find('submit'));
  expect(setItem).not.toHaveBeenCalled();
  clock.mockReturnValue(Date.parse(tomorrow.day + 'T00:00:01Z'));
  const reconnect = () =>
    act(async () => {
      win.dispatchEvent(new Event('online'));
    });
  await reconnect();
  expect(find('toggle').props['aria-expanded']).toBe(false);
  await toggle();
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  expect(cells()).toHaveLength(16);
  expect(setItem.mock.calls).toEqual([
    ['wendao:lotus-balance:41', JSON.stringify(day)],
  ]);
  await reconnect();
  await reconnect();
  expect(setItem).toHaveBeenCalledTimes(1);
  expect(onRefresh).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
});

test('当日提交 401 清空棋盘、阻止后续读回和主角刷新', async () => {
  const get = mock(async () => ({ data: start }));
  const post = mock(async () => {
    throw { response: { status: 401 } };
  });
  const onRefresh = mock();
  renderCard({ get, post, onRefresh });
  await toggle();
  solve();
  await click(find('submit'));
  expect(all('board')).toHaveLength(0);
  expect(tree.root.findByProps({ role: 'alert' }).children[0]).toBe(
    i18n.t('登录已过期，请重新登录'),
  );
  expect(get).toHaveBeenCalledTimes(1);
  expect(onRefresh).not.toHaveBeenCalled();
});

test('主角同步收到继承的 401 或登录标志时保留已核实战报', async () => {
  const get = mock(async () => ({ data: done })).mockResolvedValueOnce({
    data: start,
  });
  const onRefresh = mock(async ({ isCurrent }) =>
    isCurrent(Object.create({ auth: true })),
  ).mockImplementationOnce(async () => {
    throw { response: Object.create({ status: 401 }) };
  });
  renderCard({ get, post: async () => success, onRefresh });
  await toggle();
  solve();
  await click(find('submit'));
  expect(all('receipt')).toHaveLength(1);
  await click(find('session').findByType('button'));
  expect(all('receipt')).toHaveLength(1);
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
});

test('只认自有盘面字段，拒绝继承的战报、稀疏槽位、抛错属性和撤销代理', () => {
  const trap = mock(() => {
    throw Error('unreadable');
  });
  const revoked = Proxy.revocable(done, {});
  revoked.revoke();
  const list = [...done.initial];
  delete list[0];
  Object.setPrototypeOf(
    list,
    Object.create(Array.prototype, { 0: { get: trap } }),
  );
  const inherited = Object.create(done);
  const badReward = Object.create(done.reward);
  for (const key of Object.keys(done.reward)) badReward['fake_' + key] = 0;
  for (const view of [
    inherited,
    { ...done, reward: badReward },
    { ...done, initial: list },
    Object.defineProperty({ ...done }, 'day', { get: trap }),
    revoked.proxy,
  ])
    expect(validLotusBalanceView(view)).toBe(false);
  expect(validLotusBalanceView(start, revoked.proxy)).toBe(false);
  expect(trap).not.toHaveBeenCalled();
});

test('不信任继承的登录失效、读盘或结算字段，未核实的重放只读回一次', async () => {
  const get = mock(async () => ({ data: start })).mockResolvedValueOnce(
    Object.assign(Object.create({ auth: true }), { data: start }),
  );
  const onRefresh = mock(async () => true);
  const post = mock(async () => ({
    data: Object.create({ lotus_balance_result: done, replayed: true }),
  }));
  renderCard({ get, post, onRefresh });
  await toggle();
  solve();
  await click(find('submit'));
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
  expect(onRefresh).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
  expect(find('submit').props.disabled).toBe(false);
});

test('接收时固定盘面，之后的属性变化不影响画面或提交锁', async () => {
  const view = structuredClone(start);
  const props = { get: async () => ({ data: view }) };
  renderCard(props);
  await toggle();
  const trap = mock(() => {
    throw Error('late mutation');
  });
  Object.defineProperty(view, 'done', { get: trap });
  view.initial[0][2] = 0;
  renderCard({ ...props, busy: true });
  expect(find('submit').props.disabled).toBe(true);
  expect(cells()[2].props['data-value']).toBe(1);
  expect(trap).not.toHaveBeenCalled();
});

test('数组或标量不能从原型取得日期、历史和奖励', () => {
  const trap = mock(() => {
    throw Error('inherited');
  });
  const keys = ['day', 'exp', 'done'];
  const before = Object.getOwnPropertyDescriptors(Object.prototype);
  let results;
  try {
    for (const key of keys)
      Object.defineProperty(Object.prototype, key, {
        configurable: true,
        get: trap,
      });
    results = [
      [],
      { ...start, history: 'fake' },
      { ...done, reward: [10] },
    ].map((view) => validLotusBalanceView(view));
  } finally {
    for (const key of keys) {
      if (Object.hasOwn(before, key))
        Object.defineProperty(Object.prototype, key, before[key]);
      else delete Object.prototype[key];
    }
  }
  expect(trap).not.toHaveBeenCalled();
  expect(results).toEqual([false, false, false]);
});

test('账号改为访问器时释放旧会话，不重复读取账号', async () => {
  override('localStorage', { getItem: () => JSON.stringify({ id: 41 }) });
  const get = mock(async () => ({ data: start }));
  renderCard({ get }, 41);
  await toggle();
  const { signal } = get.mock.calls[0][2];
  const getter = mock(() => ({ user: { id: 41 } }));
  const context = Object.defineProperty([], '0', { get: getter });
  act(() => {
    tree.update(
      <I18nextProvider i18n={i18n}>
        <UserContext.Provider value={context}>
          <LotusBalanceCard get={get} />
        </UserContext.Provider>
      </I18nextProvider>,
    );
  });
  expect(getter).not.toHaveBeenCalled();
  expect(signal.aborted).toBe(true);
  expect(all('toggle')).toHaveLength(0);
});

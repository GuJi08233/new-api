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
import vectors from '../../../../../../../pkg/wendao/testdata/lantern_hall.json';
import { act, create } from 'react-test-renderer';
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { UserContext } from '../../../../context/User';
import en from '../../../../i18n/locales/en.json';
import LanternHallCard from './LanternHallCard';
import {
  lanternHallProgress,
  lanternHallPuzzle,
  lanternHallLayout,
  lanternHallGrid,
  validLanternHallView,
} from './lantern_hall';

const path = '/api/game/wendao/lantern-hall';
const day = '2026-12-29';
const start = { day, initial: vectors[1].initial, solves: 0, done: false };
const done = { ...start, done: true, solves: 1, reward: { exp: 10 } };
const tomorrow = {
  ...start,
  initial: vectors[0].initial,
  day: '2026-12-30',
  solves: 1,
  history: done,
};
const success = { data: { lantern_hall_result: done } };
const grid = lanternHallGrid(536);

// JS 端仅在测试中用固定密钥复算题面，生产卡片只接收墙和提示。
function testBoard(userId, date) {
  const seed = createHmac('sha256', 'lantern-hall-test')
    .update(`wendao:lantern-hall:v1:board:${userId}:${date}`)
    .digest();
  const walls = 4 + (seed[0] % 3);
  const clues = 2 + (seed[1] % (walls - 2));
  const order = Array.from({ length: 16 }, (_, i) => i);
  for (let i = 15; i > 0; i--) {
    const j = seed[i + 1] % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const board = Array(16).fill(-2);
  for (const i of order.slice(0, walls)) board[i] = -1;
  for (const i of order.slice(0, clues)) board[i] = 0;
  const layout = lanternHallLayout(board);
  let lit = 0;
  for (const cell of order.slice(walls)) {
    if (lit & (1 << cell)) continue;
    lit |= layout.sight[cell];
    for (const i of layout.clues) {
      if (layout.sight[i] & (1 << cell)) board[i]++;
    }
  }
  return board;
}

test('Go 与 JS 共享出题向量，逐盘穷举 65536 种灯位，完整解集一致', () => {
  expect(vectors.length).toBeGreaterThan(0);
  for (const { userId, day, initial, solutions } of vectors) {
    expect(testBoard(userId, day)).toEqual(initial);
    const layout = lanternHallLayout(initial);
    const accepted = [];
    for (let mask = 0; mask < 65536; mask++) {
      if (lanternHallProgress(layout, mask).solved) accepted.push(mask);
    }
    expect(accepted).toEqual(solutions);
    expect(accepted.length).toBeGreaterThan(0);
    const view = { ...start, day, initial };
    expect(validLanternHallView(view)).toBe(true);
    for (const mask of accepted) {
      expect(
        validLanternHallView(
          { ...done, day, initial },
          view,
          lanternHallGrid(mask),
        ),
      ).toBe(true);
    }
  }
});

test('同一灯阵重试沿用编号，另一组合法解有独立编号', () => {
  const request = lanternHallPuzzle.request(day, grid);
  expect(request).toEqual({
    request_id: 'lantern-hall:2026-12-29:0001100001000000',
    expected_day: day,
    grid,
  });
  expect(
    lanternHallPuzzle.request(day, lanternHallGrid(2066)).request_id,
  ).not.toBe(request.request_id);
});

test('拒绝非法灯阵、无解盘面、伪造的实收和回退的进度', () => {
  for (const invalid of [
    null,
    grid.flat(),
    grid.slice(0, 3),
    [...grid, grid[0]],
    [grid[0], , grid[2], grid[3]],
    ...[
      [0, 0, 0],
      [0, 0, 0, 1, 0],
      [0, 0, -0, 1],
      [0, 0, null, 1],
      [0, 0, 2, 1],
      [0, 0, '0', 1],
      [0, 0, , 1],
      [0, 0, 1, 1],
      [1, 0, 0, 1],
      [0, 0, 0, 0],
    ].map((row) => [row, ...grid.slice(1)]),
  ])
    expect(validLanternHallView(done, start, invalid)).toBe(false);
  for (const initial of [
    null,
    [],
    start.initial.slice(1),
    [...start.initial, -2],
    Array(16).fill(-2),
    [, ...start.initial.slice(1)],
    ...[null, -0, -3, 5, '1', 0.5, 4].map((value) =>
      start.initial.with(2, value),
    ),
  ])
    expect(validLanternHallView({ ...start, initial })).toBe(false);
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
    expect(validLanternHallView({ ...done, ...patch }, start, grid)).toBe(
      false,
    );
  expect(validLanternHallView(tomorrow, done)).toBe(true);
  expect(validLanternHallView({ ...tomorrow, history: undefined }, done)).toBe(
    false,
  );
  expect(
    validLanternHallView(
      { ...tomorrow, history: { ...done, day: '2026-12-28' } },
      done,
    ),
  ).toBe(false);
  expect(validLanternHallView(start, tomorrow)).toBe(false);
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
  tree.root.findByProps({ className: 'wd-lantern-' + name });
const all = (name) =>
  tree.root.findAllByProps({ className: 'wd-lantern-' + name });
const cells = () =>
  tree.root.findAll((node) => Number.isInteger(node.props['data-cell']));
const click = (button, event) =>
  act(async () => {
    button.props.onClick(event);
  });
const toggle = () => click(find('toggle'));
const solve = () =>
  grid.flat().forEach((lit, i) => {
    if (lit) act(() => cells()[i].props.onClick());
  });
function renderCard(props, id, createNodeMock) {
  const page = (
    <I18nextProvider i18n={i18n}>
      <UserContext.Provider value={id === undefined ? [] : [{ user: { id } }]}>
        <LanternHallCard {...props} />
      </UserContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page, { createNodeMock });
  });
}

test('键盘与点击保留单一焦点，标记互照和超额邻灯，提交锁只发一次并聚焦战报', async () => {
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
    if (props.className === 'wd-lantern-session')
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
  expect(all('wall')).toHaveLength(4);
  expect(all('cell')).toHaveLength(12);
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
  expect(cells()[0].props['aria-pressed']).toBe(true);
  expect(cells()[1].props['aria-label']).toBe('Row 1, column 2, lit');
  expect(cells()[3].props['aria-label']).toBe('Row 1, column 4, unlit');
  expect(find('progress').children[0]).toContain('5 / 12');
  expect(find('submit').props.disabled).toBe(true);
  key('ArrowRight');
  key(' ');
  expect(cells()[0].props['data-conflict']).toBe(true);
  expect(cells()[1].props['data-conflict']).toBe(true);
  key('z', { ctrlKey: true });
  expect(cells()[0].props['data-conflict']).toBe(false);
  key('d');
  expect(focused).toBe(2);
  expect(cells()[2].type).toBe('span');
  key('Enter');
  expect(cells()[2].props['aria-label']).toBe(
    'Row 1, column 3, adjacent lanterns 0, required 1',
  );
  key('r');
  expect(cells()[0].props['aria-pressed']).toBe(false);
  key('s');
  expect(focused).toBe(6);
  key('w');
  key('a');
  expect(focused).toBe(1);
  await click(cells()[1]);
  await click(cells()[3]);
  expect(cells()[1].props['data-conflict']).toBe(false);
  expect(cells()[2].props['data-conflict']).toBe(true);
  expect(find('progress').findByType('span').children[0]).toContain('Too many');
  await click(find('actions').findAllByType('button')[0]);
  expect(focused).toBe(3);
  expect(cells()[2].props['data-conflict']).toBe(false);
  await click(find('actions').findAllByType('button')[1]);
  expect(focused).toBe(3);
  expect(all('cell').every((c) => !c.props['aria-pressed'])).toBe(true);
  solve();
  expect(cells()[2].findAllByType('svg')).toHaveLength(1);
  expect(all('cell').every((c) => c.props['data-lit'])).toBe(true);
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
    lanternHallPuzzle.request(day, grid),
  ]);
  expect(find('submit').props.disabled).toBe(true);
  await click(cells()[0]);
  expect(cells()[0].props['aria-pressed']).toBe(false);
  expect(waiting.focus).toHaveBeenCalledTimes(1);
  await act(async () => request.resolve(success));
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(receipt.focus).toHaveBeenCalledTimes(1);
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  expect(all('board')).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).not.toContain(
    'games.wendao.lanternHall.',
  );
});

test('未知回包只读回，保留棋盘和请求编号，用户已移开焦点时不抢回', async () => {
  const get = mock(async () => ({ data: start }));
  const post = mock(async () => success).mockResolvedValueOnce({
    data: { lantern_hall_result: { ...done, grid } },
  });
  const focus = mock();
  renderCard({ get, post }, undefined, ({ props }) =>
    props.className === 'wd-lantern-session'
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
    i18n.t('games.wendao.lanternHall.retry'),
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
      storage('wendao:lantern-hall:42');
      storage('wendao:lantern-hall:41', {});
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
      storage('wendao:lantern-hall:41');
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
      if (props.className === 'wd-lantern-toggle') return { focus };
      if (props.className === 'wd-lantern')
        return { ownerDocument, contains: (target) => target === cell };
      return null;
    });
    await toggle();
    await click(cells()[0]);
    expect(cells()[0].props['aria-pressed']).toBe(true);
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
    expect(all('cell').every((c) => !c.props['aria-pressed'])).toBe(true);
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
    ['wendao:lantern-hall:41', JSON.stringify(day)],
  ]);
  await act(async () => {
    win.dispatchEvent(new Event('online'));
  });
  expect(setItem).toHaveBeenCalledTimes(1);
  expect(onRefresh).toHaveBeenCalledTimes(1);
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

test('连续编辑后只撤销最近 128 步，仍可重置到初盘', async () => {
  renderCard({ get: async () => ({ data: start }) });
  await toggle();
  const toggleLamp = cells()[0].props.onClick;
  act(() => {
    for (let i = 0; i < 129; i++) toggleLamp();
  });
  const buttons = () => find('actions').findAllByType('button');
  const undo = buttons()[0].props.onClick;
  act(() => {
    for (let i = 0; i < 128; i++) undo();
  });
  expect(cells()[0].props['aria-pressed']).toBe(true);
  expect(buttons()[0].props.disabled).toBe(true);
  expect(buttons()[1].props.disabled).toBe(false);
  await click(buttons()[1]);
  expect(cells()[0].props['aria-pressed']).toBe(false);
  expect(buttons()[1].props.disabled).toBe(true);
});

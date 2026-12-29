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
import { createHash, createHmac } from 'node:crypto';
import { act, create } from 'react-test-renderer';
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import vectors from '../../../../../../../pkg/wendao/testdata/peak_sight.json';
import { UserContext } from '../../../../context/User';
import en from '../../../../i18n/locales/en.json';
import PeakSightCard from './PeakSightCard';
import {
  peakSightProgress,
  peakSightPuzzle,
  validPeakSightView,
} from './peak_sight';

const path = '/api/game/wendao/peak-sight';
const { day, top, bottom, left, right, solutions } = vectors.cases[4];
const [grid, alternate] = solutions;
const start = { day, top, bottom, left, right, solves: 0, done: false };
const done = { ...start, done: true, solves: 1, reward: { exp: 10 } };
const tomorrow = {
  ...start,
  day: '2027-01-01',
  solves: 1,
  history: done,
};
const success = { data: { peak_sight_result: done } };

// 用独立的行排列枚举复算服务端题库。测试密钥、候选盘、答案只用于测试。
function allLatinSquares() {
  const rows = [];
  for (let a = 1; a <= 4; a++)
    for (let b = 1; b <= 4; b++)
      for (let c = 1; c <= 4; c++)
        if (a !== b && b !== c && a !== c) rows.push([a, b, c, 10 - a - b - c]);
  const squares = [];
  const zero = [0, 0, 0, 0];
  const hidden = { top: zero, bottom: zero, left: zero, right: zero };
  for (const a of rows)
    for (const b of rows)
      for (const c of rows)
        for (const d of rows) {
          const candidate = [a, b, c, d];
          if (peakSightProgress(hidden, candidate).solved)
            squares.push(candidate);
        }
  return squares;
}

function fullClues(square) {
  const columns = square.map((_, i) => square.map((row) => row[i]));
  const visible = (line) =>
    line.filter((n, i) => line.slice(0, i).every((prev) => prev < n)).length;
  return [columns, square].flatMap((lines) => [
    ...lines.map(visible),
    ...lines.map((line) => visible(line.slice().reverse())),
  ]);
}

function catalog(all, mask) {
  const pairs = [
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 2],
    [1, 3],
    [2, 3],
  ];
  const keep = mask.flatMap((n, side) => pairs[n % 6].map((i) => side * 4 + i));
  const counts = new Map();
  for (const full of all) {
    const key = keep.map((i) => full[i]).join('');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const boards = [];
  for (const [key, count] of counts) {
    if (count > 2) continue;
    const clues = Array(16).fill(0);
    keep.forEach((i, j) => {
      clues[i] = Number(key[j]);
    });
    boards.push(clues);
  }
  return boards;
}

test('Go 与 JS 从 24⁴ 种行排列得到 576 个拉丁方，1296 种线索位置的有序题库完全一致', () => {
  const squares = allLatinSquares();
  expect(squares).toHaveLength(576);
  const all = squares.map((square) => {
    const full = fullClues(square);
    const view = {
      top: full.slice(0, 4),
      bottom: full.slice(4, 8),
      left: full.slice(8, 12),
      right: full.slice(12),
    };
    expect(peakSightProgress(view, square).matched).toBe(16);
    return full;
  });
  const digest = createHash('sha256');
  for (let m = 0; m < 6 ** 4; m++) {
    const mask = [216, 36, 6, 1].map((divisor) => Math.floor(m / divisor) % 6);
    const boards = catalog(all, mask);
    expect(boards.length).toBeGreaterThan(0);
    digest.update(Uint8Array.from(boards.flat()));
  }
  expect(digest.digest('hex')).toBe(vectors.catalogSHA256);

  expect(vectors.cases.length).toBeGreaterThan(0);
  for (const { userId, solutions, ...clues } of vectors.cases) {
    const seed = createHmac('sha256', 'peak-sight-test')
      .update(`wendao:peak-sight:v1:board:${userId}:${clues.day}`)
      .digest();
    const boards = catalog(all, Array.from(seed.slice(0, 4)));
    expect(boards[seed.readUInt16BE(4) % boards.length]).toEqual([
      ...clues.top,
      ...clues.bottom,
      ...clues.left,
      ...clues.right,
    ]);
    const accepted = squares.filter(
      (square) => peakSightProgress(clues, square).solved,
    );
    expect(accepted).toEqual(solutions);
    const view = { ...start, ...clues };
    expect(validPeakSightView(view)).toBe(true);
    for (const square of accepted)
      expect(validPeakSightView({ ...done, ...clues }, view, square)).toBe(
        true,
      );
  }
});

test('不同合法解的请求编号独立，冻结提交快照，拒绝稀疏数组及访问器', () => {
  const copy = structuredClone(grid);
  const request = peakSightPuzzle.request(day, copy);
  copy[0][0] = 0;
  expect(request).toEqual({
    request_id: 'peak-sight:2026-12-31:1342421334212134',
    expected_day: day,
    grid,
  });
  expect(Object.isFrozen(request)).toBe(true);
  expect(Object.isFrozen(request.grid)).toBe(true);
  expect(Object.isFrozen(request.grid[0])).toBe(true);
  expect(peakSightPuzzle.request(day, alternate).request_id).not.toBe(
    request.request_id,
  );
  const getter = mock(() => 1);
  const bad = structuredClone(grid);
  Object.defineProperty(bad[0], '0', { get: getter, enumerable: true });
  for (const invalid of [
    bad,
    null,
    grid.flat(),
    grid.slice(1),
    [...grid, grid[0]],
    [grid[0], , grid[2], grid[3]],
    ...[
      [1, 3, 4],
      [1, 3, 4, 2, 1],
      [, 3, 4, 2],
      ...[0, -0, -1, NaN, 1.1, 5, null, '1'].map((n) => [n, 3, 4, 2]),
    ].map((row) => [row, ...grid.slice(1)]),
  ]) {
    expect(peakSightPuzzle.request(day, invalid)).toBeNull();
    expect(validPeakSightView(done, start, invalid)).toBe(false);
  }
  expect(getter).not.toHaveBeenCalled();
  for (const invalid of [
    [[1, 1, 4, 2], ...grid.slice(1)],
    [[3, 1, 4, 2], ...grid.slice(1)],
    vectors.cases[0].solutions[0],
  ])
    expect(validPeakSightView(done, start, invalid)).toBe(false);
});

test('拒绝非法边界、无解盘、伪造的实收及进度回退', () => {
  for (const top of [
    null,
    [],
    start.top.slice(1),
    [...start.top, 1],
    [2, , 1, 0],
    [0, 0, 0, 0],
    [4, 4, 0, 0],
    ...[null, -0, -1, 5, 1.5, '0'].map((n) => [2, n, 1, 0]),
  ])
    expect(validPeakSightView({ ...start, top })).toBe(false);
  // 这组八条线索有十解，超出每日出题上限。
  expect(
    validPeakSightView({
      ...start,
      top: [3, 2, 0, 0],
      bottom: [1, 2, 0, 0],
      left: [3, 2, 0, 0],
      right: [1, 2, 0, 0],
    }),
  ).toBe(false);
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
    { top: vectors.cases[0].top },
  ])
    expect(validPeakSightView({ ...done, ...patch }, start, grid)).toBe(false);
  expect(validPeakSightView(tomorrow, done)).toBe(true);
  expect(validPeakSightView({ ...tomorrow, history: undefined }, done)).toBe(
    false,
  );
  expect(
    validPeakSightView(
      { ...tomorrow, history: { ...done, day: '2026-12-29' } },
      done,
    ),
  ).toBe(false);
  expect(validPeakSightView(start, tomorrow)).toBe(false);
  expect(validPeakSightView(start, done)).toBe(false);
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

const find = (name) => tree.root.findByProps({ className: 'jn-peak-' + name });
const all = (name) =>
  tree.root.findAllByProps({ className: 'jn-peak-' + name });
const cells = () =>
  tree.root.findAll((node) => Number.isInteger(node.props['data-cell']));
const click = (button, event) =>
  act(async () => {
    button.props.onClick(event);
  });
const toggle = () => click(find('toggle'));
const solve = () =>
  act(() => {
    const buttons = cells();
    grid
      .flat()
      .forEach((n, i) =>
        buttons[i].props.onKeyDown({ key: String(n), preventDefault() {} }),
      );
  });
function renderCard(props, id, createNodeMock) {
  const page = (
    <I18nextProvider i18n={i18n}>
      <UserContext.Provider value={id === undefined ? [] : [{ user: { id } }]}>
        <PeakSightCard {...props} />
      </UserContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page, { createNodeMock });
  });
}

test('键盘与点击保留单一焦点，标记重复峰高与不符线索，提交锁只发一次并聚焦战报', async () => {
  const source = structuredClone(start);
  const get = mock(async () => ({ data: source }));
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
    if (props.className === 'jn-peak-session')
      return {
        contains: (target) =>
          (target === waiting && all('loading').length > 0) ||
          (target === receipt && all('receipt').length > 0),
        querySelector: () => (all('loading').length ? waiting : receipt),
      };
    return null;
  });
  expect(get).not.toHaveBeenCalled();
  await toggle();
  expect(get.mock.calls[0][0]).toBe(path);
  expect(cells()).toHaveLength(16);
  expect(all('clue')).toHaveLength(8);
  expect(all('cell')).toHaveLength(16);
  source.top[0] = 4;
  source.done = true;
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
  key('1');
  expect(focused).toBe(0);
  expect(cells()[0].props['aria-label']).toBe('Row 1, column 1, height 1');
  expect(find('submit').props.disabled).toBe(true);
  key('ArrowRight');
  key('1');
  expect(cells()[0].props['data-conflict']).toBe(true);
  expect(cells()[1].props['aria-invalid']).toBe(true);
  key('z', { ctrlKey: true });
  expect(cells()[0].props['data-conflict']).toBe(false);
  key('ArrowDown');
  expect(focused).toBe(5);
  key('ArrowUp');
  key('ArrowLeft');
  key('Backspace');
  expect(cells()[0].props['aria-label']).toContain('empty');
  for (let i = 0; i < 4; i++) {
    await click(cells()[i]);
    await click(find('choices').findAllByType('button')[i]);
  }
  expect(
    all('clue').filter((node) => node.props['data-match'] === false),
  ).toHaveLength(1);
  expect(find('progress').findByType('span').children[0]).toContain('!');
  await click(find('choices').findAllByType('button')[4]);
  expect(cells()[3].props['aria-label']).toContain('empty');
  await click(find('actions').findAllByType('button')[0]);
  expect(focused).toBe(3);
  expect(cells()[3].props['aria-label']).toContain('height 4');
  await click(find('actions').findAllByType('button')[1]);
  expect(cells().every((c) => c.props['aria-label'].includes('empty'))).toBe(
    true,
  );
  solve();
  expect(all('clue').every((node) => node.props['data-match'] === true)).toBe(
    true,
  );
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
    peakSightPuzzle.request(day, grid),
  ]);
  expect(find('submit').props.disabled).toBe(true);
  await click(cells()[0]);
  expect(cells()[0].props.disabled).toBe(true);
  expect(waiting.focus).toHaveBeenCalledTimes(1);
  const sourceResult = structuredClone(success);
  await act(async () => request.resolve(sourceResult));
  sourceResult.data.peak_sight_result.reward.exp = 999;
  renderCard({ get, post, onRefresh, busy: true });
  expect(find('receipt').children[0]).toContain('+10');
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(receipt.focus).toHaveBeenCalledTimes(1);
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  expect(all('board')).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).not.toContain(
    'games.wendao.peakSight.',
  );
});

test('未知回包只读回，保留棋盘和请求编号，用户已移开焦点时不抢回', async () => {
  const get = mock(async () => ({ data: start }));
  const post = mock(async () => success).mockResolvedValueOnce({
    data: { peak_sight_result: { ...done, grid } },
  });
  const focus = mock();
  renderCard({ get, post }, undefined, ({ props }) =>
    props.className === 'jn-peak-session'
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
    i18n.t('games.wendao.peakSight.retry'),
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
      storage('wendao:peak-sight:42');
      storage('wendao:peak-sight:41', {});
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
      storage('wendao:peak-sight:41');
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
      if (props.className === 'jn-peak-toggle') return { focus };
      if (props.className === 'jn-peak')
        return { ownerDocument, contains: (target) => target === cell };
      return null;
    });
    await toggle();
    await click(cells()[2]);
    expect(cells()[2].props['aria-pressed']).toBe(true);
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
    expect(cells().every((c) => c.props['aria-label'].includes('empty'))).toBe(
      true,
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
  get.mockImplementationOnce(async () => {
    throw new Error('offline');
  });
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
    ['wendao:peak-sight:41', JSON.stringify(day)],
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

test.each(['status', 'auth'])(
  '同步主角时继承的 %s 不能清空实收，真正的 401 仍须清空',
  async (field) => {
    const get = mock(async () => ({ data: done })).mockResolvedValueOnce({
      data: start,
    });
    const post = mock(async () => success);
    const onRefresh = mock(async () => {
      throw { response: { status: 401 } };
    }).mockImplementationOnce(async ({ isCurrent }) => {
      if (field === 'status')
        throw { response: Object.create({ status: 401 }) };
      isCurrent(Object.create({ auth: true }));
      return false;
    });
    renderCard({ get, post, onRefresh });
    await toggle();
    solve();
    await click(find('submit'));
    expect(all('receipt')).toHaveLength(1);
    expect(tree.root.findByProps({ role: 'alert' }).children[0]).toBe(
      i18n.t('同步失败，请重试'),
    );
    await click(find('session').findByType('button'));
    expect(all('receipt')).toHaveLength(0);
    expect(tree.root.findByProps({ role: 'alert' }).children[0]).toBe(
      i18n.t('登录已过期，请重新登录'),
    );
    expect(post).toHaveBeenCalledTimes(1);
  },
);

test('断线后从次日战报确认昨日实收，只通知原日期一次', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day + 'T23:59:55Z'));
  const win = new EventTarget();
  const doc = new EventTarget();
  const setItem = mock();
  override('window', win);
  override('document', doc);
  override('localStorage', {
    getItem: () => JSON.stringify({ id: 41 }),
    setItem,
  });
  const get = mock(async () => ({ data: tomorrow }))
    .mockResolvedValueOnce({ data: start })
    .mockImplementationOnce(async () => {
      throw new Error('offline');
    });
  const post = mock().mockImplementationOnce(async () => {
    throw new Error('offline');
  });
  const onRefresh = mock(async () => true).mockResolvedValueOnce(false);
  renderCard({ get, post, onRefresh }, 41);
  await toggle();
  solve();
  await click(find('submit'));
  expect(setItem).not.toHaveBeenCalled();
  clock.mockReturnValue(Date.parse(tomorrow.day + 'T00:00:02Z'));
  act(() => {
    doc.dispatchEvent(new Event('visibilitychange'));
  });
  expect(find('toggle').props['aria-expanded']).toBe(false);
  await toggle();
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  expect(cells()).toHaveLength(16);
  expect(setItem.mock.calls).toEqual([
    ['wendao:peak-sight:41', JSON.stringify(day)],
  ]);
  for (let i = 0; i < 2; i++) {
    await act(async () => {
      win.dispatchEvent(new Event('online'));
    });
  }
  expect(onRefresh).toHaveBeenCalledTimes(2);
  expect(setItem).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledTimes(1);
});

test.each([true, false])(
  '禁用结束时接续焦点，主动移开后重连不夺回（主动移开 %s）',
  async (left) => {
    const get = mock(async () => ({ data: start }));
    const body = {};
    const ownerDocument = { body, activeElement: body };
    const cell = {
      ownerDocument,
      get disabled() {
        return cells()[0].props.disabled;
      },
      focus: mock(),
    };
    const waiting = { ownerDocument, focus: mock() };
    const win = new EventTarget();
    override('window', win);
    renderCard({ get }, undefined, ({ props }) => {
      if (props.className !== 'jn-peak-session') return null;
      return {
        contains: (target) => target === cell,
        querySelector: () => (all('loading').length ? waiting : cell),
      };
    });
    await toggle();
    ownerDocument.activeElement = cell;
    find('session').props.onFocusCapture({ target: cell });
    ownerDocument.activeElement = body;
    const blur = () =>
      find('session').props.onBlurCapture?.({
        target: cell,
        relatedTarget: null,
      });
    if (left) {
      blur();
      const pending = Promise.withResolvers();
      get.mockReturnValueOnce(pending.promise);
      act(() => {
        win.dispatchEvent(new Event('online'));
      });
      await act(async () => pending.resolve({ data: start }));
      expect(waiting.focus).not.toHaveBeenCalled();
      expect(cell.focus).not.toHaveBeenCalled();
    } else {
      renderCard({ get, busy: true });
      expect(cell.focus).not.toHaveBeenCalled();
      blur();
      renderCard({ get, busy: false });
      expect(cell.focus).toHaveBeenCalledTimes(1);
    }
  },
);

test('账号来源变成继承值或访问器时卸载旧盘，不读取访问器', async () => {
  override('localStorage', { getItem: () => JSON.stringify({ id: 41 }) });
  const get = mock(async () => ({ data: start }));
  const post = mock();
  const user = { id: 41 };
  const getter = mock(() => user);
  for (const state of [
    Object.create({ user }),
    Object.defineProperty({}, 'user', { get: getter }),
  ]) {
    renderCard({ get, post }, 41);
    await toggle();
    expect(cells()).toHaveLength(16);
    const { signal } = get.mock.calls.at(-1)[2];
    act(() => {
      tree.update(
        <I18nextProvider i18n={i18n}>
          <UserContext.Provider value={[state]}>
            <PeakSightCard get={get} post={post} />
          </UserContext.Provider>
        </I18nextProvider>,
      );
    });
    expect(signal.aborted).toBe(true);
    expect(all('toggle')).toHaveLength(0);
    expect(cells()).toHaveLength(0);
  }
  expect(getter).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
});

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
import vectors from '../../../../../../../pkg/wendao/testdata/rune_sum.json';
import { act, create } from 'react-test-renderer';
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { UserContext } from '../../../../context/User';
import en from '../../../../i18n/locales/en.json';
import RuneSumCard from './RuneSumCard';
import { runeSumProgress, runeSumPuzzle, validRuneSumView } from './rune_sum';

const path = '/api/game/wendao/rune-sum';
const day = '2026-12-29';
const start = { day, cages: vectors[0].cages, solves: 0, done: false };
const done = { ...start, done: true, solves: 1, reward: { exp: 10 } };
const tomorrow = {
  ...start,
  cages: vectors[1].cages,
  day: '2026-12-30',
  solves: 1,
  history: done,
};
const success = { data: { rune_sum_result: done } };
const toGrid = (digits) =>
  digits.match(/.{4}/g).map((row) => Array.from(row, Number));
const grid = toGrid(vectors[0].solutions[0]);

// 固定测试密钥与出题算法仅存在于测试。用公开格号集合构造笼，独立于 Go 的私有收据编码。
function testBoard(userId, date) {
  const seed = createHmac('sha256', 'rune-sum-test')
    .update(`wendao:rune-sum:v1:board:${userId}:${date}`)
    .digest();
  const [rows, cols, digits] = [0, 1, 2].map((p) => {
    const perm = [0, 1, 2, 3];
    for (let i = 0; i < 3; i++) {
      const j = i + (seed[3 * p + i] % (4 - i));
      [perm[i], perm[j]] = [perm[j], perm[i]];
    }
    return perm;
  });
  const numbers = rows.flatMap((r) =>
    cols.map((c) => 1 + digits[seed[9] & 1 ? r ^ c : (r + c) % 4]),
  );
  const free = new Set(numbers.keys());
  const cages = [];
  for (const i of free) {
    const b = seed[10 + i];
    const cells = [i];
    free.delete(i);
    const size = i && !(b & 7) ? 1 : 2 + (b & 1);
    while (cells.length < size) {
      const last = cells.at(-1);
      const choices = b & (4 << cells.length) ? [4, 1] : [1, 4];
      const step = choices.find(
        (d) => free.has(last + d) && (d === 4 || last % 4 !== 3),
      );
      if (!step) break;
      cells.push(last + step);
      free.delete(last + step);
    }
    const op =
      cells.length === 1 ? '=' : cells.length === 2 && b >= 128 ? '-' : '+';
    const values = cells.map((i) => numbers[i]);
    const target =
      op === '-'
        ? Math.abs(values[0] - values[1])
        : values.reduce((a, b) => a + b);
    cages.push({ cells, op, target });
  }
  return cages;
}

for (const { userId, day, cages, solutions } of vectors) {
  test(`Go 和 JS 复算出题，穷举 24⁴ 个行排列组合，完整解集一致（${userId} · ${day}）`, () => {
    const rows = [];
    for (let n = 1234; n <= 4321; n++) {
      const row = Array.from(String(n), Number);
      if (row.every((d) => d >= 1 && d <= 4) && new Set(row).size === 4)
        rows.push(row);
    }
    expect(rows).toHaveLength(24);
    expect(testBoard(userId, day)).toEqual(cages);
    const view = { ...start, day, cages };
    expect(validRuneSumView(view)).toBe(true);
    const accepted = [];
    for (const a of rows)
      for (const b of rows)
        for (const c of rows)
          for (const d of rows) {
            const candidate = [a, b, c, d];
            if (runeSumProgress(cages, candidate).solved)
              accepted.push(candidate.flat().join(''));
          }
    expect(accepted.length).toBeGreaterThan(0);
    expect(accepted).toEqual(solutions);
    for (const digits of solutions) {
      expect(
        validRuneSumView({ ...done, day, cages }, view, toGrid(digits)),
      ).toBe(true);
    }
  });
}

test('已确认的盘面、历史实收、提交快照分层冻结，重试编号绑定日期和解', () => {
  const view = runeSumPuzzle.snapshot(structuredClone(tomorrow));
  expect(validRuneSumView(view)).toBe(true);
  for (const snapshot of [
    view,
    view.cages,
    view.cages[0],
    view.cages[0].cells,
    view.history,
    view.history.reward,
    view.history.cages[0].cells,
  ]) {
    expect(Object.isFrozen(snapshot)).toBe(true);
  }
  expect(Reflect.set(view.cages[0], 'target', 42)).toBe(false);
  const original = structuredClone(grid);
  const request = runeSumPuzzle.request(day, original);
  original[0][0] = 4;
  expect(request).toEqual({
    request_id: 'rune-sum:2026-12-29:1243231434214132',
    expected_day: day,
    grid,
  });
  expect(Object.isFrozen(request)).toBe(true);
  expect(Object.isFrozen(request.grid)).toBe(true);
  expect(Reflect.set(request.grid[0], 0, 4)).toBe(false);
  const ids = vectors[1].solutions.map(
    (s) => runeSumPuzzle.request(day, toGrid(s)).request_id,
  );
  expect(new Set(ids).size).toBe(ids.length);
});

test('拒绝非法格值、行列冲突、坏笼、无解盘面、回退进度及伪造的实收', () => {
  for (const invalid of [
    null,
    grid.flat(),
    grid.slice(0, 3),
    [...grid, grid[0]],
    [grid[0], , grid[2], grid[3]],
    toGrid('1243231444213132'),
    toGrid('2143231434214132'),
    toGrid('3214143241232341'),
    ...[
      [1, 2, 4],
      [1, 2, 4, 3, 4],
      [1, , 4, 3],
      ...[0, -0, 5, -1, '1', null, 1.5].map((n) => [n, 2, 4, 3]),
    ].map((row) => [row, ...grid.slice(1)]),
  ])
    expect(validRuneSumView(done, start, invalid)).toBe(false);

  const first = start.cages[0];
  for (const cages of [
    null,
    [],
    start.cages.slice(1),
    [...start.cages, first],
    [, ...start.cages.slice(1)],
    grid.flat().map((target, i) => ({ cells: [i], op: '=', target })),
    ...[
      { cells: [-0, 1] },
      { cells: [1, 0] },
      { cells: [0, 0] },
      { cells: [0, 16] },
      { cells: [0, 2] },
      { cells: [0, 1, 2, 3] },
      { cells: [0, , 1] },
      { cells: [0, '1'] },
      { op: '*' },
      { op: '=' },
      { target: 0 },
      { target: 3.1 },
      { target: 9 },
      { target: '3' },
      { target: 2 },
      { answer: grid },
    ].map((patch) => [{ ...first, ...patch }, ...start.cages.slice(1)]),
    start.cages.with(2, { ...start.cages[2], op: '-', target: 2 }),
    start.cages.with(5, { ...start.cages[5], target: 4 }),
  ])
    expect(validRuneSumView({ ...start, cages })).toBe(false);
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
    { cages: tomorrow.cages },
  ])
    expect(validRuneSumView({ ...done, ...patch }, start, grid)).toBe(false);
  expect(validRuneSumView(tomorrow, done)).toBe(true);
  expect(validRuneSumView({ ...tomorrow, history: undefined }, done)).toBe(
    false,
  );
  expect(
    validRuneSumView(
      { ...tomorrow, history: { ...done, day: '2026-12-28' } },
      done,
    ),
  ).toBe(false);
  expect(validRuneSumView(start, tomorrow)).toBe(false);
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
  tree.root.findByProps({ className: 'cv-rune-sum-' + name });
const all = (name) =>
  tree.root.findAllByProps({ className: 'cv-rune-sum-' + name });
const cells = () =>
  tree.root.findAll((node) => Number.isInteger(node.props['data-cell']));
const click = (button, event) =>
  act(async () => {
    button.props.onClick(event);
  });
const toggle = () => click(find('toggle'));
const solve = () =>
  grid.flat().forEach((n, i) => {
    act(() =>
      cells()[i].props.onKeyDown({ key: String(n), preventDefault: () => {} }),
    );
  });
function renderCard(props, id, createNodeMock) {
  const page = (
    <I18nextProvider i18n={i18n}>
      <UserContext.Provider value={id === undefined ? [] : [{ user: { id } }]}>
        <RuneSumCard {...props} />
      </UserContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page, { createNodeMock });
  });
}

test('键盘与点击保留单一焦点，显示笼界、锁定提示与行列冲突，提交锁只发一次并聚焦战报', async () => {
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
    if (props.className === 'cv-rune-sum-session')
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
  expect(all('clue').map((c) => c.children[0])).toEqual([
    '3+',
    '4=',
    '8+',
    '2=',
    '6+',
    '1−',
    '5+',
    '5+',
  ]);
  expect(cells()[0].props['data-right']).toBe(false);
  expect(cells()[1].props['data-right']).toBe(true);
  expect(cells()[3].props['data-bottom']).toBe(false);
  expect(cells()[7].props['data-top']).toBe(false);
  expect(cells()[0].props['aria-label']).toBe(
    'Row 1, column 1, cage 3+, blank',
  );
  expect(focused).toBeUndefined();
  const key = (key, flags) => {
    const active = cells().filter((c) => c.props.tabIndex === 0);
    expect(active).toHaveLength(1);
    const preventDefault = mock();
    act(() => active[0].props.onKeyDown({ key, preventDefault, ...flags }));
    expect(preventDefault).toHaveBeenCalledTimes(1);
  };
  const digits = () => find('digits').findAllByType('button');
  const actions = () => find('actions').findAllByType('button');
  key('ArrowLeft');
  expect(focused).toBeUndefined();
  key('1');
  expect(focused).toBe(0);
  key('ArrowRight');
  await click(digits()[0]);
  expect(focused).toBe(1);
  expect(cells()[0].props['data-conflict']).toBe(true);
  expect(cells()[1].props['data-conflict']).toBe(true);
  expect(find('progress').findAllByType('span')).toHaveLength(2);
  expect(find('submit').props.disabled).toBe(true);
  key('z', { ctrlKey: true });
  expect(cells()[0].props['data-conflict']).toBe(false);
  key('d');
  expect(focused).toBe(2);
  key('3');
  expect(digits().every((b) => b.props.disabled)).toBe(true);
  expect(cells()[2].props['aria-label']).toBe('Row 1, column 3, cage 4=, 4');
  key('s');
  expect(focused).toBe(6);
  key('w');
  key('a');
  await click(digits()[1]);
  expect(cells()[1].props['aria-label']).toContain('3+, 2');
  await click(actions()[0]);
  expect(cells()[1].props['aria-label']).toContain('blank');
  await click(actions()[1]);
  expect(cells()[1].props['aria-label']).toContain('3+, 2');
  key('Backspace');
  await click(actions()[2]);
  expect(actions().every((b) => b.props.disabled)).toBe(true);
  expect(find('progress').children[0]).toContain('2/16');
  solve();
  expect(all('cell').every((c) => !c.props['data-conflict'])).toBe(true);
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
    runeSumPuzzle.request(day, grid),
  ]);
  expect(find('submit').props.disabled).toBe(true);
  key('4');
  expect(cells()[15].props['aria-label']).toContain('5+, 2');
  expect(waiting.focus).toHaveBeenCalledTimes(1);
  await act(async () => request.resolve(success));
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(receipt.focus).toHaveBeenCalledTimes(1);
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  expect(all('board')).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).not.toContain('games.wendao.runeSum.');
});

test('未知回包只读回，保留棋盘和请求编号，用户已移开焦点时不抢回', async () => {
  const get = mock(async () => ({ data: start }));
  const post = mock(async () => success).mockResolvedValueOnce({
    data: { rune_sum_result: { ...done, grid } },
  });
  const focus = mock();
  renderCard({ get, post }, undefined, ({ props }) =>
    props.className === 'cv-rune-sum-session'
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
    i18n.t('games.wendao.runeSum.retry'),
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
      storage('wendao:rune-sum:42');
      storage('wendao:rune-sum:41', {});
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
      storage('wendao:rune-sum:41');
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
      if (props.className === 'cv-rune-sum-toggle') return { focus };
      if (props.className === 'cv-rune-sum')
        return { ownerDocument, contains: (target) => target === cell };
      return null;
    });
    await toggle();
    await click(find('digits').findAllByType('button')[0]);
    expect(cells()[0].props['aria-label']).toContain('3+, 1');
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
    expect(cells()[0].props['aria-label']).toContain('blank');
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
    ['wendao:rune-sum:41', JSON.stringify(day)],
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

test('读盘只认自有的 401，继承的状态和登录标记不会清空会话', async () => {
  const win = new EventTarget();
  override('window', win);
  const get = mock(async () => {
    throw { response: { status: 401 } };
  })
    .mockRejectedValueOnce({ response: Object.create({ status: 401 }) })
    .mockResolvedValueOnce(
      Object.assign(Object.create({ auth: true }), { data: start }),
    );
  renderCard({ get });
  await toggle();
  expect(tree.root.findByProps({ role: 'alert' }).children[0]).toBe(
    i18n.t('games.wendao.runeSum.retry'),
  );
  await click(find('session').findByType('button'));
  expect(cells()).toHaveLength(16);
  await act(async () => win.dispatchEvent(new Event('online')));
  expect(cells()).toHaveLength(0);
  expect(tree.root.findByProps({ role: 'alert' }).children[0]).toBe(
    i18n.t('登录已过期，请重新登录'),
  );
});

test('提交异常的状态不可读时只 GET 核实，不能执行状态访问器或丢失实收', async () => {
  const read = mock(() => {
    throw Error('unreadable');
  });
  const get = mock(async () => ({ data: done })).mockResolvedValueOnce({
    data: start,
  });
  const post = mock(async () => {
    throw { response: Object.defineProperty({}, 'status', { get: read }) };
  });
  const onRefresh = mock(async () => true);
  renderCard({ get, post, onRefresh });
  await toggle();
  solve();
  await click(find('submit'));
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
  expect(read).not.toHaveBeenCalled();
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(find('receipt').children[0]).toContain('+10');
});

test('继承的结算结果不能直接触发实收或跨页同步', async () => {
  const get = mock(async () => ({ data: start }));
  const post = mock(async () => ({ data: Object.create(success.data) }));
  const onRefresh = mock(async () => true);
  renderCard({ get, post, onRefresh });
  await toggle();
  solve();
  await click(find('submit'));
  expect(get).toHaveBeenCalledTimes(2);
  expect(onRefresh).not.toHaveBeenCalled();
  expect(all('receipt')).toHaveLength(0);
  expect(find('submit').props.disabled).toBe(false);
});

test('拒绝继承或动态生成的算笼和实收字段，损坏对象不会让校验抛错', () => {
  const read = mock(() => 3);
  const view = structuredClone(start);
  Object.defineProperty(view.cages[0], 'target', { get: read });
  const revoked = Proxy.revocable(done, {});
  revoked.revoke();
  expect(validRuneSumView(Object.create(done))).toBe(false);
  expect(validRuneSumView(view)).toBe(false);
  expect(validRuneSumView(revoked.proxy)).toBe(false);
  expect(validRuneSumView(start, revoked.proxy)).toBe(false);
  expect(validRuneSumView(done, start, revoked.proxy)).toBe(false);
  expect(read).not.toHaveBeenCalled();
});

test('历史与当日各 15 笼时仍可读盘，只使用已确认的快照', async () => {
  const digits = grid.flat();
  const cages = [
    start.cages[0],
    ...digits
      .slice(2)
      .map((target, i) => ({ cells: [i + 2], op: '=', target })),
  ];
  const view = structuredClone({
    ...tomorrow,
    cages,
    history: { ...done, cages: structuredClone(cages) },
  });
  const get = mock(async () => ({ data: view }));
  renderCard({ get });
  await toggle();
  expect(all('clue')).toHaveLength(15);
  expect(find('receipt').children[0]).toContain('+10');
  view.cages[0].target = 99;
  view.history.reward.exp = 99;
  renderCard({ get, busy: true });
  expect(all('clue')[0].children[0]).toBe('3+');
  expect(find('receipt').children[0]).toContain('+10');
  expect(get).toHaveBeenCalledTimes(1);
});

test('不把非数值格号或非字符串的昨日日期隐式转换成线索', () => {
  const invalid = structuredClone(start);
  invalid.cages[0].cells[0] = {};
  expect(validRuneSumView(invalid)).toBe(false);
  expect(validRuneSumView({ ...tomorrow, history: { ...done, day: {} } })).toBe(
    false,
  );
  const malformed = structuredClone(grid);
  malformed[0][0] = 0;
  expect(runeSumPuzzle.request(day, malformed)).toBeNull();
});

test('同步主角失败时，继承的 401 不会抹掉已经签收的战报', async () => {
  const get = mock(async () => ({ data: start }));
  const onRefresh = mock(async () => {
    throw Object.create({ response: { status: 401 } });
  });
  renderCard({ get, post: async () => success, onRefresh });
  await toggle();
  solve();
  await click(find('submit'));
  expect(all('receipt')).toHaveLength(1);
  expect(find('receipt').children[0]).toContain('+10');
  expect(find('session').findByType('button').props.disabled).toBeFalsy();
});

test('跨 UTC 零点重连，昨日战报确认待结算提交时只广播一次原日期', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day + 'T23:59:50Z'));
  const win = new EventTarget();
  const setItem = mock();
  override('window', win);
  override('localStorage', {
    getItem: () => JSON.stringify({ id: 41 }),
    setItem,
  });
  const offline = async () => {
    throw Error('offline');
  };
  const get = mock(async () => ({ data: tomorrow }))
    .mockResolvedValueOnce({ data: start })
    .mockImplementationOnce(offline);
  const post = mock(offline);
  const onRefresh = mock(async () => true).mockResolvedValueOnce(false);
  renderCard({ get, post, onRefresh }, 41);
  await toggle();
  solve();
  await click(find('submit'));
  expect(get).toHaveBeenCalledTimes(2);
  expect(setItem).not.toHaveBeenCalled();
  clock.mockReturnValue(Date.parse(tomorrow.day + 'T00:00:01Z'));
  await act(async () => win.dispatchEvent(new Event('online')));
  expect(find('toggle').props['aria-expanded']).toBe(false);
  await toggle();
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  expect(setItem.mock.calls).toEqual([
    ['wendao:rune-sum:41', JSON.stringify(day)],
  ]);
  await act(async () => win.dispatchEvent(new Event('online')));
  expect(onRefresh).toHaveBeenCalledTimes(2);
  expect(setItem).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledTimes(1);
});

test('相邻算笼角标相同时，读屏描述仍能区分同笼格子', async () => {
  renderCard({ get: async () => ({ data: start }) });
  await toggle();
  const board = cells();
  // 两个 5+ 在第四行相邻，分别与上方、右侧的格子配对。
  const descriptions = (i) =>
    board[i].props['aria-describedby']
      ?.split(' ')
      .map(
        (id) => board.find((cell) => cell.props.id === id)?.props['aria-label'],
      );
  expect(descriptions(13)).toEqual(['Row 3, column 2, cage 5+, blank']);
  expect(descriptions(14)).toEqual(['Row 4, column 4, cage 5+, blank']);
  expect(descriptions(7)).toEqual([
    'Row 1, column 4, cage 8+, blank',
    'Row 3, column 4, cage 8+, blank',
  ]);
  expect(descriptions(2)).toBeUndefined();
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
          <RuneSumCard get={get} />
        </UserContext.Provider>
      </I18nextProvider>,
    );
  });
  expect(getter).not.toHaveBeenCalled();
  expect(signal.aborted).toBe(true);
  expect(all('toggle')).toHaveLength(0);
});

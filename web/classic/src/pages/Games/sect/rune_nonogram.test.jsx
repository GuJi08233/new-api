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
import { UserContext } from '../../../context/User';
import en from '../../../i18n/locales/en.json';
import RuneNonogramCard from './RuneNonogramCard';
import {
  runeNonogramProgress,
  runeNonogramPuzzle,
  runeNonogramRuns,
  validRuneNonogramView,
} from './rune_nonogram';

const path = '/api/game/wendao/rune-nonogram';
const day = '2026-12-29';
const start = {
  day,
  rowClues: [[1], [1], [1], [3]],
  colClues: [[1], [1], [1, 1], [2]],
  solves: 0,
  done: false,
};
const done = { ...start, done: true, solves: 1, reward: { exp: 10 } };
const tomorrow = { ...start, day: '2026-12-30', solves: 1, history: done };
const success = { data: { rune_nonogram_result: done } };
const grid = [
  [1, 0, 0, 0],
  [0, 0, 1, 0],
  [0, 0, 0, 1],
  [0, 1, 1, 1],
];

test('逐段核对八条线索，接受多解，区分行列和相邻的两段', () => {
  expect(runeNonogramRuns([0, 0, 0, 0])).toEqual([0]);
  expect(runeNonogramRuns([1, 1, 1, 1])).toEqual([4]);
  expect(runeNonogramRuns([1, 1, 0, 1])).toEqual([2, 1]);
  expect(runeNonogramRuns([1, 0, 1, 1])).toEqual([1, 2]);
  const other = [grid[1], grid[0], grid[2], grid[3]];
  for (const solution of [grid, other]) {
    expect(runeNonogramProgress(start, solution).solved).toBe(true);
    expect(validRuneNonogramView(done, start, solution)).toBe(true);
  }
  const wrong = [grid[0], grid[2], grid[1], grid[3]];
  expect(runeNonogramProgress(start, wrong)).toEqual({
    rows: [true, true, true, true],
    cols: [true, true, false, false],
    solved: false,
    count: 6,
  });
  expect(validRuneNonogramView(done, start, wrong)).toBe(false);
  const request = runeNonogramPuzzle.request(day, grid);
  expect(request).toEqual({
    request_id: 'rune-nonogram:2026-12-29:1000001000010111',
    expected_day: day,
    grid,
  });
  expect(runeNonogramPuzzle.request(day, other).request_id).not.toBe(
    request.request_id,
  );
});

test('拒绝非法矩阵、退化和不可解的线索、伪造实收与日期回退', () => {
  for (const invalid of [
    null,
    grid.flat(),
    grid.slice(0, 3),
    [...grid, grid[0]],
    [grid[0], , grid[2], grid[3]],
    ...[
      [1, 0, 0],
      [1, 0, 0, 0, 0],
      [1, 0, -0, 0],
      [1, 0, null, 0],
      [1, 0, 2, 0],
      [1, 0, '0', 0],
      [1, 0, , 0],
    ].map((row) => [row, ...grid.slice(1)]),
  ])
    expect(validRuneNonogramView(done, start, invalid)).toBe(false);
  for (const rowClues of [
    [],
    [[1], [1], [1]],
    [[0], [1], [2], [3]],
    [[4], [1], [1], [1]],
    [[1], [1], [1], [1, 1, 1]],
    [[1], [1], [1], [2, 2]],
    [[1], [1], [1], ['3']],
    [[1], [1], [1], [1]],
    [[1], , [1], [3]],
    [[1], [1], [1], [2]],
  ])
    expect(validRuneNonogramView({ ...start, rowClues })).toBe(false);
  for (const clues of [
    [[1], [1], [1], [1]],
    [[3], [3], [3], [3]],
    [[3], [3], [1], [1]],
  ])
    expect(
      validRuneNonogramView({ ...start, rowClues: clues, colClues: clues }),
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
    { colClues: [...done.colClues].reverse() },
  ])
    expect(validRuneNonogramView({ ...done, ...patch }, start, grid)).toBe(
      false,
    );
  expect(validRuneNonogramView(tomorrow, done)).toBe(true);
  expect(validRuneNonogramView({ ...tomorrow, history: undefined }, done)).toBe(
    false,
  );
  expect(
    validRuneNonogramView(
      { ...tomorrow, history: { ...done, day: '2026-12-28' } },
      done,
    ),
  ).toBe(false);
  expect(validRuneNonogramView(start, tomorrow)).toBe(false);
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

const find = (name) => tree.root.findByProps({ className: 'sc-rune-' + name });
const all = (name) =>
  tree.root.findAllByProps({ className: 'sc-rune-' + name });
const cells = () => all('cell');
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
        <RuneNonogramCard {...props} />
      </UserContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page, { createNodeMock });
  });
}

test('键盘与点击保留单一焦点，实时标记行列，提交锁只发一次并聚焦战报', async () => {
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
    if (props.className === 'sc-rune-cell')
      return {
        focus: () => {
          focused = props['data-cell'];
        },
      };
    if (props.className === 'sc-rune-session')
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
  expect(all('clue')).toHaveLength(8);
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
  expect(all('clue').filter((c) => c.props['data-complete'])).toHaveLength(2);
  expect(all('clue')[0].findAllByType('svg')).toHaveLength(1);
  expect(cells()[0].props['aria-label']).toBe(
    'Row 1, clue 1 (matched). Column 1, clue 1 (matched).',
  );
  expect(cells()[1].props['aria-label']).toBe(
    'Row 1, clue 1 (matched). Column 2, clue 1.',
  );
  expect(find('progress').children[0]).toContain('2 / 8');
  expect(find('submit').props.disabled).toBe(true);
  for (const [k, index] of [
    ['ArrowRight', 1],
    ['ArrowDown', 5],
    ['ArrowLeft', 4],
    ['ArrowUp', 0],
    ['D', 1],
    ['s', 5],
    ['a', 4],
    ['W', 0],
  ]) {
    key(k);
    expect(focused).toBe(index);
  }
  key(' ');
  expect(cells()[0].props['aria-pressed']).toBe(false);
  key('z', { ctrlKey: true });
  expect(cells()[0].props['aria-pressed']).toBe(true);
  key('r');
  expect(focused).toBe(0);
  await click(cells()[9]);
  await click(find('actions').findAllByType('button')[0]);
  expect(focused).toBe(9);
  expect(cells()[9].props['aria-pressed']).toBe(false);
  await click(cells()[7]);
  await click(find('actions').findAllByType('button')[1]);
  expect(focused).toBe(7);
  expect(cells().every((c) => !c.props['aria-pressed'])).toBe(true);
  solve();
  expect(all('clue').every((c) => c.props['data-complete'])).toBe(true);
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
    runeNonogramPuzzle.request(day, grid),
  ]);
  expect(find('submit').props.disabled).toBe(true);
  await click(cells()[0]);
  expect(cells()[0].props['aria-pressed']).toBe(true);
  expect(waiting.focus).toHaveBeenCalledTimes(1);
  await act(async () => request.resolve(success));
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(receipt.focus).toHaveBeenCalledTimes(1);
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  expect(all('board')).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).not.toContain(
    'games.wendao.runeNonogram.',
  );
});

test('未知回包只读回，保留棋盘和请求编号，用户已移开焦点时不抢回', async () => {
  const get = mock(async () => ({ data: start }));
  const post = mock(async () => success).mockResolvedValueOnce({
    data: { rune_nonogram_result: { ...done, grid } },
  });
  const focus = mock();
  renderCard({ get, post }, undefined, ({ props }) =>
    props.className === 'sc-rune-session'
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
    i18n.t('games.wendao.runeNonogram.retry'),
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
      storage('wendao:rune-nonogram:42');
      storage('wendao:rune-nonogram:41', {});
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
      storage('wendao:rune-nonogram:41');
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

test('没有昨日战报时，UTC 换日将焦点从旧棋盘接到加载提示和新棋盘', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day + 'T23:59:50Z'));
  const doc = new EventTarget();
  override('document', doc);
  const request = Promise.withResolvers();
  const get = mock(() => request.promise).mockResolvedValueOnce({
    data: start,
  });
  const body = {};
  const ownerDocument = { body, activeElement: body };
  const waiting = { ownerDocument, focus: mock() };
  const firstCell = { ownerDocument, focus: mock() };
  renderCard({ get }, undefined, ({ props }) => {
    if (props.className !== 'sc-rune-session') return null;
    return {
      contains: () => false,
      querySelector: (selector) => {
        if (selector === '[data-recover]')
          return all('loading').length ? waiting : null;
        return cells().length ? firstCell : null;
      },
    };
  });
  await toggle();
  find('session').props.onFocusCapture({ target: { ownerDocument } });
  clock.mockReturnValue(Date.parse(tomorrow.day + 'T00:00:01Z'));
  act(() => {
    doc.dispatchEvent(new Event('visibilitychange'));
  });
  expect(cells()).toHaveLength(0);
  expect(waiting.focus).toHaveBeenCalledTimes(1);
  await act(async () =>
    request.resolve({ data: { ...start, day: tomorrow.day } }),
  );
  expect(cells()).toHaveLength(16);
  expect(firstCell.focus).toHaveBeenCalledTimes(1);
});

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
  expect(all('board')).toHaveLength(0);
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

test('只认自有盘面字段，拒绝继承的战报、稀疏槽位、抛错属性和撤销代理', () => {
  const trap = mock(() => {
    throw Error('unreadable');
  });
  const revoked = Proxy.revocable(done, {});
  revoked.revoke();
  const list = [...done.rowClues];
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
    { ...done, rowClues: list },
    Object.defineProperty({ ...done }, 'day', { get: trap }),
    revoked.proxy,
  ])
    expect(validRuneNonogramView(view)).toBe(false);
  expect(validRuneNonogramView(start, revoked.proxy)).toBe(false);
  expect(trap).not.toHaveBeenCalled();
});

test('不信任继承的登录失效、读盘或结算字段，未核实的重放只读回一次', async () => {
  const get = mock(async () => ({ data: start })).mockResolvedValueOnce(
    Object.assign(Object.create({ auth: true }), { data: start }),
  );
  const onRefresh = mock(async () => true);
  const post = mock(async () => ({
    data: Object.create({ rune_nonogram_result: done, replayed: true }),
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
  renderCard({ ...props, busy: true });
  expect(find('submit').props.disabled).toBe(true);
  expect(trap).not.toHaveBeenCalled();
});

test('320px 视口扣除两侧各 40px 后四列仍能容纳 44px 触控区和提示', async () => {
  const { parse } = await import('postcss');
  const sheet = parse(
    await Bun.file(new URL('./rune_nonogram.css', import.meta.url)).text(),
  );
  const styles = {};
  sheet.walkRules((rule) => {
    if (!['.sc-rune-grid', '.sc-rune-session'].includes(rule.selector)) return;
    rule.walkDecls((d) => {
      styles[d.prop] = d.value;
    });
  });
  const inner = 320 - 80 - 2;
  const padding = styles['padding-inline'] ?? styles.padding.split(' ')[1];
  const side = parseFloat(padding) * (padding.endsWith('%') ? inner / 100 : 1);
  const clue = Number(
    styles['grid-template-columns'].match(/minmax\((\d+)px/)[1],
  );
  expect(
    4 * 44 + clue + 4 * parseFloat(styles.gap) + 2 * side,
  ).toBeLessThanOrEqual(inner);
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
    ].map((view) => validRuneNonogramView(view));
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

test('数织请求编号与实际格子共用提交时的值', () => {
  const draft = structuredClone(grid);
  const request = runeNonogramPuzzle.request(day, draft);
  draft[0][0] = 0;
  expect(request.grid).toEqual(grid);
  expect(request.request_id).toBe('rune-nonogram:' + day + ':1000001000010111');
  for (const bad of [-1, NaN, Infinity]) {
    draft[0][0] = bad;
    expect(runeNonogramPuzzle.request(day, draft)).toBeNull();
  }
});

test('昨日回执跨日保留时只让加载提示接续棋盘焦点', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(
    Date.parse(tomorrow.day + 'T23:59:50Z'),
  );
  const doc = new EventTarget();
  override('document', doc);
  const pending = Promise.withResolvers();
  const get = mock(() => pending.promise).mockResolvedValueOnce({
    data: tomorrow,
  });
  const body = {};
  const ownerDocument = { body, activeElement: body };
  const receipt = { ownerDocument, focus: mock() };
  const waiting = { ownerDocument, focus: mock() };
  renderCard({ get }, undefined, ({ props }) => {
    if (props.className !== 'sc-rune-session') return null;
    return {
      contains: () => false,
      querySelector: (selector) => {
        if (selector !== '[data-recover]') return null;
        if (all('loading').length) return waiting;
        return find('receipt').props['data-recover'] ? receipt : null;
      },
    };
  });
  await toggle();
  find('session').props.onFocusCapture({ target: { ownerDocument } });
  clock.mockReturnValue(Date.parse('2026-12-31T00:00:01Z'));
  await act(async () => doc.dispatchEvent(new Event('visibilitychange')));
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  expect(receipt.focus).not.toHaveBeenCalled();
  expect(waiting.focus).toHaveBeenCalledTimes(1);
});

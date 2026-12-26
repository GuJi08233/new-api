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
import zh from '../../../../i18n/locales/zh-CN.json';
import { UserContext } from '../../../../context/User';
import TowerSealCard from './TowerSealCard';
import {
  replayTowerSeal,
  towerSealSums,
  validTowerSealView,
  towerSealTier,
} from './tower_seal';

const i18n = i18next.createInstance();
const path = '/api/game/wendao/tower-seal';
const day = '2026-12-25';
const milestones = (n) => [1, 5, 15].map((at) => ({ at, lit: n >= at }));
const initial = {
  day,
  initial: [1, 8, 3, 6, 7, 5, 4, 9, 2],
  par: 3,
  done: false,
  solves: 4,
  milestones: milestones(4),
};
const done = {
  ...initial,
  done: true,
  solves: 5,
  milestones: milestones(5),
  steps: 3,
  final: [8, 1, 6, 3, 5, 7, 4, 9, 2],
  tier: 'supreme',
  reward: { stone: 36, ore: 18, exp: 0.25 },
};
const response = (result) => ({ data: { tower_seal_result: result } });
const byClass = (className) => tree.root.findByProps({ className });
const toggle = () => byClass('wd-tseal-toggle');
const submit = () => byClass('wd-tseal-submit');
const content = () => JSON.stringify(tree.toJSON());
const tiles = () =>
  tree.root.findAll((node) => node.props['data-cell'] != null);
const board = () =>
  tiles()
    .map((tile) => tile.findByType('span').children[0])
    .map(Number);
const choose = (...indices) =>
  act(() => {
    for (const i of indices) tiles()[i].props.onClick();
  });
const solution = [0, 1, 2, 3, 4, 5];
const click = async (button) =>
  act(async () => {
    await button.props.onClick();
  });
const button = (label) =>
  tree.root.findAllByType('button').find((b) => b.children.includes(label));
let tree;

beforeAll(() =>
  i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh }, initImmediate: false }),
);
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

async function render(props, open = true, owner) {
  const card = (
    <I18nextProvider i18n={i18n}>
      <UserContext.Provider
        value={owner === undefined ? [] : [{ user: { id: owner } }]}
      >
        <TowerSealCard {...props} />
      </UserContext.Provider>
    </I18nextProvider>
  );
  await act(async () => {
    if (tree) tree.update(card);
    else tree = create(card);
  });
  if (open && !toggle().props['aria-expanded']) await click(toggle());
}

test('八条线独立计分，最短解、重复两步、额外四步和未解对应正确档位', () => {
  const swaps = [
    [0, 1],
    [2, 3],
    [4, 5],
  ];
  expect(towerSealSums(initial.initial)).toEqual([
    12, 18, 15, 11, 24, 10, 10, 14,
  ]);
  expect(replayTowerSeal(initial.initial, swaps)).toEqual(done.final);
  expect(towerSealSums(done.final)).toEqual(Array(8).fill(15));
  expect(towerSealTier(done.final, 3, 3)).toBe('supreme');
  expect(towerSealTier(done.final, 5, 3)).toBe('refined');
  expect(towerSealTier(done.final, 7, 3)).toBe('steady');
  expect(towerSealTier(initial.initial, 0, 3)).toBe('steady');
});

test('无接口时安全降级，折叠零请求，选牌、撤销、重置及步数上限只影响本地', async () => {
  await render({}, false);
  expect(tree.toJSON()).toBeNull();
  const get = mock(async () => ({ data: initial }));
  const post = mock();
  await render({ get, post }, false);
  expect(toggle().props['aria-expanded']).toBe(false);
  expect(get).not.toHaveBeenCalled();
  await click(toggle());
  expect(get.mock.calls[0][0]).toBe(path);
  expect(board()).toEqual(initial.initial);
  choose(0);
  expect(tiles()[0].props['aria-pressed']).toBe(true);
  choose(0);
  expect(tiles()[0].props['aria-pressed']).toBe(false);
  choose(8, 0);
  expect(board()).toEqual([2, 8, 3, 6, 7, 5, 4, 9, 1]);
  await click(button('撤销一步'));
  expect(board()).toEqual(initial.initial);
  choose(3, 1, 2, 7);
  await click(button('重置初盘'));
  expect(board()).toEqual(initial.initial);
  choose(2, 7, 7, 2, ...solution);
  expect(board()).toEqual(done.final);
  expect(content()).toContain('稳固九宫');
  expect(
    tree.root.findAll(
      (n) => n.props['data-line'] != null && n.props['data-lit'],
    ),
  ).toHaveLength(8);
  await click(submit());
  expect(tiles().every((b) => b.props.disabled)).toBe(true);
  await click(button('继续推演'));
  choose(...Array(12).fill([1, 2]).flat());
  expect(content()).toContain('步数 16 / 16');
  expect(tiles().every((b) => b.props.disabled)).toBe(true);
  await click(button('撤销一步'));
  expect(tiles().every((b) => !b.props.disabled)).toBe(true);
  expect(get).toHaveBeenCalledTimes(1);
  expect(post).not.toHaveBeenCalled();
});

test('双击确认只提交一次，结算战报展示实际修为和第五次道印', async () => {
  const get = mock(async () => ({ data: initial }));
  const post = mock(async () => response(done));
  const onRefresh = mock();
  await render({ get, post, onRefresh });
  choose(...solution);
  expect(content()).toContain('镇塔绝印');
  await click(submit());
  const confirm = submit().props.onClick;
  await act(async () => {
    await Promise.all([confirm(), confirm()]);
  });
  expect(post).toHaveBeenCalledTimes(1);
  const [url, body, config] = post.mock.calls[0];
  expect(url).toBe(path + '/settle');
  expect(body).toEqual({
    expected_day: day,
    swaps: [
      [0, 1],
      [2, 3],
      [4, 5],
    ],
    request_id: expect.any(String),
  });
  expect(config.signal.aborted).toBe(false);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(content()).toContain('修为 0.25');
  expect(content()).toContain('5 次道印已点亮');
  expect(tree.root.findAllByType('button')).toHaveLength(1);
  expect(get).toHaveBeenCalledTimes(1);
});

test('空手顺可保底，满包时禁止提交，腾出空间后重读，丢包只回读战报', async () => {
  const fallback = {
    ...done,
    steps: 0,
    final: initial.initial,
    tier: 'steady',
    reward: { stone: 12, ore: 6, exp: 0 },
  };
  const get = mock(async () => ({ data: fallback }))
    .mockResolvedValueOnce({ data: { ...initial, full: true } })
    .mockResolvedValueOnce({ data: initial });
  const post = mock(async () => {
    throw new Error('offline');
  });
  const onRefresh = mock();
  await render({ get, post, onRefresh });
  expect(submit().props.disabled).toBe(true);
  await click(button('刷新封印'));
  await click(submit());
  await click(submit());
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0][1].swaps).toEqual([]);
  expect(get).toHaveBeenCalledTimes(3);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(content()).toContain('战报 · 0 步');
  expect(content()).toContain('实收灵石 12');
});

test('拒绝损坏的快照和回退的进度，不接受与提交手顺不同的战报', async () => {
  expect(validTowerSealView({ ...initial, initial: [0, 1] })).toBe(false);
  expect(validTowerSealView({ ...initial, day: '2026-02-30' })).toBe(false);
  expect(validTowerSealView({ ...initial, par: 7 })).toBe(false);
  expect(
    validTowerSealView({ ...initial, initial: [1, 1, 3, 6, 7, 5, 4, 9, 2] }),
  ).toBe(false);
  expect(
    validTowerSealView({ ...done, final: [9, 1, 6, 3, 5, 7, 4, 8, 2] }),
  ).toBe(false);
  expect(
    validTowerSealView({
      ...done,
      steps: 5,
      tier: 'refined',
      reward: { stone: 24, ore: 12, exp: 20 },
    }),
  ).toBe(true);
  expect(validTowerSealView(initial, done)).toBe(false);
  expect(validTowerSealView({ ...done, milestones: initial.milestones })).toBe(
    false,
  );
  expect(
    validTowerSealView({ ...done, reward: { ...done.reward, exp: 31 } }),
  ).toBe(false);
  expect(validTowerSealView({ ...done, steps: 4 })).toBe(false);
  expect(
    validTowerSealView({
      ...initial,
      day: '2026-12-26',
      solves: 5,
      milestones: milestones(5),
      history: done,
    }),
  ).toBe(true);
  const get = mock(async () => ({ data: initial })).mockResolvedValueOnce({
    data: { day },
  });
  const post = mock(async () => response(done));
  const onRefresh = mock();
  await render({ get, post, onRefresh });
  expect(board()).toEqual([]);
  await click(button('刷新封印'));
  choose(2, 3);
  await click(submit());
  await click(submit());
  expect(content()).toContain('暂时无法确认封印');
  expect(board()).toEqual([1, 8, 6, 3, 7, 5, 4, 9, 2]);
  await click(submit());
  expect(post.mock.calls[0][1]).toEqual(post.mock.calls[1][1]);
  expect(onRefresh).not.toHaveBeenCalled();
});

test('跨标签页只信回读的结果，账号切换先于 storage 事件也拒绝提交', async () => {
  const storage = globalThis.localStorage;
  const win = globalThis.window;
  const events = new EventTarget();
  globalThis.window = events;
  let id = 41;
  globalThis.localStorage = { getItem: () => JSON.stringify({ id }) };
  const get = mock(async () => ({ data: initial }))
    .mockResolvedValueOnce({ data: initial })
    .mockResolvedValueOnce({ data: done });
  const post = mock();
  const onRefresh = mock();
  try {
    await render({ get, post, onRefresh }, true, id);
    await act(async () => {
      events.dispatchEvent(
        Object.assign(new Event('storage'), {
          key: 'wendao:tower-seal:41',
        }),
      );
    });
    expect(content()).toContain('战报 · 3 步');
    expect(onRefresh).toHaveBeenCalledTimes(1);
    id = 42;
    await render({ get, post, onRefresh }, false, id);
    expect(toggle().props['aria-expanded']).toBe(false);
    await click(toggle());
    await click(submit());
    id = 43;
    await click(submit());
    expect(post).not.toHaveBeenCalled();
    expect(get.mock.calls.at(-1)[2].signal.aborted).toBe(true);
    expect(board()).toEqual([]);
  } finally {
    if (storage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = storage;
    if (win === undefined) delete globalThis.window;
    else globalThis.window = win;
  }
});

test('UTC 换日中断待结算操作，旧战报回包不能覆盖翌日初盘', async () => {
  const clock = spyOn(Date, 'now').mockReturnValue(
    Date.parse(day + 'T23:59:50Z'),
  );
  const previous = globalThis.document;
  const doc = new EventTarget();
  globalThis.document = doc;
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const get = mock(async () => ({
    data: { ...initial, day: '2026-12-26' },
  })).mockResolvedValueOnce({ data: initial });
  try {
    await render({ get, post });
    choose(...solution);
    await click(submit());
    act(() => {
      submit().props.onClick();
    });
    clock.mockReturnValue(Date.parse('2026-12-26T00:00:01Z'));
    await act(async () => {
      doc.dispatchEvent(new Event('visibilitychange'));
    });
    expect(post.mock.calls[0][2].signal.aborted).toBe(true);
    await act(async () => request.resolve(response(done)));
    expect(get).toHaveBeenCalledTimes(2);
    expect(board()).toEqual(initial.initial);
    expect(content()).toContain('步数 0 / 16');
  } finally {
    clock.mockRestore();
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test('折叠与卸载中断请求，迟到的回包不触发补读或主角刷新', async () => {
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const get = mock(async () => ({ data: initial }));
  const onRefresh = mock();
  await render({ get, post, onRefresh });
  choose(...solution);
  await click(submit());
  act(() => {
    submit().props.onClick();
  });
  await click(toggle());
  expect(post.mock.calls[0][2].signal.aborted).toBe(true);
  await act(async () => request.resolve(response(done)));
  expect(get).toHaveBeenCalledTimes(1);
  expect(onRefresh).not.toHaveBeenCalled();
  await click(toggle());
  act(() => tree.unmount());
  expect(get.mock.calls[1][2].signal.aborted).toBe(true);
});

test('拒绝不可能的盘面、最短步数和战报，以及换日后改写或丢失的昨日战报', () => {
  const fallback = {
    ...done,
    tier: 'steady',
    steps: 1,
    final: [8, 1, 3, 6, 7, 5, 4, 9, 2],
    reward: { stone: 12, ore: 6, exp: 10 },
  };
  expect(validTowerSealView(fallback)).toBe(true);
  expect(validTowerSealView({ ...initial, par: 4 })).toBe(false);
  expect(
    validTowerSealView({ ...initial, initial: [1, 1, 0, 0] }, initial),
  ).toBe(false);
  expect(validTowerSealView({ ...fallback, steps: 2 })).toBe(false);
  expect(validTowerSealView({ ...fallback, final: initial.initial })).toBe(
    false,
  );
  const next = {
    ...initial,
    day: '2026-12-26',
    solves: 5,
    milestones: milestones(5),
    history: done,
  };
  expect(validTowerSealView(next, done)).toBe(true);
  expect(validTowerSealView({ ...next, history: fallback }, done)).toBe(false);
  expect(validTowerSealView({ ...next, history: undefined }, done)).toBe(false);
  expect(validTowerSealView({ ...next, history: fallback }, next)).toBe(false);
  expect(validTowerSealView({ ...done, day: next.day }, done)).toBe(false);
  expect(validTowerSealView({ ...done, day: next.day, solves: 7 }, done)).toBe(
    false,
  );
});

test('离线两天后，道印增量和昨日战报必须相符', () => {
  const next = {
    ...initial,
    day: '2026-12-27',
    solves: 5,
    milestones: milestones(5),
  };
  const history = { ...done, day: '2026-12-26' };
  expect(validTowerSealView(next, done)).toBe(true);
  expect(validTowerSealView({ ...next, history }, done)).toBe(false);
  expect(validTowerSealView({ ...next, solves: 6 }, done)).toBe(false);
  expect(
    validTowerSealView(
      { ...next, solves: 6, history: { ...history, solves: 6 } },
      done,
    ),
  ).toBe(true);
});

test('折叠重开、重连和跨日异常回读都不能抹去已确认的定印实收', async () => {
  const win = globalThis.window;
  const events = new EventTarget();
  globalThis.window = events;
  const get = mock(async () => ({ data: done }))
    .mockResolvedValueOnce({ data: initial })
    .mockResolvedValueOnce({ data: initial })
    .mockResolvedValueOnce({ data: { ...done, day: '2026-12-26' } });
  const post = mock(async () => response(done));
  const onRefresh = mock();
  try {
    await render({ get, post, onRefresh });
    choose(...solution);
    await click(submit());
    await click(submit());
    await click(toggle());
    await act(async () => events.dispatchEvent(new Event('online')));
    expect(get).toHaveBeenCalledTimes(1);
    await click(toggle());
    expect(content()).toContain('2026-12-25 战报');
    expect(content()).toContain('修为 0.25');
    expect(content()).toContain('暂时无法确认封印');
    await act(async () => events.dispatchEvent(new Event('online')));
    expect(content()).toContain('2026-12-25 战报');
    await click(button('刷新封印'));
    expect(content()).not.toContain('暂时无法确认封印');
    expect(post).toHaveBeenCalledTimes(1);
    expect(onRefresh).toHaveBeenCalledTimes(1);
  } finally {
    if (win === undefined) delete globalThis.window;
    else globalThis.window = win;
  }
});

test('确认中切换账户，旧账户迟到的结算回包不能污染新盘或触发角色同步', async () => {
  const storage = globalThis.localStorage;
  let id = 41;
  globalThis.localStorage = { getItem: () => JSON.stringify({ id }) };
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const get = mock(async () => ({ data: initial }));
  const onRefresh = mock();
  try {
    await render({ get, post, onRefresh }, true, id);
    choose(...solution);
    await click(submit());
    act(() => {
      submit().props.onClick();
    });
    id = 42;
    await render({ get, post, onRefresh }, true, id);
    expect(post.mock.calls[0][2].signal.aborted).toBe(true);
    await act(async () => request.resolve(response(done)));
    expect(board()).toEqual(initial.initial);
    expect(content()).not.toContain('战报');
    expect(get).toHaveBeenCalledTimes(2);
    expect(onRefresh).not.toHaveBeenCalled();
  } finally {
    if (storage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = storage;
  }
});

test('休眠跨日后另一标签页已定印，角色校准失败时保留战报且可重试', async () => {
  const next = { ...done, day: '2026-12-26', solves: 6 };
  const get = mock(async () => ({ data: next })).mockResolvedValueOnce({
    data: done,
  });
  const post = mock();
  const onRefresh = mock(async () => true).mockResolvedValueOnce(false);
  await render({ get, post, onRefresh });
  await click(toggle());
  await click(toggle());
  expect(content()).toContain('2026-12-26 战报');
  expect(content()).toContain('同步失败，请重试');
  expect(onRefresh).toHaveBeenCalledTimes(1);
  await click(button('刷新封印'));
  expect(onRefresh).toHaveBeenCalledTimes(2);
  expect(content()).not.toContain('同步失败，请重试');
  expect(content()).toContain('2026-12-26 战报');
  expect(post).not.toHaveBeenCalled();
});

test('跨日读盘失败保留已确认战报，手动重试可打开新盘并回看昨日实收', async () => {
  const clock = spyOn(Date, 'now').mockReturnValue(
    Date.parse(day + 'T23:59:00Z'),
  );
  const previous = globalThis.document;
  const doc = new EventTarget();
  globalThis.document = doc;
  const next = {
    ...initial,
    day: '2026-12-26',
    solves: 5,
    milestones: milestones(5),
    history: done,
  };
  const get = mock(async () => ({ data: next }))
    .mockResolvedValueOnce({ data: done })
    .mockImplementationOnce(async () => {
      throw new Error('offline');
    });
  try {
    await render({ get, post: mock() });
    clock.mockReturnValue(Date.parse('2026-12-26T00:00:01Z'));
    await act(async () => doc.dispatchEvent(new Event('visibilitychange')));
    expect(content()).toContain('2026-12-25 战报');
    expect(content()).toContain('修为 0.25');
    expect(board()).toEqual([]);
    await click(button('刷新封印'));
    expect(board()).toEqual(initial.initial);
    expect(content()).toContain('2026-12-25 战报');
    expect(content()).not.toContain('暂时无法确认封印');
  } finally {
    clock.mockRestore();
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test('读盘需重新登录时清除旧战报，不再响应重连或自动重试', async () => {
  const win = globalThis.window;
  const events = new EventTarget();
  globalThis.window = events;
  const get = mock(async () => ({ auth: true })).mockResolvedValueOnce({
    data: done,
  });
  try {
    await render({ get, post: mock() });
    expect(content()).toContain('2026-12-25 战报');
    await act(async () => events.dispatchEvent(new Event('online')));
    expect(content()).toContain('登录已过期，请重新登录');
    expect(content()).not.toContain('战报');
    expect(get.mock.calls[1][2].signal.aborted).toBe(true);
    await act(async () => events.dispatchEvent(new Event('online')));
    expect(get).toHaveBeenCalledTimes(2);
  } finally {
    if (win === undefined) delete globalThis.window;
    else globalThis.window = win;
  }
});

test('网络恢复与多次跨标签通知合并为一次补读，不能并发重发定印', async () => {
  const win = globalThis.window;
  const events = new EventTarget();
  globalThis.window = events;
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const get = mock(async () => ({ data: done })).mockResolvedValueOnce({
    data: initial,
  });
  const onRefresh = mock();
  try {
    await render({ get, post, onRefresh });
    choose(...solution);
    await click(submit());
    const confirm = submit().props.onClick;
    act(() => {
      confirm();
      events.dispatchEvent(new Event('online'));
      events.dispatchEvent(new Event('online'));
      confirm();
    });
    expect(get).toHaveBeenCalledTimes(1);
    await act(async () => request.resolve(response(done)));
    expect(post).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(2);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(content()).toContain('战报 · 3 步');
    expect(byClass('wd-tseal-body').props['aria-busy']).toBe(false);
  } finally {
    if (win === undefined) delete globalThis.window;
    else globalThis.window = win;
  }
});

test('客户端先过 UTC 零点时，回读相同旧盘只允许刷新，不能提交', async () => {
  const clock = spyOn(Date, 'now').mockReturnValue(
    Date.parse(day + 'T23:59:59Z'),
  );
  const doc = globalThis.document;
  globalThis.document = new EventTarget();
  const get = mock(async () => ({ data: { ...initial, day: '2026-12-26' } }))
    .mockResolvedValueOnce({ data: initial })
    .mockResolvedValueOnce({ data: initial });
  const post = mock();
  try {
    await render({ get, post });
    choose(0, 1);
    clock.mockReturnValue(Date.parse('2026-12-26T00:00:00Z'));
    await act(async () => {
      globalThis.document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(board()).toEqual([]);
    expect(content()).toContain('暂时无法确认封印');
    await click(button('刷新封印'));
    expect(board()).toEqual(initial.initial);
    expect(content()).toContain('步数 0 / 16');
    expect(post).not.toHaveBeenCalled();
  } finally {
    clock.mockRestore();
    if (doc === undefined) delete globalThis.document;
    else globalThis.document = doc;
  }
});

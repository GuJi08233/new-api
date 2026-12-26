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
import TribulationWardCard from './TribulationWardCard';
import { replayWard, validWardView, wardTier } from './tribulation_ward';

const i18n = i18next.createInstance();
const path = '/api/game/wendao/tribulation-ward';
const day = '2026-12-25';
const milestones = (n) => [1, 5, 15].map((at) => ({ at, lit: n >= at }));
const initial = {
  day,
  initial: [3, 2, 2, 3],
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
  final: [0, 0, 0, 0],
  tier: 'supreme',
  reward: { stone: 36, ore: 18, exp: 0.25 },
};
const response = (result) => ({ data: { tribulation_ward_result: result } });
const byClass = (className) => tree.root.findByProps({ className });
const toggle = () => byClass('wd-ward-toggle');
const submit = () => byClass('wd-ward-submit');
const content = () => JSON.stringify(tree.toJSON());
const seals = () => byClass('wd-ward-seals').findAllByType('button');
const phases = () =>
  tree.root
    .findAll((node) => node.props['data-phase'] != null)
    .map((node) => node.props['data-phase']);
const choose = (...moves) =>
  act(() => {
    for (const n of moves) seals()[n].props.onClick();
  });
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
        <TribulationWardCard {...props} />
      </UserContext.Provider>
    </I18nextProvider>
  );
  await act(async () => {
    if (tree) tree.update(card);
    else tree = create(card);
  });
  if (open && !toggle().props['aria-expanded']) await click(toggle());
}

test('四枚镇印只联动对应雷门，模四归零，额外四步和八步对应不同档位', () => {
  const zero = [0, 0, 0, 0];
  expect([0, 1, 2, 3].map((n) => replayWard(zero, [n]))).toEqual([
    [1, 1, 0, 0],
    [0, 1, 1, 0],
    [0, 0, 1, 1],
    [1, 1, 0, 1],
  ]);
  expect(replayWard(initial.initial, [0, 1, 2])).toEqual(zero);
  expect(wardTier(zero, 3, 3)).toBe('supreme');
  expect(wardTier(zero, 7, 3)).toBe('refined');
  expect(wardTier(zero, 11, 3)).toBe('steady');
  expect(wardTier(initial.initial, 0, 3)).toBe('steady');
});

test('缺省接口安全降级，折叠零请求，推演、撤销、重置和取消定阵只改本地盘面', async () => {
  await render({}, false);
  expect(tree.toJSON()).toBeNull();
  const get = mock(async () => ({ data: initial }));
  const post = mock();
  await render({ get, post }, false);
  expect(toggle().props['aria-expanded']).toBe(false);
  expect(get).not.toHaveBeenCalled();
  await click(toggle());
  expect(get.mock.calls[0][0]).toBe(path);
  expect(phases()).toEqual(initial.initial);
  choose(0, 1);
  expect(phases()).toEqual([0, 0, 3, 3]);
  await click(button('撤销一步'));
  expect(phases()).toEqual([0, 3, 2, 3]);
  await click(button('重置初盘'));
  choose(3, 3, 3, 3, 0, 1, 2);
  expect(phases()).toEqual(done.final);
  expect(content()).toContain('稳阵化雷');
  await click(submit());
  expect(seals().every((b) => b.props.disabled)).toBe(true);
  await click(button('继续推演'));
  choose(...Array(10).fill(1));
  expect(content()).toContain('步数 16 / 16');
  expect(seals().every((b) => b.props.disabled)).toBe(true);
  await click(button('撤销一步'));
  expect(seals().every((b) => !b.props.disabled)).toBe(true);
  expect(get).toHaveBeenCalledTimes(1);
  expect(post).not.toHaveBeenCalled();
});

test('双击确认只提交一次，结算战报展示实际修为和第五次道印', async () => {
  const get = mock(async () => ({ data: initial }));
  const post = mock(async () => response(done));
  const onRefresh = mock();
  await render({ get, post, onRefresh });
  choose(0, 1, 2);
  expect(content()).toContain('天劫归元');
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
    moves: [0, 1, 2],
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
  await click(button('刷新阵况'));
  await click(submit());
  await click(submit());
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0][1].moves).toEqual([]);
  expect(get).toHaveBeenCalledTimes(3);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(content()).toContain('战报 · 0 步');
  expect(content()).toContain('实收灵石 12');
});

test('拒绝损坏的快照和回退的进度，不接受与提交手顺不同的战报', async () => {
  expect(validWardView({ ...initial, initial: [0, 1] })).toBe(false);
  expect(validWardView({ ...initial, day: '2026-02-30' })).toBe(false);
  expect(validWardView({ ...initial, par: 7 })).toBe(false);
  expect(validWardView(initial, done)).toBe(false);
  expect(validWardView({ ...done, milestones: initial.milestones })).toBe(
    false,
  );
  expect(validWardView({ ...done, reward: { ...done.reward, exp: 31 } })).toBe(
    false,
  );
  expect(validWardView({ ...done, steps: 4 })).toBe(false);
  expect(
    validWardView({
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
  expect(phases()).toEqual([]);
  await click(button('刷新阵况'));
  choose(2);
  await click(submit());
  await click(submit());
  expect(content()).toContain('暂时无法确认阵况');
  expect(phases()).toEqual([3, 2, 3, 0]);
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
          key: 'wendao:tribulation-ward:41',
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
    expect(phases()).toEqual([]);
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
    choose(0, 1, 2);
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
    expect(phases()).toEqual(initial.initial);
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
  choose(0, 1, 2);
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

test('拒绝不可能的相位、最短步数和战报，以及换日后改写或丢失的昨日战报', () => {
  const fallback = {
    ...done,
    tier: 'steady',
    steps: 1,
    final: [0, 3, 2, 3],
    reward: { stone: 12, ore: 6, exp: 10 },
  };
  expect(validWardView(fallback)).toBe(true);
  expect(validWardView({ ...initial, par: 4 })).toBe(false);
  expect(validWardView({ ...initial, initial: [1, 1, 0, 0] }, initial)).toBe(
    false,
  );
  expect(validWardView({ ...fallback, steps: 2 })).toBe(false);
  expect(validWardView({ ...fallback, final: initial.initial })).toBe(false);
  const next = {
    ...initial,
    day: '2026-12-26',
    solves: 5,
    milestones: milestones(5),
    history: done,
  };
  expect(validWardView(next, done)).toBe(true);
  expect(validWardView({ ...next, history: fallback }, done)).toBe(false);
  expect(validWardView({ ...next, history: undefined }, done)).toBe(false);
  expect(validWardView({ ...next, history: fallback }, next)).toBe(false);
  expect(validWardView({ ...done, day: next.day }, done)).toBe(false);
  expect(validWardView({ ...done, day: next.day, solves: 7 }, done)).toBe(
    false,
  );
});

test('折叠重开、重连和跨日异常回读都不能抹去已确认的定阵实收', async () => {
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
    choose(0, 1, 2);
    await click(submit());
    await click(submit());
    await click(toggle());
    await act(async () => events.dispatchEvent(new Event('online')));
    expect(get).toHaveBeenCalledTimes(1);
    await click(toggle());
    expect(content()).toContain('2026-12-25 战报');
    expect(content()).toContain('修为 0.25');
    expect(content()).toContain('暂时无法确认阵况');
    await act(async () => events.dispatchEvent(new Event('online')));
    expect(content()).toContain('2026-12-25 战报');
    await click(button('刷新阵况'));
    expect(content()).not.toContain('暂时无法确认阵况');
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
    choose(0, 1, 2);
    await click(submit());
    act(() => {
      submit().props.onClick();
    });
    id = 42;
    await render({ get, post, onRefresh }, true, id);
    expect(post.mock.calls[0][2].signal.aborted).toBe(true);
    await act(async () => request.resolve(response(done)));
    expect(phases()).toEqual(initial.initial);
    expect(content()).not.toContain('战报');
    expect(get).toHaveBeenCalledTimes(2);
    expect(onRefresh).not.toHaveBeenCalled();
  } finally {
    if (storage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = storage;
  }
});

test('休眠跨日后另一标签页已定阵，角色校准失败时保留战报且可重试', async () => {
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
  await click(button('刷新阵况'));
  expect(onRefresh).toHaveBeenCalledTimes(2);
  expect(content()).not.toContain('同步失败，请重试');
  expect(content()).toContain('2026-12-26 战报');
  expect(post).not.toHaveBeenCalled();
});

test('四象定阵收到 401 立即失效，不再补读或同步主角', async () => {
  const get = mock(async () => ({ data: initial }));
  const post = mock(async () => {
    throw Object.assign(new Error('unauthorized'), {
      response: { status: 401 },
    });
  });
  const onRefresh = mock();
  await render({ get, post, onRefresh });
  await click(submit());
  await click(submit());
  expect(content()).toContain('登录已过期，请重新登录');
  expect(post.mock.calls[0][2].signal.aborted).toBe(true);
  expect(get).toHaveBeenCalledTimes(1);
  expect(onRefresh).not.toHaveBeenCalled();
  expect(tree.root.findAllByType('button')).toHaveLength(1);
});

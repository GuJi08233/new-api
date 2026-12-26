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
import en from '../../../../i18n/locales/en.json';
import { UserContext } from '../../../../context/User';
import BeastLureCard from './BeastLureCard';

const i18n = i18next.createInstance();
const path = '/api/game/wendao/beast-lure';
const day = '2026-12-25';
const recipe = [0, 1, 2, 3];
const milestones = (solves) =>
  [1, 5, 15].map((at) => ({ at, lit: solves >= at }));
const initial = {
  day,
  done: false,
  solves: 4,
  milestones: milestones(4),
  probes: [],
};
const clue = { recipe, exact: 1, misplaced: 2, matched: false };
const probed = { ...initial, probes: [clue] };
const done = {
  day,
  done: true,
  solves: 5,
  milestones: milestones(5),
  probes: [],
  tier: 'refined',
  reward: { stone: 24, herb: 12, exp: 0.25 },
};
let tree;

beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en }, initImmediate: false }),
);
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

const byClass = (className) => tree.root.findByProps({ className });
const toggle = () => byClass('wd-lure-toggle');
const tiles = () => byClass('wd-lure-tiles').findAllByType('button');
const slots = () => byClass('wd-lure-tray').findAllByType('button');
const actions = () => byClass('wd-lure-actions').findAllByType('button');
const content = () => JSON.stringify(tree.toJSON());
const choose = (...indices) =>
  act(() => {
    for (const i of indices) tiles()[i].props.onClick();
  });
const click = async (button) =>
  act(async () => {
    await button.props.onClick();
  });
const ok = (data) => ({ data });
const response = (result) => ok({ beast_lure_result: result });

async function render(props, open = true, userId) {
  const card = (
    <I18nextProvider i18n={i18n}>
      <UserContext.Provider
        value={userId === undefined ? [] : [{ user: { id: userId } }]}
      >
        <BeastLureCard {...props} />
      </UserContext.Provider>
    </I18nextProvider>
  );
  await act(async () => {
    if (tree) tree.update(card);
    else tree = create(card);
  });
  if (open && !toggle().props['aria-expanded']) await click(toggle());
}

test('折叠零读盘，四槽按顺序装填，玉牌与食槽均可移除，清空不发请求', async () => {
  const get = mock(async () => ok(initial));
  const post = mock();
  await render({ get, post, solves: 4 }, false);
  expect(toggle().props['aria-expanded']).toBe(false);
  expect(content()).toContain('4 sealed');
  expect(get).not.toHaveBeenCalled();
  expect(tree.root.findAllByType('button')).toHaveLength(1);
  await click(toggle());
  expect(get.mock.calls[0][0]).toBe(path);
  expect(slots()).toHaveLength(4);
  expect(tiles()).toHaveLength(5);
  expect(
    tiles().every(
      (tile) => tile.findByType('svg') && tile.findByType('span').children[0],
    ),
  ).toBe(true);
  expect(slots()[0].props['aria-label']).toBe('Slot 1, empty');
  choose(2, 0, 4);
  expect(actions().every((b) => b.props.disabled)).toBe(true);
  choose(1);
  expect(slots().map((b) => b.props['data-element'])).toEqual([2, 0, 4, 1]);
  expect(tiles()[3].props.disabled).toBe(true);
  expect(tiles()[2].props['aria-pressed']).toBe(true);
  expect(slots()[0].props['aria-label']).toBe('Remove Water from slot 1');
  choose(0);
  await click(slots()[1]);
  expect(slots().map((b) => b.props['data-element'])).toEqual([
    2,
    1,
    undefined,
    undefined,
  ]);
  await click(byClass('wd-lure-clear'));
  expect(slots().every((b) => b.props.disabled)).toBe(true);
  await click(toggle());
  expect(get.mock.calls[0][2].signal.aborted).toBe(true);
  expect(tree.root.findAllByType('button')).toHaveLength(1);
  expect(post).not.toHaveBeenCalled();
  expect(get).toHaveBeenCalledTimes(1);
});

test('三次试投反馈，命中不自动定契，双击只发一次，战报保留实收和永久印记', async () => {
  const get = mock(async () => ok(initial));
  const onRefresh = mock(async () => true);
  const post = mock(async () => response(probed));
  await render({ get, post, onRefresh });
  choose(...recipe);
  const probe = actions()[0].props.onClick;
  await act(async () => {
    await Promise.all([probe(), probe()]);
  });
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0][0]).toBe(path + '/probe');
  expect(post.mock.calls[0][1]).toEqual({
    recipe,
    request_id: 'lure:' + day + ':probe:0:0123',
    expected_day: day,
  });
  expect(content()).toContain('Exact 1 · Misplaced 2');
  expect(content()).toContain('Gold → Wood → Water → Fire');
  const second = { ...initial, probes: [clue, clue] };
  post.mockResolvedValueOnce(response(second));
  await click(actions()[0]);
  expect(post.mock.calls[1][1].request_id).not.toBe(
    post.mock.calls[0][1].request_id,
  );
  await click(byClass('wd-lure-clear'));
  choose(0, 2, 4, 1);
  const hit = { recipe: [0, 2, 4, 1], exact: 4, misplaced: 0, matched: true };
  post.mockResolvedValueOnce(
    response({ ...initial, probes: [clue, clue, hit] }),
  );
  await click(actions()[0]);
  expect(content()).toContain('All four match!');
  expect(actions()[0].props.disabled).toBe(true);
  expect(actions()[1].props.disabled).toBe(false);
  expect(onRefresh).not.toHaveBeenCalled();
  const pending = Promise.withResolvers();
  post.mockReturnValueOnce(pending.promise);
  const settle = actions()[1].props.onClick;
  act(() => {
    settle();
    settle();
  });
  expect(actions().every((b) => b.props.disabled)).toBe(true);
  expect(tiles().every((b) => b.props.disabled)).toBe(true);
  expect(post).toHaveBeenCalledTimes(4);
  expect(post.mock.calls[3][0]).toBe(path + '/settle');
  expect(post.mock.calls[3][1].recipe).toEqual(hit.recipe);
  await act(async () =>
    pending.resolve(
      response({
        ...done,
        tier: 'supreme',
        reward: { stone: 36, herb: 18, exp: 30 },
      }),
    ),
  );
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(content()).toContain('In perfect harmony');
  expect(content()).toContain('36 spirit stones');
  expect(content()).not.toContain('Misplaced');
  expect(tree.root.findAllByProps({ 'data-lit': true })).toHaveLength(2);
  expect(tree.root.findAllByType('button')).toHaveLength(1);
});

test('可直接定契，回包丢失只回读，补同步不重复发奖', async () => {
  const get = mock(async () => ok(done)).mockResolvedValueOnce(ok(initial));
  const post = mock(async () => {
    throw new Error('offline');
  });
  const onRefresh = mock(async () => true).mockResolvedValueOnce(false);
  await render({ get, post, onRefresh });
  choose(...recipe);
  await click(actions()[1]);
  expect(post.mock.calls[0][0]).toBe(path + '/settle');
  expect(content()).toContain('Growing trust');
  expect(content()).toContain('0.25 cultivation XP');
  expect(get).toHaveBeenCalledTimes(2);
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
  await click(byClass('wd-lure-session').findByType('button'));
  expect(onRefresh).toHaveBeenCalledTimes(2);
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  expect(post).toHaveBeenCalledTimes(1);
});

test('满包、忙碌统一禁止两种动作，恢复后可重试未确认的原编号', async () => {
  const get = mock(async () => ok(initial)).mockResolvedValueOnce(
    ok({ ...initial, full: true }),
  );
  const post = mock(async () => ({ network: true }));
  await render({ get, post });
  choose(...recipe);
  expect(content()).toContain('Make room');
  expect(actions().every((b) => b.props.disabled)).toBe(true);
  const refresh = tree.root
    .findAllByType('button')
    .find((b) => b.children[0] === 'Refresh tray');
  await click(refresh);
  await render({ get, post, busy: true });
  expect(actions().every((b) => b.props.disabled)).toBe(true);
  await render({ get, post, busy: false });
  await click(actions()[0]);
  expect(content()).toContain('Refresh and try again');
  post.mockResolvedValueOnce(response(probed));
  await click(actions()[0]);
  expect(post.mock.calls[1][1]).toEqual(post.mock.calls[0][1]);
  expect(content()).toContain('Trials 1 / 3');
});

test.each([
  null,
  { ...initial, day: '2026-02-30' },
  { ...initial, probes: [{ ...clue, recipe: [0, 1, 2, 2] }] },
  { ...initial, probes: [{ ...clue, matched: true }] },
  { ...initial, probes: [clue, clue, clue, clue] },
  { ...done, reward: { ...done.reward, exp: 21 } },
  { ...done, milestones: initial.milestones },
  { ...done, probes: [clue] },
])('拒绝残缺或矛盾战报 %j', async (value) => {
  await render({ get: async () => ok(value) });
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
  expect(content()).not.toContain('spirit stones');
  expect(content()).not.toContain('Try bait');
});

test('折叠取消在途写入，旧回包不覆盖新食盒', async () => {
  const request = Promise.withResolvers();
  const get = mock(async () => ok(initial));
  const post = mock(() => request.promise);
  const onRefresh = mock();
  await render({ get, post, onRefresh });
  choose(...recipe);
  act(() => {
    actions()[1].props.onClick();
  });
  await click(toggle());
  expect(post.mock.calls[0][2].signal.aborted).toBe(true);
  await click(toggle());
  await act(async () => request.resolve(response(done)));
  expect(content()).not.toContain('Growing trust');
  expect(onRefresh).not.toHaveBeenCalled();
  expect(get).toHaveBeenCalledTimes(2);
});

test('UTC 换日丢弃旧草稿和延迟返回的试投', async () => {
  const clock = spyOn(Date, 'now').mockReturnValue(
    Date.parse(day + 'T23:59:59Z'),
  );
  const previous = globalThis.document;
  const doc = new EventTarget();
  globalThis.document = doc;
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const get = mock(async () =>
    ok({ ...initial, day: '2026-12-26' }),
  ).mockResolvedValueOnce(ok(initial));
  try {
    await render({ get, post });
    choose(...recipe);
    act(() => {
      actions()[0].props.onClick();
    });
    clock.mockReturnValue(Date.parse('2026-12-26T00:00:01Z'));
    await act(async () => {
      doc.dispatchEvent(new Event('visibilitychange'));
    });
    expect(post.mock.calls[0][2].signal.aborted).toBe(true);
    await act(async () => request.resolve(response(probed)));
    expect(get).toHaveBeenCalledTimes(2);
    expect(slots().every((b) => b.props.disabled)).toBe(true);
    expect(content()).toContain('Trials 0 / 3');
  } finally {
    act(() => tree.unmount());
    clock.mockRestore();
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test('服务端只重放旧试投时回读当前状态，不重新开放已结算的食盒', async () => {
  const get = mock(async () => ok(done)).mockResolvedValueOnce(ok(initial));
  const post = mock(async () =>
    ok({ beast_lure_result: probed, replayed: true }),
  );
  await render({ get, post });
  choose(...recipe);
  await click(actions()[0]);
  expect(get).toHaveBeenCalledTimes(2);
  expect(content()).toContain('Growing trust');
  expect(content()).not.toContain('Misplaced');
});

test('拒绝与已确认的试投记录矛盾的响应和补读', async () => {
  const conflict = { ...initial, probes: [{ ...clue, exact: 2 }, clue] };
  const get = mock(async () => ok(conflict)).mockResolvedValueOnce(ok(probed));
  const post = mock(async () => response(conflict));
  await render({ get, post });
  choose(...recipe);
  await click(actions()[0]);
  expect(content()).toContain('Trials 1 / 3');
  expect(content()).toContain('Refresh and try again');
  expect(content()).not.toContain('Exact 2');
});

test('切换账号清空草稿、取消在途定契，新账号不得继承旧账号的待同步标记', async () => {
  const storage = globalThis.localStorage;
  let owner = 41;
  globalThis.localStorage = {
    getItem: () => JSON.stringify({ id: owner }),
  };
  const request = Promise.withResolvers();
  const get = mock(async () => ok(done)).mockResolvedValueOnce(ok(initial));
  const post = mock(() => request.promise);
  const onRefresh = mock();
  const props = { get, post, onRefresh };
  try {
    await render(props, true, owner);
    choose(...recipe);
    const settle = actions()[1].props.onClick;
    act(() => {
      settle();
    });
    owner = 42;
    await render(props, false, owner);
    expect(post.mock.calls[0][2].signal.aborted).toBe(true);
    expect(toggle().props['aria-expanded']).toBe(false);
    await click(toggle());
    await act(async () => {
      request.resolve(
        response({
          ...done,
          tier: 'steady',
          reward: { stone: 12, herb: 6, exp: 0 },
        }),
      );
      await settle();
    });
    expect(content()).toContain('Growing trust');
    expect(onRefresh).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(1);
    await render(props, false, null);
    expect(tree.root.findAllByType('button')).toHaveLength(0);
    expect(get.mock.calls[1][2].signal.aborted).toBe(true);
  } finally {
    if (storage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = storage;
  }
});

test('另一标签页更换登录账号时阻止旧食盒提交，卸载后不再补读', async () => {
  const storage = globalThis.localStorage;
  const win = globalThis.window;
  const events = new EventTarget();
  globalThis.window = events;
  let owner = 41;
  globalThis.localStorage = {
    getItem: () => JSON.stringify({ id: owner }),
  };
  const get = mock(async () => ok(initial));
  const post = mock(async () => response(done));
  const onRefresh = mock();
  try {
    await render({ get, post, onRefresh }, true, owner);
    choose(...recipe);
    const settle = actions()[1].props.onClick;
    owner = 42;
    // storage 事件可能比点击晚到，API 拦截器已开始读取新用户。
    await act(async () => {
      await settle();
    });
    expect(post).not.toHaveBeenCalled();
    act(() =>
      events.dispatchEvent(
        Object.assign(new Event('storage'), { key: 'user' }),
      ),
    );
    expect(get.mock.calls[0][2].signal.aborted).toBe(true);
    expect(content()).not.toContain('Seal pact');
    expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
    act(() => tree.unmount());
    events.dispatchEvent(new Event('online'));
    await settle();
    expect(get).toHaveBeenCalledTimes(1);
    expect(post).not.toHaveBeenCalled();
    expect(onRefresh).not.toHaveBeenCalled();
  } finally {
    if (storage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = storage;
    if (win === undefined) delete globalThis.window;
    else globalThis.window = win;
  }
});

test('定契后重新同步不得退回同日未定契或改写已确认的战报', async () => {
  const get = mock(async () => ok(done)).mockResolvedValueOnce(ok(initial));
  const post = mock(async () => response(done));
  const onRefresh = mock(async () => false);
  await render({ get, post, onRefresh });
  choose(...recipe);
  await click(actions()[1]);
  expect(content()).toContain('Growing trust');
  get.mockResolvedValueOnce(
    ok({
      ...done,
      tier: 'steady',
      reward: { stone: 12, herb: 6, exp: 0 },
    }),
  );
  await click(byClass('wd-lure-session').findByType('button'));
  expect(content()).toContain('Growing trust');
  await render({ get: async () => ok(initial), post, onRefresh });
  expect(content()).toContain('Growing trust');
  expect(content()).not.toContain('Seal pact');
  expect(post).toHaveBeenCalledTimes(1);
});

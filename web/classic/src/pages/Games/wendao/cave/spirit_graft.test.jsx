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
import SpiritGraftCard from './SpiritGraftCard';

const i18n = i18next.createInstance();
const path = '/api/game/wendao/spirit-graft';
const initial = {
  day: '2026-12-25',
  initial: [11, 11, 13, 7, 12, 10, 1, 10, 8],
  par: 4,
  done: false,
  solves: 2,
  milestones: [3, 10, 25].map((at) => ({ at, lit: false })),
};
const goal = [7, 11, 13, 7, 12, 5, 1, 5, 1];
const done = {
  ...initial,
  done: true,
  solves: 3,
  moves: [7, 0, 5, 8],
  reference_moves: [0, 5, 7, 8],
  tier: 'supreme',
  reward: { stone: 36, herb: 18, qi: 1 },
  milestones: [3, 10, 25].map((at) => ({ at, lit: at === 3 })),
};
const next = {
  ...initial,
  day: '2026-12-26',
  initial: [7, 13, 13, 7, 12, 10, 1, 10, 8],
};
const success = { data: { spirit_graft_result: done } };
const originalWindow = globalThis.window;
let tree;

beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en }, initImmediate: false }),
);
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
});

async function render(props) {
  const card = (
    <I18nextProvider i18n={i18n}>
      <SpiritGraftCard utcDay={initial.day} {...props} />
    </I18nextProvider>
  );
  await act(async () => {
    if (tree) tree.update(card);
    else tree = create(card);
  });
}

const nodes = () =>
  tree.root.findByProps({ className: 'wd-graft-grid' }).findAllByType('button');
const board = () => nodes().map((node) => node.props['data-mask']);
const wet = () => nodes().filter((node) => node.props['data-fed']).length;
const fruits = () => tree.root.findAllByProps({ 'data-fruit': true }).length;
const tools = () =>
  tree.root
    .findByProps({ className: 'wd-graft-tools' })
    .findAllByType('button');
const submit = () => tree.root.findByProps({ className: 'wd-graft-submit' });
const content = () => JSON.stringify(tree.toJSON());
const play = (...moves) =>
  act(() => {
    for (const i of moves) nodes()[i].props.onClick();
  });

test('主根双向导流，三果全亮仍须九格闭合，撤销和重置不发请求', async () => {
  const get = mock(async () => ({
    data: {
      ...initial,
      reference_moves: done.reference_moves,
      reward: done.reward,
      tier: done.tier,
    },
  }));
  const post = mock();
  await render({ get, post });
  expect(get.mock.calls[0][0]).toBe(path);
  expect(board()).toEqual(initial.initial);
  expect(wet()).toBe(0);
  expect(fruits()).toBe(0);
  expect(content()).not.toContain('Shortest sequence');
  expect(content()).not.toContain('Spirit herbs');
  expect(content()).not.toContain('Boughs laden');
  expect(nodes()[7].props['aria-label']).toContain('Straight branch');
  play(7);
  expect(wet()).toBe(4);
  expect(fruits()).toBe(0);
  play(0, 5);
  expect(wet()).toBe(8);
  expect(fruits()).toBe(3);
  expect(submit().props.disabled).toBe(true);
  play(8);
  expect(board()).toEqual(goal);
  expect(wet()).toBe(9);
  expect(submit().props.disabled).toBe(false);
  act(() => tools()[0].props.onClick());
  expect(wet()).toBe(8);
  act(() => tools()[1].props.onClick());
  expect(board()).toEqual(initial.initial);
  play(...Array(27).fill(8));
  expect(board()).toEqual(initial.initial);
  expect(content()).toContain('Moves 24/24');
  expect(nodes().every((b) => b.props.disabled)).toBe(true);
  expect(tools()[0].props.disabled).toBe(false);
  expect(post).not.toHaveBeenCalled();
  expect(get).toHaveBeenCalledTimes(1);
});

test.each([
  [[], 'supreme', 36, 'Boughs laden with fruit'],
  [[5, 5], 'fine', 24, 'Flourishing branches'],
  [[2, 2, 2, 2], 'plain', 12, 'First sprouts'],
  [Array(20).fill(3), 'plain', 12, 'First sprouts'],
])(
  '附加手顺 %j，双击只结算一次并显示最短手顺、实收、道印',
  async (extra, tier, stone, label) => {
    const request = Promise.withResolvers();
    const post = mock(() => request.promise);
    const onRefresh = mock();
    await render({ get: async () => ({ data: initial }), post, onRefresh });
    const moves = [...done.moves, ...extra];
    play(...moves);
    expect(submit().props.disabled).toBe(false);
    const click = submit().props.onClick;
    act(() => {
      click();
      click();
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe(path + '/settle');
    expect(post.mock.calls[0][1]).toEqual({
      expected_day: initial.day,
      moves,
      request_id: 'graft:' + initial.day + ':' + moves.join(''),
    });
    expect(nodes()[0].props.disabled).toBe(true);
    await act(async () =>
      request.resolve({
        data: {
          spirit_graft_result: {
            ...done,
            moves,
            tier,
            reward: { stone, herb: stone / 2, qi: 1 },
          },
        },
      }),
    );
    expect(content()).toContain('8 → 1 → 6 → 9');
    expect(content()).toContain('Shortest sequence · 1 → 6 → 8 → 9');
    expect(content()).toContain(label);
    expect(content()).toContain('Spirit stones +' + stone);
    expect(content()).toContain('Spirit herbs +' + stone / 2);
    expect(tree.root.findAllByProps({ 'data-lit': true })).toHaveLength(1);
    expect(
      tree.root.findAllByProps({ className: 'wd-graft-submit' }),
    ).toHaveLength(0);
    expect(onRefresh).toHaveBeenCalledTimes(1);
  },
);

test('旧日、断枝、损坏的参考解、实收与品阶均不展示，重新读盘可恢复', async () => {
  for (const data of [
    { ...done, day: '2026-12-24' },
    { ...done, reference_moves: [7, 0, 5, 5] },
    { ...initial, initial: goal },
    { ...initial, par: 13 },
    { ...done, reward: { ...done.reward, herb: 100 } },
    { ...done, moves: [7, null, 5, 8] },
    { ...done, tier: 'plain', reward: { stone: 12, herb: 6, qi: 1 } },
  ]) {
    await render({ get: async () => ({ data }) });
    expect(content()).not.toContain('Shortest sequence');
    expect(content()).toContain('Result unconfirmed');
    expect(
      tree.root.findAllByProps({ className: 'wd-graft-grid' }),
    ).toHaveLength(0);
  }
  await render({ get: async () => ({ data: done }) });
  expect(board()).toEqual(goal);
  expect(content()).toContain('Shortest sequence');
});

test('断线先自动回拉，仍离线时保留手顺，恢复网络后无须重发领奖', async () => {
  globalThis.window = new EventTarget();
  const get = mock()
    .mockResolvedValueOnce({ data: initial })
    .mockImplementationOnce(async () => {
      throw new Error('offline');
    })
    .mockResolvedValueOnce({ data: done });
  const post = mock(async () => ({ network: true, error: 'offline' }));
  const onRefresh = mock();
  await render({ get, post, onRefresh });
  play(...done.moves);
  await act(async () => submit().props.onClick());
  expect(get).toHaveBeenCalledTimes(2);
  expect(content()).toContain('Result unconfirmed');
  expect(board()).toEqual(goal);
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  expect(get).toHaveBeenCalledTimes(3);
  expect(content()).toContain('Shortest sequence');
  expect(post).toHaveBeenCalledTimes(1);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  act(() => tree.unmount());
  window.dispatchEvent(new Event('online'));
  expect(get).toHaveBeenCalledTimes(3);
});

test('联网通知先于失败的回拉到达时仍会补查，不会重复提交', async () => {
  globalThis.window = new EventTarget();
  const inFlight = Promise.withResolvers();
  const get = mock()
    .mockResolvedValueOnce({ data: initial })
    .mockReturnValueOnce(inFlight.promise)
    .mockResolvedValueOnce({ data: done });
  const post = mock(async () => ({ network: true }));
  const onRefresh = mock();
  await render({ get, post, onRefresh });
  play(...done.moves);
  let submission;
  await act(async () => {
    submission = submit().props.onClick();
  });
  expect(get).toHaveBeenCalledTimes(2);
  await act(async () => {
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('online'));
    inFlight.reject(new Error('timed out'));
    await submission;
  });
  expect(get).toHaveBeenCalledTimes(3);
  expect(post).toHaveBeenCalledTimes(1);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(content()).toContain('Shortest sequence');
});

test('战报已确认但库房同步失败时，保留战报并在联网后只补同步', async () => {
  globalThis.window = new EventTarget();
  const get = mock()
    .mockResolvedValueOnce({ data: initial })
    .mockResolvedValue({ data: done });
  const post = mock(async () => success);
  const onRefresh = mock().mockResolvedValueOnce(false).mockResolvedValue(true);
  await render({ get, post, onRefresh });
  play(...done.moves);
  await act(async () => submit().props.onClick());
  expect(content()).toContain('Shortest sequence');
  expect(content()).toContain('Sync failed');
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  expect(onRefresh).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
  expect(content()).not.toContain('Sync failed');
  expect(content()).toContain('Shortest sequence');
});

test('回拉未结算时允许原编号重试，背包与忙碌状态阻止提交', async () => {
  const get = mock()
    .mockResolvedValueOnce({ data: { ...initial, full: true } })
    .mockResolvedValue({ data: initial });
  const post = mock()
    .mockImplementationOnce(async () => {
      throw new Error('lost');
    })
    .mockResolvedValueOnce(success);
  await render({ get, post });
  play(...done.moves);
  expect(submit().props.disabled).toBe(true);
  expect(content()).toContain('Make room');
  const refresh = tree.root
    .findAllByType('button')
    .find((b) => b.children[0] === 'Refresh today’s report');
  await act(async () => refresh.props.onClick());
  await render({ get, post, busy: true });
  expect(submit().props.disabled).toBe(true);
  await render({ get, post, busy: false });
  expect(submit().props.disabled).toBe(false);
  await act(async () => submit().props.onClick());
  expect(board()).toEqual(goal);
  await act(async () => submit().props.onClick());
  expect(post.mock.calls[0][1]).toEqual(post.mock.calls[1][1]);
  expect(content()).toContain('Shortest sequence');
});

test('补齐快照中的当天时钟，不清空已经预演的手顺', async () => {
  const get = mock(async () => ({ data: initial }));
  await render({ get, utcDay: '' });
  play(7);
  await render({ get, utcDay: initial.day });
  expect(content()).toContain('Moves 1/24');
  play(0, 5, 8);
  expect(submit().props.disabled).toBe(false);
});

test('跨日后旧 POST 和旧 GET 均无法覆盖新盘，旧战报不能闪回', async () => {
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const onRefresh = mock();
  const get = mock()
    .mockResolvedValueOnce({ data: initial })
    .mockResolvedValue({ data: next });
  await render({ get, post, onRefresh });
  play(...done.moves);
  act(() => {
    submit().props.onClick();
  });
  await render({ get, post, onRefresh, utcDay: next.day });
  expect(board()).toEqual(next.initial);
  expect(content()).toContain('Moves 0/24');
  await act(async () => request.resolve(success));
  expect(content()).not.toContain('Shortest sequence');
  expect(onRefresh).not.toHaveBeenCalled();
  expect(board()).toEqual(next.initial);
  // 迟到的父级快照不能让日期回退，也不能丢掉新盘预演。
  play(1);
  const draft = board();
  await render({ get, post, onRefresh, utcDay: initial.day });
  expect(board()).toEqual(draft);
  expect(get).toHaveBeenCalledTimes(2);
  act(() => tree.unmount());
  tree = null;
  const late = Promise.withResolvers();
  const read = mock()
    .mockReturnValueOnce(late.promise)
    .mockResolvedValue({ data: next });
  await render({ get: read, post });
  await render({ get: read, post, utcDay: next.day });
  expect(read.mock.calls[0][2].signal.aborted).toBe(true);
  await act(async () => late.resolve({ data: done }));
  expect(board()).toEqual(next.initial);
  expect(content()).not.toContain('Shortest sequence');
});

test('组件卸载后丢弃迟到结算，不再回拉或刷新主角', async () => {
  const request = Promise.withResolvers();
  const get = mock(async () => ({ data: initial }));
  const onRefresh = mock();
  const post = mock(() => request.promise);
  await render({ get, post, onRefresh });
  play(...done.moves);
  act(() => {
    submit().props.onClick();
  });
  act(() => tree.unmount());
  expect(post.mock.calls[0][2].signal.aborted).toBe(true);
  await act(async () => request.resolve(success));
  expect(onRefresh).not.toHaveBeenCalled();
  expect(get).toHaveBeenCalledTimes(1);
});

test('后台暂停定时器时，先到的昨日结算不得闪现，恢复可见立即换盘', async () => {
  const originalDocument = globalThis.document;
  const clock = spyOn(Date, 'now').mockReturnValue(
    Date.parse('2026-12-25T23:59:00Z'),
  );
  globalThis.document = new EventTarget();
  try {
    const request = Promise.withResolvers();
    const onRefresh = mock();
    const get = mock()
      .mockResolvedValueOnce({ data: initial })
      .mockResolvedValue({ data: next });
    await render({ get, post: () => request.promise, onRefresh });
    play(...done.moves);
    act(() => {
      submit().props.onClick();
    });
    clock.mockReturnValue(Date.parse('2026-12-26T00:01:00Z'));
    await act(async () => request.resolve(success));
    expect(content()).not.toContain('Shortest sequence');
    expect(onRefresh).not.toHaveBeenCalled();
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(board()).toEqual(next.initial);
    expect(get).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    tree = null;
    clock.mockRestore();
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

test('POST 战报手顺不符时先回拉，不展示他次结果，不自动重发', async () => {
  const get = mock(async () => ({ data: initial }));
  const post = mock(async () => ({
    data: {
      spirit_graft_result: { ...done, moves: done.reference_moves },
    },
  }));
  const onRefresh = mock();
  await render({ get, post, onRefresh });
  play(...done.moves);
  await act(async () => submit().props.onClick());
  expect(content()).not.toContain('Shortest sequence');
  expect(content()).toContain('Result unconfirmed');
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
  expect(onRefresh).not.toHaveBeenCalled();
  expect(board()).toEqual(goal);
  expect(submit().props.disabled).toBe(false);
});

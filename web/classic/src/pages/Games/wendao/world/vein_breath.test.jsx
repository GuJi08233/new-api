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
import VeinBreathCard from './VeinBreathCard';

const i18n = i18next.createInstance();
const path = '/api/game/wendao/vein-breath';
const initial = {
  day: '2026-12-25',
  initial: [0, 2, 1, 2, 1],
  par: 2,
  done: false,
  solves: 2,
  milestones: [3, 10, 25].map((at) => ({ at, lit: false })),
};
const done = {
  ...initial,
  done: true,
  solves: 3,
  moves: [0, 1],
  reference_moves: [1, 0],
  tier: 'supreme',
  reward: { stone: 48, exp: 36, qi: 1 },
  milestones: [3, 10, 25].map((at) => ({ at, lit: at === 3 })),
};
const next = { ...initial, day: '2026-12-26', initial: [2, 1, 2, 1, 0] };
const success = { data: { vein_breath_result: done } };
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
      <VeinBreathCard utcDay={initial.day} {...props} />
    </I18nextProvider>
  );
  await act(async () => {
    if (tree) tree.update(card);
    else tree = create(card);
  });
}

const nodes = () =>
  tree.root
    .findByProps({ className: 'wd-breath-ring' })
    .findAllByType('button');
const board = () => nodes().map((node) => node.props['data-pressure']);
const tools = () =>
  tree.root
    .findByProps({ className: 'wd-breath-tools' })
    .findAllByType('button');
const submit = () => tree.root.findByProps({ className: 'wd-breath-submit' });
const content = () => JSON.stringify(tree.toJSON());
const play = (...moves) =>
  act(() => {
    for (const i of moves) nodes()[i].props.onClick();
  });

test('五行环实时预演、环尾回绕与撤销清空均不发请求，十步封顶', async () => {
  const get = mock(async () => ({
    data: {
      ...initial,
      reference_moves: [1, 0],
      reward: done.reward,
      tier: 'supreme',
    },
  }));
  const post = mock();
  await render({ get, post });
  expect(get.mock.calls[0][0]).toBe(path);
  expect(board()).toEqual(initial.initial);
  expect(nodes()[0].props['aria-label']).toBe('Metal node · Pressure 0 (Low)');
  expect(content()).not.toContain('Shortest sequence');
  expect(content()).not.toContain('Supreme · Perfect circulation');
  expect(content()).not.toContain('Wood → Metal');
  expect(content()).toContain('3 extra moves earn Fine');
  expect(content()).not.toContain('Spirit stones');
  expect(submit().props.disabled).toBe(true);
  play(4);
  expect(board()).toEqual([1, 1, 1, 2, 2]);
  act(() => tools()[0].props.onClick());
  expect(board()).toEqual(initial.initial);
  play(0);
  expect(board()).toEqual([1, 0, 0, 2, 1]);
  play(1);
  expect(content()).toContain('Moves 2/10 · Best 2');
  expect(board()).toEqual([1, 1, 1, 1, 1]);
  expect(submit().props.disabled).toBe(false);
  act(() => tools()[1].props.onClick());
  expect(board()).toEqual(initial.initial);
  play(...Array(11).fill(2));
  expect(content()).toContain('Moves 10/10');
  expect(nodes().every((n) => n.props.disabled)).toBe(true);
  expect(tools()[0].props.disabled).toBe(false);
  expect(post).not.toHaveBeenCalled();
  expect(get).toHaveBeenCalledTimes(1);
});

test.each([
  [2, [0, 2, 1, 2, 1]],
  [3, [0, 2, 0, 1, 2]],
  [4, [1, 2, 0, 0, 1]],
])('最短 %i 步的盘面，三档均可预演、提交和显示实收', async (par, cells) => {
  const shortest = [0, 1, 2, 3].slice(0, par);
  const puzzle = { ...initial, initial: cells, par };
  for (const [extra, tier, stone, exp, grade] of [
    [0, 'supreme', 48, 36, 'Supreme · Perfect circulation'],
    [3, 'fine', 32, 24, 'Fine · Flowing breath'],
    [6, 'plain', 16, 12, 'Common · First steps'],
  ]) {
    const moves = [...Array(extra).fill(4), ...shortest];
    const report = {
      ...done,
      initial: cells,
      par,
      moves,
      reference_moves: shortest,
      tier,
      reward: { stone, exp, qi: 1 },
    };
    const get = mock(async () => ({ data: puzzle }));
    const post = mock(async () => ({ data: { vein_breath_result: report } }));
    await render({ get, post });
    play(...moves);
    expect(board()).toEqual([1, 1, 1, 1, 1]);
    expect(submit().props.disabled).toBe(false);
    await act(async () => submit().props.onClick());
    expect(post.mock.calls[0][1].moves).toEqual(moves);
    expect(content()).toContain(grade);
    expect(content()).toContain('Spirit stones +' + stone);
    expect(content()).toContain('Cultivation +' + exp);
    expect(get).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
    tree = null;
  }
});

test('双击仅送一次完整手顺，显示原手顺、参考解、实收和永久道印', async () => {
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const onRefresh = mock();
  await render({ get: async () => ({ data: initial }), post, onRefresh });
  play(0, 1);
  const click = submit().props.onClick;
  act(() => {
    click();
    click();
  });
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0][0]).toBe(path + '/settle');
  expect(post.mock.calls[0][1]).toEqual({
    expected_day: initial.day,
    moves: [0, 1],
    request_id: 'vein:2026-12-25:01',
  });
  expect(nodes()[0].props.disabled).toBe(true);
  await act(async () => request.resolve(success));
  expect(content()).toContain('Metal → Wood');
  expect(content()).toContain('Shortest sequence · Wood → Metal');
  expect(content()).toContain('Supreme · Perfect circulation');
  expect(content()).toContain('Spirit stones +48');
  expect(tree.root.findAllByProps({ 'data-lit': true })).toHaveLength(1);
  expect(
    tree.root.findAllByProps({ className: 'wd-breath-submit' }),
  ).toHaveLength(0);
  expect(onRefresh).toHaveBeenCalledTimes(1);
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
  play(0, 1);
  await act(async () => submit().props.onClick());
  expect(get).toHaveBeenCalledTimes(2);
  expect(content()).toContain('Result unconfirmed');
  expect(board()).toEqual([1, 1, 1, 1, 1]);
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
  play(0, 1);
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
  play(0, 1);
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
  expect(board()).toEqual([1, 1, 1, 1, 1]);
  await act(async () => submit().props.onClick());
  expect(post.mock.calls[0][1]).toEqual(post.mock.calls[1][1]);
  expect(content()).toContain('Shortest sequence');
});

test('补齐快照中的当天时钟，不清空已经预演的手顺', async () => {
  const get = mock(async () => ({ data: initial }));
  await render({ get, utcDay: '' });
  play(0);
  await render({ get, utcDay: initial.day });
  expect(content()).toContain('Moves 1/10');
  play(1);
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
  play(0, 1);
  act(() => {
    submit().props.onClick();
  });
  await render({ get, post, onRefresh, utcDay: next.day });
  expect(board()).toEqual(next.initial);
  expect(content()).toContain('Moves 0/10');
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
  play(0, 1);
  act(() => {
    submit().props.onClick();
  });
  act(() => tree.unmount());
  expect(post.mock.calls[0][2].signal.aborted).toBe(true);
  await act(async () => request.resolve(success));
  expect(onRefresh).not.toHaveBeenCalled();
  expect(get).toHaveBeenCalledTimes(1);
});

test('拒绝过期响应和损坏的战报，重新读取后可恢复', async () => {
  for (const data of [
    { ...done, day: '2026-12-24' },
    { ...done, reference_moves: [4, 4] },
    { ...initial, initial: [1, 1, 1, 1, 1] },
    { ...initial, par: 5 },
    { ...done, reward: { ...done.reward, exp: 100 } },
    { ...done, moves: [1, null] },
    {
      ...done,
      moves: [0, 0, 0, 0, 1],
      tier: 'plain',
      reward: { stone: 16, exp: 12, qi: 1 },
    },
  ]) {
    await render({ get: async () => ({ data }) });
    expect(content()).not.toContain('Shortest sequence');
    expect(content()).toContain('Result unconfirmed');
    expect(
      tree.root.findAllByProps({ className: 'wd-breath-ring' }),
    ).toHaveLength(0);
  }
  await render({
    get: async () => ({
      data: {
        ...done,
        moves: [0, 0, 0, 0, 1, 2, 2, 2],
        tier: 'plain',
        reward: { stone: 16, qi: 1, exp: 0.001 },
      },
    }),
  });
  expect(content()).toContain('Common · First steps');
  expect(content()).toContain('Cultivation +0.001');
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
    play(0, 1);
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

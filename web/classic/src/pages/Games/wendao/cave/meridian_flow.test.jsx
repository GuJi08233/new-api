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
import MeridianFlowCard from './MeridianFlowCard';

const i18n = i18next.createInstance();
const board = {
  day: '2024-01-01',
  start: 4,
  weights: [1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 6, 1, 2],
  resonance: [6, 11],
  bonus: 3,
  good_score: 28,
  best_score: 33,
  solves: 0,
  milestones: [1, 3, 7, 15].map((at) => ({ at, lit: false })),
  done: false,
};
const best = [4, 1, 5, 3, 2, 6, 0, 7];
const perfect = {
  ...board,
  done: true,
  solves: 1,
  milestones: board.milestones.map(({ at }) => ({ at, lit: at === 1 })),
  path: best,
  reference_path: best,
  score: 33,
  min_score: 22,
  grade: 'supreme',
  reward: { stone: 60, ore: 18 },
};
const response = {
  meridian_flow_result: perfect,
  res: { stone: 80 },
  hero: { now: 1704067200 },
};
const tomorrow = { ...board, day: '2024-01-02' };
let tree;
const text = (node) =>
  typeof node === 'string' ? node : node.children.map(text).join('');
const nodes = () => tree.root.findAll((n) => n.props['data-node'] != null);
const tap = (i) =>
  act(() => {
    nodes()[i].props.onClick();
  });
const button = (label) =>
  tree.root.findAllByType('button').find((n) => text(n) === label);
const click = (label) =>
  act(async () => {
    const control = button(label);
    expect(control, label).toBeDefined();
    expect(control.props.disabled, label).toBeFalsy();
    await control.props.onClick();
  });
const card = (props) => (
  <I18nextProvider i18n={i18n}>
    <MeridianFlowCard {...props} />
  </I18nextProvider>
);
beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en }, initImmediate: false }),
);
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

async function openCard(options = {}) {
  const props = {
    load: mock(async () => ({ data: board })),
    settle: mock(async () => ({ data: response })),
    onUpdate: mock(() => {}),
    onRecover: mock(() => {}),
    ...options,
  };
  act(() => {
    tree = create(card(props));
  });
  const toggle = tree.root.findByProps({ className: 'wd-flow-toggle' });
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(props.load).not.toHaveBeenCalled();
  await act(async () => toggle.props.onClick());
  return props;
}

test('开盘只点亮起脉和合法下一步，菱形加分，点击上一脉与撤销、清空一致', async () => {
  const { load, settle } = await openCard();
  expect(nodes()).toHaveLength(8);
  expect(nodes()[4].props['aria-current']).toBe('step');
  expect(nodes()[4].props['aria-label']).toContain('Start');
  expect(
    nodes()
      .filter((n) => !n.props.disabled)
      .map((n) => n.props['data-node']),
  ).toEqual([1, 2]);
  expect(tree.root.findAllByType('line')).toHaveLength(14);
  expect(
    tree.root
      .findAllByType('line')
      .filter((n) => n.props.className.includes('is-tide'))
      .map((n) => n.props['data-edge']),
  ).toEqual([6, 11]);
  expect(nodes()[1].props['aria-label']).toContain('+4');
  expect(text(tree.root)).not.toContain('Optimal route');
  tap(7);
  expect(text(tree.root)).toContain('Flow 0');
  tap(1);
  expect(text(tree.root)).toContain('Flow 4');
  tap(4);
  expect(text(tree.root)).toContain('Flow 0');
  tap(1);
  tap(5);
  expect(nodes()[4].props.disabled).toBe(true);
  tap(4);
  expect(nodes()[5].props['aria-current']).toBe('step');
  await click('Undo');
  expect(nodes()[1].props['aria-current']).toBe('step');
  tap(0);
  tap(6);
  tap(2);
  expect(text(tree.root)).not.toContain('Dead end');
  tap(3);
  tap(7);
  expect(text(tree.root)).toContain('Dead end');
  expect(button('Submit route').props.disabled).toBe(true);
  await click('Reset');
  expect(button('Undo').props.disabled).toBe(true);
  expect(text(tree.root)).toContain('1/8');
  expect(load).toHaveBeenCalledTimes(1);
  expect(settle).not.toHaveBeenCalled();
});

test('双击只提交一次，成功回写实收、道印和最优路线，刷新不能重开终局', async () => {
  const deferred = Promise.withResolvers();
  const props = await openCard({ settle: mock(() => deferred.promise) });
  best.slice(1).forEach(tap);
  expect(text(tree.root)).toContain('Flow 33');
  const submit = button('Submit route').props.onClick;
  let pending;
  act(() => {
    pending = submit();
    submit();
  });
  expect(props.settle).toHaveBeenCalledTimes(1);
  expect(props.settle.mock.calls[0][0]).toEqual({
    expected_day: board.day,
    request_id: 'flow:2024-01-01:41532607',
    path: best,
  });
  expect(button('Undo').props.disabled).toBe(true);
  await act(async () => {
    deferred.resolve({ data: response });
    await pending;
  });
  expect(props.onUpdate).toHaveBeenCalledWith(response);
  expect(text(tree.root)).toContain('Supreme · Eightfold Mastery');
  expect(text(tree.root)).toContain('Spirit stones +60 · Dark iron +18');
  expect(text(tree.root)).toContain('Route scores today · 22–33');
  expect(text(tree.root)).toContain('Optimal route');
  expect(tree.root.findAllByProps({ className: 'is-lit' })).toHaveLength(1);
  await click('Refresh chart');
  expect(button('Submit route')).toBeUndefined();
  expect(nodes().every((n) => n.props.disabled)).toBe(true);
});

test.each([
  ['plain', [4, 1, 2, 6, 0, 7, 3, 5], 26, 18, 5],
  ['fine', [4, 1, 5, 3, 7, 0, 6, 2], 28, 36, 10],
])(
  '已结算 %s 允许在本人和最优路径之间切换',
  async (grade, path, score, stone, ore) => {
    const done = {
      ...board,
      done: true,
      path,
      grade,
      score,
      reward: { stone, ore },
      reference_path: best,
    };
    await openCard({ load: mock(async () => ({ data: done })) });
    expect(text(tree.root)).toContain('Flow ' + score);
    await click('Show optimal route');
    expect(nodes()[7].props['aria-current']).toBe('step');
    expect(text(tree.root)).toContain('Flow 33');
    await click('Show my route');
    expect(nodes()[path.at(-1)].props['aria-current']).toBe('step');
    expect(text(tree.root)).toContain('Flow ' + score);
  },
);

test('战斗时可试走但不可提交，外部忙碌时冻结草稿', async () => {
  const props = await openCard({ inBattle: true });
  best.slice(1).forEach(tap);
  expect(button('Submit route').props.disabled).toBe(true);
  act(() => tree.update(card({ ...props, busy: true, inBattle: false })));
  expect(nodes().every((n) => n.props.disabled)).toBe(true);
  expect(button('Reset').props.disabled).toBe(true);
  act(() => tree.update(card({ ...props, inBattle: false })));
  expect(button('Submit route').props.disabled).toBe(false);
});

test('断网后自动读回战报，恢复联网只拉一次且不重复写入', async () => {
  const original = globalThis.window;
  const target = new EventTarget();
  globalThis.window = target;
  try {
    const load = mock(async () => ({ data: perfect }))
      .mockResolvedValueOnce({ data: board })
      .mockResolvedValueOnce({ network: true });
    const props = await openCard({
      load,
      settle: mock(async () => {
        throw new Error('offline');
      }),
    });
    best.slice(1).forEach(tap);
    await click('Submit route');
    expect(load).toHaveBeenCalledTimes(2);
    expect(text(tree.root)).toContain('Flow 33');
    expect(text(tree.root)).not.toContain('Optimal route');
    await act(async () => {
      target.dispatchEvent(new Event('online'));
      target.dispatchEvent(new Event('online'));
    });
    expect(text(tree.root)).toContain('Optimal route');
    expect(props.onRecover).toHaveBeenCalledTimes(1);
    expect(props.onUpdate).not.toHaveBeenCalled();
    expect(props.settle).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
    target.dispatchEvent(new Event('online'));
    expect(load).toHaveBeenCalledTimes(3);
  } finally {
    if (original === undefined) delete globalThis.window;
    else globalThis.window = original;
  }
});

test('不展示泄题、伪造最优路径、奖励或分数，仍允许刷新', async () => {
  const invalid = [
    { ...board, reference_path: best },
    { ...board, seed: 'secret' },
    { ...board, best_path: best },
    { ...board, min_score: 22 },
    { ...perfect, min_score: 29 },
    { ...perfect, score: 32 },
    { ...perfect, reward: { stone: 600, ore: 18 } },
    { ...perfect, reference_path: [4, 1, 2, 6, 0, 7, 3, 5] },
    { ...board, resonance: [1, 1] },
  ];
  const load = mock(async () => ({ data: board }));
  for (const data of invalid) load.mockResolvedValueOnce({ data });
  await openCard({ load });
  for (let i = 0; i < invalid.length; i++) {
    expect(nodes()).toHaveLength(0);
    expect(text(tree.root)).not.toContain('Optimal route');
    await click('Refresh chart');
  }
  expect(nodes()).toHaveLength(8);
});

test.each(['read', 'write'])('组件卸载后忽略迟到的 %s', async (mode) => {
  const deferred = Promise.withResolvers();
  const load = mock(() => deferred.promise).mockResolvedValueOnce({
    data: board,
  });
  const props = await openCard({ load, settle: mock(() => deferred.promise) });
  if (mode === 'write') best.slice(1).forEach(tap);
  let pending;
  act(() => {
    pending = button(
      mode === 'write' ? 'Submit route' : 'Refresh chart',
    ).props.onClick();
  });
  act(() => tree.unmount());
  if (mode === 'read') expect(load.mock.calls[1][1].signal.aborted).toBe(true);
  deferred.resolve({ data: mode === 'write' ? response : perfect });
  await pending;
  expect(props.onUpdate).not.toHaveBeenCalled();
  expect(props.onRecover).not.toHaveBeenCalled();
});

test('午夜定时器之前到达的旧战报也不回写，立即回拉当日星图', async () => {
  const time = spyOn(Date, 'now').mockReturnValue(
    Date.parse(tomorrow.day) - 20000,
  );
  try {
    const deferred = Promise.withResolvers();
    const fresh = Promise.withResolvers();
    const load = mock(() => fresh.promise).mockResolvedValueOnce({
      data: board,
    });
    const props = await openCard({
      load,
      settle: mock(() => deferred.promise),
    });
    best.slice(1).forEach(tap);
    let pending;
    act(() => {
      pending = button('Submit route').props.onClick();
    });
    time.mockReturnValue(Date.parse(tomorrow.day));
    await act(async () => {
      deferred.resolve({ data: response });
    });
    expect(text(tree.root)).not.toContain('Optimal route');
    expect(text(tree.root)).not.toContain(board.day);
    expect(props.onUpdate).not.toHaveBeenCalled();
    await act(async () => {
      fresh.resolve({ data: tomorrow });
      await pending;
    });
    expect(text(tree.root)).toContain(tomorrow.day);
    expect(text(tree.root)).toContain('1/8');
    expect(props.onRecover).toHaveBeenCalledTimes(1);
  } finally {
    time.mockRestore();
  }
});

test('服务端日期前进时清空旧盘，拒绝迟到的提交与缓存读盘', async () => {
  const deferred = Promise.withResolvers();
  const load = mock(async () => ({ data: tomorrow }))
    .mockResolvedValueOnce({ data: board })
    .mockResolvedValueOnce({ data: perfect });
  const props = await openCard({ load, settle: mock(() => deferred.promise) });
  best.slice(1).forEach(tap);
  let pending;
  act(() => {
    pending = button('Submit route').props.onClick();
  });
  await act(async () =>
    tree.update(card({ ...props, serverDay: tomorrow.day })),
  );
  await act(async () => {
    deferred.resolve({ data: response });
    await pending;
  });
  expect(props.onUpdate).not.toHaveBeenCalled();
  expect(text(tree.root)).not.toContain('Optimal route');
  expect(nodes()).toHaveLength(0);
  await click('Refresh chart');
  expect(text(tree.root)).toContain(tomorrow.day);
  expect(props.onRecover).toHaveBeenCalledTimes(1);
});

test('跨日重放只采用当前盘，原日最优解不闪现', async () => {
  const props = await openCard({
    settle: async () => ({
      data: { ...response, replayed: true, meridian_flow: tomorrow },
    }),
  });
  best.slice(1).forEach(tap);
  await click('Submit route');
  expect(text(tree.root)).not.toContain('Optimal route');
  expect(text(tree.root)).toContain(tomorrow.day);
  expect(props.onUpdate).not.toHaveBeenCalled();
  expect(props.onRecover).toHaveBeenCalledTimes(1);
});

test('后台跨日后先于定时器展开，旧战报在新盘返回前就已撤下', async () => {
  const time = spyOn(Date, 'now').mockReturnValue(
    Date.parse(tomorrow.day) - 20000,
  );
  try {
    const deferred = Promise.withResolvers();
    const load = mock(() => deferred.promise).mockResolvedValueOnce({
      data: perfect,
    });
    await openCard({ load });
    const toggle = tree.root.findByProps({ className: 'wd-flow-toggle' });
    act(() => toggle.props.onClick());
    time.mockReturnValue(Date.parse(tomorrow.day));
    let pending;
    act(() => {
      pending = toggle.props.onClick();
    });
    expect(text(tree.root)).not.toContain('Optimal route');
    expect(nodes()).toHaveLength(0);
    await act(async () => {
      deferred.resolve({
        data: { ...tomorrow, solves: 1, milestones: perfect.milestones },
      });
      await pending;
    });
    expect(text(tree.root)).toContain(tomorrow.day);
    expect(nodes()).toHaveLength(8);
  } finally {
    time.mockRestore();
  }
});

test('初次读盘跨日时取消旧请求，自动读取新盘', async () => {
  const deferred = Promise.withResolvers();
  const load = mock(async () => ({ data: tomorrow })).mockReturnValueOnce(
    deferred.promise,
  );
  const props = { load, serverDay: board.day };
  act(() => {
    tree = create(card(props));
  });
  let pending;
  act(() => {
    pending = tree.root
      .findByProps({ className: 'wd-flow-toggle' })
      .props.onClick();
  });
  await act(async () =>
    tree.update(card({ ...props, serverDay: tomorrow.day })),
  );
  expect(load.mock.calls[0][1].signal.aborted).toBe(true);
  expect(load).toHaveBeenCalledTimes(2);
  deferred.resolve({ data: perfect });
  await pending;
  expect(text(tree.root)).not.toContain('Optimal route');
  expect(text(tree.root)).toContain(tomorrow.day);
});

test('首次读盘途中跨 UTC 日，未等到主角心跳也自动补读新盘', async () => {
  const midnight = Date.parse(tomorrow.day);
  const time = spyOn(Date, 'now').mockReturnValue(midnight - 1000);
  const load = mock(async () => ({ data: tomorrow })).mockImplementationOnce(
    async () => {
      time.mockReturnValue(midnight);
      return { data: perfect };
    },
  );
  try {
    await openCard({ load });
    expect(load).toHaveBeenCalledTimes(2);
    expect(text(tree.root)).toContain(tomorrow.day);
    expect(text(tree.root)).not.toContain('Optimal route');
    expect(nodes()).toHaveLength(8);
  } finally {
    time.mockRestore();
  }
});

test.each([
  { ...response, hero: { now: 1704067199 } },
  { ...response, meridian_flow: { day: '2099-01-01' } },
])('日期矛盾的结算回包只触发重读，不污染当前主角与可接受日期', async (data) => {
  const load = mock(async () => ({ data: perfect })).mockResolvedValueOnce({
    data: board,
  });
  const props = await openCard({ load, settle: async () => ({ data }) });
  best.slice(1).forEach(tap);
  await click('Submit route');
  expect(load).toHaveBeenCalledTimes(2);
  expect(props.onUpdate).not.toHaveBeenCalled();
  expect(props.onRecover).toHaveBeenCalledTimes(1);
  expect(text(tree.root)).toContain('Optimal route');
});

test('断线补读用独立信号同步主角，卸载时取消在途的库房刷新', async () => {
  const pending = Promise.withResolvers();
  const load = mock(async () => ({ data: perfect })).mockResolvedValueOnce({
    data: board,
  });
  const props = await openCard({
    load,
    settle: async () => ({ network: true }),
    onRecover: mock(() => pending.promise),
  });
  best.slice(1).forEach(tap);
  let request;
  await act(async () => {
    request = button('Submit route').props.onClick();
  });
  const { signal } = props.onRecover.mock.calls[0][0];
  expect(signal.aborted).toBe(false);
  act(() => tree.unmount());
  expect(signal.aborted).toBe(true);
  pending.resolve(false);
  await request;
  expect(props.onUpdate).not.toHaveBeenCalled();
});

test('恢复联网早于断网读盘返回时补读一次，库房同步失败后可再校准', async () => {
  const original = globalThis.window;
  const target = new EventTarget();
  globalThis.window = target;
  try {
    const load = mock(async () => ({ data: perfect }))
      .mockResolvedValueOnce({ data: board })
      .mockImplementationOnce(async () => {
        target.dispatchEvent(new Event('online'));
        target.dispatchEvent(new Event('online'));
        return { network: true };
      });
    const onRecover = mock(async () => true).mockResolvedValueOnce(false);
    const { settle } = await openCard({
      load,
      onRecover,
      settle: mock(async () => ({ network: true })),
    });
    best.slice(1).forEach(tap);
    await click('Submit route');
    expect(load).toHaveBeenCalledTimes(3);
    expect(onRecover).toHaveBeenCalledTimes(1);
    expect(text(tree.root)).toContain('Optimal route');
    await click('Refresh chart');
    await click('Refresh chart');
    expect(onRecover).toHaveBeenCalledTimes(2);
    expect(settle).toHaveBeenCalledTimes(1);
  } finally {
    if (original === undefined) delete globalThis.window;
    else globalThis.window = original;
  }
});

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
import HeartLampCard from './HeartLampCard';

const i18n = i18next.createInstance();
const path = '/api/game/wendao/heart-lamp';
const start = {
  day: '2026-12-25',
  initial_mask: 238,
  par: 3,
  done: false,
  solves: 4,
  probes_used: 0,
  milestones: [1, 5, 15].map((at) => ({ at, lit: at === 1 })),
};
const done = {
  ...start,
  done: true,
  solves: 5,
  tier: 'supreme',
  steps: 3,
  reward: { stone: 36, herb: 18, exp: 36 },
  milestones: [1, 5, 15].map((at) => ({ at, lit: at <= 5 })),
};
const response = (result) => ({ data: { heart_lamp_result: result } });
const getStart = async () => ({ data: start });
let tree;
beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en }, initImmediate: false }),
);
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});
const card = (props) => (
  <I18nextProvider i18n={i18n}>
    <HeartLampCard utcDay={start.day} get={getStart} {...props} />
  </I18nextProvider>
);
const byClass = (key) => tree.root.findByProps({ className: 'wd-lamp-' + key });
const cells = () => byClass('grid').findAllByType('button');
const tool = (i) => byClass('tools').findAllByType('button')[i];
const board = () =>
  cells().reduce(
    (mask, b, i) => mask | (Number(b.props['aria-pressed']) << i),
    0,
  );
const text = () => JSON.stringify(tree.toJSON());
const tap = (...taps) =>
  act(() => {
    for (const i of taps) cells()[i].props.onClick();
  });
const click = (key) =>
  act(async () => {
    await byClass(key).props.onClick();
  });

async function open(props) {
  act(() => {
    tree = create(card(props));
  });
  expect(byClass('toggle').props['aria-expanded']).toBe(false);
  expect(tree.root.findAllByProps({ className: 'wd-lamp-grid' })).toHaveLength(
    0,
  );
  await click('toggle');
}

test('折叠不请求，九格十字无越行，撤销、重置、十五步封顶均在本地', async () => {
  const get = mock(getStart);
  const post = mock();
  await open({ get, post });
  expect(get).toHaveBeenCalledTimes(1);
  expect(get.mock.calls[0][0]).toBe(path);
  expect(board()).toBe(238);
  expect(cells()[0].props['aria-label']).toBe('Lamp 1 · Unlit');
  expect(cells()[1].props['aria-label']).toBe('Lamp 2 · Lit');
  expect(byClass('settle').props.disabled).toBe(true);
  const crosses = [
    [0, 1, 3],
    [0, 1, 2, 4],
    [1, 2, 5],
    [0, 3, 4, 6],
    [1, 3, 4, 5, 7],
    [2, 4, 5, 8],
    [3, 6, 7],
    [4, 6, 7, 8],
    [5, 7, 8],
  ];
  for (const [i, affected] of crosses.entries()) {
    tap(i);
    expect(
      cells().flatMap((b, j) => (b.props['data-cross'] ? [j] : [])),
    ).toEqual(affected);
    expect(board()).toBe(affected.reduce((m, j) => m ^ (1 << j), 238));
    act(() => tool(0).props.onClick());
    expect(board()).toBe(238);
  }
  tap(...Array(16).fill(1));
  expect(text()).toContain('Moves 15 / 15 · Best 3');
  expect(cells().every((b) => b.props.disabled)).toBe(true);
  act(() => tool(1).props.onClick());
  expect(board()).toBe(238);
  tap(0, 4, 8);
  expect(board()).toBe(511);
  expect(byClass('settle').props.disabled).toBe(false);
  expect(get).toHaveBeenCalledTimes(1);
  expect(post).not.toHaveBeenCalled();
  await click('toggle');
  expect(get.mock.calls[0][2].signal.aborted).toBe(true);
  expect(tree.root.findAllByProps({ className: 'wd-lamp-grid' })).toHaveLength(
    0,
  );
  await click('toggle');
  expect(board()).toBe(511);
});

test('精简快照重新展开时等待读盘，失败不显示旧照影，换日不沿用手顺', async () => {
  const get = mock()
    .mockResolvedValueOnce({ data: { ...start, probes_used: 1, hints: [4] } })
    .mockResolvedValueOnce({ error: 'offline', network: true })
    .mockResolvedValueOnce({ data: { ...start, day: '2026-12-26' } });
  await open({ get, utcDay: undefined });
  tap(0);
  expect(text()).toContain('Key lamp');
  await click('toggle');
  await click('toggle');
  expect(text()).toContain('Couldn’t confirm');
  expect(text()).not.toContain('Key lamp');
  expect(tree.root.findAllByProps({ className: 'wd-lamp-grid' })).toHaveLength(
    0,
  );
  await act(async () =>
    tree.root.findByProps({ children: 'Refresh lamps' }).props.onClick(),
  );
  expect(board()).toBe(start.initial_mask);
  expect(text()).toContain('Moves 0 / 15');
});

test('照影一次只返回一盏，合并标记时保留手顺，重置不退次数', async () => {
  let n = 0;
  const post = mock(async () =>
    response({ ...start, hints: [[0, 4, 8][n]], probes_used: ++n }),
  );
  await open({ post });
  tap(1);
  const mask = board();
  for (let i = 0; i < 3; i++) {
    await click('probe');
    expect(board()).toBe(mask);
    expect(post.mock.calls[i][0]).toBe(path + '/probe');
    expect(post.mock.calls[i][1]).toEqual({
      expected_day: start.day,
      request_id: 'lamp:' + start.day + ':p' + i,
    });
    expect(cells().filter((cell) => cell.props['data-hint'])).toHaveLength(
      i + 1,
    );
    expect(text()).toContain('Mirrors used ' + (i + 1) + ' / 3');
  }
  act(() => tool(1).props.onClick());
  expect(board()).toBe(238);
  expect(byClass('probe').props.disabled).toBe(true);
  expect(cells()[0].props['aria-label']).toContain('Key lamp');
  expect(text()).toContain('1 · 5 · 9');
  expect(post).toHaveBeenCalledTimes(3);
});

test.each([
  [0, 0, 'supreme', 36, 'Supreme · True insight'],
  [1, 2, 'refined', 24, 'Refined · A clear mind'],
  [2, 0, 'steady', 12, 'Steady · First calm'],
  [0, 12, 'steady', 12, 'Steady · First calm'],
])(
  '照影 %i 次、多走 %i 步，显示真实战报与五次印记，双击只结算一次',
  async (used, extra, tier, stone, label) => {
    const get = mock(async () => ({
      data: { ...start, probes_used: used, hints: [0, 4].slice(0, used) },
    }));
    const report = {
      ...done,
      steps: 3 + extra,
      tier,
      probes_used: used,
      reward: { stone, herb: stone / 2, exp: 0.5 },
    };
    const wait = Promise.withResolvers();
    const post = mock(() => wait.promise);
    const onRefresh = mock(async () => true);
    await open({ get, post, onRefresh });
    const taps = [...Array(extra).fill(3), 8, 4, 0];
    tap(...taps);
    let request;
    act(() => {
      const press = byClass('settle').props.onClick;
      request = press();
      press();
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe(path + '/settle');
    expect(post.mock.calls[0][1]).toEqual({
      expected_day: start.day,
      request_id: 'lamp:' + start.day + ':s' + taps.join(''),
      taps,
    });
    expect(tool(0).props.disabled).toBe(true);
    await act(async () => {
      wait.resolve(response(report));
      await request;
    });
    expect(text()).toContain(label);
    expect(text()).toContain('Cultivation +0.5 · Spirit stones +' + stone);
    expect(text()).toContain('Seal for 5 clears earned');
    expect(text()).not.toContain('Key lamp');
    expect(cells().every((b) => b.props.disabled)).toBe(true);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(1);
  },
);

test('满包与忙碌时不提交，恢复后可继续推演', async () => {
  const get = mock(async () => ({ data: { ...start, full: true } }));
  const post = mock();
  await open({ get, post });
  tap(0, 4, 8);
  expect(byClass('probe').props.disabled).toBe(true);
  expect(byClass('settle').props.disabled).toBe(true);
  expect(text()).toContain('Make room');
  await act(async () => tree.update(card({ post, busy: true })));
  expect(byClass('settle').props.disabled).toBe(true);
  expect(cells().every((b) => b.props.disabled)).toBe(true);
  await act(async () => tree.update(card({ post, busy: false })));
  expect(byClass('settle').props.disabled).toBe(false);
  expect(post).not.toHaveBeenCalled();
});

test('结算丢包只补读战报，角色同步失败能单独重试', async () => {
  let read = 0;
  const get = mock(async () => ({ data: read++ ? done : start }));
  const post = mock(async () => {
    throw new Error('offline');
  });
  const onRefresh = mock(async () => false);
  await open({ get, post, onRefresh });
  tap(0, 4, 8);
  await click('settle');
  expect(text()).toContain('Supreme · True insight');
  expect(text()).toContain('Report saved.');
  expect(get).toHaveBeenCalledTimes(2);
  onRefresh.mockImplementation(async () => true);
  await act(async () =>
    tree.root.findByProps({ children: 'Refresh lamps' }).props.onClick(),
  );
  expect(onRefresh).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
  expect(text()).not.toContain('Report saved.');
});

test('跨日重读清空手顺，旧照影迟到不覆盖新盘', async () => {
  const wait = Promise.withResolvers();
  const post = mock(() => wait.promise);
  const next = { ...start, day: '2026-12-26', initial_mask: 219 };
  const get = mock(async () => ({ data: start }));
  await open({ get, post });
  tap(0);
  let request;
  act(() => {
    request = byClass('probe').props.onClick();
  });
  get.mockImplementation(async () => ({ data: next }));
  await act(async () => tree.update(card({ utcDay: next.day, get, post })));
  expect(post.mock.calls[0][2].signal.aborted).toBe(true);
  await act(async () => {
    wait.resolve(response({ ...start, hints: [4], probes_used: 1 }));
    await request;
  });
  expect(board()).toBe(next.initial_mask);
  expect(text()).toContain('Moves 0 / 15');
  expect(text()).not.toContain('Key lamp');
});

test.each([
  { initial_mask: 511 },
  { initial_mask: -1 },
  { par: 2 },
  { probes_used: 4 },
  { probes_used: 2, hints: [2, 2] },
  { probes_used: 1, hints: [9] },
  { tier: done.tier },
  { reward: done.reward },
  { steps: done.steps },
  { ...done, steps: 4 },
  { ...done, probes_used: 1 },
  { ...done, reward: { stone: 999, herb: 18, exp: 36 } },
])('拒绝畸形盘面或矛盾战报 %j', async (fields) => {
  await open({ get: async () => ({ data: { ...start, ...fields } }) });
  expect(text()).toContain('Couldn’t confirm');
  expect(tree.root.findAllByProps({ className: 'wd-lamp-grid' })).toHaveLength(
    0,
  );
});

test('后台跨过 UTC 午夜先丢弃迟到的结算响应，恢复可见时只读新盘', async () => {
  const previous = globalThis.document;
  const clock = spyOn(Date, 'now').mockReturnValue(
    Date.parse('2026-12-25T23:59:00Z'),
  );
  globalThis.document = new EventTarget();
  try {
    const request = Promise.withResolvers();
    const onRefresh = mock();
    const get = mock()
      .mockResolvedValueOnce({ data: start })
      .mockResolvedValue({ data: { ...start, day: '2026-12-26' } });
    await open({ get, post: () => request.promise, onRefresh });
    tap(0, 4, 8);
    let responsePending;
    act(() => {
      responsePending = byClass('settle').props.onClick();
    });
    clock.mockReturnValue(Date.parse('2026-12-26T00:00:01Z'));
    await act(async () => {
      request.resolve(response(done));
      await responsePending;
    });
    expect(text()).not.toContain('Supreme · True insight');
    expect(onRefresh).not.toHaveBeenCalled();
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(get).toHaveBeenCalledTimes(2);
    expect(board()).toBe(start.initial_mask);
    expect(text()).toContain('Moves 0 / 15');
  } finally {
    act(() => tree?.unmount());
    tree = null;
    clock.mockRestore();
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test('照影丢包后的补读还原灯位，再次照影只申请下一次', async () => {
  const get = mock()
    .mockResolvedValueOnce({ data: start })
    .mockResolvedValue({ data: { ...start, probes_used: 1, hints: [4] } });
  const post = mock()
    .mockImplementationOnce(async () => {
      throw new Error('offline');
    })
    .mockResolvedValue(response({ ...start, probes_used: 2, hints: [8] }));
  await open({ get, post });
  tap(0);
  await click('probe');
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
  expect(cells()[4].props['data-hint']).toBe(true);
  expect(text()).not.toContain('Couldn’t confirm');
  expect(text()).toContain('Moves 1 / 15');
  await click('probe');
  expect(post.mock.calls[1][1].request_id).not.toBe(
    post.mock.calls[0][1].request_id,
  );
  expect(cells()[8].props['data-hint']).toBe(true);
  expect(cells()[4].props['data-hint']).toBe(true);
});

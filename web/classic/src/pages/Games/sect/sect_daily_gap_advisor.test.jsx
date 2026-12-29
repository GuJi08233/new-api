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
import { beforeAll, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../i18n/locales/zh-CN.json';
import SectDailyGapAdvisorPanel from './SectDailyGapAdvisorPanel';
import { deriveSectDailyGapAdvisor as advise } from './sect_daily_gap_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN },
    fallbackLng: false,
  });
});

const day = '2026-12-25';
// UTC midnight has already passed. The server day still has an hour left.
const reset = Date.parse('2026-12-26T01:00:00Z') / 1000;
const harvest = { key: 'harvest', need: 3, have: 1, claimed: false };
const done = { key: 'water', need: 2, have: 2, claimed: false };
const claimed = { key: 'event', need: 1, have: 1, claimed: true };
const trip = { key: 'travel', need: 1, have: 0, claimed: false };
const daily = {
  day,
  reset_at: reset,
  streak: 6,
  chest: false,
  rerolls_left: 1,
  tasks: [harvest, done, claimed],
};
const view = { daily, snapshotAt: reset - 3600 };

test('未完成只计剩余次数，已完成待领单列，领齐并不等于已续签', () => {
  const report = advise(view);
  expect(report.left).toBe(3600);
  expect(report.work).toEqual([
    { key: 'harvest', missing: 2, window: null, newTrip: false },
  ]);
  expect(report.claims).toEqual([{ key: 'water', need: 2 }]);
  expect(report.canSwap).toBe(true);
  expect(report.chestReady).toBe(false);
  const single = { ...daily, tasks: [claimed] };
  expect(advise({ ...view, daily: single })).toMatchObject({
    safe: false,
    streak: 6,
    chestReady: true,
    canSwap: false,
    claims: [],
    work: [],
  });
  expect(
    advise({ ...view, daily: { ...single, chest: true, streak: 7 } }),
  ).toEqual({ safe: true });
});

test('灵田、派遣只计当前批次，按最后一份所需进度留出收取时间，不重排快照', () => {
  const tasks = [harvest, { ...done, key: 'claim', have: 0 }];
  const plots = Object.freeze([
    { crop: 'lotus', ripe: reset },
    { crop: 'qingcao', ripe: reset - 1 },
    {},
    { crop: 'tieteng', ripe: reset - 3800 },
  ]);
  const missions = Object.freeze([
    { id: 12, end: reset + 1 },
    { id: 11, end: reset - 5 },
  ]);
  const input = { ...view, daily: { ...daily, tasks }, plots, missions };
  const report = advise(input);
  expect(report.work[0].window).toEqual({ wait: 3599, left: 1 });
  expect(report.work[1].window).toEqual({ short: 1 });
  const later = advise({
    ...input,
    openedAt: reset - 1,
    missions: [...missions, { id: 13, end: reset - 1 }],
  });
  expect(later.work.map((row) => row.window)).toEqual([
    { wait: 0, left: 1 },
    { wait: 0, left: 1 },
  ]);
});

test('恰好在换日时满一小时已来不及归来，进行中的游历按实际出发时间计算', () => {
  const input = { ...view, daily: { ...daily, tasks: [trip] } };
  expect(advise({ ...input, travelStarted: null }).work[0]).toMatchObject({
    newTrip: true,
    window: { short: 1 },
  });
  expect(
    advise({ ...input, travelStarted: reset - 3601 }).work[0],
  ).toMatchObject({
    newTrip: false,
    window: { wait: 3599, left: 1 },
  });
  expect(
    advise({ ...input, travelStarted: reset - 7200 }).work[0].window,
  ).toEqual({
    wait: 0,
    left: 3600,
  });
  expect(
    advise({ ...input, travelStarted: reset - 20 }).work[0].window,
  ).toBeNull();
});

test('当前奇遇优先于下一次到达时间，无计时依据的任务不承诺能完成', () => {
  const input = {
    ...view,
    daily: {
      ...daily,
      rerolls_left: 0,
      tasks: [
        { ...claimed, have: 0, claimed: false },
        { ...trip, key: 'sect' },
      ],
    },
    nextEventAt: reset - 1200,
  };
  const report = advise(input);
  expect(report.canSwap).toBe(false);
  expect(report.work[0].window).toEqual({ wait: 2400, left: 1200 });
  expect(report.work[1].window).toBeUndefined();
  expect(advise({ ...input, hasEvent: true }).work[0].window).toEqual({
    wait: 0,
    left: 3600,
  });
  expect(advise({ ...input, nextEventAt: reset }).work[0].window).toEqual({
    short: 1,
  });
});

test('按服务端换日，采用展开和后续快照中较新的时间，拒绝过期或不可信的时钟', () => {
  expect(advise({ ...view, openedAt: reset - 1 }).left).toBe(1);
  expect(advise({ ...view, openedAt: reset - 5000 }).left).toBe(3600);
  expect(advise({ ...view, openedAt: reset })).toBeNull();
  expect(
    advise({ ...view, snapshotAt: reset, openedAt: reset - 1 }),
  ).toBeNull();
  expect(advise({ daily })).toBeNull();
  for (const invalid of [
    0,
    null,
    '123',
    Infinity,
    NaN,
    Number.MAX_SAFE_INTEGER,
  ]) {
    expect(advise({ ...view, snapshotAt: invalid })).toBeNull();
    expect(
      advise({ ...view, daily: { ...daily, reset_at: invalid } }),
    ).toBeNull();
  }
});

test('异常功课不报安全，缺失连签天数不当成首日，坏的计时数据仅影响对应任务', () => {
  for (const patch of [
    { day: '2026-02-31' },
    { day: '2026-12-24' },
    { chest: true },
    { chest: 'false' },
    { tasks: [] },
    { tasks: [done, done] },
    { tasks: [{ ...trip, key: 'constructor' }] },
    { tasks: [{ ...trip, need: 2 }] },
    { tasks: [{ ...harvest, claimed: true }] },
    { tasks: [{ ...harvest, have: 4 }] },
    { tasks: [{ ...harvest, claimed: undefined }] },
  ]) {
    expect(advise({ ...view, daily: { ...daily, ...patch } })).toBeNull();
  }
  const report = advise({
    ...view,
    daily: {
      ...daily,
      streak: -1,
      tasks: [harvest, { ...done, key: 'claim', have: 1 }, done],
    },
    missions: [
      { id: 1, end: reset - 1 },
      { id: 1, end: reset - 2 },
    ],
    plots: [{ crop: 'lotus', ripe: NaN }],
  });
  expect(report.streak).toBeNull();
  expect(report.work.map((row) => row.window)).toEqual([null, null]);
  expect(report.claims).toEqual([{ key: 'water', need: 2 }]);
});

test('继承的字段和稀疏槽不能证明已开箱、已领奖或即将到期', () => {
  const inherited = Object.assign(Object.create({ claimed: true }), {
    key: 'event',
    need: 1,
    have: 1,
  });
  const sparse = Array(1);
  Object.setPrototypeOf(sparse, [claimed]);
  for (const tasks of [[inherited], sparse, [Object.create(claimed)]]) {
    expect(
      advise({ ...view, daily: { ...daily, tasks, chest: true } }),
    ).toBeNull();
  }
  expect(advise(Object.create(view))).toBeNull();
  const sheet = Object.assign(Object.create({ streak: 5, rerolls_left: 1 }), {
    tasks: [harvest],
    day,
    reset_at: reset,
    chest: false,
  });
  const report = advise({ ...view, daily: sheet });
  expect(report.streak).toBeNull();
  expect(report.canSwap).toBe(false);
  expect(report.work[0].window).toBeNull();
});

test('只读一次自有快照字段和数组下标，不调用外来的迭代器或数组方法', () => {
  const once = (value) =>
    mock(() => {
      throw Error('重复读取');
    }).mockReturnValueOnce(value);
  const readKey = once('travel');
  const task = Object.freeze(
    Object.defineProperty({ ...trip }, 'key', { get: readKey }),
  );
  const readSlot = once(task);
  const tasks = Object.defineProperty([], 0, { get: readSlot });
  tasks.every = tasks[Symbol.iterator] = () => {
    throw Error('快照方法');
  };
  const readTasks = once(Object.freeze(tasks));
  const readStart = once(reset - 7200);
  const readStreak = once(6);
  const sheet = Object.freeze(
    Object.defineProperties(
      { ...daily },
      {
        tasks: { get: readTasks },
        streak: { get: readStreak },
      },
    ),
  );
  const input = Object.freeze(
    Object.defineProperty({ ...view, daily: sheet }, 'travelStarted', {
      get: readStart,
    }),
  );
  const report = advise(input);
  expect(report.streak).toBe(6);
  expect(report.work[0]).toMatchObject({
    newTrip: false,
    window: { wait: 0, left: 3600 },
  });
  for (const read of [readTasks, readSlot, readKey, readStart, readStreak])
    expect(read).toHaveBeenCalledTimes(1);
});

test('读取失败时不报已续签，局部计时失败不影响其余任务或待领奖励', () => {
  const fail = mock(() => {
    throw Error('损坏的字段');
  });
  const broken = (obj, key) => Object.defineProperty(obj, key, { get: fail });
  expect(advise(broken({ ...view }, 'daily'))).toBeNull();
  expect(advise({ ...view, daily: broken({ ...daily }, 'chest') })).toBeNull();
  expect(
    advise({ ...view, daily: { ...daily, tasks: broken([claimed], 0) } }),
  ).toBeNull();
  const report = advise({
    ...view,
    daily: broken(
      { ...daily, tasks: [harvest, { ...done, key: 'claim', have: 1 }, done] },
      'streak',
    ),
    plots: [broken({}, 'crop')],
    missions: [broken({ end: reset - 1 }, 'id')],
  });
  expect(report.streak).toBeNull();
  expect(report.work.map((row) => row.window)).toEqual([null, null]);
  expect(report.claims).toEqual([{ key: 'water', need: 2 }]);
  expect(fail).toHaveBeenCalledTimes(6);
});

test('损坏的奇遇、派遣和灵田记录不能给出就绪或不足提示', () => {
  const tasks = [
    { ...claimed, have: 0, claimed: false },
    { ...done, key: 'claim', have: 1 },
    { ...harvest, have: 2 },
  ];
  for (const invalid of [-1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    const report = advise({
      ...view,
      daily: { ...daily, streak: invalid, tasks },
      hasEvent: 'false',
      nextEventAt: reset - 1,
      missions: [{ id: invalid, end: reset - 1 }],
      plots: [{ crop: 'lotus', ripe: invalid }],
    });
    expect(report.streak).toBeNull();
    expect(report.work.map((row) => row.window)).toEqual([null, null, null]);
    expect(
      advise({
        ...view,
        daily: { ...daily, tasks: [{ ...trip, have: invalid }] },
      }),
    ).toBeNull();
  }
  const report = advise({
    ...view,
    daily: { ...daily, tasks },
    missions: [Object.assign(Object.create({ id: 1 }), { end: reset - 1 })],
    plots: [
      Object.assign(Object.create({ ripe: reset - 1 }), { crop: 'lotus' }),
    ],
  });
  expect(report.work.map((row) => row.window)).toEqual([null, null, null]);
  const impossible = advise({
    ...view,
    daily: { ...daily, tasks },
    event: { key: 'caravan', choices: [true, true], at: reset - 1 },
    missions: [{ id: 1, start: reset - 7200, end: reset - 7201 }],
    plots: [{ crop: 'lotus', planted: reset - 1, ripe: reset - 3600 }],
  });
  expect(impossible.work.map((row) => row.window)).toEqual([null, null, null]);
});

test('展开仅显示漏项和开箱风险，按快照更新，唯一按钮只负责折叠', () => {
  const action = mock();
  const page = (sheet) => (
    <I18nextProvider i18n={i18n}>
      <SectDailyGapAdvisorPanel
        {...view}
        daily={sheet}
        travelStarted={null}
        act={action}
        go={action}
        plots={[
          { crop: 'lotus', ripe: reset - 1 },
          { crop: 'qingcao', ripe: reset - 2 },
        ]}
      />
    </I18nextProvider>
  );
  let tree;
  act(() => {
    tree = create(page(daily));
  });
  try {
    const button = tree.root.findByType('button');
    const body = tree.root.findByProps({ id: button.props['aria-controls'] });
    expect(button.props.type).toBe('button');
    expect(button.props['aria-expanded']).toBe(false);
    expect(body.props.hidden).toBe(true);
    expect(body.children).toHaveLength(0);
    act(() => button.props.onClick());
    expect(button.props['aria-expanded']).toBe(true);
    expect(body.props.hidden).toBe(false);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    const content = () => JSON.stringify(tree.toJSON());
    expect(content()).toContain('连续 6 天');
    expect(content()).toContain('收获 2 块灵田');
    expect(content()).toContain('之后剩 1 秒');
    expect(content()).toContain('已完成，尚未领奖');
    expect(content()).toContain('帮道友浇灌 2 次');
    expect(content()).not.toMatch(
      /处理奇遇|贡献|洗髓丹|今日收益|games\.wendao|\{\{/,
    );
    act(() => tree.update(page({ ...daily, tasks: [trip] })));
    expect(content()).toContain('来不及在换日前游历满一小时并归来');
    const complete = { ...daily, tasks: [claimed] };
    act(() => tree.update(page({ ...complete, streak: 0 })));
    expect(content()).toContain('开始新一轮连签');
    expect(content()).toContain('只差开箱');
    expect(content()).not.toContain('换掉一件');
    act(() => tree.update(page({ ...complete, streak: null })));
    expect(content()).toContain('连签天数未知');
    act(() => tree.update(page({ ...complete, chest: true, streak: 7 })));
    expect(content()).toContain('连签已保住');
    expect(content()).not.toContain('还剩');
    act(() => tree.update(page({ ...daily, reset_at: 0 })));
    expect(content()).toContain('请刷新');
    act(() => button.props.onClick());
    expect(body.children).toHaveLength(0);
    expect(action).not.toHaveBeenCalled();
  } finally {
    act(() => tree.unmount());
  }
});

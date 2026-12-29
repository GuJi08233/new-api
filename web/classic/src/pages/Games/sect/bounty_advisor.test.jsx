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
import { beforeAll, expect, spyOn, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../i18n/locales/zh-CN.json';
import BountyAdvisorPanel from './BountyAdvisorPanel';
import * as advisor from './bounty_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

const board = [
  {
    index: 0,
    kind: 'donate',
    target: 6,
    progress: 2,
    reward: { stone: 120, herb: 30, rep: 12 },
    contribution: 20,
    completed: false,
    claimed: false,
    claimable: false,
  },
  {
    index: 1,
    kind: 'assist',
    target: 6,
    progress: 4,
    reward: { stone: 160, herb: 40, rep: 16 },
    contribution: 20,
    completed: false,
    claimed: false,
    claimable: false,
  },
  {
    index: 2,
    kind: 'attack',
    target: 6,
    progress: 6,
    reward: { stone: 200, herb: 50, rep: 20 },
    contribution: 20,
    completed: true,
    claimed: false,
    claimable: true,
  },
];

const snapshot = {
  alliance: { id: 9 },
  bounties: board,
  week: '2026-W53',
  active: true,
  inventory: { stone: 4, herb: 0, ore: 0 },
  members: [{ user_id: 7 }, { user_id: 8 }, { user_id: 9 }],
  self: 7,
  day: '2026-12-30',
  attackDay: '2026-12-29',
  boss: { hp: 100, max_hp: 100 },
  assistUsed: 1,
  assistLimit: 3,
  assistedIds: [8],
};

test('顾问默认折叠，折叠更新零派生，展开后仅静态快照变化重算', () => {
  const derive = spyOn(advisor, 'deriveBountyAdvisor');
  const page = (value) => (
    <I18nextProvider i18n={i18n}>
      <BountyAdvisorPanel snapshot={value} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(snapshot));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'bounty-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() => tree.update(page({ ...snapshot })));
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(
      tree.root.findByProps({ 'data-testid': 'bounty-advisor-report' }),
    ).toBeTruthy();
    act(() => tree.update(page({ ...snapshot, day: '2026-12-31' })));
    expect(derive).toHaveBeenCalledTimes(2);
    act(() => toggle.props.onClick());
    act(() => tree.update(page({ ...snapshot, day: '2027-01-01' })));
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
  }
});

test('每次行动只计一次本项进度，周赏贡献仅在可领时汇总，不把三项折算成积分', () => {
  const report = advisor.deriveBountyAdvisor(snapshot);
  expect(report.total).toEqual({
    progress: 12,
    target: 18,
    gap: 6,
    completed: 1,
    claimed: 0,
    claimable: 1,
    claimableContribution: 20,
  });
  expect(report.rows.map((row) => row.gapActions)).toEqual([4, 2, 0]);
  expect(report.rows.map((row) => row.remainingExecutable)).toEqual([4, 1, 0]);
  expect(report.rows[1].actionReward).toEqual({
    contribution: 20,
    stone: 80,
    rep: 10,
  });
  expect(report.claimable.map((row) => row.index)).toEqual([2]);
  expect(report.advice).toEqual(['claim']);
  // The assist gap is smaller, but only one unassisted ally remains.
  expect(report.nextMilestone.kind).toBe('donate');
  expect(report.minimumPlan).toMatchObject([{ kind: 'donate', times: 4 }]);
  expect(report.recommendations).toEqual([
    { index: 0, kind: 'donate', times: 4 },
    { index: 1, kind: 'assist', times: 1 },
  ]);
});

test('按库存拆成单份捐献，玄铁每份贡献三点，灵石和灵草每份一点', () => {
  const request = { ...snapshot, bounties: [board[0]] };
  const inventory = Object.freeze({ stone: 1, herb: 1, ore: 1 });
  const short = advisor.deriveBountyAdvisor({ ...request, inventory });
  expect(short.minimumPlan).toEqual([]);
  expect(short.rows[0].gifts).toEqual([
    { resource: 'ore', times: 1, contribution: 3 },
    { resource: 'stone', times: 1, contribution: 1 },
    { resource: 'herb', times: 1, contribution: 1 },
  ]);
  expect(short.recommendations[0].times).toBe(3);
  const enough = advisor.deriveBountyAdvisor({
    ...request,
    inventory: { ore: 2, stone: 8, herb: 3 },
  });
  expect(enough.minimumPlan[0].gifts).toEqual([
    { resource: 'ore', times: 2, contribution: 3 },
    { resource: 'stone', times: 2, contribution: 1 },
  ]);
  for (const stock of [
    null,
    { rep: 55 },
    { ore: -1, herb: NaN, stone: Infinity },
  ]) {
    const report = advisor.deriveBountyAdvisor({
      ...request,
      inventory: stock,
    });
    expect(report.recommendations).toEqual([]);
    expect(report.advice).toEqual(['wait']);
  }
});

test('三项独立达标，优先能完成且次数最少的目标，同次数优先免捐献和高灵石', () => {
  const pending = board.map(({ kind }) => ({ kind, progress: 5 }));
  const input = { ...snapshot, bounties: pending };
  const ready = advisor.deriveBountyAdvisor(input);
  expect(ready.recommendations.map(({ kind }) => kind)).toEqual([
    'assist',
    'attack',
    'donate',
  ]);
  expect(ready.minimumPlan).toMatchObject([{ kind: 'assist', times: 1 }]);
  const blocked = advisor.deriveBountyAdvisor({
    ...input,
    inventory: null,
    bounties: pending.map((row) => ({ ...row, progress: 4 })),
  });
  expect(blocked.minimumPlan).toEqual([]);
  expect(blocked.recommendations.map(({ times }) => times)).toEqual([1, 1]);
  expect(blocked.nextMilestone.gapActions).toBe(2);
});

test('精简榜单按固定下标轮换，跨年含第 53 周、年初周日和负偏移均与 Go 一致', () => {
  for (const [week, day, stones] of [
    ['2025-W52', '2025-12-28', [200, 120, 160]],
    ['2026-W01', '2025-12-29', [120, 160, 200]],
    ['2026-W53', '2027-01-03', [160, 200, 120]],
    ['2027-W01', '2027-01-04', [200, 120, 160]],
  ]) {
    const report = advisor.deriveBountyAdvisor({
      week,
      day,
      rows: [{ index: 2 }, { kind: 'donate' }, { kind: 'assist' }],
    });
    expect(report.rows.map((row) => row.index)).toEqual([2, 0, 1]);
    for (const row of report.rows) {
      const stone = stones[row.index];
      expect(row.reward).toEqual({ stone, herb: stone / 4, rep: stone / 10 });
      expect(row.contribution).toBe(20);
      expect(row.target).toBe(6);
    }
  }
  const reduced = advisor.deriveBountyAdvisor({
    bounty_week: '2026-W53',
    bounty_active: true,
    bounties: [
      {
        kind: 'attack',
        completed: true,
        claimable: true,
        reward: { stone: 0, rep: 99 },
      },
    ],
  });
  expect(reduced.claimable[0]).toMatchObject({
    index: 2,
    progress: 6,
    reward: { stone: 0, herb: 30, rep: 99 },
  });
});

test('未入盟、空榜、过期榜、非法周与跨周残留不给出领奖或行动指令', () => {
  for (const value of [
    undefined,
    null,
    {},
    { bounties: {} },
    { rows: [] },
    { rows: [null, {}, 42] },
  ])
    expect(advisor.deriveBountyAdvisor(value).status).toBe('unavailable');
  for (const value of [{ alliance: null, bounties: board }, { list: [] }])
    expect(advisor.deriveBountyAdvisor(value).status).toBe('join');
  for (const extra of [
    { day: '2027-01-04' },
    { day: '2026-02-29' },
    { week: '2025-W53', day: undefined },
    { bounty_week: '2026-W52', day: undefined },
    { serverWeek: '2027-W01' },
  ]) {
    const report = advisor.deriveBountyAdvisor({ ...snapshot, ...extra });
    expect(report.status).toBe('stale');
    expect(report.claimable).toEqual([]);
    expect(report.recommendations).toEqual([]);
  }
});

test('换盟已领位不会重复推荐，达标未出力只需一次，领奖必须以服务端许可为准', () => {
  const full = board.map((row) => ({
    ...row,
    progress: 100,
    completed: true,
    claimable: true,
  }));
  const ready = advisor.deriveBountyAdvisor({ ...snapshot, bounties: full });
  expect(ready.total).toMatchObject({
    progress: 18,
    gap: 0,
    completed: 3,
    claimable: 3,
    claimableContribution: 60,
  });
  expect(ready.nextMilestone).toBeNull();
  expect(ready.minimumPlan).toEqual([]);
  const inactive = advisor.deriveBountyAdvisor({
    ...snapshot,
    bounties: full,
    active: false,
  });
  expect(inactive.advice).toEqual(['participate']);
  expect(inactive.claimable).toEqual([]);
  expect(inactive.recommendations).toMatchObject([{ times: 1 }]);
  const claimed = advisor.deriveBountyAdvisor({
    ...snapshot,
    active: false,
    bounties: board.map((row) => ({ ...row, claimed: true })),
  });
  expect(claimed.advice).toEqual(['complete']);
  expect(claimed.nextMilestone).toBeNull();
  expect(claimed.recommendations).toEqual([]);
  for (const claimable of [undefined, false, 1]) {
    const locked = advisor.deriveBountyAdvisor({
      ...snapshot,
      bounties: [{ ...board[2], claimable }],
    });
    expect(locked.claimable).toEqual([]);
    expect(locked.advice).toEqual(['stale']);
  }
});

test('互助受三次日限、不同同门和已助名单共同约束，精简规则保留服务端收益', () => {
  const input = {
    week: snapshot.week,
    day: snapshot.day,
    bounties: [{ kind: 'assist' }],
    member: { user_id: 7 },
    members: [7, 8, 8, 9, 10, 11, null],
    assist_used: 0,
    assisted_ids: [],
    rules: { assist_limit: 99, assist_reward: { stone: 81, rep: 11 } },
  };
  for (const [extra, expected] of [
    [{}, 3],
    [{ assist_limit: 1 }, 1],
    [{ assist_limit: 0 }, 0],
    [{ assist_used: 2, assisted_ids: [9, 11] }, 1],
    [{ assisted_ids: [8, 9, 10] }, 0],
    [{ assist_used: 3 }, 0],
    [{ assist_used: Infinity }, 0],
    [{ assist_used: -1 }, 0],
    [{ assist_limit: NaN }, 0],
    [{ members: null }, 0],
    [{ member: null }, 0],
    [{ members: [7, 8, 8, 9], assisted_ids: [8] }, 1],
    [{ assisted_ids: [7] }, 0],
    [
      {
        members: [
          {
            get user_id() {
              throw Error('unreadable');
            },
          },
        ],
      },
      0,
    ],
    [{ day: '2026-12-31', assist_used: 0, assisted_ids: [] }, 3],
  ]) {
    const row = advisor.deriveBountyAdvisor({ ...input, ...extra }).rows[0];
    expect(row.remainingExecutable).toBe(expected);
    expect(row.actionReward).toEqual({ stone: 81, rep: 11, contribution: 20 });
  }
});

test('讨伐按服务器日期每天一次，回拨、死首领、空队和缺失快照不虚报', () => {
  const input = { ...snapshot, bounties: [{ kind: 'attack', progress: 5 }] };
  for (const [extra, expected] of [
    [{}, 1],
    [{ attackDay: '' }, 1],
    [{ attackDay: input.day }, 0],
    [{ attackDay: input.day, day: '2026-12-31' }, 1],
    [{ attackDay: '2027-01-01' }, 0],
    [{ attackDay: '2026-11-31' }, 0],
    [{ attackDay: null }, 0],
    [{ boss: undefined }, 0],
    [{ boss: { hp: 0 } }, 0],
    [{ boss: { hp: 101, max_hp: 100 } }, 0],
    [{ boss: { hp: 100, my_attacks: 7 } }, 0],
    [{ teamReady: false }, 0],
    [{ attackDay: null, boss: { hp: 1, my_attacks: 0 } }, 1],
  ]) {
    const row = advisor.deriveBountyAdvisor({ ...input, ...extra }).rows[0];
    expect(row.remainingExecutable).toBe(expected);
  }
});

test('恶意行与重复下标不冒充有效档，直接检查数值避免 JSON 吞掉非有限值和负零', () => {
  const report = advisor.deriveBountyAdvisor({
    ...snapshot,
    bounties: [
      {
        kind: 'donate',
        index: -0,
        progress: NaN,
        target: -2,
        contribution: Infinity,
        reward: { stone: Infinity, rep: -0, herb: -1 },
      },
      { kind: 'donate', index: 0, progress: 7, claimable: true },
      { kind: 'attack', index: 1, progress: 9, claimable: true },
    ],
    inventory: { ore: Infinity, stone: -0, herb: -3 },
    members: null,
  });
  expect(report.rows).toHaveLength(1);
  expect(report.rows[0]).toMatchObject({
    target: 6,
    progress: 0,
    contribution: 20,
    reward: { stone: 160, herb: 40, rep: 0 },
    remainingExecutable: 0,
  });
  const max = Number.MAX_SAFE_INTEGER;
  const extreme = advisor.deriveBountyAdvisor({
    ...snapshot,
    bounties: board.map((row) => ({
      ...row,
      progress: max,
      target: max,
      contribution: max,
      claimable: true,
      completed: true,
    })),
  });
  const stack = [report, extreme];
  while (stack.length) {
    const value = stack.pop();
    if (typeof value === 'number') {
      expect(Number.isSafeInteger(value)).toBe(true);
      expect(Object.is(value, -0)).toBe(false);
      expect(value).toBeGreaterThanOrEqual(0);
    } else if (value && typeof value === 'object')
      stack.push(...Object.values(value));
  }
});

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
import { afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../../i18n/locales/zh-CN.json';
import ActivityAdvisorPanel from './ActivityAdvisorPanel';
import * as advisor from './activity_advisor';
import { deriveActivityAdvisor } from './activity_advisor';

const i18n = i18next.createInstance();
let tree;
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh } });
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

const page = (snapshot) => (
  <I18nextProvider i18n={i18n}>
    <ActivityAdvisorPanel {...snapshot} />
  </I18nextProvider>
);

function content(node) {
  return typeof node === 'string' ? node : node.children.map(content).join('');
}

// ActivityChestsView on a fresh day, with three eligible tasks.
const fresh = {
  day: '2026-12-25',
  points: 0,
  max_points: 100,
  sources: [
    { key: 'daily', each: 15, points: 0, max_points: 45 },
    { key: 'tide', each: 20, points: 0, max_points: 20 },
    { key: 'tree', each: 5, points: 0, max_points: 30 },
    { key: 'journey', each: 10, points: 0, max_points: 50 },
    { key: 'feed', each: 5, points: 0, max_points: 15 },
    { key: 'arena', each: 15, points: 0, max_points: 15 },
  ],
  tiers: [
    {
      tier: 0,
      threshold: 30,
      claimed: false,
      claimable: false,
      reward: { stone: 80, herb: 40 },
    },
    {
      tier: 1,
      threshold: 60,
      claimed: false,
      claimable: false,
      reward: { stone: 120, ore: 40, essence: 10 },
    },
    {
      tier: 2,
      threshold: 100,
      claimed: false,
      claimable: false,
      reward: { stone: 200, essence: 20, qi: 1 },
    },
  ],
};

test('Go 的六项计分次数与各档奖励，零分起步分别选最少次数、最少溢分的路线', () => {
  const snapshot = structuredClone(fresh);
  const report = deriveActivityAdvisor(snapshot);
  expect(snapshot).toEqual(fresh);
  expect(report).toMatchObject({
    points: 0,
    maxPoints: 100,
    earned: 0,
    remaining: 175,
    readyCount: 0,
    nextGap: 30,
    fullGap: 100,
    partial: false,
    rewards: { stone: 400, herb: 40, ore: 40, essence: 30, qi: 1 },
  });
  expect(report.locked.map((tier) => tier.threshold)).toEqual([30, 60, 100]);
  expect(
    report.sources.map(({ key, each, left, remaining }) => [
      key,
      each,
      left,
      remaining,
    ]),
  ).toEqual([
    ['daily', 15, 3, 45],
    ['tide', 20, 1, 20],
    ['tree', 5, 6, 30],
    ['journey', 10, 5, 50],
    ['feed', 5, 3, 15],
    ['arena', 15, 1, 15],
  ]);
  // A greedy 20 + 15 overshoots. Two daily completions hit 30 exactly.
  expect(report.routes).toEqual([
    {
      threshold: 30,
      gap: 30,
      plan: {
        actions: 2,
        gain: 30,
        steps: [{ key: 'daily', count: 2 }],
      },
    },
    {
      threshold: 100,
      gap: 100,
      plan: {
        actions: 7,
        gain: 100,
        steps: [
          { key: 'daily', count: 3 },
          { key: 'tide', count: 1 },
          { key: 'journey', count: 2 },
          { key: 'arena', count: 1 },
        ],
      },
    },
  ]);
  expect(
    deriveActivityAdvisor({
      ...fresh,
      sources: [...fresh.sources].reverse(),
      tiers: [...fresh.tiers].reverse(),
    }),
  ).toEqual(report);
});

test('Go TestActivityChestSourcesAndOldSave 的 105 分封顶，二境奖励按未领档合并', () => {
  const rewards = [
    { stone: 120, herb: 60 },
    { stone: 180, ore: 60, essence: 10 },
    { stone: 280, essence: 20, qi: 1 },
  ];
  const snapshot = {
    ...fresh,
    day: '2026-12-24',
    points: 100,
    sources: fresh.sources.map((row, i) => ({
      ...row,
      points: [30, 20, 10, 20, 10, 15][i],
    })),
    tiers: fresh.tiers.map((tier, i) => ({
      ...tier,
      reward: rewards[i],
      claimable: true,
    })),
  };
  const report = deriveActivityAdvisor(snapshot);
  expect(report).toMatchObject({
    points: 100,
    earned: 105,
    remaining: 70,
    partial: false,
    readyCount: 3,
    locked: [],
    routes: [],
    nextGap: null,
    fullGap: 0,
    rewards: { stone: 580, herb: 60, ore: 60, essence: 30, qi: 1 },
  });
  expect(report.sources.map((s) => s.remaining)).toEqual([15, 0, 20, 30, 5, 0]);
  act(() => {
    tree = create(page(snapshot));
  });
  act(() => tree.root.findByType('button').props.onClick());
  expect(content(tree.root)).toContain('各项共得 105 点');
  expect(content(tree.root)).toContain('逐一领取奖励');
  expect(content(tree.root)).not.toContain('最少步数补齐');
  const [first, second, final] = snapshot.tiers;
  const blocked = deriveActivityAdvisor({
    ...snapshot,
    tiers: [
      { ...first, claimed: true, claimable: false },
      second,
      { ...final, claimable: false, pill_full: true },
    ],
  });
  expect(blocked.pendingCount).toBe(2);
  expect(blocked.readyCount).toBe(1);
  expect(blocked.tiers[2]).toMatchObject({ blocked: true, ready: false });
  expect(blocked.rewards).toEqual({ stone: 460, ore: 60, essence: 30, qi: 1 });
  expect(blocked.allClaimed).toBe(false);
  const cleared = deriveActivityAdvisor({
    ...snapshot,
    tiers: snapshot.tiers.map((tier) => ({
      ...tier,
      claimed: true,
      claimable: false,
    })),
  });
  expect(cleared).toMatchObject({
    allClaimed: true,
    rewards: {},
    routes: [],
    readyCount: 0,
  });
  expect(deriveActivityAdvisor(fresh)).toMatchObject({
    points: 0,
    allClaimed: false,
    nextGap: 30,
  });
});

test('放生后回落到 25，跳过已领 30 档和不可计分的功课，规划 35 与 75 分', () => {
  const report = deriveActivityAdvisor({
    ...fresh,
    points: 25,
    tiers: [{ ...fresh.tiers[0], claimed: true }, ...fresh.tiers.slice(1)],
    sources: fresh.sources.map((s) => {
      if (s.key === 'daily') return { ...s, max_points: 0 };
      if (s.key === 'tree') return { ...s, points: 25 };
      return s;
    }),
  });
  expect(report.partial).toBe(false);
  expect(report.rewards).toEqual({ stone: 320, ore: 40, essence: 30, qi: 1 });
  expect(report.routes).toEqual([
    {
      threshold: 60,
      gap: 35,
      plan: {
        actions: 2,
        gain: 35,
        steps: [
          { key: 'tide', count: 1 },
          { key: 'arena', count: 1 },
        ],
      },
    },
    {
      threshold: 100,
      gap: 75,
      plan: {
        actions: 6,
        gain: 75,
        steps: [
          { key: 'tide', count: 1 },
          { key: 'journey', count: 4 },
          { key: 'arena', count: 1 },
        ],
      },
    },
  ]);
});

test('最后一档只规划一次，剩余功课按实际可计分上限计算，超出 100 的分数不计入', () => {
  const snapshot = {
    ...fresh,
    points: 95,
    sources: fresh.sources.map((s) => {
      if (s.key === 'daily') return { ...s, max_points: 15 };
      if (['tree', 'journey', 'feed'].includes(s.key))
        return { ...s, points: s.max_points };
      return s;
    }),
    tiers: fresh.tiers.map((tier) => ({
      ...tier,
      claimable: tier.threshold <= 95,
    })),
  };
  const report = deriveActivityAdvisor(snapshot);
  expect(report.sources[0]).toMatchObject({ left: 1, remaining: 15 });
  expect(report.routes).toEqual([
    {
      threshold: 100,
      gap: 5,
      plan: { actions: 1, gain: 15, steps: [{ key: 'daily', count: 1 }] },
    },
  ]);
  act(() => {
    tree = create(page(snapshot));
  });
  act(() => tree.root.findByType('button').props.onClick());
  expect(content(tree.root)).toContain('实际计入 5 点');
  expect(content(tree.root)).toContain('可领取 2 个宝箱');
});

test('空缺、重复、无穷及超大稀疏数组不给出虚假收益或不可执行路线', () => {
  const sparse = new Array(2 ** 32 - 1);
  const treeRow = fresh.sources[2];
  const invalid = {
    ...fresh,
    points: -0,
    sources: [
      treeRow,
      treeRow,
      null,
      { ...fresh.sources[0], points: -1 },
      { ...fresh.sources[3], max_points: Number.MAX_SAFE_INTEGER },
      { ...fresh.sources[4], each: Infinity },
    ],
    tiers: [
      { ...fresh.tiers[0], reward: { stone: Infinity, herb: -5, qi: 1 } },
      { ...fresh.tiers[1], reward: undefined },
      { ...fresh.tiers[2], reward: { stone: NaN, essence: -0, qi: 2 } },
    ],
  };
  expect(deriveActivityAdvisor(invalid)).toMatchObject({
    points: 0,
    remaining: 0,
    partial: true,
    sources: [],
    rewards: {},
    routes: [
      { threshold: 30, gap: 30, plan: null },
      { threshold: 100, gap: 100, plan: null },
    ],
  });
  for (const snapshot of [
    undefined,
    null,
    {},
    { points: NaN },
    { points: -1, sources: {}, tiers: 2 },
    { points: Infinity, sources: sparse, tiers: sparse },
    { points: -Infinity, sources: [null], tiers: [null] },
  ]) {
    expect(deriveActivityAdvisor(snapshot)).toMatchObject({
      points: null,
      partial: true,
      sources: [],
      tiers: [],
      rewards: {},
      routes: [],
      allClaimed: false,
    });
  }
  const numbers = [];
  JSON.stringify(deriveActivityAdvisor(invalid), (_, value) => {
    if (typeof value === 'number') numbers.push(value);
    return value;
  });
  expect(numbers.every((n) => Number.isFinite(n) && !Object.is(n, -0))).toBe(
    true,
  );
});

test('默认收起且不派生，展开显示来源、缺口与全档总收益，再收起不计算', () => {
  const derive = spyOn(advisor, 'deriveActivityAdvisor');
  try {
    act(() => {
      tree = create(page({}));
    });
    act(() => tree.update(page(fresh)));
    const toggle = tree.root.findByType('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(
      tree.root.findByProps({ id: toggle.props['aria-controls'] }).props.hidden,
    ).toBe(false);
    const text = content(tree.root);
    expect(text).toContain('下一档 · 30 点 · 还差 30 点');
    expect(text).toContain('满档 · 还差 100 点');
    expect(text).toContain('共 7 步 · 活跃 +100');
    expect(text).toContain('每次 +5 · 还可做 6 次，共 +30');
    expect(text).toContain('灵石 +400');
    expect(text).toContain('器魂 +30');
    act(() => toggle.props.onClick());
    act(() => tree.update(page({ points: 0 })));
    expect(derive).toHaveBeenCalledTimes(1);
    expect(content(tree.root)).not.toContain('灵石 +400');
    act(() => toggle.props.onClick());
    expect(content(tree.root)).toContain('资料不全');
    expect(content(tree.root)).not.toMatch(
      /NaN|Infinity|undefined|-0|已全部领取/,
    );
  } finally {
    derive.mockRestore();
  }
});

test('最高境界按 Go 的固定奖励和境界增量计入，拒绝范围内的伪造数额', () => {
  const peak = [
    { stone: 200, herb: 100 },
    { stone: 300, ore: 100, essence: 10 },
    { stone: 440, essence: 20, qi: 1 },
  ];
  const tiers = fresh.tiers.map((tier, i) => ({ ...tier, reward: peak[i] }));
  expect(deriveActivityAdvisor({ ...fresh, tiers })).toMatchObject({
    partial: false,
    rewards: { stone: 940, herb: 100, ore: 100, essence: 30, qi: 1 },
  });
  const forged = [
    { stone: 81, herb: 1 },
    { stone: 1, ore: 41, essence: 9 },
    { stone: 201, essence: 10, qi: 1 },
  ];
  expect(
    deriveActivityAdvisor({
      ...fresh,
      tiers: tiers.map((tier, i) => ({ ...tier, reward: forged[i] })),
    }),
  ).toMatchObject({ partial: true, rewards: { qi: 1 } });
});

test('已满和超限来源均不可重复使用，精简快照只报告可确定的步骤', () => {
  const report = deriveActivityAdvisor({
    day: fresh.day,
    points: 55,
    tiers: fresh.tiers.slice(1),
    sources: [
      { ...fresh.sources[0], points: 45 },
      { ...fresh.sources[1], points: 40 },
      { ...fresh.sources[2], points: 10 },
    ],
  });
  expect(report).toMatchObject({
    partial: true,
    remaining: 20,
    routes: [
      {
        threshold: 60,
        gap: 5,
        plan: { actions: 1, gain: 5, steps: [{ key: 'tree', count: 1 }] },
      },
      { threshold: 100, gap: 45, plan: null },
    ],
  });
});

test('同一份快照不能拼接不同境界的灵石和材料，固定奖励仍可信', () => {
  const report = deriveActivityAdvisor({
    ...fresh,
    tiers: [
      { ...fresh.tiers[0], reward: { stone: 120, herb: 60 } },
      ...fresh.tiers.slice(1),
    ],
  });
  expect(report.partial).toBe(true);
  expect(report.rewards).toEqual({ essence: 30, qi: 1 });
});

test('精简快照的非有限计分和无效日期不生成可领取状态', () => {
  const ready = { ...fresh.tiers[0], claimable: true };
  for (const snapshot of [
    { day: '2026-02-29', points: 30 },
    { day: { toString: null }, points: 30 },
    { day: fresh.day, points: NaN },
    { day: fresh.day, points: Infinity },
    { day: fresh.day, points: -1 },
    { day: fresh.day, points: Number.MAX_SAFE_INTEGER },
  ]) {
    expect(
      deriveActivityAdvisor({ ...snapshot, tiers: [ready] }),
    ).toMatchObject({
      partial: true,
      readyCount: 0,
    });
  }
});

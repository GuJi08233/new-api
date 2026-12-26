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
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { act, create } from 'react-test-renderer';
import zhCN from '../../../i18n/locales/zh-CN.json';
import AllianceAstrolabePanel from './AllianceAstrolabePanel';
import * as advisor from './astrolabe_advisor';

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

// AllianceAstrolabeView on Monday, independent of the alliance page calendar.
function chart(points, { infused = false, participated = true } = {}) {
  return {
    week: '2027-W01',
    day: '2027-01-04',
    points,
    target: 15,
    infused,
    participated,
    infuse_reward: { stone: 30, rep: 3 },
    infuse_contribution: 6,
    tiers: [3, 8, 15].map((target, i) => ({
      target,
      reached: points >= target,
      claimed: false,
      claimable: participated && points >= target,
      reward: { stone: [50, 90, 140][i], herb: [10, 20, 35][i] },
      contribution: [10, 18, 30][i],
    })),
  };
}

test('每日注灵免费，星辉逐次加一，3、8、15 点各档独立发放且只发一次', () => {
  const start = advisor.deriveAstrolabeAdvisor(
    chart(0, { participated: false }),
  );
  expect(start).toMatchObject({
    stage: 0,
    today: 1,
    remaining: 7,
    gain: { stone: 30, herb: 0, rep: 3, contribution: 6 },
    goal: { target: 3, gap: 3, help: 0, soloDate: '2027-01-06' },
    advice: ['infuse'],
  });
  for (const [target, stone, herb, contribution, stage] of [
    [3, 50, 10, 10, 1],
    [8, 90, 20, 18, 2],
    [15, 140, 35, 30, 3],
  ]) {
    const before = chart(target - 1);
    const reached = chart(target, { infused: true });
    for (const view of [before, reached]) {
      for (const tier of view.tiers) {
        if (tier.target < target) {
          tier.claimed = true;
          tier.claimable = false;
        }
      }
    }
    expect(advisor.deriveAstrolabeAdvisor(before)).toMatchObject({
      stage: stage - 1,
      ready: 0,
      after: 1,
      goal: { target, gap: 1, soloDate: before.day },
      gain: { stone: stone + 30, herb, rep: 3, contribution: contribution + 6 },
      advice: ['infuse', 'claimAfter'],
    });
    expect(advisor.deriveAstrolabeAdvisor(reached)).toMatchObject({
      stage,
      today: 0,
      remaining: 6,
      ready: 1,
      after: 0,
      gain: { stone, herb, rep: 0, contribution },
    });
    reached.tiers[stage - 1].claimed = true;
    expect(advisor.deriveAstrolabeAdvisor(reached).gain).toEqual({
      stone: 0,
      herb: 0,
      rep: 0,
      contribution: 0,
    });
  }
});

test('本周首次注灵可同时解锁既有和新增档，库存与仙盟贡献分别结算', () => {
  const astrolabe = chart(7, { participated: false });
  const snapshot = {
    astrolabe,
    utcDay: astrolabe.day,
    stone: 100,
    herb: 8,
    rep: 12,
    memberContribution: 10,
  };
  const original = structuredClone(snapshot);
  const report = advisor.deriveAstrolabeAdvisor(snapshot);
  expect(snapshot).toEqual(original);
  expect(report).toMatchObject({
    stage: 1,
    unlocked: { stone: 50, herb: 10, contribution: 10 },
    ready: 0,
    after: 2,
    gain: { stone: 170, herb: 30, rep: 3, contribution: 34 },
    balance: { stone: 270, herb: 38, rep: 15, contribution: 44 },
    advice: ['infuse', 'claimAfter'],
  });
  expect(report.tiers.map((tier) => tier.status)).toEqual([
    'after',
    'after',
    'pending',
  ]);
  const returning = advisor.deriveAstrolabeAdvisor(chart(7));
  expect(returning).toMatchObject({ ready: 1, after: 1, gain: report.gain });
  expect(returning.unlocked).toEqual(report.unlocked);
});

test('缺省预览按三档规则结算，异常奖励和资格不会导致溢出或误报可领', () => {
  const mini = {
    day: '2027-01-04',
    week: '2027-W01',
    points: 15,
    contribution: 6,
    participated: true,
    tiers: [3, 8, 15].map((target) => ({ target, reached: true })),
  };
  expect(advisor.deriveAstrolabeAdvisor(mini)).toMatchObject({
    ready: 3,
    gain: { stone: 310, herb: 65, rep: 3, contribution: 64 },
  });
  mini.infuse_reward = { stone: Infinity, rep: -1 };
  mini.tiers[0].reward = { stone: NaN, herb: -10 };
  mini.tiers[1].claimable = 'false';
  mini.tiers[2].reached = false;
  expect(advisor.deriveAstrolabeAdvisor(mini)).toMatchObject({
    ready: 1,
    gain: { stone: 80, herb: 10, rep: 3, contribution: 16 },
    advice: ['keep', 'claim', 'refresh'],
  });
  mini.tiers[0].reward.stone = Number.MAX_SAFE_INTEGER;
  expect(advisor.deriveAstrolabeAdvisor(mini)).toEqual({ advice: ['refresh'] });
});

test('满档不封顶，保留每日奖励和跨盟已领标记，尊重服务端不可领状态', () => {
  const first = chart(15, { participated: false });
  expect(advisor.deriveAstrolabeAdvisor(first)).toMatchObject({
    stage: 3,
    goal: null,
    unlocked: { stone: 280, herb: 65, contribution: 58 },
    gain: { stone: 310, herb: 65, rep: 3, contribution: 64 },
    after: 3,
    advice: ['keep', 'claimAfter'],
  });
  const current = chart(16);
  current.tiers[0].claimed = true;
  current.tiers[1].claimable = false;
  const report = advisor.deriveAstrolabeAdvisor(current);
  expect(report).toMatchObject({
    points: 16,
    goal: null,
    ready: 1,
    after: 0,
    gain: { stone: 170, herb: 35, rep: 3, contribution: 36 },
    advice: ['keep', 'claim', 'refresh'],
  });
  expect(report.tiers.map((tier) => tier.status)).toEqual([
    'claimed',
    'unknown',
    'ready',
  ]);
  const changed = chart(2);
  changed.tiers[0].claimed = true;
  expect(advisor.deriveAstrolabeAdvisor(changed)).toMatchObject({
    stage: 0,
    after: 0,
    gain: { stone: 30, contribution: 6 },
  });
  const done = chart(18, { infused: true });
  for (const tier of done.tiers) tier.claimed = true;
  expect(advisor.deriveAstrolabeAdvisor(done)).toMatchObject({
    stage: 3,
    goal: null,
    today: 0,
    advice: ['done'],
  });
});

test('按 UTC 周日截断个人进度，跨年 ISO 周与次日资格只按新快照计算', () => {
  const sunday = { ...chart(1), day: '2027-01-03', week: '2026-W53' };
  expect(advisor.deriveAstrolabeAdvisor(sunday)).toMatchObject({
    remaining: 1,
    goal: { gap: 2, help: 1, soloDate: null },
    advice: ['infuse', 'help'],
  });
  expect(
    advisor.deriveAstrolabeAdvisor({ ...sunday, infused: true }),
  ).toMatchObject({
    today: 0,
    remaining: 0,
    goal: { gap: 2, help: 2 },
    advice: ['help'],
  });
  expect(
    advisor.deriveAstrolabeAdvisor({ astrolabe: sunday, utcDay: '2027-01-04' }),
  ).toEqual({ advice: ['refresh'] });
  const monday = chart(1, { infused: true });
  expect(advisor.deriveAstrolabeAdvisor(monday)).toMatchObject({
    remaining: 6,
    goal: { gap: 2, soloDate: '2027-01-06' },
    advice: ['tomorrow'],
  });
  expect(
    advisor.deriveAstrolabeAdvisor({
      ...monday,
      day: '2027-01-05',
      infused: false,
    }),
  ).toMatchObject({ today: 1, remaining: 6, goal: { soloDate: '2027-01-06' } });
  expect(advisor.deriveAstrolabeAdvisor(chart(8)).goal).toEqual({
    target: 15,
    gap: 7,
    help: 0,
    soloDate: '2027-01-10',
  });
});

test('空快照、未入盟、非法周期和异常库存安全降级，精简快照不推定领奖资格', () => {
  expect(advisor.deriveAstrolabeAdvisor({ alliance: null })).toEqual({
    advice: ['join'],
  });
  for (const value of [
    undefined,
    null,
    {},
    { astrolabe: null },
    { ...chart(3), day: '2027-02-29' },
    { ...chart(3), week: '2026-W53' },
    { ...chart(3), infused: 'false' },
    ...[NaN, Infinity, -Infinity, 2.5, Number.MAX_VALUE].map((n) => chart(n)),
  ]) {
    expect(advisor.deriveAstrolabeAdvisor(value)).toEqual({
      advice: ['refresh'],
    });
  }

  const mini = { points: 8, week: '2027-W01', day: '2027-01-04' };
  expect(advisor.deriveAstrolabeAdvisor(mini)).toMatchObject({
    stage: 2,
    ready: 0,
    after: 0,
    goal: { target: 15, gap: 7 },
    gain: { stone: 30, herb: 0, rep: 3, contribution: 6 },
    advice: ['infuse', 'refresh'],
  });
  const tiers = [null, { target: 8, reward: { stone: Infinity } }, 1];
  Object.defineProperty(tiers, 3, {
    get() {
      throw Error('越过三档');
    },
  });
  for (const stock of [-1, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    const report = advisor.deriveAstrolabeAdvisor({
      astrolabe: { ...mini, points: -1, tiers },
      stone: stock,
      herb: 0,
      rep: 0,
      memberContribution: 1,
    });
    expect(report).toMatchObject({ points: 0, balance: null });
    expect(report.tiers).toHaveLength(3);
    const numbers = [
      report.points,
      ...Object.values(report.gain),
      ...report.tiers.map((t) => t.gap),
    ];
    for (const value of numbers) {
      expect(Number.isSafeInteger(value)).toBe(true);
      expect(Object.is(value, -0)).toBe(false);
    }
  }
});

test('无星盘不挂载，折叠零派生，展开精简星盘显示真实档位与建议', () => {
  const derive = spyOn(advisor, 'deriveAstrolabeAdvisor');
  const page = (astrolabe) => (
    <I18nextProvider i18n={i18n}>
      <AllianceAstrolabePanel astrolabe={astrolabe} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page());
    });
    expect(tree.toJSON()).toBeNull();
    const mini = { day: '2027-01-04', week: '2027-W01', points: 2 };
    act(() => tree.update(page({ ...mini, tiers: [null] })));
    act(() =>
      tree.update(
        page({
          ...mini,
          tiers: [{ target: 3, reached: false, claimed: false }],
        }),
      ),
    );
    const button = tree.root.findByProps({
      'data-testid': 'astrolabe-advisor-toggle',
    });
    expect(button.props['aria-expanded']).toBe(false);
    expect(derive).not.toHaveBeenCalled();
    act(() => button.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const body = tree.root.findByProps({ id: button.props['aria-controls'] });
    expect(body.props.hidden).toBe(false);
    const content = JSON.stringify(tree.toJSON());
    expect(content).toContain('还差 1 点，需 1 人次注灵');
    expect(content).toContain('灵石 +80 · 灵草 +10 · 声望 +3 · 贡献 +16');
    expect(content).not.toMatch(
      /NaN|Infinity|\{\{|games\.wendao\.astrolabeAdvisor/,
    );
    act(() => button.props.onClick());
    act(() => tree.update(page(chart(15))));
    expect(derive).toHaveBeenCalledTimes(1);
    expect(body.props.hidden).toBe(true);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
  }
});

test('未入盟的列表快照、互斥参与标记和贡献上限不产生虚假收益', () => {
  expect(
    advisor.deriveAstrolabeAdvisor({ self: 1, list: [], caps: [] }),
  ).toEqual({
    advice: ['join'],
  });
  const astrolabe = chart(0, { participated: false });
  expect(
    advisor.deriveAstrolabeAdvisor({ ...astrolabe, infused: true }),
  ).toEqual({
    advice: ['refresh'],
  });
  const limit = Number.MAX_SAFE_INTEGER;
  expect(
    advisor.deriveAstrolabeAdvisor({
      astrolabe,
      memberContribution: limit - 5,
    }),
  ).toEqual({
    advice: ['refresh'],
  });
  expect(
    advisor.deriveAstrolabeAdvisor({
      astrolabe,
      memberContribution: limit - 6,
    }),
  ).toMatchObject({
    advice: ['infuse'],
    gain: { contribution: 6 },
  });
});

test('精简、乱序和重复档以目标点数匹配，资格未知时仍显示跨年周日的盟友缺口', () => {
  const full = { ...chart(8), week: '2026-W53', day: '2027-01-03' };
  const [first, second] = full.tiers;
  expect(
    advisor.deriveAstrolabeAdvisor({ ...full, tiers: [second] }),
  ).toMatchObject({
    ready: 1,
    gain: { stone: 120, herb: 20, rep: 3, contribution: 24 },
    goal: { gap: 7, help: 6, soloDate: null },
    advice: ['infuse', 'claim', 'refresh', 'help'],
  });
  expect(
    advisor.deriveAstrolabeAdvisor({
      ...full,
      tiers: [second, first, { ...second, claimed: true }],
    }),
  ).toMatchObject({
    ready: 1,
    gain: { stone: 80, herb: 10, rep: 3, contribution: 16 },
    advice: ['infuse', 'claim', 'refresh', 'help'],
  });
});

test('跨年首周按 ISO 周年和 UTC 日计算，负零与精简库存不污染预测', () => {
  const view = {
    ...chart(-0, { participated: false }),
    week: '2025-W01',
    day: '2024-12-30',
  };
  const report = advisor.deriveAstrolabeAdvisor({
    astrolabe: view,
    stone: -0,
    herb: -0,
    rep: -0,
    memberContribution: -0,
  });
  expect(report).toMatchObject({
    points: 0,
    remaining: 7,
    goal: { gap: 3, help: 0, soloDate: '2025-01-01' },
    balance: { stone: 30, herb: 0, rep: 3, contribution: 6 },
  });
  for (const value of [
    report.points,
    ...Object.values(report.balance),
    ...Object.values(report.gain),
  ]) {
    expect(Object.is(value, -0)).toBe(false);
  }
});

test('精简快照已注灵即已参与，服务端明确无可领时不推算星辉礼', () => {
  const view = {
    day: '2027-01-04',
    week: '2027-W01',
    points: 3,
    infused: true,
    tiers: [{ target: 3, reached: true }],
  };
  expect(advisor.deriveAstrolabeAdvisor(view)).toMatchObject({
    ready: 1,
    today: 0,
    gain: { stone: 50, herb: 10, rep: 0, contribution: 10 },
  });
  expect(
    advisor.deriveAstrolabeAdvisor({ ...view, claimable: false }),
  ).toMatchObject({
    ready: 0,
    gain: { stone: 0, herb: 0, rep: 0, contribution: 0 },
    advice: ['refresh'],
  });
});

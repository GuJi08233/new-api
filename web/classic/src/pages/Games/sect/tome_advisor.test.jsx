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

import { beforeAll, expect, spyOn, test } from 'bun:test';
import React from 'react';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import zhCN from '../../../i18n/locales/zh-CN.json';
import TomeAdvisorPanel from './TomeAdvisorPanel';
import * as advisor from './tome_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en, 'zh-CN': zhCN } });
});

const study = {
  day: '2026-12-25',
  total_level: 6,
  studied_today: false,
  days: 30,
  stone: 24,
  exp: 10,
  milestones: [
    {
      tier: 1,
      required: 3,
      claimed: false,
      claimable: true,
      reward: { stone: 90, herb: 40 },
    },
    {
      tier: 2,
      required: 8,
      claimed: false,
      claimable: false,
      reward: { stone: 180, herb: 90 },
    },
    {
      tier: 3,
      required: 15,
      claimed: false,
      claimable: false,
      reward: { stone: 320, herb: 160 },
    },
  ],
};
const base = {
  founded: true,
  buildings: [{ key: 'hall', level: 4 }],
  tome_study: study,
  res: { stone: 2600, ore: 1100, rep: 380 },
  rare: { zhuguo: 1 },
  manuals: [
    {
      id: 7,
      name: '剑诀',
      school: 'sword',
      level: 3,
      next_cost: {
        stone: 4500,
        ore: 1400,
        rep: 380,
        rare: 'zhuguo',
        rare_n: 2,
      },
    },
    {
      id: 8,
      name: '丹经',
      school: 'alchemy',
      level: 2,
      next_cost: { stone: 2400, ore: 800, rep: 240 },
    },
    {
      id: 9,
      name: '锻体',
      school: 'body',
      level: 1,
      next_cost: { stone: 1200, ore: 400, rep: 140 },
    },
  ],
};
const derive = advisor.deriveTomeAdvisor;

test('温书看总重，藏经印按 3 / 8 / 15 重，天数和错误标记不能提前解锁', () => {
  const unchanged = structuredClone(base);
  const report = derive(base);
  expect(report.daily).toEqual({ state: 'preview', stone: 24, exp: 10 });
  expect(
    report.seals.map((s) => [s.remaining, s.claimable, s.stone, s.herb]),
  ).toEqual([
    [0, true, 90, 40],
    [2, false, 180, 90],
    [9, false, 320, 160],
  ]);
  expect(report.nextSeal.tier).toBe(2);
  const stale = derive({
    ...base,
    tome_study: {
      ...study,
      milestones: study.milestones.map((m) => ({
        ...m,
        claimed: m.tier === 1,
        claimable: true,
      })),
    },
  });
  expect(stale.seals.some((s) => s.claimable)).toBe(false);
  expect(base).toEqual(unchanged);
});

test('各卷分别比较已生效、边际加成、报价、材料与仅靠温书增收的回收次数', () => {
  const report = derive(base);
  expect(report.volumes.map((v) => [v.remaining, v.bonus])).toEqual([
    [2, { combat_pct: 12 }],
    [3, { double_pill_pct: 6, alchemy_score: 4 }],
    [4, { mission_pct: 3, injury_reduce_pct: 8 }],
  ]);
  const [body, alchemy, sword] = report.recommendations;
  expect(body).toMatchObject({
    id: 9,
    ready: true,
    nextLevel: 2,
    extraStone: 2,
    extraExp: 1,
    gain: { mission_pct: 3, injury_reduce_pct: 8 },
    payback: 600,
  });
  expect(alchemy).toMatchObject({
    id: 8,
    ready: true,
    gain: { double_pill_pct: 3, alchemy_score: 2 },
    payback: 1200,
  });
  expect(sword).toMatchObject({
    id: 7,
    ready: false,
    gain: { combat_pct: 4 },
    payback: 2250,
  });
  expect(sword.costs.at(-1)).toEqual({
    key: 'zhuguo',
    need: 2,
    have: 1,
    gap: 1,
  });
  // Either of the first two upgrades fits, but the cheapest pair does not.
  expect(report.plan.affordable).toBe(false);
  expect(report.plan.costs).toEqual([
    { key: 'stone', need: 3600, have: 2600, gap: 1000 },
    { key: 'ore', need: 1200, have: 1100, gap: 100 },
    { key: 'rep', need: 380, have: 380, gap: 0 },
  ]);
});

test('首次编纂开启整份微礼，最省灵石的初悟印路线须编纂三部不同流派', () => {
  const report = derive({
    ...base,
    manuals: [],
    tome_study: { ...study, total_level: 0 },
  });
  expect(report.daily.state).toBe('empty');
  expect(report.recommendations).toHaveLength(1);
  expect(report.recommendations[0]).toMatchObject({
    id: null,
    nextLevel: 1,
    stone: 600,
    extraStone: 14,
    extraExp: 5,
    payback: 43,
  });
  expect(report.recommendations[0].choices.slice(-2)).toEqual([
    { school: 'spirit', bonus: { cultivate_pct: 5 } },
    { school: 'array', bonus: { prod_pct: 4 } },
  ]);
  expect(report.plan.targets).toEqual(Array(3).fill({ id: null, level: 1 }));
  expect(report.plan.costs.map((c) => [c.key, c.need, c.gap])).toEqual([
    ['stone', 1800, 0],
    ['ore', 600, 0],
    ['rep', 240, 0],
  ]);
});

test('贯通印按完整升级链合计朱果与九叶灵芝，不能重复计算已学重数', () => {
  const report = derive({
    ...base,
    tome_study: { ...study, total_level: 8 },
    manuals: base.manuals.map(({ id, school }, i) => ({
      id,
      school,
      level: [3, 4, 1][i],
    })),
  });
  expect(report.nextSeal).toMatchObject({ tier: 3, remaining: 7 });
  expect(report.plan.costs.map((c) => [c.key, c.need])).toEqual([
    ['stone', 36600],
    ['ore', 11200],
    ['rep', 2940],
    ['zhuguo', 4],
    ['lingzhi', 6],
  ]);
  expect(report.recommendations.every((r) => !r.quoted && !r.ready)).toBe(true);
  expect(report.plan.costs.at(-1).gap).toBe(6);
});

test('单卷报价和规则优先，库存可覆盖的方案排在较便宜但缺料的方案前', () => {
  const sect = {
    ...base,
    tome_study: { ...study, total_level: 7 },
    manuals: [
      { ...base.manuals[0], next_cost: { stone: 500 } },
      { ...base.manuals[1], level: 3, next_cost: { stone: 900 } },
      { ...base.manuals[2], next_cost: undefined, bonus: { mission_pct: 4 } },
    ],
    res: { stone: 1600, ore: 2000, rep: 500 },
  };
  const manualRules = {
    schools: [{ school: 'body', primary_per: 5, secondary_per: 6 }],
    upgrade_costs: [{ stone: 1501 }],
  };
  const stocked = derive({ sect, manualRules });
  expect(stocked.plan).toMatchObject({
    targets: [{ id: 9, level: 2 }],
    stone: 1501,
    affordable: true,
  });
  expect(stocked.recommendations[0]).toMatchObject({
    id: 9,
    gain: { mission_pct: 6, injury_reduce_pct: 6 },
    payback: 751,
  });
  const withFruit = derive({
    sect: { ...sect, rare: { zhuguo: 2 } },
    manualRules,
  });
  expect(withFruit.plan).toMatchObject({
    targets: [{ id: 7, level: 4 }],
    stone: 500,
    affordable: true,
  });
  expect(withFruit.recommendations[0].id).toBe(7);
});

test('满重只保留进度和可领印，温书后精进不追补实收，跨日不显示旧日收益', () => {
  const sect = {
    ...base,
    manuals: base.manuals.map((m) => ({ ...m, level: 5 })),
    tome_study: {
      ...study,
      total_level: 15,
      studied_today: true,
      exp: 0.5,
      stone: 40,
    },
  };
  const report = derive(sect);
  expect(report).toMatchObject({
    allMaxed: true,
    plan: null,
    nextSeal: null,
    recommendations: [],
    daily: { state: 'received', stone: 40, exp: 0.5 },
  });
  const expired = derive({ sect, expired: true });
  expect(expired.daily).toEqual({ state: 'expired' });
  expect(expired.seals).toEqual(report.seals);
  expect(
    derive({
      ...sect,
      tome_study: {
        ...study,
        day: '2026-12-26',
        total_level: 15,
        stone: 42,
        exp: 19,
      },
    }).daily,
  ).toEqual({ state: 'preview', stone: 42, exp: 19 });
});

test('空档、未开楼、精简快照与重复记录不会伪造研读路线或可领取状态', () => {
  for (const input of [
    null,
    undefined,
    {},
    [],
    { hall: 4 },
    { study: { total_level: -1 } },
  ])
    expect(derive(input).state).toBe('missing');
  for (const input of [
    { ...base, founded: false },
    { buildings: [{ key: 'hall', level: 3 }] },
  ])
    expect(derive(input).state).toBe('locked');
  for (const manuals of [
    undefined,
    {},
    [null],
    [...base.manuals, base.manuals[0]],
    base.manuals.slice(1),
  ]) {
    const report = derive({
      ...base,
      manuals,
      tome_study: { ...study, milestones: undefined },
    });
    expect(report).toMatchObject({
      state: 'partial',
      total: 6,
      plan: null,
      recommendations: [],
      allMaxed: false,
    });
    expect(report.seals.every((s) => !s.claimable)).toBe(true);
  }
});

test('非有限值、负零、恶意属性和超大输入不能污染展示或将坏报价变成可支付', () => {
  const poison = {
    toString() {
      throw Error('unexpected coercion');
    },
  };
  const hostile = {
    get manuals() {
      throw Error('broken record');
    },
  };
  expect(derive(hostile).state).toBe('missing');
  for (const value of [
    NaN,
    Infinity,
    -Infinity,
    -1,
    -0,
    2 ** 60,
    poison,
    9n,
    Symbol(),
  ]) {
    const report = derive({
      ...base,
      res: { stone: value, ore: 2000, rep: 900 },
      rare: { zhuguo: value },
      tome_study: {
        ...study,
        studied_today: true,
        exp: value,
        milestones: [null, value],
      },
      manuals: [
        { ...base.manuals[0], name: value, next_cost: { stone: value } },
        ...base.manuals.slice(1),
      ],
    });
    expect(report.recommendations.map((r) => r.id)).toEqual([9, 8]);
    expect(report.recommendations.some((r) => r.ready)).toBe(false);
    expect(report.plan).toBeNull();
    JSON.stringify(report, (_, n) => {
      if (typeof n === 'number')
        expect(Number.isFinite(n) && !Object.is(n, -0)).toBe(true);
      return n;
    });
  }
});

test('折叠时不派生，展开只读、支持即时换语和关闭后清空明细', async () => {
  const spy = spyOn(advisor, 'deriveTomeAdvisor');
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <TomeAdvisorPanel {...base} />
        </I18nextProvider>,
      );
    });
    const toggle = tree.root.findByType('button');
    expect(spy).not.toHaveBeenCalled();
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() => toggle.props.onClick());
    expect(spy).toHaveBeenCalledTimes(1);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    expect(
      tree.root.findByProps({ id: toggle.props['aria-controls'] }).props.hidden,
    ).toBe(false);
    expect(
      tree.root.findAllByType('progress').map((p) => p.props.value),
    ).toEqual([1, 2, 3]);
    expect(JSON.stringify(tree.toJSON())).toContain('Seal of Harmony');
    expect(tree.root.findAllByType('progress')[0].props['aria-label']).toBe(
      '锻体 · Body Dao Secret Manual',
    );
    await act(async () => {
      await i18n.changeLanguage('zh-CN');
    });
    const translated = JSON.stringify(tree.toJSON());
    expect(translated).toContain('距「融会印」还差 2 重');
    expect(translated).toContain('双倍出丹 +3%');
    expect(translated).not.toMatch(/games\.wendao\.|NaN|undefined|\{\{/);
    act(() => toggle.props.onClick());
    expect(tree.root.findAllByType('progress')).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
    spy.mockRestore();
    await i18n.changeLanguage('en');
  }
});

test('精简藏经印按层级定位，过期的日期或错误的回执不能变为新预览', () => {
  const snapshot = {
    hall: 4,
    study: {
      ...study,
      total_level: 8,
      studied_today: true,
      exp: Infinity,
      milestones: [{ ...study.milestones[1], claimable: true }],
    },
  };
  const partial = derive(snapshot);
  expect(partial.daily).toBeNull();
  expect(partial.seals.map((seal) => seal.claimable)).toEqual([
    false,
    true,
    false,
  ]);
  expect(derive({ ...snapshot, utcDay: '2026-12-26' }).daily).toEqual({
    state: 'expired',
  });
});

test('精简快照省略主殿时保留服务端研读记录，明确未解锁时不可推荐', () => {
  const compact = {
    study,
    manuals: base.manuals,
    res: base.res,
    rare: base.rare,
  };
  expect(derive(compact)).toEqual(derive(base));
  for (const founded of [false, 'false', 0]) {
    expect(derive({ ...compact, founded }).state).toBe('locked');
  }
  expect(derive({ ...compact, hall: 3 }).state).toBe('locked');
  expect(
    derive({
      ...base,
      buildings: [...base.buildings, { key: 'library', level: 0 }],
    }),
  ).toEqual(derive(base));
});

test('重复印不能冒充可领，满重已领三印后没有任何补全或领奖提示', () => {
  const first = study.milestones[0];
  const duplicate = derive({
    ...base,
    study: { ...study, milestones: [first, { ...first, claimed: true }] },
  });
  expect(duplicate.seals.some((m) => m.claimable)).toBe(false);
  const full = derive({
    ...base,
    manuals: base.manuals.map((m) => ({ ...m, level: 5 })),
    study: {
      ...study,
      total_level: 15,
      milestones: study.milestones.map((m) => ({ ...m, claimed: true })),
    },
  });
  expect(full.seals.every((m) => m.claimed && !m.claimable)).toBe(true);
  expect(full).toMatchObject({
    allMaxed: true,
    recommendations: [],
    plan: null,
    nextSeal: null,
  });
});

test('库存超出精确整数范围时不报告可支付，实收按回执保留，汇总溢出不提供路线', () => {
  const report = derive({
    ...base,
    res: { ...base.res, stone: 2 ** 63 },
    study: { ...study, studied_today: true, stone: 1, exp: 0 },
  });
  expect(report.daily).toEqual({ state: 'received', stone: 1, exp: 0 });
  expect(report.plan.affordable).toBe(false);
  expect(report.plan.costs[0]).toEqual({
    key: 'stone',
    need: 3600,
    have: null,
    gap: null,
  });
  expect(report.recommendations.every((r) => !r.ready && r.unknownStock)).toBe(
    true,
  );
  expect(
    derive({
      ...base,
      manuals: base.manuals.map((m) => ({
        ...m,
        next_cost: { stone: Number.MAX_SAFE_INTEGER },
      })),
    }).plan,
  ).toBeNull();
});

test('读取异常的嵌套快照安全降级，已校验的加成不会二次读取成非有限值', () => {
  const rows = [study.milestones[0]];
  Object.defineProperty(rows, 0, {
    get() {
      throw Error('invalid seal');
    },
  });
  expect(derive({ ...base, study: { ...study, milestones: rows } }).state).toBe(
    'missing',
  );
  let reads = 0;
  const bonus = {
    get combat_pct() {
      return reads++ === 0 ? 12 : Infinity;
    },
  };
  const report = derive({
    ...base,
    manuals: [{ ...base.manuals[0], bonus }, ...base.manuals.slice(1)],
  });
  expect(report.volumes[0].bonus.combat_pct).toBe(12);
});

test('规则下调重数上限时不会引导玩家追求不可达的藏经印', () => {
  const report = derive({
    ...base,
    manualRules: { max_level: 2 },
    manuals: base.manuals.map((m) => ({ ...m, level: 2 })),
  });
  expect(report).toMatchObject({ allMaxed: true, nextSeal: null, plan: null });
});

test('报价与库存只使用已校验的数值，材料短缺时不得显示可支付', () => {
  let prices = 0;
  let balances = 0;
  const report = derive({
    ...base,
    res: {
      ...base.res,
      get stone() {
        return balances++ === 0 ? 0 : 8000;
      },
    },
    manuals: [
      {
        ...base.manuals[2],
        next_cost: {
          get stone() {
            return prices++ === 0 ? 1200 : Infinity;
          },
        },
      },
      ...base.manuals.slice(0, 2),
    ],
  });
  const body = report.recommendations.find((option) => option.id === 9);
  expect(body).toMatchObject({ stone: 1200, ready: false, affordable: false });
  expect(body.costs[0]).toEqual({
    key: 'stone',
    have: 0,
    need: 1200,
    gap: 1200,
  });
  expect(report.recommendations.some((option) => option.ready)).toBe(false);
  expect(report.plan.affordable).toBe(false);
});

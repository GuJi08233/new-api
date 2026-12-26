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
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, expect, spyOn, test } from 'bun:test';
import zhCN from '../../../i18n/locales/zh-CN.json';
import SectManualAdvisorPanel from './SectManualAdvisorPanel';
import * as advisor from './sect_manual_advisor';

const i18n = i18next.createInstance();

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

const base = {
  founded: true,
  buildings: [{ key: 'hall', level: 4 }],
  manuals: [
    { id: 7, name: '青莲剑诀', school: 'sword', level: 3 },
    { id: 8, name: '九转丹经', school: 'alchemy', level: 2 },
  ],
  res: { stone: 8000, herb: 10, ore: 3000, rep: 800 },
  rare: { zhuguo: 2, lingzhi: 0 },
};

const textOf = (node) =>
  typeof node === 'string' ? node : (node.children ?? []).map(textOf).join('');

const page = (sect) => (
  <I18nextProvider i18n={i18n}>
    <SectManualAdvisorPanel {...advisor.manualAdvisorView(sect)} />
  </I18nextProvider>
);

test('严格按 Go 藏经规则汇总被动、满重差额和下一重费用', () => {
  const report = advisor.deriveManualAdvisor(base);
  expect(report.unlocked).toBe(true);
  expect(report.bonuses).toEqual({
    combat_pct: 12,
    double_pill_pct: 6,
    alchemy_score: 4,
  });
  expect(
    report.progress.map(({ school, level, remaining }) => [
      school,
      level,
      remaining,
    ]),
  ).toEqual([
    ['sword', 3, 2],
    ['alchemy', 2, 3],
    ['body', 0, 5],
    ['spirit', 0, 5],
    ['array', 0, 5],
  ]);
  expect(report.recommendations[0]).toMatchObject({
    school: 'alchemy',
    nextLevel: 3,
    affordable: true,
    costs: [
      { key: 'stone', need: 2400, have: 8000, gap: 0 },
      { key: 'ore', need: 800, have: 3000, gap: 0 },
      { key: 'rep', need: 240, have: 800, gap: 0 },
    ],
  });
  expect(report.recommendations[1]).toMatchObject({
    school: 'sword',
    nextLevel: 4,
  });
  expect(report.recommendations[1].costs).toContainEqual({
    key: 'zhuguo',
    need: 2,
    have: 2,
    gap: 0,
  });
});

test('未建宗、主殿不足与空快照均不启用秘卷加成或研习', () => {
  for (const input of [null, undefined, {}, { sect: null }]) {
    expect(advisor.deriveManualAdvisor(input)).toMatchObject({
      hasSnapshot: false,
      unlocked: false,
      recommendations: [],
      bonuses: {},
      allMaxed: false,
    });
  }
  for (const patch of [
    { founded: false },
    { buildings: [] },
    {
      buildings: [
        { key: 'hall', level: 3 },
        { key: 'library', level: 10 },
      ],
    },
    { buildings: [{ key: 'hall', level: Infinity }] },
    { manualRules: { min_hall: 5 } },
  ]) {
    const report = advisor.deriveManualAdvisor({
      ...base,
      manual_bonuses: { combat_pct: 12 },
      ...patch,
    });
    expect(report).toMatchObject({
      unlocked: false,
      bonuses: {},
      recommendations: [],
      allMaxed: false,
    });
  }
  expect(advisor.deriveManualAdvisor({ hall: 4, manuals: [] })).toMatchObject({
    unlocked: true,
    manualCount: 0,
    allMaxed: false,
    recommendation: null,
  });
});

test('五流派的满重上限与被动单位分别计算，不把满重卷加入研习队列', () => {
  const full = advisor.deriveManualAdvisor({
    ...base,
    manuals: [
      { id: 1, school: 'body', level: 5 },
      { id: 2, school: 'spirit', level: 5 },
      { id: 3, school: 'array', level: 7, next_cost: { stone: 1 } },
    ],
  });
  expect(full).toMatchObject({
    manualCount: 3,
    allMaxed: true,
    recommendation: null,
    recommendations: [],
    bonuses: {
      mission_pct: 15,
      injury_reduce_pct: 40,
      cultivate_pct: 25,
      prod_pct: 20,
    },
  });
  const mixed = advisor.deriveManualAdvisor({
    ...base,
    manuals: [
      { id: 1, school: 'sword', level: 5 },
      { id: 2, school: 'alchemy', level: 5 },
      { id: 3, school: 'body', level: 4 },
    ],
  });
  expect(mixed.bonuses).toEqual({
    combat_pct: 20,
    double_pill_pct: 15,
    alchemy_score: 10,
    mission_pct: 12,
    injury_reduce_pct: 32,
  });
  expect(mixed.allMaxed).toBe(false);
  expect(mixed.recommendations).toHaveLength(1);
  expect(mixed.recommendation).toMatchObject({
    nextLevel: 5,
    gain: { mission_pct: 3, injury_reduce_pct: 8 },
    nextBonus: { mission_pct: 15, injury_reduce_pct: 40 },
  });
});

test('Go 第 2 至 5 重费用逐项匹配，库存恰足、零库存及缺失库存分开处理', () => {
  const prices = [
    { stone: 1200, ore: 400, rep: 140 },
    { stone: 2400, ore: 800, rep: 240 },
    { stone: 4500, ore: 1400, rep: 380, rare: 'zhuguo', rare_n: 2 },
    { stone: 8000, ore: 2400, rep: 600, rare: 'lingzhi', rare_n: 2 },
  ];
  for (const [index, price] of prices.entries()) {
    const { rare, rare_n, ...res } = price;
    const manuals = [{ id: 91, school: 'array', level: index + 1 }];
    const exact = {
      hall: 4,
      manuals,
      res,
      rare: rare ? { [rare]: rare_n } : {},
    };
    const preview = advisor.deriveManualAdvisor(exact).recommendation;
    const needs = { ...res };
    if (rare) needs[rare] = rare_n;
    expect(preview.costs).toEqual(
      Object.entries(needs).map(([key, need]) => ({
        key,
        need,
        have: need,
        gap: 0,
      })),
    );
    expect(preview).toMatchObject({
      affordable: true,
      ready: false,
      nextLevel: index + 2,
    });
    const quoted = { ...exact, manualRules: { upgrade_costs: prices } };
    expect(advisor.deriveManualAdvisor(quoted).recommendation.ready).toBe(true);
    const empty = advisor.deriveManualAdvisor({
      ...quoted,
      res: {},
      rare: {},
    }).recommendation;
    expect(empty).toMatchObject({
      ready: false,
      affordable: false,
      unknownStock: false,
    });
    expect(empty.costs).toEqual(
      Object.entries(needs).map(([key, need]) => ({
        key,
        need,
        have: 0,
        gap: need,
      })),
    );
    const unknown = advisor.deriveManualAdvisor({
      ...quoted,
      res: undefined,
      rare: undefined,
    }).recommendation;
    expect(unknown).toMatchObject({
      ready: false,
      affordable: false,
      unknownStock: true,
    });
    expect(
      unknown.costs.every(({ have, gap }) => have === null && gap === null),
    ).toBe(true);
    if (rare) {
      const short = advisor.deriveManualAdvisor({
        ...quoted,
        rare: { zhuguo: 3, lingzhi: 3, [rare]: 1 },
      }).recommendation;
      expect(short.ready).toBe(false);
      expect(short.costs.at(-1)).toEqual({
        key: rare,
        need: 2,
        have: 1,
        gap: 1,
      });
    }
  }
});

test('与手动研习一致，优先取单卷的当前加成和报价，升重后按规则预览', () => {
  const rules = {
    min_hall: 5,
    max_manuals: 2,
    max_level: 3,
    schools: [
      { school: 'sword', primary_per: 7 },
      { school: 'alchemy', primary_per: 12, secondary_per: 6 },
    ],
    upgrade_costs: [{ stone: 900 }, { stone: 1800 }],
  };
  const sect = {
    hall: 5,
    manuals: [
      {
        id: 7,
        school: 'sword',
        level: 1,
        bonus: { combat_pct: 9 },
        next_cost: { stone: 1200, ore: 400, rep: 140 },
      },
      { id: 8, school: 'alchemy', level: 2 },
    ],
    res: { ...base.res, stone: 1000 },
  };
  const report = advisor.deriveManualAdvisor({ sect, manualRules: rules });
  expect(report).toMatchObject({
    maxLevel: 3,
    maxManuals: 2,
    bonuses: { combat_pct: 9, double_pill_pct: 24, alchemy_score: 12 },
  });
  expect(report.progress[0].bonus).toEqual({ combat_pct: 9 });
  expect(report.recommendations[0]).toMatchObject({
    id: 7,
    ready: false,
    affordable: false,
    nextBonus: { combat_pct: 14 },
    gain: { combat_pct: 5 },
  });
  expect(report.recommendations[0].costs[0]).toEqual({
    key: 'stone',
    have: 1000,
    need: 1200,
    gap: 200,
  });
  expect(report.recommendations[1].costs[0].need).toBe(1800);
  const updated = advisor.deriveManualAdvisor({
    ...sect,
    manualRules: rules,
    res: { ...base.res, stone: 1800 },
  });
  expect(updated.recommendations.map((r) => r.ready)).toEqual([true, true]);
});

test('只让有有效报价且材料充足的秘卷排在可研习位置，不混算跨流派收益', () => {
  const sect = {
    ...base,
    manuals: [
      { id: 9, school: 'body', level: 1 },
      {
        id: 10,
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
        id: 11,
        school: 'spirit',
        level: 2,
        next_cost: { stone: 2400, ore: 800, rep: 240 },
      },
    ],
  };
  const report = advisor.deriveManualAdvisor(sect);
  expect(report.recommendations.map(({ id, ready }) => [id, ready])).toEqual([
    [11, true],
    [10, true],
    [9, false],
  ]);
  const missing = advisor.deriveManualAdvisor({ ...sect, rare: { zhuguo: 0 } });
  expect(
    missing.recommendations.map(({ id, affordable }) => [id, affordable]),
  ).toEqual([
    [11, true],
    [9, true],
    [10, false],
  ]);
  const invalid = advisor.deriveManualAdvisor({
    ...sect,
    res: { ...sect.res, herb: -1 },
  });
  expect(invalid.recommendations.every((r) => !r.ready && r.unknownStock)).toBe(
    true,
  );
});

test('ID 与重数必须能用于研习，异常记录不冒充可学或已满重', () => {
  for (const invalid of [
    undefined,
    0,
    -1,
    NaN,
    Infinity,
    1.5,
    '7',
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    const report = advisor.deriveManualAdvisor({
      ...base,
      manuals: [
        { id: invalid, school: 'sword', level: 1 },
        { id: 7, school: 'array', level: invalid },
        { id: 8, school: 'unknown', level: 1 },
        null,
      ],
    });
    expect(report).toMatchObject({
      manualCount: 0,
      recommendations: [],
      bonuses: {},
      truncated: true,
      allMaxed: false,
    });
  }
  const report = advisor.deriveManualAdvisor({
    ...base,
    manuals: [
      ...base.manuals,
      { id: 7, school: 'spirit', level: 1 },
      { id: 10, school: 'sword', level: 2 },
      { id: 11, school: 'body', level: 5 },
      { id: 12, school: 'array', level: 5 },
    ],
  });
  expect(report.manuals.map((m) => m.id)).toEqual([7, 8, 11]);
  expect(report.truncated).toBe(true);
});

test('非法报价不回退成可研习，非有限库存和加成不会污染缺口与预览', () => {
  for (const invalid of [-1, NaN, Infinity, 1.5]) {
    const manual = {
      id: 7,
      school: 'sword',
      level: 3,
      bonus: { combat_pct: invalid },
    };
    for (const quote of [
      {},
      { stone: invalid },
      { stone: 4500, rare: 'zhuguo', rare_n: invalid },
      { stone: 4500, rare: 'unknown', rare_n: 2 },
    ]) {
      const broken = advisor.deriveManualAdvisor({
        ...base,
        manuals: [{ ...manual, next_cost: quote }],
      });
      expect(broken.recommendations).toHaveLength(0);
      expect(broken.allMaxed).toBe(false);
    }
    const report = advisor.deriveManualAdvisor({
      ...base,
      manuals: [
        {
          ...manual,
          next_cost: {
            stone: 4500,
            ore: 1400,
            rep: 380,
            rare: 'zhuguo',
            rare_n: 2,
          },
        },
      ],
      manual_bonuses: { combat_pct: invalid },
      manualRules: {
        max_level: invalid,
        schools: [{ school: 'sword', primary_per: invalid }],
      },
      res: { ...base.res, stone: invalid },
      rare: { zhuguo: invalid },
    });
    expect(report.bonuses).toEqual({ combat_pct: 12 });
    expect(report.recommendation).toMatchObject({
      ready: false,
      affordable: false,
      unknownStock: true,
    });
    expect(report.recommendation.costs[0].gap).toBeNull();
    expect(report.recommendation.costs.at(-1).gap).toBeNull();
  }
});

test('坏档的流派、主殿和秘卷列表只读取有限前缀', () => {
  const records = new Array(100000);
  Object.defineProperty(records, 99999, {
    get() {
      throw new Error('unbounded scan');
    },
  });
  const report = advisor.deriveManualAdvisor({
    ...base,
    manuals: records,
    manualRules: { schools: records },
  });
  expect(report).toMatchObject({
    manualCount: 0,
    truncated: true,
    recommendations: [],
  });
  expect(
    advisor.deriveManualAdvisor({ ...base, buildings: records }).unlocked,
  ).toBe(false);
});

test('精简快照只含总加成时不推测卷数或满重，收到明细后再展示进度', () => {
  let tree;
  try {
    act(() => {
      tree = create(
        page({
          hall: 4,
          manual_bonuses: { combat_pct: 12, prod_pct: Infinity },
        }),
      );
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-manual-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'sect-manual-advisor-report',
    });
    expect(textOf(report)).toContain('斗法战力 +12%');
    expect(textOf(report)).not.toMatch(
      /Infinity|NaN|尚未编纂|已臻满重|可立即研习/,
    );
    expect(report.findAllByType('progress')).toHaveLength(0);

    act(() => tree.update(page({ hall: 4, manuals: [] })));
    expect(textOf(report)).toContain('尚未编纂功法。');
    act(() =>
      tree.update(
        page({ hall: 4, manuals: [{ id: 7, school: 'sword', level: 5 }] }),
      ),
    );
    expect(textOf(report)).toContain('已编纂功法均已臻满重。');
    expect(textOf(report)).toContain('斗法战力 +20%');
    expect(report.findAllByType('ol')).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
  }
});

test('折叠态完全跳过派生，展开后才计算', () => {
  const derive = spyOn(advisor, 'deriveManualAdvisor');
  let tree;
  try {
    act(() => {
      tree = create(page(base));
    });
    expect(derive).toHaveBeenCalledTimes(0);
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-manual-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(
      tree.root.findByProps({ 'data-testid': 'sect-manual-advisor-report' }),
    ).toBeTruthy();
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
  }
});

test('展开顾问只读展示，不提供任何写入动作', () => {
  let tree;
  try {
    act(() => {
      tree = create(page(base));
    });
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'sect-manual-advisor-toggle' })
        .props.onClick(),
    );
    const report = tree.root.findByProps({
      'data-testid': 'sect-manual-advisor-report',
    });
    expect(textOf(report)).toContain('当前被动加成');
    expect(report.findAllByType('button')).toHaveLength(0);
    expect(textOf(report)).toContain('升至 4 重后 大比/论剑/远征战力 +16%');
    expect(textOf(report)).toContain('本次提升 · 大比/论剑/远征战力 +4%');
    expect(textOf(report)).not.toContain('可立即研习');
    expect(textOf(report)).not.toContain('点被动增益');
    const bars = report.findAllByType('progress');
    expect(bars).toHaveLength(5);
    const labelIds = bars.map((bar) => bar.props['aria-labelledby']);
    expect(new Set(labelIds).size).toBe(5);
    expect(labelIds.map((id) => textOf(report.findByProps({ id })))).toEqual([
      '剑道秘卷',
      '丹道秘卷',
      '体道秘卷',
      '灵道秘卷',
      '阵道秘卷',
    ]);
  } finally {
    act(() => tree?.unmount());
  }
});

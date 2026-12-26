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
import { beforeAll, expect, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../i18n/locales/zh-CN.json';
import SectBuildAdvisorPanel from './SectBuildAdvisorPanel';
import { deriveArrayAdvisor } from './array_advisor';
import * as advisor from './sect_build_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

const { deriveSectBuildAdvisor: derive } = advisor;
const stock = { stone: 759, ore: 127, herb: 30, rep: 76 };
const snapshot = {
  founded: true,
  res: stock,
  buildings: [
    { key: 'hall', level: 2 },
    { key: 'field', level: 1 },
    { key: 'mine', level: 0 },
    { key: 'array', level: 2, blocked: true },
    { key: 'alchemy', level: 1 },
    { key: 'library', level: 0 },
  ],
  grand_array: { level: 0, unlocked: false },
};
const row = (report, key) => report.rows.find((r) => r.key === key);
const textOf = (node) =>
  typeof node === 'string' ? node : (node.children ?? []).map(textOf).join('');

test('BuildingCost 与 buildingEffect 对齐，开局升二级主殿免铁但仍需声望', () => {
  const sect = {
    buildings: [{ key: 'hall', level: 1, cost: { stone: 300 } }],
    res: { stone: 338, rep: 33 },
  };
  expect(derive(sect).rows[0]).toMatchObject({
    cost: { stone: 338, rep: 34 },
    missing: { rep: 1 },
    status: 'short',
    gain: { cap: 1, missions: 0, resource: 'stone', perHour: 20 },
    paybackHours: 16.9,
  });
  expect(derive(sect).rows[0].cost).not.toHaveProperty('ore');
  expect(
    derive({ ...sect, res: { stone: 338, rep: 34 } }).recommendation.key,
  ).toBe('hall');

  const report = derive(snapshot);
  expect(report.recommendation).toMatchObject({
    key: 'hall',
    cost: { stone: 759, ore: 127, rep: 76 },
    gain: { cap: 1, missions: 1 },
    status: 'ready',
    paybackHours: 43.03,
  });
  expect(report.released).toEqual(['array', 'grand_array']);
  expect(row(report, 'field')).toMatchObject({
    cost: { stone: 117, ore: 16 },
    gain: { resource: 'herb', perHour: 25, plots: 1 },
    paybackHours: 10.384,
  });
  expect(row(report, 'mine')).toMatchObject({
    requiredHall: 1,
    cost: { stone: 120 },
    gain: { resource: 'ore', perHour: 12 },
    paybackHours: 12.5,
  });
  expect(row(report, 'array')).toMatchObject({
    requiredHall: 3,
    status: 'locked',
    cost: { stone: 360, ore: 60 },
    gain: { resource: 'stone', perHour: 30, cultivate_pct: 6 },
    paybackHours: 13.6,
  });
  expect(row(report, 'alchemy')).toMatchObject({
    cost: { stone: 240, herb: 120, ore: 40 },
    gain: { double_pct: 4, unlocks: ['qi', 'peiyuan'] },
    missing: { herb: 90 },
    status: 'short',
    paybackHours: null,
  });
  expect(row(report, 'library')).toMatchObject({
    cost: { stone: 160, ore: 40, rep: 8 },
    gain: { power_pct: 6, mission_pct: 2 },
    paybackHours: null,
  });
  expect(report.payback.map((r) => r.key)).toEqual([
    'field',
    'mine',
    'array',
    'hall',
  ]);
});

test('各建筑升十级的独立取整与主殿前置，满级不再虚构花费和推荐', () => {
  const costs = {
    hall: { stone: 221684, ore: 36947, rep: 22168 },
    field: { stone: 24460, ore: 3261 },
    mine: { stone: 48921 },
    array: { stone: 46080, ore: 7680 },
    alchemy: { stone: 61440, herb: 30720, ore: 10240 },
    library: { stone: 102307, ore: 25577, rep: 5115 },
  };
  const buildings = Object.keys(costs).map((key) => ({ key, level: 9 }));
  const report = derive({ buildings, res: { ...costs.hall, herb: 30720 } });
  expect(report.rows).toHaveLength(6);
  for (const r of report.rows) {
    expect(r.cost).toEqual(costs[r.key]);
    expect(r.status).toBe(r.key === 'hall' ? 'ready' : 'locked');
  }
  const full = derive({
    buildings: buildings.map(({ key }) => ({ key, level: 10, cost: null })),
    grand_array: { level: 5 },
  });
  expect(full.rows).toHaveLength(7);
  expect(
    full.rows.every((r) => r.status === 'max' && !r.cost && !r.nextLevel),
  ).toBe(true);
  expect(full.recommendation).toBeNull();
  expect(full.payback).toEqual([]);
  expect(full.gaps).toEqual([]);
});

test('主殿三级一支历练队，仅刚好跨过的门槛计入解锁优先级', () => {
  for (const hall of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    const report = derive({
      buildings: [
        { key: 'hall', level: hall },
        { key: 'field', level: hall },
        { key: 'mine', level: hall - 1 },
      ],
      grand_array: { level: 0 },
      res: { stone: 300000, ore: 40000, rep: 30000 },
    });
    expect(report.recommendation).toMatchObject({
      key: 'hall',
      gain: { cap: 1, missions: [2, 5, 8].includes(hall) ? 1 : 0 },
    });
    expect(report.released).toEqual(
      hall === 2 ? ['field', 'grand_array'] : ['field'],
    );
    expect(row(report, 'mine').status).toBe('ready');
    expect(row(report, 'grand_array').status).toBe(
      hall >= 3 ? 'ready' : 'locked',
    );
  }
});

test('灵田初建两块、偶数级增地，手种加成从二级开始，丹房同名丹方去重', () => {
  const recipes = [['heal'], ['qi', 'peiyuan'], ['break'], [], ['marrow']];
  const plots = [2, 1, 0, 1, 0, 1, 0, 1, 0, 1];
  for (const [level, addedPlots] of plots.entries()) {
    const report = derive({
      res: stock,
      buildings: [
        { key: 'hall', level: 10 },
        { key: 'field', level },
        { key: 'alchemy', level },
      ],
    });
    expect(row(report, 'field').gain).toMatchObject({
      plots: addedPlots,
      field_yield_pct: level === 0 ? 0 : 10,
      perHour: 25,
    });
    expect(row(report, 'alchemy').gain).toEqual({
      double_pct: 4,
      unlocks: recipes[level] ?? [],
    });
  }
});

test('护山大阵单独按主殿三级、五阶花费和当前阵势计算，灵药计入瓶颈', () => {
  const levels = [
    [
      { stone: 800, ore: 200, rep: 60 },
      { combat_pct: 5, mission_pct: 2 },
    ],
    [
      { stone: 1800, ore: 450, rep: 120 },
      { herb_prod_pct: 6, garden_yield: 6 },
    ],
    [{ stone: 3600, ore: 900, rep: 240 }, { cultivate_pct: 6 }],
    [
      { stone: 6800, ore: 1600, rep: 420, zhuguo: 2 },
      { double_pill_pct: 3, alchemy_score: 3 },
    ],
    [
      { stone: 12000, ore: 2800, rep: 700, lingzhi: 2 },
      { stone_ore_pct: 6, outpost_pct: 4 },
    ],
  ];
  for (const [level, [cost, gain]] of levels.entries()) {
    const sect = {
      buildings: [{ key: 'hall', level: 3 }],
      res: { stone: 12000, ore: 2800, rep: 700 },
      rare: { zhuguo: 1, lingzhi: 2 },
      grand_array: { level, element: level },
    };
    const report = derive(sect);
    const array = row(report, 'grand_array');
    expect(array).toMatchObject({
      cost,
      gain,
      requiredHall: 3,
      maxLevel: 5,
      status: level === 3 ? 'short' : 'ready',
    });
    if (level === 3) {
      expect(array.missing).toEqual({ zhuguo: 1 });
      expect(array.bottlenecks).toEqual(['zhuguo']);
    }
    // A local estimate must never change the shared compass quote.
    array.cost.stone = 0;
    const compass = deriveArrayAdvisor(sect);
    expect(
      Object.fromEntries(compass.costs.map(({ key, need }) => [key, need])),
    ).toEqual(cost);
    expect(
      Object.fromEntries(
        compass.stances[level].effects.map(({ key, delta }) => [key, delta]),
      ),
    ).toEqual(gain);
  }
});

test('瓶颈按所需比例判断，列出并列与全部缺口，排序不改输入、不把锁定项当可升', () => {
  const report = derive({
    res: { stone: 180, herb: 60, ore: 20, rep: 0 },
    buildings: Object.freeze(snapshot.buildings),
    get now() {
      throw new Error('unexpected clock read');
    },
  });
  expect(report.recommendation.key).toBe('field');
  expect(row(report, 'alchemy')).toMatchObject({
    missing: { stone: 60, herb: 60, ore: 20 },
    bottlenecks: ['herb', 'ore'],
    shortfall: 0.5,
  });
  expect(row(report, 'hall')).toMatchObject({
    missing: { stone: 579, ore: 107, rep: 76 },
    bottlenecks: ['rep'],
  });
  expect(report.gaps.map((r) => r.shortfall)).toEqual([0.5, 2 / 3, 1, 1]);
  expect(row(report, 'array').status).toBe('locked');
  const saving = derive({ ...snapshot, res: { stone: 119 } });
  expect(saving.recommendation).toBeNull();
  expect(saving.saveFor).toMatchObject({
    key: 'mine',
    missing: { stone: 1 },
    status: 'short',
  });
  const partial = derive({ ...snapshot, res: { stone: 119, herb: NaN } });
  expect(row(partial, 'alchemy')).toMatchObject({
    status: 'unknown',
    bottlenecks: [],
  });
  expect(partial.gaps.some((r) => r.key === 'alchemy')).toBe(false);
});

test('空、未开宗、坏等级、未知键与异常库存安全降级，静态施工不参与排名', () => {
  for (const input of [
    null,
    undefined,
    {},
    { buildings: {} },
    { ...snapshot, founded: false },
    { ...snapshot, founded: 'false' },
    { buildings: [{ key: 'hall', level: 0 }] },
  ]) {
    expect(derive(input)).toMatchObject({ rows: [], recommendation: null });
  }
  const list = [
    null,
    { key: '__proto__', level: 0 },
    { key: 'hall', level: 3, upgrading: true },
    { key: 'mine', level: -0 },
    { key: 'field', level: -1 },
    { key: 'library', level: Infinity },
  ];
  Object.defineProperty(list, 6, {
    get() {
      throw new Error('unbounded scan');
    },
  });
  for (const res of [
    undefined,
    null,
    { stone: NaN },
    { stone: -3 },
    { stone: Infinity },
    { stone: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    const report = derive({ buildings: list, res });
    expect(report.rows.map((r) => r.status)).toEqual(['unknown', 'upgrading']);
    expect(report.recommendation).toBeNull();
    expect(report.payback.map((r) => r.key)).toEqual(['mine']);
    JSON.stringify(report, (_, value) => {
      if (typeof value === 'number') {
        expect(Number.isFinite(value)).toBe(true);
        expect(Object.is(value, -0)).toBe(false);
      }
      return value;
    });
  }
  const compact = derive({
    buildings: [{ key: 'field', level: 2 }],
    res: stock,
  });
  expect(compact.rows[0].status).toBe('unknown');
  expect(compact.recommendation).toBeNull();
});

test('快照多余的顶层字段不覆盖宗门库存，畸形解锁标记不能放行升级', () => {
  const sect = {
    stone: 0,
    buildings: [
      { key: 'hall', level: 3 },
      { key: 'mine', level: 0 },
    ],
    res: { stone: 800, ore: 200, rep: 60 },
    grand_array: { level: 0, unlocked: 'false' },
  };
  const report = derive(sect);
  expect(report).toEqual(derive(advisor.sectBuildAdvisorView(sect)));
  expect(report.recommendation?.key).toBe('mine');
  expect(row(report, 'grand_array').status).toBe('unknown');
  expect(
    row(
      derive({ ...sect, stone: undefined, grand_array: { level: 0 } }),
      'grand_array',
    ).status,
  ).toBe('ready');
});

test('施工标记和不完整库存保留静态提示与已知缺口，不参与推荐或瓶颈比较', () => {
  const sect = {
    buildings: [
      { key: 'hall', level: 10 },
      { key: 'field', level: 4, status: 'upgrading' },
    ],
    grand_array: { level: 3, element: 3 },
    res: { stone: 6700, ore: 1600, rep: 420 },
  };
  const view = advisor.sectBuildAdvisorView(sect);
  const report = derive(view);
  expect(report.gaps).toEqual([]);
  expect(report.recommendation).toBeNull();
  expect(report.saveFor).toBeNull();
  expect(report.payback).toEqual([]);
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <SectBuildAdvisorPanel {...view} />
        </I18nextProvider>,
      );
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-build-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    expect(textOf(tree.root)).toContain('升级中 · 以本次记录为准');
    expect(textOf(tree.root)).toContain('洞府丹室开炉品质分 +3');
    expect(textOf(tree.root)).not.toContain('洞府丹室开炉品质分 +3%');
    const tabs = tree.root
      .findByProps({ role: 'group' })
      .findAllByType('button');
    act(() => tabs[2].props.onClick());
    const text = textOf(tree.root);
    expect(text).toContain('还缺 · 灵石 100');
    expect(text).toContain('库存记录不全');
    expect(text).not.toContain('没有已知的资源缺口');
    expect(text).not.toContain('瓶颈 ·');
    expect(text).not.toContain('升级中');
  } finally {
    act(() => tree?.unmount());
  }
});

test('默认折叠零派生，三种视图复用结果，收起时刷新库存不计算，重新展开读取新快照', () => {
  const spy = spyOn(advisor, 'deriveSectBuildAdvisor');
  const page = (sect) => (
    <I18nextProvider i18n={i18n}>
      <SectBuildAdvisorPanel {...advisor.sectBuildAdvisorView(sect)} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(snapshot));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-build-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(spy).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(textOf(tree.root)).toContain('将主殿升至 3 级');
    expect(textOf(tree.root)).toContain('解锁 聚气丹 · 培元丹');
    expect(textOf(tree.root)).toContain('手种灵草、玄铁基础收成 +10%');
    expect(textOf(tree.root)).toContain('主角闭关与弟子修炼速度 +6%');
    const buttons = tree.root
      .findByProps({ role: 'group' })
      .findAllByType('button');
    act(() => buttons[1].props.onClick());
    expect(buttons[1].props['aria-pressed']).toBe(true);
    expect(textOf(tree.root)).toContain('约 12.5 小时回本');
    expect(textOf(tree.root)).not.toContain('丹房');
    act(() => buttons[2].props.onClick());
    expect(textOf(tree.root)).toContain('还缺 · 灵草 90');
    expect(textOf(tree.root)).toContain('瓶颈 · 灵草');
    expect(textOf(tree.root)).not.toContain('矿脉');
    act(() => toggle.props.onClick());
    act(() => tree.update(page({ ...snapshot, res: {} })));
    expect(spy).toHaveBeenCalledTimes(1);
    act(() => toggle.props.onClick());
    expect(spy).toHaveBeenCalledTimes(2);
    expect(textOf(tree.root)).toContain('暂时没有可立即动工');
    act(() => tree.update(page({ ...snapshot, res: { stone: 119 } })));
    expect(textOf(tree.root)).toContain('为矿脉备料');
    expect(textOf(tree.root)).toContain('灵石 1');
    act(() => tree.update(page({ founded: false })));
    expect(textOf(tree.root)).toContain('开宗立派');
    act(() => tree.update(page({ buildings: [{ key: 'hall', level: 10 }] })));
    expect(textOf(tree.root)).toContain('所列建筑均已满级');
    act(() => tree.update(page(null)));
    expect(textOf(tree.root)).toContain('暂无可用的建筑等级记录');
  } finally {
    act(() => tree?.unmount());
    spy.mockRestore();
  }
});

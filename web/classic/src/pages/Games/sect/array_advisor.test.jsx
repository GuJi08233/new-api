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
import { beforeAll, expect, mock, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../i18n/locales/zh-CN.json';
import SectArrayAdvisorPanel from './SectArrayAdvisorPanel';
import SectArrayPanel from './SectArrayPanel';
import * as advisor from './array_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

const snapshot = {
  founded: true,
  buildings: [
    { key: 'hall', level: 5 },
    { key: 'field', level: 4 },
    { key: 'mine', level: 1 },
    { key: 'alchemy', level: 2 },
  ],
  grand_array: { level: 3, element: 3, unlocked: true },
  res: { stone: 6800, ore: 1599, rep: 500 },
  rare: { zhuguo: 1 },
  disciples: [
    { id: 1, element: 0 },
    { id: 2, element: 2 },
  ],
};

const page = (sect) => (
  <I18nextProvider i18n={i18n}>
    <SectArrayAdvisorPanel {...advisor.arrayAdvisorView(sect)} />
  </I18nextProvider>
);

// Independent vectors from grandArrayBonusesFor and TestGrandArrayStanceBonuses.
const perLevel = [
  { combat_pct: 5, mission_pct: 2 },
  { herb_prod_pct: 6, garden_yield: 6 },
  { cultivate_pct: 6 },
  { double_pill_pct: 3, alchemy_score: 3 },
  { stone_ore_pct: 6, outpost_pct: 4 },
];

test.each([0, 1, 2, 3, 4, 5])(
  '大阵 %i 级五阵独立比较，仅一阵生效，满级无增量',
  (level) => {
    const report = advisor.deriveArrayAdvisor({
      ...snapshot,
      grand_array: { level, element: level % 5 },
    });
    expect(report.nextLevel).toBe(level === 5 ? null : level + 1);
    expect(
      report.stances.filter((s) => s.active).map((s) => s.element),
    ).toEqual(level ? [level % 5] : []);
    expect(report.stances.map((s) => s.effects)).toEqual(
      perLevel.map((per) =>
        Object.entries(per).map(([key, n]) => ({
          key,
          current: n * level,
          next: level === 5 ? null : n * (level + 1),
          delta: level === 5 ? null : n,
        })),
      ),
    );
  },
);

test('按 Go 各阶费用逐项计算，朱果与九叶灵芝只读灵药库存', () => {
  const costs = [
    { stone: 800, ore: 200, rep: 60 },
    { stone: 1800, ore: 450, rep: 120 },
    { stone: 3600, ore: 900, rep: 240 },
    { stone: 6800, ore: 1600, rep: 420, zhuguo: 2 },
    { stone: 12000, ore: 2800, rep: 700, lingzhi: 2 },
    {},
  ];
  for (const [level, expected] of costs.entries()) {
    const report = advisor.deriveArrayAdvisor({
      ...snapshot,
      res: { herb: 99999, essence: 333, lingzhi: 2 },
      rare: {},
      grand_array: { level },
    });
    expect(report.costs).toEqual(
      Object.entries(expected).map(([key, need]) => ({
        key,
        have: 0,
        need,
        gap: need,
      })),
    );
  }
  expect(advisor.deriveArrayAdvisor(snapshot).costs).toEqual([
    { key: 'stone', need: 6800, have: 6800, gap: 0 },
    { key: 'ore', need: 1600, have: 1599, gap: 1 },
    { key: 'rep', need: 420, have: 500, gap: 0 },
    { key: 'zhuguo', need: 2, have: 1, gap: 1 },
  ]);
});

test('费用缺失或损坏只预览本阶完整费用，不为罗盘提供可提交的报价', () => {
  const price = { stone: 6800, ore: 1600, rep: 420, rare: 'zhuguo', rare_n: 2 };
  for (const next_cost of [
    undefined,
    { stone: 6800, ore: 1600, rep: 420 },
    { ...price, stone: Infinity },
    { ...price, ore: -1 },
    { ...price, rep: 0.1 },
    { ...price, rep: 1 },
    { ...price, rare: '__proto__' },
    { ...price, rare_n: NaN },
    { ...price, rare_n: 1 },
  ]) {
    const view = advisor.arrayAdvisorView({
      ...snapshot,
      grand_array: { level: 3, next_cost },
    });
    expect(view.quoted).toBe(false);
    expect(advisor.deriveArrayAdvisor(view).costs.map((c) => c.need)).toEqual([
      6800, 1600, 420, 2,
    ]);
  }
  const view = advisor.arrayAdvisorView({
    ...snapshot,
    grand_array: { level: 3, next_cost: price },
  });
  expect(view.quoted).toBe(true);
});

test('精简视图不能用损坏的等级、库存或报价覆盖 Go 规则', () => {
  const report = advisor.deriveArrayAdvisor({
    hasSnapshot: true,
    level: NaN,
    hall: 1,
    unlocked: true,
    stone: Infinity,
    ore: -2,
    rep: 1.5,
    rare: '__proto__',
    stoneCost: 1,
  });
  expect(report.level).toBe(0);
  expect(report.unlocked).toBe(false);
  expect(report.costs.map((c) => c.need)).toEqual([800, 200, 60]);
  expect(report.costs.every((c) => c.have === null && c.gap === null)).toBe(
    true,
  );
  expect(
    report.stances.every((s) => s.effects.every((e) => e.current === 0)),
  ).toBe(true);
});

test('精简报价保留开阵、切阵和升阶操作，顾问始终列出完整费用', () => {
  const submit = mock(() => {});
  const compass = (grand_array, res, rare) => (
    <I18nextProvider i18n={i18n}>
      <SectArrayPanel
        sect={{ grand_array: { unlocked: true, ...grand_array }, res, rare }}
        now={100}
        busy={false}
        act={submit}
      />
    </I18nextProvider>
  );
  let tree;
  const button = (id) => tree.root.findByProps({ 'data-testid': id });
  const upgrade = () => button('sect-array-upgrade-btn');
  try {
    act(() => {
      tree = create(compass({ next_cost: { stone: 800 } }, { stone: 800 }));
    });
    expect(upgrade().props.disabled).toBe(false);
    expect(button('sect-array-stance-1').props.disabled).toBe(true);
    act(() => upgrade().props.onClick());
    const cost = { stone: 3600, ore: 900 };
    act(() => tree.update(compass({ level: 2, next_cost: cost }, cost)));
    act(() => button('array-advisor-toggle').props.onClick());
    expect(JSON.stringify(tree.toJSON())).toContain('缺 240');
    const water = button('sect-array-stance-2');
    expect(water.props.disabled).toBe(false);
    act(() => water.props.onClick());
    expect(upgrade().props.disabled).toBe(false);
    act(() => upgrade().props.onClick());
    const legacy = {
      level: 3,
      next_cost: { stone: 10, rare: 'zhuguo', rare_n: 2 },
    };
    act(() => tree.update(compass(legacy, { stone: 10 }, { zhuguo: 1 })));
    expect(upgrade().props.disabled).toBe(true);
    act(() => tree.update(compass(legacy, { stone: 10 }, { zhuguo: 2 })));
    expect(upgrade().props.disabled).toBe(false);
    act(() => upgrade().props.onClick());
    expect(submit.mock.calls).toEqual([
      ['upgrade_array'],
      ['switch_array', { element: 2 }],
      ['upgrade_array'],
      ['upgrade_array'],
    ]);
  } finally {
    act(() => tree?.unmount());
  }
});

test('罗盘与展开报告安全处理坏档，不把错误报价、冷却或未达标的主殿当作可操作', () => {
  const submit = mock(() => {});
  const compass = (sect) => (
    <I18nextProvider i18n={i18n}>
      <SectArrayPanel sect={sect} now={100} busy={false} act={submit} />
    </I18nextProvider>
  );
  let tree;
  const byId = (id) => tree.root.findByProps({ 'data-testid': id });
  try {
    act(() => {
      tree = create(compass(null));
    });
    act(() => byId('array-advisor-toggle').props.onClick());
    for (const bad of [-2, 1.5, NaN, Infinity, {}, '2']) {
      act(() =>
        tree.update(
          compass({
            ...snapshot,
            grand_array: {
              level: 2,
              element: bad,
              switch_at: bad,
              next_cost: { stone: bad, ore: 900, rep: 240 },
            },
          }),
        ),
      );
      expect(byId('sect-array-stance-0').props['aria-pressed']).toBe(true);
      expect(byId('sect-array-stance-1').props.disabled).toBe(true);
      expect(byId('sect-array-upgrade-btn').props.disabled).toBe(true);
      expect(JSON.stringify(tree.toJSON())).not.toMatch(
        /NaN|Infinity|undefined|\[object Object\]|{{/,
      );
    }
    for (const hall of [2, NaN]) {
      act(() =>
        tree.update(
          compass({
            ...snapshot,
            buildings: [null, { key: 'hall', level: hall }],
            grand_array: {
              level: 0,
              unlocked: true,
              next_cost: { stone: 800, ore: 200, rep: 60 },
            },
          }),
        ),
      );
      const upgrade = byId('sect-array-upgrade-btn');
      expect(upgrade.props.disabled).toBe(true);
      act(() => upgrade.props.onClick());
    }
    expect(submit).not.toHaveBeenCalled();
  } finally {
    act(() => tree?.unmount());
  }
});

test('主殿不足三级仍可预览开阵，精简快照可按解锁标记判断', () => {
  const low = advisor.deriveArrayAdvisor({
    buildings: [null, { key: 'hall', level: 2 }],
    res: { stone: 800, ore: 200, rep: 60 },
  });
  expect(low.unlocked).toBe(false);
  expect(low.costs.every((c) => c.gap === 0)).toBe(true);
  expect(low.stances.some((s) => s.active)).toBe(false);
  expect(
    advisor.deriveArrayAdvisor({ buildings: [{ key: 'hall', level: 3 }] })
      .unlocked,
  ).toBe(true);
  expect(
    advisor.deriveArrayAdvisor({ grand_array: { level: 0, unlocked: true } })
      .unlocked,
  ).toBe(true);
  expect(
    advisor.deriveArrayAdvisor({ ...snapshot, founded: false }).level,
  ).toBe(0);
});

test('推荐先看远征和派遣，再看石铁缺口，不能用未建的矿脉补玄铁', () => {
  const pick = (extra) =>
    advisor.deriveArrayAdvisor({ ...snapshot, ...extra }).recommendation;
  expect(pick({ expedition: { active: { stage: 1 } } })).toEqual({
    element: 0,
    reason: 'expedition',
  });
  expect(pick({ missions: [null, { id: 1 }] })).toEqual({
    element: 0,
    reason: 'mission',
  });
  expect(pick({})).toEqual({ element: 4, reason: 'materials' });
  expect(pick({ buildings: [{ key: 'hall', level: 5 }] })).toEqual({
    element: 2,
    reason: 'training',
  });
});

test('灵根人数只影响适用阵势的选择，不改倍率；同数优先留阵', () => {
  const base = {
    ...snapshot,
    stats: { tournaments: 1 },
    res: { stone: 6800, ore: 1600 },
  };
  const stances = advisor.deriveArrayAdvisor(base).stances;
  for (const element of [0, 1, 2, 3, 4]) {
    const report = advisor.deriveArrayAdvisor({
      ...base,
      disciples: [{ element }, { element }, { element: 1 }],
    });
    expect(report.recommendation.element).toBe(element);
    expect(report.stances).toEqual(stances);
  }
  const tied = advisor.deriveArrayAdvisor({
    ...base,
    disciples: [{ element: 0 }, { element: 3 }],
  });
  expect(tied.recommendation.element).toBe(3);
  const stuck = advisor.deriveArrayAdvisor({
    ...base,
    disciples: [
      { element: 2, rate: 0 },
      { element: 2, mission: -1 },
    ],
  });
  expect(stuck.recommendation.element).not.toBe(2);
});

test('坏档遵循 Go 阵阶限幅与金阵回退，库存异常不误报备齐', () => {
  for (const bad of [-1, 0.5, NaN, Infinity, '3', null, {}, 2 ** 53]) {
    const report = advisor.deriveArrayAdvisor({
      ...snapshot,
      grand_array: { level: bad, element: bad, max_level: Infinity },
      disciples: [null, { element: bad }, { element: 9 }],
      res: { stone: bad, ore: bad, rep: bad },
    });
    expect(report.level).toBe(0);
    expect(report.counts).toEqual([0, 0, 0, 0, 0]);
    expect(report.costs.every((c) => c.have === null && c.gap === null)).toBe(
      true,
    );
    expect(
      advisor.deriveArrayAdvisor({ grand_array: { level: 2, element: bad } })
        .stances[0].active,
    ).toBe(true);
  }
  const max = advisor.deriveArrayAdvisor({
    grand_array: { level: 1234, element: 5 },
  });
  expect(max.level).toBe(5);
  expect(max.stances[0].active).toBe(true);
  expect(max.costs).toHaveLength(0);
});

test('超大稀疏名单只读取前 12 项，忽略重复编号、未知灵根和空位', () => {
  const disciples = new Array(2 ** 32 - 1);
  disciples[0] = Object.freeze({ id: 9, element: 3 });
  disciples[1] = { id: 9, element: 4 };
  disciples[2] = { id: 2, element: -1 };
  disciples[11] = { id: 3, element: 0 };
  Object.defineProperty(disciples, 12, {
    get() {
      throw Error('越界读取');
    },
  });
  const report = advisor.deriveArrayAdvisor(
    Object.freeze({ ...snapshot, disciples }),
  );
  expect(report.counts).toEqual([1, 0, 0, 1, 0]);
  expect(report.truncated).toBe(true);
});

test('折叠和刷新均不读取弟子，展开只做一次派生且只有一个原生按钮', () => {
  const derive = spyOn(advisor, 'deriveArrayAdvisor');
  const unreadable = [];
  Object.defineProperty(unreadable, 0, {
    get() {
      throw Error('提前读取');
    },
  });
  let tree;
  try {
    act(() => {
      tree = create(page(null));
    });
    const button = tree.root.findByType('button');
    const body = tree.root.findByProps({ id: button.props['aria-controls'] });
    expect(button.props.type).toBe('button');
    expect(button.props['aria-expanded']).toBe(false);
    expect(body.props.hidden).toBe(true);
    act(() => tree.update(page({ ...snapshot, disciples: unreadable })));
    act(() => tree.update(page(snapshot)));
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => button.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(body.props.hidden).toBe(false);
    expect(button.props['aria-expanded']).toBe(true);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('可换阵时建议改用「戊土厚德阵」');
    expect(text).toContain('缺 1');
    expect(text).not.toContain('games.wendao.arrayAdvisor.');
    act(() => button.props.onClick());
    act(() => tree.update(page(null)));
    expect(derive).toHaveBeenCalledTimes(1);
    expect(body.props.hidden).toBe(true);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
  }
});

test('展开中切换未开阵、满级和残缺快照，不残留增量或推荐，品质分不带百分号', () => {
  let tree;
  const text = (node) =>
    typeof node === 'string' ? node : (node.children || []).map(text).join('');
  try {
    act(() => {
      tree = create(page({ buildings: [{ key: 'hall', level: 2 }] }));
    });
    act(() => tree.root.findByType('button').props.onClick());
    const fire = () =>
      tree.root.findByProps({ 'data-testid': 'array-advisor-stance-3' });
    expect(text(tree.root)).toContain('主殿需达 3 级，当前 2 级');
    expect(text(tree.root)).not.toContain('生效中');
    expect(text(fire())).toContain('+0%→ +3%(+3%)');
    expect(text(fire())).toEndWith('+0→ +3(+3)');
    act(() => tree.update(page({ grand_array: { level: 5, element: 3 } })));
    expect(text(fire())).toContain('生效中');
    expect(text(fire())).toEndWith('+15');
    expect(text(tree.root)).not.toContain('→');
    expect(
      tree.root.findAllByProps({ 'data-testid': 'array-advisor-costs' }),
    ).toHaveLength(0);
    for (const bad of [
      null,
      {},
      { buildings: {}, disciples: null, grand_array: { level: NaN } },
    ]) {
      act(() => tree.update(page(bad)));
      expect(text(tree.root)).toContain('宗门资料不全');
      expect(text(tree.root)).not.toMatch(
        /NaN|Infinity|undefined|\[object Object\]|{{|生效中/,
      );
    }
  } finally {
    act(() => tree?.unmount());
  }
});

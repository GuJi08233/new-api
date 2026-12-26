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
import zh from '../../../../i18n/locales/zh-CN.json';
import FurnaceAdvisorPanel from './FurnaceAdvisorPanel';
import * as advisor from './furnace_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh } });
});

// pkg/wendao/elixir.go ElixirRulesOf
const rules = {
  slots: [0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3],
  furnace_score: 4,
  mastery_max: 10,
  mastery_score: 2,
  stoke_bonus: 15,
  grade_mid: 70,
  grade_high: 110,
  golden_max: 2,
  max_stack: 99,
  fires: [
    { key: 'gentle', time_pct: 150, score: 20, explode: 0 },
    { key: 'steady', time_pct: 100, score: 0, explode: 0 },
    { key: 'fierce', time_pct: 50, score: -10, explode: 15 },
  ],
  recipes: [
    {
      id: 'cuiti',
      furnace: 1,
      hours: 1,
      cost: { stone: 80, herb: 160 },
      yield: 2,
      effect: [2, 3, 4],
      graded: true,
    },
    {
      id: 'jingang',
      furnace: 2,
      hours: 2,
      cost: { stone: 120, herb: 100, ore: 160 },
      yield: 2,
      effect: [8, 12, 16],
      battles: [3, 3, 3],
      graded: true,
    },
    {
      id: 'longhu',
      furnace: 4,
      hours: 3,
      cost: { stone: 400, herb: 300 },
      rare: 'zhuguo',
      rare_n: 1,
      yield: 2,
      effect: [1, 1, 1],
      battles: [3, 4, 5],
      graded: true,
    },
    {
      id: 'wudao',
      furnace: 6,
      hours: 4,
      cost: { stone: 800, herb: 500 },
      rare: 'lingzhi',
      rare_n: 1,
      yield: 1,
      effect: [6, 8, 10],
      graded: true,
    },
    {
      id: 'jiuzhuan',
      furnace: 8,
      hours: 8,
      cost: { stone: 4000, herb: 2000, ore: 1500 },
      rare: 'lotus',
      rare_n: 2,
      yield: 1,
      effect: [1, 1, 1],
      graded: false,
    },
  ],
};
const hero = {
  realm: 3,
  layer: 1,
  exp: 0,
  rate: 0,
  cave: { furnace: 8 },
  room_cap: 8,
  furnaces: [],
  furnace_base_score: 42,
  mastery: { cuiti: 18 },
  alchemy_bonuses: {
    quality_score: 42,
    double_pct: 85,
    sources: [
      { key: 'array', kind: 'quality', current: 6 },
      { key: 'manual', kind: 'quality', current: 4 },
    ],
  },
  sheet: {
    rate: [
      { key: 'base', n: 50 },
      { key: 'realm', n: 8 },
      { key: 'array', n: 12 },
      { key: 'quiet', n: 6 },
      { key: 'sect', n: 20 },
      { key: 'meridian', n: 5 },
      { key: 'meridian_resonance', n: 5 },
    ],
    beast_bond: { summary: { cultivate_pct: 5 } },
    meditation_pct: 80,
  },
  tempered: 0,
  temper_cap: 40,
  golden: 1,
};
const res = { stone: 8000, herb: 3200, ore: 1600 };
const rare = { zhuguo: 4, lingzhi: 3, lotus: 3 };
const snapshot = { rules, hero, res, rare, fire: 'fierce' };
const derive = advisor.deriveFurnaceAdvisor;

test('武火按整炉一次判定，宗门双倍和折扣不影响洞府五种丹药', () => {
  const report = derive(snapshot);
  expect(report.success).toBe(85);
  expect(report.recommended).toBe('wudao');
  expect(report.free).toBe(2);
  expect(report.next).toBeNull();
  expect(
    report.recipes.map((row) => [
      row.id,
      row.seconds,
      row.odds,
      row.stokedHigh,
      row.expectedYield,
      row.maxBatches,
      row.available,
    ]),
  ).toEqual([
    ['cuiti', 1800, [18, 40, 42], 57, 1.7, 20, 2],
    ['jingang', 3600, [38, 40, 22], 37, 1.7, 10, 2],
    ['longhu', 5400, [38, 40, 22], 37, 1.7, 4, 2],
    ['wudao', 7200, [38, 40, 22], 37, 0.85, 3, 2],
    ['jiuzhuan', 14400, [0, 0, 100], null, 0.85, 1, 1],
  ]);
  const expected = [5.508, 57.936, 6.528, 4057.8048, 0.85];
  report.recipes.forEach((row, i) =>
    expect(row.benefit.gain).toBeCloseTo(expected[i], 8),
  );
  expect(
    report.recipes[4].materials.map(({ key, need }) => [key, need]),
  ).toEqual([
    ['stone', 4000],
    ['herb', 2000],
    ['ore', 1500],
    ['lotus', 2],
  ]);
});

test('静态基准分只计一次，熟练封顶，文火时长和调火上品率依规则取值', () => {
  const gentle = derive({
    ...snapshot,
    fire: 'gentle',
    hero: { ...hero, furnace_base_score: undefined },
  });
  expect(gentle.success).toBe(100);
  expect(gentle.recipes[0]).toMatchObject({
    score: 82,
    odds: [0, 28, 72],
    stokedHigh: 87,
    seconds: 5400,
    expectedYield: 2,
  });
  const steady = derive({
    ...snapshot,
    fire: 'steady',
    hero: { ...hero, furnace_base_score: 90 },
  });
  expect(steady.recipes[0]).toMatchObject({
    odds: [0, 0, 100],
    seconds: 3600,
    stokedHigh: 100,
  });
  const legacy = derive({ ...snapshot, hero: { cave: { furnace: 1 } } });
  expect(legacy.recipes[0]).toMatchObject({
    score: -6,
    odds: [76, 24, 0],
    available: 1,
  });
});

test('品质分逐个对照 Go 收丹的 0 到 99 掷点与调火边界', () => {
  for (const base of [0, 10, 11, 54, 55, 69, 70, 94, 95, 109, 110]) {
    const state = { ...hero, furnace_base_score: base, mastery: {} };
    const row = derive({ ...snapshot, hero: state, fire: 'steady' }).recipes[0];
    const counts = [0, 0, 0];
    let highAfterStoke = 0;
    for (let roll = 0; roll < 100; roll++) {
      const score = base + roll;
      counts[score >= 110 ? 2 : score >= 70 ? 1 : 0]++;
      if (score + 15 >= 110) highAfterStoke++;
    }
    expect(row.odds).toEqual(counts);
    expect(row.stokedHigh).toBe(highAfterStoke);
  }
});

test('每种品级先按剩余生命和本境界修为封顶，再求期望，升层不截断', () => {
  const capped = derive({
    ...snapshot,
    hero: { ...hero, tempered: 35, layer: 9, exp: 14200 },
  });
  expect(capped.recipes[0].benefit).toEqual({
    covered: false,
    remaining: 5,
    gain: 4.097,
    unit: 'cuiti',
  });
  // 元婴九层 18200，剩 4000。每小时 50 × 8 × 1.48 × 1.05。
  expect(capped.recipes[3].benefit.remaining).toBe(4000);
  expect(capped.recipes[3].benefit.gain).toBeCloseTo(3312.6608, 8);
  const carried = derive({
    ...snapshot,
    hero: { ...hero, layer: 8, exp: 16799, rate: 9999 },
  });
  expect(carried.recipes[3].benefit.remaining).toBe(18201);
  expect(carried.recipes[3].benefit.gain).toBeCloseTo(4057.8048, 8);
  const partial = derive({
    ...snapshot,
    hero: { ...hero, sheet: undefined, rate: 9999 },
  });
  expect(partial.recipes[3].benefit).toEqual({
    covered: false,
    remaining: null,
    gain: 6.528,
    unit: 'hours',
  });
});

test('先修为后永久增益，同档选库存可多炼的丹方，避开上限、冷却和覆盖', () => {
  expect(derive({ ...snapshot, qiCooling: true }).recommended).toBe('cuiti');
  const capped = { ...hero, bottleneck: true, tempered: 40 };
  const report = derive({ ...snapshot, hero: capped });
  expect(report.recommended).toBe('jiuzhuan');
  expect(report.recipes[3].benefit.gain).toBe(0);
  const battle = { ...capped, golden: 2, buffs: { jingang: { left: 1 } } };
  expect(derive({ ...snapshot, hero: battle }).recommended).toBe('longhu');
  expect(
    derive({ ...snapshot, hero: { ...battle, battle: {} } }).recommended,
  ).toBeNull();
  const scarce = derive({
    ...snapshot,
    hero: { ...battle, buffs: {} },
    rare: {},
  });
  expect(scarce.recommended).toBe('jingang');
  expect(scarce.recipes[4].materials.at(-1).missing).toBe(2);
});

test('按品级折算已存丹药，足以修满或淬体时保留单炉预估但不再推荐', () => {
  const elixirs = { cuiti: [1, 1, 0], jiuzhuan: [0, 0, 1], wudao: [0, 1, 0] };
  const nearCap = { ...hero, elixirs, tempered: 35, layer: 9, exp: 14200 };
  const report = derive({ ...snapshot, hero: nearCap });
  expect(report.recipes.map((row) => row.benefit.covered)).toEqual([
    true,
    false,
    false,
    true,
    true,
  ]);
  expect(report.recipes[0].benefit.gain).toBe(4.097);
  expect(report.recommended).toBe('jingang');
  // 一颗下品仅补 3729.6 修为，尚不足填平 4000 的缺口。
  const lower = { ...nearCap, elixirs: { ...elixirs, wudao: [1, 0, 0] } };
  expect(derive({ ...snapshot, hero: lower }).recommended).toBe('wudao');
});

test.each([
  [36, 20, 20, 1976],
  [0, 0, 10, 2768],
])(
  '悟道丹按 Go 加成顺序和逐颗入账判定圆满，静室 +%i%%',
  (quiet, sect, meridian, exp) => {
    const state = {
      ...hero,
      realm: 2,
      layer: 9,
      exp,
      cave: { furnace: 6 },
      elixirs: { wudao: [1, 0, 0] },
      sheet: {
        rate: [
          { key: 'base', n: 50 },
          { key: 'realm', n: 4 },
          { key: 'array', n: 6 },
          { key: 'quiet', n: quiet },
          { key: 'sect', n: sect },
          { key: 'meridian', n: meridian },
        ],
      },
    };
    // 金丹九层需 4160。第二例下品药力为 1391.9999999999998，
    // hero.addExp 加到 2768 上恰好达到 4160。
    const full = derive({ ...snapshot, hero: state });
    expect(full.recipes[3].benefit.covered).toBe(true);
    expect(full.recommended).not.toBe('wudao');
    const short = derive({ ...snapshot, hero: { ...state, exp: exp - 0.001 } });
    expect(short.recipes[3].benefit.covered).toBe(false);
    expect(short.recommended).toBe('wudao');
  },
);

test('旧档大熟练度与图录同样封顶，非法基准分回退到丹道快照', () => {
  const report = derive({
    ...snapshot,
    hero: {
      ...hero,
      furnace_base_score: NaN,
      mastery: { cuiti: 2 ** 60 },
    },
  });
  expect(report.recipes[0]).toMatchObject({
    score: 52,
    odds: [18, 40, 42],
    stokedHigh: 57,
  });
});

test('残缺的悟道丹快照只展示小时，不误报可补修为或优先推荐', () => {
  for (const fields of [
    { sheet: undefined },
    { exp: -1 },
    { layer: Infinity },
    { sheet: { rate: [...hero.sheet.rate, { key: 'base', n: 500 }] } },
    {
      sheet: {
        rate: [...hero.sheet.rate.slice(0, 4), { key: 'base', n: 500 }],
      },
    },
  ]) {
    const report = derive({ ...snapshot, hero: { ...hero, ...fields } });
    expect(report.recipes[3].benefit.unit).toBe('hours');
    expect(report.recommended).toBe('cuiti');
  }
});

test('未建、境界受限、下一级缺料、下一丹方和满级', () => {
  const info = {
    elixir: rules,
    cave: {
      max_level: 14,
      costs: {
        furnace: [
          { stone: 180, herb: 100, ore: 40 },
          { stone: 324, herb: 180, ore: 72 },
          { stone: 583, herb: 324, ore: 130 },
        ],
      },
    },
  };
  const empty = derive({ info, hero: { realm: 0, cave: {} }, res: {} });
  expect(empty.recipes).toEqual([]);
  expect(empty.free).toBe(0);
  expect(empty.next).toMatchObject({ id: 'cuiti', available: 0, score: 4 });
  expect(empty.upgrade.materials.map((m) => m.missing)).toEqual([180, 100, 40]);
  const low = derive({
    info,
    hero: { realm: 0, cave: { furnace: 2 } },
    res: { stone: 582, herb: 324 },
    rare: {},
  });
  expect(low.upgrade).toMatchObject({ level: 3, realm: 1 });
  expect(low.upgrade.materials.map((m) => m.missing)).toEqual([1, 0, 130]);
  expect(low.next).toMatchObject({
    id: 'longhu',
    level: 4,
    score: 16,
    maxBatches: 0,
  });
  expect(low.next.materials.at(-1)).toMatchObject({
    key: 'zhuguo',
    missing: 1,
  });
  expect(derive({ info, hero: { cave: { furnace: 14 } } })).toMatchObject({
    upgrade: null,
    next: null,
    free: 3,
  });
});

test('满炉不抹去材料可炼数，丹囊余量只校验可能出现的品级，不阻止开炉', () => {
  const busy = derive({ ...snapshot, hero: { ...hero, furnaces: [{}, {}] } });
  expect(busy.recommended).toBeNull();
  expect(busy.recipes[0]).toMatchObject({ maxBatches: 20, available: 0 });
  const bag = {
    ...hero,
    mastery: { cuiti: 3 },
    furnace_base_score: 4,
    elixirs: { cuiti: [0, 0, 98], jiuzhuan: [99, 99, 98] },
  };
  const open = derive({ ...snapshot, fire: 'steady', hero: bag });
  expect(open.recipes[0].bagBlocked).toBe(false);
  expect(open.recipes[4].bagBlocked).toBe(false);
  const blocked = derive({
    ...snapshot,
    fire: 'steady',
    hero: { ...bag, furnace_base_score: 5 },
  });
  expect(blocked.recipes[0]).toMatchObject({ bagBlocked: true, available: 2 });
});

test('残缺、未知及异常大快照不生成虚假推荐或非法数值，输入保持原样', () => {
  const enormous = new Array(1_000_000_000);
  enormous[0] = { id: '__proto__', furnace: 1 };
  enormous[1] = { ...rules.recipes[0], cost: { herb: -1, stone: 1 } };
  enormous[2] = { ...rules.recipes[3], rare: undefined, rare_n: undefined };
  const corrupt = {
    ...snapshot,
    rules: { ...rules, recipes: enormous },
    hero: {
      ...hero,
      furnace_base_score: Infinity,
      mastery: { cuiti: NaN },
      tempered: -0,
    },
  };
  const badStock = {
    ...snapshot,
    res: { stone: Infinity, ore: -1, herb: NaN },
  };
  const minimal = {
    rules: {
      recipes: [{ id: 'jingang', furnace: 2, cost: {} }],
      fires: [{ key: 'steady', score: 10, time_pct: 100 }],
    },
    hero: { cave: { furnace: 2 } },
  };
  for (const input of [
    null,
    {},
    minimal,
    corrupt,
    badStock,
    { ...snapshot, fire: 'unknown' },
    { ...snapshot, hero: { ...hero, cave: { furnace: -1 } } },
  ]) {
    const report = derive(input);
    expect(report.recommended).toBeNull();
    JSON.stringify(report, (_, value) => {
      if (typeof value === 'number') {
        expect(Number.isFinite(value)).toBe(true);
        expect(Object.is(value, -0)).toBe(false);
      }
      return value;
    });
  }
  expect(derive(corrupt).recipes[0].maxBatches).toBeNull();
  expect(derive(corrupt).recipes[1].maxBatches).toBeNull();
  const saved = structuredClone(snapshot);
  derive(snapshot);
  expect(snapshot).toEqual(saved);
});

test('悟道丹沿用羁绊汇总，按实际修为入账，期望保留小数精度', () => {
  const state = {
    ...hero,
    realm: 2,
    cave: { furnace: 6 },
    beast_bonds: { summary: { cultivate_pct: 7 } },
    sheet: {
      beast_bond: {},
      rate: [
        { key: 'base', n: 50 },
        { key: 'realm', n: 4 },
        { key: 'array', n: 6 },
        { key: 'quiet', n: 0 },
      ],
    },
  };
  const input = { ...snapshot, hero: state };
  // 200 × 1.06 × 1.07 × (6 × 38% + 8 × 40% + 10 × 22%) × 85%.
  expect(derive(input).recipes[3].benefit.gain).toBeCloseTo(1480.81152, 9);
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <FurnaceAdvisorPanel {...advisor.furnaceAdvisorView(input)} />
        </I18nextProvider>,
      );
    });
    act(() => tree.root.findByType('button').props.onClick());
    expect(JSON.stringify(tree.toJSON())).toContain('修为 +1,480.81152');
  } finally {
    act(() => tree?.unmount());
  }
});

test('悟道丹存量足够时仍优先提示共享冷却，解除后再建议服用', () => {
  const state = {
    ...hero,
    layer: 9,
    exp: 18000,
    elixirs: { wudao: [1, 0, 0] },
  };
  const panel = (qiCooling) => (
    <I18nextProvider i18n={i18n}>
      <FurnaceAdvisorPanel
        {...advisor.furnaceAdvisorView({ ...snapshot, hero: state, qiCooling })}
      />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(panel(true));
    });
    act(() => tree.root.findByType('button').props.onClick());
    const body = () => JSON.stringify(tree.toJSON());
    expect(body()).toContain('与聚气丹共用冷却');
    expect(body()).not.toContain('宜先服用');
    act(() => tree.update(panel(false)));
    expect(body()).not.toContain('与聚气丹共用冷却');
    expect(body()).toContain('宜先服用');
  } finally {
    act(() => tree?.unmount());
  }
});

test('默认折叠不派生，切换可炼清单按库存排序，不影响原始清单', () => {
  const spy = spyOn(advisor, 'deriveFurnaceAdvisor');
  const render = (input) => (
    <I18nextProvider i18n={i18n}>
      <FurnaceAdvisorPanel {...advisor.furnaceAdvisorView(input)} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(render({}));
    });
    const buttons = () => tree.root.findAllByType('button');
    const click = (i) => act(() => buttons()[i].props.onClick());
    const list = () =>
      tree.root
        .findAllByType('article')
        .map((item) => item.props['data-recipe']);
    expect(buttons()[0].props['aria-expanded']).toBe(false);
    act(() =>
      tree.update(
        render({
          ...snapshot,
          res: { ...res, ore: 800 },
          rare: { zhuguo: 60 },
        }),
      ),
    );
    expect(spy).toHaveBeenCalledTimes(0);
    click(0);
    expect(list()).toEqual(['cuiti', 'jingang', 'longhu', 'wudao', 'jiuzhuan']);
    expect(JSON.stringify(tree.toJSON())).toContain('成丹 85%');
    click(2);
    expect(buttons()[2].props['aria-pressed']).toBe(true);
    expect(list()).toEqual(['cuiti', 'longhu', 'jingang']);
    click(1);
    expect(list()).toHaveLength(5);
    click(0);
    act(() => tree.update(render({})));
    expect(spy).toHaveBeenCalledTimes(1);
    click(0);
    expect(JSON.stringify(tree.toJSON())).toContain('资料不足');
    expect(spy).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    spy.mockRestore();
  }
});

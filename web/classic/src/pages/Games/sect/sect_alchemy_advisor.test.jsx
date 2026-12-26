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
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, expect, spyOn, test } from 'bun:test';
import zh from '../../../i18n/locales/zh-CN.json';
import en from '../../../i18n/locales/en.json';
import SectAlchemyAdvisorPanel from './SectAlchemyAdvisorPanel';
import * as advisor from './sect_alchemy_advisor';

const { scaleCost, deriveSectAlchemyAdvisor: derive, MAX_CRAFT } = advisor;
const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh, en } });
});

// Use the live PillSpec table so new Go recipes also exercise the planner's
// rounding and batch-exchange assumptions.
const goSource = (file) =>
  readFileSync(
    join(import.meta.dir, '../../../../../../pkg/wendao', file),
    'utf8',
  );
const content = goSource('content.go');
const ids = Object.fromEntries(
  [
    ...(content + goSource('garden.go')).matchAll(
      /\b((?:Pill|Rare)\w+)\s*=\s*"(\w+)"/g,
    ),
  ].map(([, key, value]) => [key, value]),
);
const recipes = content
  .split('var Pills = []PillSpec{')[1]
  .split('\n}')[0]
  .trim()
  .split('\n')
  .map((line) => {
    const id = line.match(/Id: (.*?),/)[1];
    const key = ids[line.match(/Key: (\w+)/)[1]];
    const rare = ids[line.match(/Rare: (\w+)/)?.[1]];
    const cost = Object.fromEntries(
      [...line.match(/Cost: Cost\{([^}]*)\}/)[1].matchAll(/(\w+): (\d+)/g)].map(
        ([, name, amount]) => [name.toLowerCase(), Number(amount)],
      ),
    );
    return {
      id: ids[id] ?? id.match(/"(\w+)" \+/)[1] + rare,
      key,
      cost,
      alchemy: Number(line.match(/Alchemy: (\d+)/)[1]),
      rare,
      rare_n: Number(line.match(/RareN: (\d+)/)?.[1] ?? 0),
    };
  });
const sect = {
  founded: true,
  recipes,
  buildings: [{ key: 'alchemy', level: 3 }],
  res: { stone: 1245, herb: 1660, ore: 600 },
  officer_bonus: { alchemy_disc: 17 },
  officers: [{ post: 'alchemy', disciple_id: 1, active: true }],
  disciples: [{ id: 1, realm: 3, talent: 4 }],
  pills: { break: 7 },
  rare: { lingzhi: 2 },
  grand_array: { bonus: { double_pill_pct: 6 } },
  manual_bonuses: { double_pill_pct: 15 },
};
const page = (snapshot) => (
  <I18nextProvider i18n={i18n}>
    <SectAlchemyAdvisorPanel {...advisor.sectAlchemyAdvisorView(snapshot)} />
  </I18nextProvider>
);

test('丹鼎执事按境界和资质提折，丹房、离火阵与丹道只增加出丹率', () => {
  const report = derive(sect);
  expect(report).toMatchObject({
    discPct: 17,
    discount: { base: 10, rank: 7, realm: 4, talent: 3, next: 18, cap: 20 },
    buildingPct: 12,
    arrayPct: 6,
    manualPct: 15,
    doublePct: 33,
  });
  expect(
    derive({
      ...sect,
      disciples: [{ id: 1, realm: 6, talent: 5 }],
      officer_bonus: { alchemy_disc: 20 },
      buildings: [{ key: 'alchemy', level: 10 }],
    }),
  ).toMatchObject({
    discPct: 20,
    discount: { rank: 10, next: 20 },
    doublePct: 61,
    locked: [],
  });
  expect(
    derive({
      ...sect,
      officer_bonus: {},
      officers: [
        { post: 'alchemy', disciple_id: 1, suspended: true, alchemy_disc: 17 },
      ],
      spirit_spring: { alchemy_disc: 15 },
      manual_bonuses: { alchemy_disc: 20 },
      grand_array: { bonus: { alchemy_disc: 12, double_pill_pct: 6 } },
      buildings: [{ key: 'alchemy', level: 1, current: { double_pct: 7 } }],
    }),
  ).toMatchObject({
    discPct: 0,
    discount: { suspended: true, next: 10 },
    doublePct: 13,
  });
  expect(derive({ ...sect, disciples: null }).discount).toMatchObject({
    rank: 7,
    realm: null,
    talent: null,
  });
  expect(
    derive({ ...sect, manual_bonuses: { double_pill_pct: 100 } }).doublePct,
  ).toBe(100);
});

test('整批打折再四舍五入，单炉与一批的均价不同，玄铁、声望和灵药原价', () => {
  const report = derive(sect);
  const basic = report.unlocked.find((row) => row.id === 'break');
  expect(basic).toMatchObject({
    have: 7,
    gap: 3,
    maxCraft: 10,
    total: 10,
    expected: 13.3,
    materials: [
      {
        key: 'stone',
        cost: 125,
        atCap: 120,
        saved: 25,
        bestUnit: 124.5,
        bestSize: 2,
        batch: 1245,
      },
      { key: 'herb', cost: 166, saved: 34, batch: 1660 },
      { key: 'ore', cost: 60, saved: 0, batch: 600 },
    ],
  });
  expect(
    report.unlocked.find((row) => row.id === 'break_lingzhi'),
  ).toMatchObject({
    have: 7,
    gap: 3,
    maxCraft: 2,
    total: 2,
    expected: 2.66,
    materials: [
      { key: 'stone', cost: 83, saved: 17, batch: 166 },
      { key: 'lingzhi', cost: 1, saved: 0, batch: 2, missing: 1 },
    ],
  });
  expect(report.locked.map(({ id, level }) => [id, level])).toEqual([
    ['marrow', 5],
    ['marrow_lotus', 5],
  ]);
  expect(scaleCost({ stone: 1, herb: 0, ore: 5, rep: 3 }, 1, 20)).toEqual({
    stone: 1,
    herb: 0,
    ore: 5,
    rep: 3,
  });
});

test('相同库存逐方独立测算，列出限制下一炉的材料和并列瓶颈', () => {
  const report = derive({ ...sect, res: { stone: 16, herb: 32 } });
  expect(report.unlocked.map((r) => r.maxCraft)).toEqual([0, 0, 0, 0, 0]);
  expect(report.bottlenecks).toEqual([{ key: 'stone', count: 5 }]);
  expect(report.unlocked[0].materials.map((m) => m.missing)).toEqual([1, 1]);
  const empty = derive({ alchemy: 1, recipes });
  expect(empty.bottlenecks).toEqual([
    { key: 'stone', count: 1 },
    { key: 'herb', count: 1 },
  ]);
  expect(empty.locked).toHaveLength(6);
  const rich = derive({
    ...sect,
    alchemy: 10,
    pills: { heal: 100 },
    res: { stone: 17000, herb: 33000, ore: 3000 },
    rare: { zhuguo: 10, lotus: 10, lingzhi: 10 },
  });
  expect(rich.bottlenecks).toEqual([]);
  expect(rich.unlocked[0]).toMatchObject({ have: 100, gap: 0, maxCraft: 10 });
});

test('先炼满批会少出一炉时，按两种材料的最低均耗给出可行拆分', () => {
  const row = derive({
    alchemy: 1,
    recipes,
    discPct: 11,
    res: { stone: 177, herb: 356 },
  }).unlocked[0];
  expect(row).toMatchObject({
    maxCraft: 9,
    total: 10,
    plan: [
      [3, 2],
      [4, 1],
    ],
    materials: [
      { key: 'stone', bestSize: 3, bestUnit: 53 / 3, missing: 1 },
      { key: 'herb', bestSize: 4, bestUnit: 35.5, missing: 0 },
    ],
  });
});

test('每级解锁范围、建筑增益和可炼上限与 Go 的丹房配置一致', () => {
  expect(MAX_CRAFT).toBe(Number(content.match(/MaxCraft\s*=\s*(\d+)/)[1]));
  expect(recipes).toHaveLength(7);
  const maxLevel = Number(content.match(/MaxBuildingLevel\s*=\s*(\d+)/)[1]);
  const doublePerLevel = Number(content.match(/alchemyDouble\s*=\s*(\d+)/)[1]);
  for (let level = 0; level <= maxLevel; level++) {
    const report = derive({ buildings: [{ key: 'alchemy', level }], recipes });
    expect(report.discPct).toBe(0);
    expect(report.doublePct).toBe(level * doublePerLevel);
    expect(report.unlocked.map((r) => r.id)).toEqual(
      recipes.filter((r) => r.alchemy <= level).map((r) => r.id),
    );
    expect(report.locked.map((r) => [r.id, r.level])).toEqual(
      recipes.filter((r) => r.alchemy > level).map((r) => [r.id, r.alchemy]),
    );
  }
});

test('Go Pills 全部丹方与 0、10–20% 每一档折扣均按批次结算，余数可合并', () => {
  for (const discPct of [0, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]) {
    const { unlocked } = derive({ alchemy: 10, discPct, recipes });
    expect(unlocked.map((row) => row.id)).toEqual(recipes.map((r) => r.id));
    for (const [index, spec] of recipes.entries()) {
      const { materials } = unlocked[index];
      const unit = { ...spec.cost };
      if (spec.rare) unit[spec.rare] = spec.rare_n;
      const keys = Object.keys(unit);
      const costs = Array.from({ length: MAX_CRAFT + 1 }, (_, n) =>
        Object.fromEntries(
          keys.map((k) => {
            const base = unit[k] * n;
            // Integer equivalent of Go math.Round for non-negative costs.
            return [
              k,
              ['stone', 'herb'].includes(k) && base
                ? Math.max(1, Math.floor((base * (100 - discPct) + 50) / 100))
                : base,
            ];
          }),
        ),
      );
      const a = materials.find((m) => m.key === 'stone').bestSize;
      const b = materials.find((m) => m.key === 'herb')?.bestSize ?? a;
      for (let n = 1; n <= MAX_CRAFT; n++) {
        expect(scaleCost(unit, n, discPct)).toEqual(costs[n]);
        const row = derive({
          alchemy: 10,
          recipes: [spec],
          discPct,
          res: costs[n],
          rare: costs[n],
        }).unlocked[0];
        expect(row.maxCraft).toBe(n);
        expect(row.materials.map((m) => m.batch)).toEqual(
          Object.values(costs[n]),
        );
        // Induction step: adding any batch to any leftover can be replaced
        // by a- and b-sized batches plus one leftover, without extra stock.
        for (let r = 0; r < Math.min(a, b); r++) {
          let possible = false;
          for (let i = 0; i * a <= n + r; i++) {
            const rest = n + r - a * i;
            const j = Math.floor(rest / b);
            const tail = rest % b;
            if (tail >= Math.min(a, b)) continue;
            possible ||= keys.every(
              (k) =>
                costs[a][k] * i + costs[b][k] * j + costs[tail][k] <=
                costs[n][k] + costs[r][k],
            );
          }
          expect(possible, [spec.id, discPct, n, r].join('/')).toBe(true);
        }
      }
    }
  }
});

test('未开宗、零级、缺字段和坏档不产生免费丹方、负数或越界结果', () => {
  for (const value of [
    null,
    undefined,
    { ...sect, founded: false },
    { buildings: [{ key: 'hall', level: 0 }] },
    { ...sect, buildings: [{ key: 'hall', level: 0 }, ...sect.buildings] },
  ]) {
    expect(derive(value)).toMatchObject({
      founded: false,
      alchemy: 0,
      discPct: 0,
      doublePct: 0,
      unlocked: [],
      locked: [],
    });
  }
  expect(derive({ recipes }).locked).toHaveLength(7);
  expect(derive({ ...sect, recipes: {} }).unlocked).toEqual([]);
  expect(derive({ founded: true, alchemy: 10 }).unlocked).toEqual([]);
  const [heal, qi, peiyuan, breakthrough] = recipes;
  const partial = derive({
    ...sect,
    recipes: [
      { ...heal, cost: { stone: 20 } },
      { ...qi, cost: { stone: 40, herb: 0 } },
      { ...peiyuan, rare_n: 0 },
      { ...breakthrough, alchemy: 1 },
      { ...breakthrough, cost: { stone: 150, herb: 200 } },
      { ...heal, cost: { stone: 1, herb: 1 } },
      heal,
    ],
  });
  expect(partial.unlocked.map((row) => row.id)).toEqual(['heal']);
  expect(partial.unlocked[0].materials.map((m) => m.cost)).toEqual([17, 33]);
  for (const bad of [NaN, Infinity, -1, 1.5, '10', {}, Number.MAX_VALUE]) {
    const report = derive({
      founded: true,
      discPct: bad,
      alchemy: 1,
      res: { stone: bad, herb: 500 },
      pills: { heal: bad },
      manual_bonuses: { double_pill_pct: bad },
      recipes: [
        null,
        { ...heal, id: '__proto__' },
        { ...heal, key: 'constructor' },
        { ...heal, cost: { stone: bad, herb: 40 } },
        { ...heal, rare: 'lotus', rare_n: bad },
        heal,
        heal,
      ],
    });
    expect(report).toMatchObject({ discPct: 0, doublePct: 4 });
    expect(report.unlocked).toHaveLength(1);
    expect(report.unlocked[0]).toMatchObject({
      id: 'heal',
      maxCraft: 0,
      total: 0,
      have: 0,
    });
    expect(derive({ ...sect, alchemy: bad }).unlocked).toEqual([]);
    const rare = derive({ ...sect, recipes: [peiyuan], rare: { zhuguo: bad } });
    expect(rare.unlocked[0]).toMatchObject({ maxCraft: 0, total: 0 });
  }
});

test('稀疏超长快照和大库存只访问 Go 列表范围，输入保持只读', () => {
  const sparse = (first, limit) => {
    const rows = [first];
    Object.defineProperty(rows, limit, {
      get: () => {
        throw Error('out of bounds');
      },
    });
    rows.length = 1_000_000;
    return Object.freeze(rows);
  };
  const input = Object.freeze({
    buildings: sparse({ key: 'alchemy', level: 10 }, 6),
    officers: sparse({ post: 'alchemy', disciple_id: 1 }, 4),
    disciples: sparse({ id: 1, talent: 2, realm: 1 }, 12),
    recipes: sparse(
      Object.freeze({
        ...recipes[0],
        cost: Object.freeze({
          ...recipes[0].cost,
          get unrelated() {
            throw Error('unexpected cost field');
          },
        }),
      }),
      7,
    ),
    res: Object.freeze({
      stone: Number.MAX_SAFE_INTEGER,
      herb: Number.MAX_SAFE_INTEGER,
    }),
    discPct: 11,
  });
  const row = derive(input).unlocked[0];
  expect(row.maxCraft).toBe(10);
  expect(row.total).toBe(Number((BigInt(Number.MAX_SAFE_INTEGER) * 2n) / 71n));
});

test('折叠与折叠期间更新派生零次，展开只读，库存和语言切换不残留', async () => {
  const spy = spyOn(advisor, 'deriveSectAlchemyAdvisor');
  let tree;
  try {
    act(() => {
      tree = create(page(null));
    });
    const button = tree.root.findByType('button');
    const body = tree.root.findByProps({ id: button.props['aria-controls'] });
    const text = () => JSON.stringify(tree.toJSON());
    expect(button.props.type).toBe('button');
    expect(button.props['aria-expanded']).toBe(false);
    expect(body.props.hidden).toBe(true);
    act(() => tree.update(page(sect)));
    expect(spy).toHaveBeenCalledTimes(0);
    act(() => button.props.onClick());
    expect(spy).toHaveBeenCalledTimes(1);
    expect(button.props['aria-expanded']).toBe(true);
    expect(body.props.hidden).toBe(false);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    expect(text()).toContain('破境丹 · 九叶灵芝');
    expect(text()).toContain('单次最多 2 炉');
    expect(text()).toContain('下一档 18% 需 8 分');
    expect(text()).toContain('丹房 5 级解锁');
    expect(text()).toContain(
      '减耗达 20% 时，每炉用 灵石 120 · 灵草 160 · 玄铁 60',
    );
    act(() => tree.update(page({ ...sect, now: 42 })));
    expect(spy).toHaveBeenCalledTimes(1);
    act(() => tree.update(page({ ...sect, rare: { lingzhi: 4 } })));
    expect(spy).toHaveBeenCalledTimes(2);
    expect(text()).toContain('单次最多 4 炉');
    act(() =>
      tree.update(
        page({
          ...sect,
          disciples: [{ id: 1, realm: 6, talent: 5 }],
          officer_bonus: { alchemy_disc: 20 },
        }),
      ),
    );
    expect(text()).toContain('评分上限为 10 分，已达最高折扣');
    expect(text()).toContain('境界 10 分，资质 4 分');
    act(() => button.props.onClick());
    act(() => tree.update(page({ ...sect, recipes: [null, recipes[0]] })));
    expect(spy).toHaveBeenCalledTimes(3);
    expect(body.props.hidden).toBe(true);
    act(() => button.props.onClick());
    expect(text()).not.toContain('破境丹');
    await act(async () => {
      await i18n.changeLanguage('en');
    });
    expect(text()).toContain('Rejuvenation Pill');
    expect(text()).not.toMatch(
      /NaN|Infinity|object Object|undefined|games\.wendao|{{/,
    );
    act(() => tree.update(page(null)));
    expect(text()).toContain('Found a sect');
    expect(body.findAllByType('li')).toHaveLength(0);
  } finally {
    spy.mockRestore();
    act(() => tree?.unmount());
    await i18n.changeLanguage('zh-CN');
  }
});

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
import zh from '../../../../i18n/locales/zh-CN.json';
import ForgeAdvisorPanel from './ForgeAdvisorPanel';
import * as advisor from './forge_advisor';

const {
  deriveForgeAdvisor,
  dismantleBonusPct,
  dismantleYield,
  forgeAdvisorView,
} = advisor;
const smith = {
  realm: 0,
  cave: { forge: 1 },
  gear_bag: [],
  forge_pity: { points: 0, max: 5 },
};
const res = { stone: 1200, ore: 600 };
const almost = { points: 4, max: 5 };
const full = { points: 5, max: 5 };

test.each([
  [0, 120, 60],
  [1, 220, 110],
  [2, 380, 190],
  [3, 620, 310],
  [4, 960, 480],
  [5, 1500, 750],
  [6, 2400, 1200],
])(
  '境界 %i 按 ForgeGearCostAt 逐件扣费，玄铁脉涌逐项四舍五入再乘十',
  (realm, stone, ore) => {
    const hero = { ...smith, realm, essence: 0 };
    const plain = deriveForgeAdvisor({ hero, res });
    expect(plain.single).toMatchObject({ stone, ore });
    expect(plain.ten).toMatchObject({ stone: stone * 10, ore: ore * 10 });
    const tide = { tide: { key: 'iron_vein', bonus_pct: 15 } };
    const discounted = deriveForgeAdvisor({ hero: { ...hero, tide }, res });
    expect(discounted.ten).toMatchObject({
      stone: 10 * Math.round((stone * 85) / 100),
      ore: 10 * Math.round((ore * 85) / 100),
    });
  },
);

test('实时报价已含灵潮和经脉，不能重复打折或移动权重', () => {
  const hero = {
    ...smith,
    realm: 6,
    cave: { forge: 14 },
    tide: { tide: { key: 'iron_vein' } },
    forge_cost: { stone: 2040, ore: 1020 },
    meridian_summary: { forge_luck_pct: 12 },
    forge_odds: { zhuguo: Object.freeze([0, 1, 32, 45, 22]) },
  };
  const report = deriveForgeAdvisor({
    hero,
    res: { stone: 20400, ore: 10200 },
    catalyst: 'zhu_guo',
    rare: { zhuguo: 10 },
  });
  expect(report).toMatchObject({
    decision: 'ten',
    available: 10,
    batches: 1,
    upgrade: null,
    single: {
      stone: 2040,
      ore: 1020,
      herbs: 1,
      expected: { high: 0.67, immortal: 0.22 },
    },
    ten: { covered: true, herbs: 10, ore: 10200, stone: 20400 },
  });
});

test.each([
  [1, '', 2, 0],
  [1, 'zhuguo', 6, 0],
  [1, 'lingzhi', 22, 6],
  [1, 'lotus', 57, 16],
  [3, '', 7, 1],
  [5, '', 18, 4],
  [7, '', 32, 9],
  [9, '', 48, 16],
  [14, '', 48, 16],
])(
  '器室 %i 级与灵药 %s 采用 ForgeQualityOdds 的高品和仙器权重',
  (forge, catalyst, high, immortal) => {
    const hero = { ...smith, cave: { forge } };
    const plan = deriveForgeAdvisor({ hero, res, catalyst });
    expect(plan.single.expected).toEqual({
      high: high / 100,
      immortal: immortal / 100,
    });
  },
);

test('五次未出高品后第六次保底，器魂和已穿戴的套装不改变锻造预算', () => {
  const report = deriveForgeAdvisor({
    hero: { ...smith, essence: 0, equip_summary: { sets: [{ pieces: 4 }] } },
    res,
  });
  expect(report).toMatchObject({
    plain: 10,
    available: 10,
    batches: 1,
    pity: { n: 6, covered: true, stone: 720, ore: 360 },
  });
  // Enumerating the 10-roll hit/miss tree with p=2% gives this mean.
  expect(report.ten.expected.high).toBeCloseTo(1.15670977133312, 12);
  expect(report.ten.expected.immortal).toBe(0);
  const near = deriveForgeAdvisor({
    hero: { ...smith, forge_pity: almost },
    res: { stone: 238, ore: 119 },
  });
  expect(near).toMatchObject({
    available: 1,
    decision: 'materials',
    pity: {
      n: 2,
      covered: false,
      missing: { stone: 2, ore: 1, herbs: 0, slots: 0 },
    },
  });
  // Miss then guaranteed hit, or hit then reset and roll at 2% again.
  expect(near.pity.expected.high).toBeCloseTo(1 + 0.02 ** 2, 12);
  expect(near.ten.expected.high).toBeCloseTo(2.0820304130509055, 12);
  const ready = deriveForgeAdvisor({
    hero: { ...smith, forge_pity: full },
    res,
  });
  expect(ready).toMatchObject({
    decision: 'ready',
    pity: { n: 1, covered: true },
    single: { expected: { high: 1, immortal: 0 } },
  });
});

test('TestForgePityNaturalHitAndBoostedOdds，满槽仙器 53%，下一炉恢复 42%', () => {
  const hero = {
    ...smith,
    cave: { forge: 9 },
    realm: 5,
    meridian_summary: { forge_luck_pct: 12 },
    forge_pity: full,
  };
  const base = deriveForgeAdvisor({ hero, res });
  expect(base.single.expected).toEqual({ high: 1, immortal: 0.32 });
  const plan = deriveForgeAdvisor({ hero, res, catalyst: 'lotus' });
  expect(plan.single.expected).toEqual({ high: 1, immortal: 0.53 });
  expect(plan.ten.expected.high).toBeCloseTo(8.92001086898176, 12);
  expect(plan.ten.expected.immortal).toBeCloseTo(4.31000996323328, 12);
  const quoted = deriveForgeAdvisor({
    hero: { ...hero, forge_odds: { lotus: [0, 0, 0, 47, 53] } },
    res,
    catalyst: 'lotus',
  });
  expect(quoted.ten).toEqual(plan.ten);
});

test('规则表只加一次经脉福缘，当前报价不外推到升级后的器室', () => {
  const hero = {
    ...smith,
    realm: 1,
    cave: { forge: 2 },
    forge_odds: { '': [50, 30, 13, 5, 2] },
    meridian_summary: { forge_luck_pct: 4 },
  };
  const info = {
    equip: { odds: { '': [null, null, [35, 38, 20, 6, 1]] } },
  };
  const report = deriveForgeAdvisor({
    hero,
    info,
    res: { stone: 803, ore: 499 },
  });
  expect(report.single.expected).toEqual({ high: 0.07, immortal: 0.02 });
  // After paying 583/389, only one forge remains. At level 3, Yinwei
  // shifts 3 points to Spirit Treasure and 2 to Immortal Artifact.
  expect(report.upgrade.after).toEqual({ n: 1, high: 0.12 });
  expect(report.decision).toBe('materials');
});

test('按最少的材料和行囊空位限次，缺灵药仍可无药完成本轮', () => {
  const hero = { ...smith, forge_pity: almost, gear_bag: Array(17).fill(null) };
  const input = { hero, res: { stone: 3600, ore: 1799 }, catalyst: 'lingzhi' };
  expect(deriveForgeAdvisor({ ...input, rare: { lingzhi: 1 } })).toMatchObject({
    free: 23,
    plain: 23,
    available: 1,
    batches: 0,
    decision: 'skipHerb',
    pity: { n: 2, covered: false, missing: { herbs: 1 } },
    ten: { herbs: 10, missing: { herbs: 9 } },
  });
  expect(deriveForgeAdvisor({ ...input, rare: { lingzhi: 24 } })).toMatchObject(
    {
      available: 23,
      batches: 2,
      decision: 'ten',
    },
  );
  expect(
    deriveForgeAdvisor({ hero, res: { stone: 240, ore: 2000 } }),
  ).toMatchObject({
    available: 2,
    decision: 'finish',
    pity: { covered: true },
  });
  expect(
    deriveForgeAdvisor({ hero, res: { stone: 2400, ore: 119 } }).available,
  ).toBe(1);
});

test('RoomCap 与升器室的成本先计入库存，再按剩余炉数比较期望', () => {
  const hero = { ...smith, cave: { forge: 2 }, realm: 1 };
  const rich = deriveForgeAdvisor({ hero, res: { stone: 2783, ore: 1489 } });
  expect(rich.decision).toBe('upgrade');
  expect(rich.upgrade).toMatchObject({
    level: 3,
    stone: 583,
    ore: 389,
    covered: true,
  });
  expect(rich.upgrade.after.high).toBeCloseTo(1.52814743481472, 12);
  const lean = deriveForgeAdvisor({
    hero: { ...hero, forge_pity: almost },
    res: { stone: 3000, ore: 1350 },
  });
  expect(lean.decision).toBe('ten');
  expect(lean.upgrade.before.n).toBe(10);
  expect(lean.upgrade.after.n).toBe(8);
  expect(lean.upgrade.after.high).toBeCloseTo(2.0750604353479, 12);
  expect(
    deriveForgeAdvisor({ hero: { ...hero, room_cap: 2 }, res }).upgrade,
  ).toBeNull();
  expect(
    deriveForgeAdvisor({ hero: { ...hero, realm: 0 }, res }).upgrade,
  ).toBeNull();
  expect(
    deriveForgeAdvisor({ hero: { ...hero, battle: {} }, res }).decision,
  ).toBe('battle');
  expect(
    deriveForgeAdvisor({
      hero,
      info: {
        cave: { costs: { forge: [null, null, { stone: 800, ore: 650 }] } },
      },
      res,
    }).upgrade,
  ).toMatchObject({ covered: false, missing: { ore: 50 } });
});

test('满包预览仅含达到目标所需的最低批量档，逐件舍入器魂，排除穿戴与配装保护', () => {
  const gear_bag = [0, 0, 0, 1, 2, 3].map((quality, i) => ({
    id: i + 1,
    slot: 'robe',
    quality,
    realm: 1,
    enhance: i === 2 ? 2 : 0,
  }));
  const hero = {
    ...smith,
    gear_bag,
    forge_pity: almost,
    equip: { robe: 1 },
    build_presets: [null, { equip: { robe: 2 } }],
    tide: { tide: { key: 'iron_vein', second_pct: 20 } },
    divination: { blessing: 'forge', bonus: 18 },
  };
  const report = deriveForgeAdvisor({
    hero,
    info: { equip: { max_bag: 6 } },
    res,
  });
  expect(report).toMatchObject({
    free: 0,
    available: 0,
    decision: 'space',
    pity: { covered: false, missing: { slots: 2, stone: 0, ore: 0 } },
    salvage: { grade: 1, count: 2, stone: 125, ore: 62, essence: 25 + 28 },
  });
  const near = deriveForgeAdvisor({
    hero,
    info: { equip: { max_bag: 7 } },
    res,
  });
  expect(near.salvage).toEqual({
    grade: 0,
    count: 1,
    stone: 55,
    ore: 27,
    essence: 25,
  });
  expect(near.available).toBe(1);
  expect(near.pity.covered).toBe(false);
});

test('可熔炼法器不足以腾出保底所需空位时不显示不完整的回收预览', () => {
  const gear_bag = [
    { id: 1, slot: 'robe', quality: 0, realm: 0, enhance: 0 },
    ...Array.from({ length: 39 }, (_, index) => ({
      id: index + 2,
      slot: 'robe',
      quality: 3,
      realm: 0,
      enhance: 0,
    })),
  ];
  const report = deriveForgeAdvisor({
    hero: { ...smith, gear_bag, forge_pity: almost },
    info: { equip: { max_bag: 40 } },
    res,
  });
  expect(report).toMatchObject({
    decision: 'space',
    free: 0,
    pity: { n: 2, missing: { slots: 2 } },
    salvage: null,
  });
});

test('空快照、缺规则、缺保底、负数和损坏的库存有界降级', () => {
  expect(deriveForgeAdvisor(null).available).toBe(0);
  expect(deriveForgeAdvisor({ hero: { cave: {} }, res: {} })).toMatchObject({
    decision: 'build',
    available: 0,
    upgrade: { level: 1, missing: { stone: 180, ore: 120 } },
  });
  expect(
    deriveForgeAdvisor({ hero: { ...smith, gear_bag: undefined }, res }),
  ).toMatchObject({
    decision: 'partial',
    available: 0,
    free: null,
  });
  expect(
    deriveForgeAdvisor({ hero: { ...smith, forge_pity: undefined }, res }),
  ).toMatchObject({
    decision: 'partial',
    available: 10,
    pity: null,
    ten: { expected: null },
  });
  for (const value of [-1, NaN, Infinity, -Infinity, Number.MAX_VALUE]) {
    const hero = { ...smith, forge_pity: { points: value, max: value } };
    const report = deriveForgeAdvisor({
      hero,
      res: { stone: value, ore: value },
    });
    expect(report).toMatchObject({ available: 0, pity: null, batches: 0 });
    JSON.stringify(report, (key, n) => {
      if (typeof n === 'number') expect(Number.isFinite(n), key).toBe(true);
      return n;
    });
  }
  const oversized = Array(2 ** 31);
  const report = deriveForgeAdvisor({
    hero: {
      ...smith,
      gear_bag: oversized,
      build_presets: oversized,
      forge_odds: { '': oversized },
    },
    info: { equip: { max_bag: Number.MAX_SAFE_INTEGER } },
    res,
  });
  expect(report).toMatchObject({
    decision: 'space',
    available: 0,
    free: 0,
    salvage: null,
  });
});

test('熔炼收益工具对空法器和非有限字段安全降级，并保持 Go 的边界夹取', () => {
  expect(dismantleBonusPct(null)).toBe(0);
  expect(dismantleYield(null, null, Infinity)).toEqual({
    stone: 0,
    ore: 0,
    essence: 0,
  });
  expect(
    dismantleYield(
      {
        quality: Number.MAX_SAFE_INTEGER,
        realm: Number.MAX_SAFE_INTEGER,
        enhance: Number.MAX_SAFE_INTEGER,
      },
      {},
      Infinity,
    ),
  ).toEqual({ stone: 240, ore: 119, essence: 502 });
  expect(
    dismantleYield({ quality: NaN, realm: -1, enhance: Infinity }, {}, NaN),
  ).toEqual({ stone: 30, ore: 15, essence: 8 });
});

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh } });
});

test('默认折叠零派生，展开联动报价，收起后精简快照不再派生', () => {
  const derive = spyOn(advisor, 'deriveForgeAdvisor');
  const page = (hero) => (
    <I18nextProvider i18n={i18n}>
      <ForgeAdvisorPanel {...forgeAdvisorView({ hero, res })} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page({}));
    });
    const toggle = () =>
      tree.root.findByProps({ 'data-testid': 'forge-advisor-toggle' });
    expect(toggle().props['aria-expanded']).toBe(false);
    act(() => tree.update(page(smith)));
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle().props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(tree.toJSON())).toContain('最多 6 炉');
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    act(() => tree.update(page({ ...smith, forge_pity: full })));
    expect(JSON.stringify(tree.toJSON())).toContain('下一炉必出灵宝或仙器');
    act(() => toggle().props.onClick());
    act(() => tree.update(page({ cave: null })));
    expect(derive).toHaveBeenCalledTimes(2);
    act(() => toggle().props.onClick());
    expect(JSON.stringify(tree.toJSON())).toContain('先在洞府开辟器室');
    expect(JSON.stringify(tree.toJSON())).not.toMatch(
      /NaN|Infinity|undefined|games\.wendao/,
    );
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
  }
});

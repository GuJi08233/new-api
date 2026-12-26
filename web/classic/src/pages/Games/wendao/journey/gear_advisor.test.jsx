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
import { afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import vectors from '../../../../../../../pkg/wendao/testdata/artifact_compare.json';
import zh from '../../../../i18n/locales/zh-CN.json';
import GearAdvisorPanel from './GearAdvisorPanel';
import * as advisor from './gear_advisor';

const { deriveGearAdvisor, gearAdvisorView, gearPageBag } = advisor;
const weapon = {
  id: 1,
  slot: 'weapon_charm',
  quality: 2,
  element: 0,
  realm: 0,
  enhance: 4,
  enchant: 'edge',
  score: 304,
  base: { stat: 'damage', val: 12 },
  affixes: [
    { stat: 'ward', val: 1 },
    { stat: 'haste', val: 4 },
  ],
};
const robe = {
  id: 2,
  slot: 'robe',
  quality: 1,
  element: 1,
  realm: 0,
  base: { stat: 'vigor', val: 20 },
  affixes: [
    { stat: 'speed', val: 3 },
    { stat: 'damage', val: 4 },
  ],
};
const pendant = {
  id: 3,
  slot: 'pendant',
  quality: 3,
  element: 1,
  realm: 0,
  enhance: 5,
  base: { stat: 'regen', val: 29 },
  affixes: [
    { stat: 'regen', val: 26 },
    { stat: 'damage', val: 11 },
    { stat: 'focus', val: 5 },
  ],
};
const boots = {
  id: 4,
  slot: 'boots',
  quality: 0,
  element: 1,
  realm: 0,
  base: { stat: 'speed', val: 4 },
  affixes: [{ stat: 'haste', val: 2 }],
};

function snapshot(items, extras = {}) {
  return {
    hero: {
      gear_bag: items,
      equip: Object.fromEntries(items.map((g) => [g.slot, g.id])),
      cave: { forge: 1 },
      essence: 115,
      ...extras,
    },
    res: { stone: 768, ore: 384 },
    rare: { lotus: 1 },
  };
}

test('按每份材料增分取前三，逐条四舍五入，满级非灵宝退出候选', () => {
  const input = snapshot([weapon, robe, pendant, boots]);
  const before = structuredClone(input);
  const { ranked } = deriveGearAdvisor(input);
  // Boots +0 has no rounded stat increase. Robe gains 2 HP. The pendant
  // ascends for 45 + (58-46)*2 + (11-8)*4, costing 180+1200+2.
  expect(ranked.map((row) => [row.slot, row.gain, row.efficiency])).toEqual([
    ['boots', 15, 15 / 132],
    ['robe', 22, 22 / 232],
    ['pendant', 81, 81 / 1382],
  ]);
  expect(ranked[0].deltas).toEqual({});
  expect(ranked[1].deltas).toEqual({ vigor: 2 });
  expect(ranked[2]).toMatchObject({
    ascend: true,
    ready: false,
    upgraded: 'focus',
  });
  expect(
    deriveGearAdvisor(
      snapshot([
        { ...weapon, enhance: 5 },
        { ...pendant, quality: 4 },
      ]),
    ),
  ).toMatchObject({
    ranked: [],
    maxed: true,
    empty: false,
  });
  expect(input).toEqual(before);
});

test('强化按 Go 报价及 +4 → +5 的评分差，灵纹不重复加分，封顶只影响实战增量', () => {
  const input = snapshot([weapon], { fight_mods: { damage: 300, ward: 4 } });
  const [row] = deriveGearAdvisor(input).ranked;
  // 25 + (19 - 18)*4 + (2 - 1)*30. Haste stays at 6.
  expect(row).toMatchObject({
    gain: 59,
    high: 59,
    ready: true,
    ascend: false,
    deltas: { ward: 1 },
    materials: [
      { key: 'essence', need: 115, missing: 0 },
      { key: 'stone', need: 768, missing: 0 },
      { key: 'ore', need: 384, missing: 0 },
    ],
  });
  const quote = { essence: 120, cost: { stone: 770, ore: 390 } };
  input.info = {
    equip: { enhance_costs: [[], [], [null, null, null, null, quote]] },
  };
  const [quoted] = deriveGearAdvisor(input).ranked;
  expect(quoted.materials.map((m) => m.missing)).toEqual([5, 2, 6]);
  expect(quoted.efficiency).toBe(59 / 1280);
  expect(quoted.ready).toBe(false);
  quote.cost.ore = NaN;
  expect(deriveGearAdvisor(input).ranked[0]).toEqual(row);
  input.hero.cave.forge = 0;
  expect(deriveGearAdvisor(input).ranked[0].ready).toBe(false);
  input.hero.cave.forge = 1;
  input.hero.battle = {};
  expect(deriveGearAdvisor(input).ranked[0].ready).toBe(false);
});

test('蜕仙使用法器境界，升级最低分词条或按不重复词条池计算区间', () => {
  // pkg/wendao/equip_test.go TestEquipAscendGearSpiritToImmortal
  const input = snapshot(
    [
      {
        ...weapon,
        quality: 3,
        realm: 5,
        enhance: 5,
        base: { stat: 'damage', val: 31 },
        affixes: [
          { stat: 'haste', val: 10 },
          { stat: 'pierce', val: 1 },
        ],
      },
      {
        ...robe,
        quality: 3,
        realm: 6,
        enhance: 5,
        enchant: 'guard',
        base: { stat: 'vigor', val: 88 },
        affixes: [
          { stat: 'vigor', val: 30 },
          { stat: 'speed', val: 8 },
          { stat: 'pierce', val: 1 },
        ],
      },
    ],
    { realm: 0, essence: 179 },
  );
  const before = structuredClone(input);
  const [roll, fixed] = deriveGearAdvisor(input).ranked;
  // 45 + 6*4 plus dodge (13*3) through regen (94*2).
  expect(roll).toMatchObject({
    slot: 'weapon_charm',
    ascend: true,
    random: true,
    deltas: { damage: 6 },
    gain: 108,
    high: 257,
    efficiency: 108 / 1382,
    materials: [
      { key: 'essence', need: 180, missing: 1 },
      { key: 'stone', need: 1200, missing: 432 },
      { key: 'lotus', need: 2, missing: 1 },
    ],
  });
  // Speed scores 39 vs vigor 48 and pierce 50. New roll is max(8+2,12).
  expect(fixed).toMatchObject({
    upgraded: 'speed',
    random: false,
    gain: 79,
    high: 79,
    deltas: { vigor: 16, speed: 6 },
    ready: false,
  });
  expect(input).toEqual(before);
  const info = {
    equip: {
      ascend_essence: 115,
      ascend_stone: 760,
      ascend_rare: 'lotus',
      ascend_rare_count: 1,
    },
  };
  expect(
    deriveGearAdvisor({ ...input, info }).ranked.every((p) => p.ready),
  ).toBe(true);
});

test('升阶同分选首条，主属性不降，新增词条排除已有类型', () => {
  const gear = {
    ...pendant,
    base: { stat: 'regen', val: 50 },
    affixes: [
      { stat: 'haste', val: 9 },
      { stat: 'focus', val: 9 },
      { stat: 'vigor', val: 55 },
    ],
  };
  expect(deriveGearAdvisor(snapshot([gear])).ranked[0]).toMatchObject({
    upgraded: 'haste',
    gain: 61,
    deltas: { haste: 4 },
  });
  const roll = {
    ...gear,
    affixes: [
      { stat: 'damage', val: 12 },
      { stat: 'regen', val: 25 },
    ],
  };
  // Highest remaining is reach, 28 at +5 rounds to 45.
  expect(deriveGearAdvisor(snapshot([roll])).ranked[0].high).toBe(45 + 45 * 2);
});

test('锁定按已强化的词条分排序，只保留一条并计入洗练附加费', () => {
  const { locks } = deriveGearAdvisor(snapshot([weapon, robe, boots]));
  expect(locks.map(({ slot, score }) => [slot, score])).toEqual([
    ['weapon_charm', 30],
    ['robe', 16],
  ]);
  expect(locks[0]).toMatchObject({
    affix: { stat: 'ward', val: 1 },
    min: -6,
    max: 42,
    materials: [
      { key: 'essence', need: 56, missing: 0 },
      { key: 'stone', need: 330, missing: 0 },
    ],
  });
});

test('套装换装总分对齐 Go 试穿向量，异常品质不参与立即换装', () => {
  for (const { name, hero, current, preview, candidate_id } of vectors) {
    const before = structuredClone(hero);
    const { swaps, sets } = deriveGearAdvisor({ hero });
    if (name === 'lose four with capped modifiers') {
      expect(swaps).toEqual([]);
      expect(sets[0]).toMatchObject({ count: 4, gap: 0, plan: null });
    } else {
      expect(swaps, name).toHaveLength(1);
      expect(swaps[0], name).toMatchObject({
        id: candidate_id,
        gain: preview.score - current.score,
      });
      if (sets.some((s) => s.count === 3)) {
        expect(sets.find((s) => s.count === 3).plan.gain).toBe(swaps[0].gain);
      }
    }
    expect(hero).toEqual(before);
  }
});

test('雷达用服务端单件评分，排除已穿、同分和拆套掉分，凑套可以单独提示低分装备', () => {
  const input = snapshot([
    { ...weapon, score: 300 },
    { ...robe, score: 200 },
    pendant,
    boots,
  ]);
  input.hero.gear_bag.push(
    { ...weapon, id: 5, score: 300 },
    { ...weapon, id: 6, element: 1, score: 270 },
    { ...robe, id: 7, score: 201 },
    { ...robe, id: 8, score: 202 },
    { ...robe, id: 8, score: 990 },
    { ...boots, id: 1, score: 900 },
  );
  const result = deriveGearAdvisor(input);
  expect(result.swaps.map((s) => s.id)).toEqual([8]);
  expect(result.sets.find((s) => s.element === 1)).toMatchObject({
    target: 4,
    gap: 1,
    count: 3,
    plan: { picks: [{ id: 6, delta: -30 }], gain: 130 },
  });
  const full = snapshot([weapon, { ...robe, element: 0, score: 150 }]);
  full.hero.gear_bag.push({ ...robe, id: 9, score: 207 });
  expect(deriveGearAdvisor(full).swaps).toEqual([]);
  full.hero.gear_bag.push({ ...robe, id: 10, score: 208 });
  expect(deriveGearAdvisor(full).swaps[0]).toMatchObject({
    id: 10,
    delta: 58,
    gain: 1,
    lost: [{ element: 0, threshold: 2 }],
  });
});

test('两件升四件只用不同部位，扣除另一套的加成一次', () => {
  const input = snapshot([
    weapon,
    { ...robe, element: 0 },
    { ...pendant, score: 300 },
    { ...boots, score: 100 },
  ]);
  input.hero.gear_bag.push(
    { ...pendant, element: 0, id: 5, score: 200 },
    { ...pendant, element: 0, id: 6, score: 290 },
  );
  expect(deriveGearAdvisor(input).sets[0]).toMatchObject({
    count: 2,
    gap: 2,
    plan: null,
  });
  input.hero.gear_bag.push({ ...boots, element: 0, id: 7, score: 90 });
  expect(deriveGearAdvisor(input).sets[0].plan).toMatchObject({
    picks: [{ id: 6 }, { id: 7 }],
    gain: 119 - 65 - 20,
    lost: [{ element: 1, threshold: 2 }],
  });
});

test('佩戴法宝只看下次祭炼，计入祝福、护体跨档、灵药和器室门槛', () => {
  const worn = ['iron_plate', 'warrior_heart'];
  const input = snapshot([], {
    relics: [...worn, 'jade'],
    worn,
    cave: { forge: 5 },
    block: 10,
    refine: { iron_plate: 5, warrior_heart: 4 },
    bless: { iron_plate: 10, warrior_heart: 30 },
  });
  const steps = [100, 100, 100, 90, 80, 70].map((chance, i) => ({
    level: i + 1,
    chance,
    rare: i === 5 ? 'lingzhi' : undefined,
    cost: {
      stone: Math.round(100 * 1.55 ** i),
      ore: Math.round(50 * 1.55 ** i),
    },
  }));
  input.info = {
    refine: { kinds: { iron_plate: 'guard', warrior_heart: 'edge' }, steps },
  };
  const { relics } = deriveGearAdvisor(input);
  expect(relics).toHaveLength(2);
  expect(relics[0]).toMatchObject({
    id: 'warrior_heart',
    chance: 100,
    deltas: { damage: 5 },
    ready: true,
  });
  expect(relics[1]).toMatchObject({
    id: 'iron_plate',
    chance: 80,
    deltas: { vigor: 2, ward: 1 },
    ready: false,
  });
  expect(relics[1].materials.at(-1)).toEqual({
    key: 'lingzhi',
    need: 1,
    missing: 1,
  });
  input.rare.lingzhi = 1;
  input.res = { stone: 1000, ore: 500 };
  expect(
    deriveGearAdvisor(input).relics.find((r) => r.id === 'iron_plate').ready,
  ).toBe(false);
  input.hero.cave.forge++;
  expect(deriveGearAdvisor(input).relics.every((r) => r.ready)).toBe(true);
});

test('精简快照既可仅按穿戴汇总估算，也能在全裸时从行囊补空位', () => {
  expect(deriveGearAdvisor(null)).toMatchObject({
    partial: true,
    ranked: [],
    swaps: [],
  });
  expect(deriveGearAdvisor(snapshot([]))).toMatchObject({
    empty: true,
    partial: false,
    sets: [],
    ranked: [],
  });
  const input = snapshot([robe], { equip: {} });
  expect(deriveGearAdvisor(input).swaps[0]).toMatchObject({
    id: 2,
    empty: true,
  });
  const summary = deriveGearAdvisor({
    hero: { equip_summary: { equipped: { robe } }, cave: { forge: 1 } },
  });
  expect(summary.ranked[0]).toMatchObject({
    slot: 'robe',
    gain: 22,
    ready: false,
  });
  expect(summary.ranked[0].materials.map((item) => item.missing)).toEqual([
    null,
    null,
    null,
  ]);
  const stale = snapshot([robe], { equip: { robe: 404 } });
  expect(deriveGearAdvisor(stale).swaps).toEqual([]);
});

test('非法编号、部位、品质、五行、词条或库存不冒充有效装备和可支付报价', () => {
  for (const bad of [
    NaN,
    Infinity,
    -1,
    0.5,
    Number.MAX_SAFE_INTEGER + 1,
    '0',
    {},
  ]) {
    const input = snapshot([robe], { essence: bad });
    input.res.ore = bad;
    input.hero.gear_bag.push(
      null,
      { ...robe, id: bad },
      { ...robe, id: 3, score: 400, quality: bad },
      { ...robe, id: 4, score: 500, element: bad },
      { ...robe, id: 5, score: 600, enhance: bad },
      { ...robe, id: 6, score: 700, affixes: [null] },
      { ...robe, id: 7, score: 800, slot: '__proto__' },
      { ...robe, id: 8, score: 900, base: { stat: 'constructor', val: 2 } },
      { ...robe, id: 9, score: 1000, base: { stat: 'vigor', val: bad } },
    );
    const report = deriveGearAdvisor(input);
    expect(report.partial).toBe(true);
    expect(report.swaps).toEqual([]);
    expect(report.ranked[0].ready).toBe(false);
    expect(report.ranked[0].materials[0].missing).toBeNull();
    expect(report.sets).toHaveLength(1);
    expect(gearPageBag(input.hero.gear_bag)).toEqual([robe]);
  }
});

test('越界行囊和词条在读取首项前退出，合法的第 40 件仍可换装', () => {
  const huge = new Array(10001);
  Object.defineProperty(huge, 0, {
    get() {
      throw Error('oversize array read');
    },
  });
  expect(gearPageBag(huge)).toEqual([]);
  expect(gearPageBag(new Array(2).concat(robe))).toEqual([robe]);
  const input = snapshot([robe], {
    gear_bag: huge,
    equip_summary: { equipped: { robe } },
  });
  expect(deriveGearAdvisor(input)).toMatchObject({
    partial: true,
    ranked: [{ slot: 'robe' }],
    swaps: [],
  });
  input.hero.gear_bag = [{ ...robe, affixes: huge }];
  expect(deriveGearAdvisor(input).ranked).toEqual([]);
  input.hero.gear_bag = Array.from({ length: 40 }, (_, i) => ({
    ...robe,
    id: i + 2,
    score: i + 1,
  }));
  expect(deriveGearAdvisor(input).swaps[0]).toMatchObject({
    id: 41,
    delta: 39,
  });
});

const i18n = i18next.createInstance();
let tree;
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh } });
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function panel(input) {
  return (
    <I18nextProvider i18n={i18n}>
      <GearAdvisorPanel {...gearAdvisorView(input)} />
    </I18nextProvider>
  );
}

test('折叠态零派生，展开显示当前缺口和换装方案，仅有一个原生开关', () => {
  const derive = spyOn(advisor, 'deriveGearAdvisor');
  const input = snapshot([weapon, robe, pendant, boots]);
  input.hero.gear_bag.push({ ...weapon, element: 1, score: 400, id: 5 });
  const before = structuredClone(input);
  try {
    act(() => {
      tree = create(panel(null));
    });
    act(() => tree.update(panel(input)));
    const toggle = () => tree.root.findByType('button');
    expect(toggle().props).toMatchObject({
      type: 'button',
      'aria-expanded': false,
    });
    const content = tree.root.findByProps({
      id: toggle().props['aria-controls'],
    });
    expect(content.props.hidden).toBe(true);
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => toggle().props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(toggle().props['aria-expanded']).toBe(true);
    expect(content.props.hidden).toBe(false);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('缺 432');
    expect(text).toContain('行囊可凑齐');
    expect(text).toContain('兵印 #5');
    expect(text).not.toMatch(
      /NaN|Infinity|\[object Object\]|undefined|games\.wendao|\{\{/,
    );
    act(() => toggle().props.onClick());
    act(() => tree.update(panel(snapshot([]))));
    expect(derive).toHaveBeenCalledTimes(1);
    expect(content.props.hidden).toBe(true);
    expect(input).toEqual(before);
  } finally {
    derive.mockRestore();
  }
});

test('展开后可切换空快照、坏档与满级装备，没有未翻译的标识或无效数字', () => {
  act(() => {
    tree = create(panel(null));
  });
  act(() => tree.root.findByType('button').props.onClick());
  expect(JSON.stringify(tree.toJSON())).toContain('部分装备数据');
  for (const input of [
    snapshot([]),
    snapshot([{ ...robe, enhance: 5 }]),
    {
      hero: {
        gear_bag: [null, { id: 1, slot: 'constructor' }],
        equip: { boots: 1 },
      },
    },
    snapshot([weapon], { essence: Infinity, cave: { forge: NaN } }),
  ]) {
    act(() => tree.update(panel(input)));
    expect(JSON.stringify(tree.toJSON())).not.toMatch(
      /NaN|Infinity|\[object Object\]|undefined|games\.wendao|\{\{/,
    );
  }
});

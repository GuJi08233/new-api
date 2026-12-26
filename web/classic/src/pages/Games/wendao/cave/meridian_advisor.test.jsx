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
import { expect, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../../i18n/locales/en.json';
import info from './meridian_rules.fixture.json';
import MeridianAdvisorPanel from './MeridianAdvisorPanel';
import * as advisor from './meridian_advisor';
import { meridianView } from './meridian_codex';

const { deriveMeridianAdvisor } = advisor;
const { specs } = info.meridian;
const allAt = (level) => Object.fromEntries(specs.map(({ id }) => [id, level]));
const snapshot = (levels, stone = 20000, essence = 2000, realm = 3) => ({
  info: { journey: info },
  hero: { meridians: levels, realm, essence },
  res: { stone },
});
const candidate = (result, id) =>
  result.candidates.find((node) => node.id === id);

// MeridianSpecs and openMeridian in pkg/wendao/meridian.go. All three prices
// are incremental. Attribute rows in the API, in contrast, are cumulative.
test.each([
  [
    'ren',
    0,
    [120, 260, 480],
    [15, 35, 65],
    { vigor: 12, regen: 8 },
    [28, 28, 28],
  ],
  [
    'du',
    0,
    [120, 260, 480],
    [15, 35, 65],
    { damage: 6, reach: 6 },
    [36, 36, 36],
  ],
  [
    'chong',
    1,
    [180, 360, 640],
    [20, 45, 80],
    { speed: 5, dodge: 6 },
    [33, 33, 33],
  ],
  ['dai', 1, [180, 360, 640], [20, 45, 80], { haste: 5 }, [20, 50, 50]],
  [
    'yangqiao',
    2,
    [320, 620, 1050],
    [40, 80, 135],
    { damage: 5, haste: 6 },
    [44, 69, 44],
  ],
  [
    'yinqiao',
    2,
    [320, 620, 1050],
    [40, 80, 135],
    { focus: 7, regen: 12 },
    [52, 52, 52],
  ],
  [
    'yangwei',
    3,
    [480, 900, 1500],
    [60, 115, 190],
    { vigor: 20, damage: 4 },
    [36, 36, 36],
  ],
  ['yinwei', 3, [480, 900, 1500], [60, 115, 190], {}, [0, 0, 0]],
])(
  '%s 的境界、逐重消耗、斗法估分和净属性与 Go 一致',
  (id, realm, stones, essence, mods, scores) => {
    for (const from of [0, 1, 2]) {
      const input = snapshot(
        { [id]: from },
        stones[from],
        essence[from],
        realm,
      );
      const result = deriveMeridianAdvisor(input);
      expect(result.totalLevel).toBe(from);
      expect(result.maxLevels).toBe(24);
      expect(result.successPct).toBe(100);
      expect(result.pity).toBeNull();
      const node = candidate(result, id);
      expect(node.ready).toBe(true);
      expect(node.minRealm).toBe(realm);
      expect(node.level).toBe(from + 1);
      expect(node.cost).toEqual({
        stone: stones[from],
        essence: essence[from],
      });
      expect(node.gain.mods).toEqual({
        ...mods,
        ...(id === 'yangqiao' && from === 1 && { pierce: 1 }),
        ...(id === 'dai' && from >= 1 && { ward: 1 }),
      });
      expect(node.gain.score).toBe(scores[from]);
      expect(node.gain.beast_pct).toBe(id === 'yangwei' ? 15 : 0);
      expect(node.gain.cultivate_pct).toBe(id === 'yinwei' ? 10 : 0);
      expect(node.gain.forge_luck_pct).toBe(id === 'yinwei' ? 4 : 0);
      if (realm > 0) {
        input.hero.realm--;
        expect(candidate(deriveMeridianAdvisor(input), id)).toMatchObject({
          locked: true,
          ready: false,
        });
      }
    }
  },
);

test('跨脉共用库存，先选可直达的目标，再选步数少的目标，同价先冲斗法收益高的一脉', () => {
  const input = snapshot({}, 239, 29);
  const report = deriveMeridianAdvisor(input);
  expect(report.recommendation.id).toBe('du');
  expect(candidate(report, 'ren').ready).toBe(true);
  expect(report.nextResonance).toMatchObject({
    id: 'rendu',
    target: 1,
    ready: false,
    affordable: 1,
    remaining: { stone: 119, essence: 14 },
    missing: { stone: 1, essence: 1 },
    cost: { stone: 240, essence: 30 },
  });
  expect(input.res).toEqual({ stone: 239 });
  expect(input.hero.meridians).toEqual({});
  // A single expensive breakthrough competes with a cheaper two-step route.
  const levels = { yangqiao: 1 };
  const limited = deriveMeridianAdvisor(snapshot(levels, 319, 40));
  expect(limited.nextResonance.id).toBe('rendu');
  const funded = deriveMeridianAdvisor(snapshot(levels, 320, 40));
  expect(funded.nextResonance.id).toBe('yinyang');
  expect(funded.recommendation.id).toBe('yinqiao');
  expect(funded.recommendation.gain).toMatchObject({
    feed_exp_pct: 5,
    basin_pct: 5,
  });
  expect(funded.nextResonance.remaining).toEqual({ stone: 0, essence: 0 });
});

test('后续报价更低时也必须先支付前置重数，不可跳级或透支共享库存', () => {
  const input = snapshot({ ren: 1, du: 3 }, 120, 15);
  const ren = specs[0];
  const discounted = {
    ...ren,
    costs: [ren.costs[0], ren.costs[1], ren.costs[0]],
  };
  input.info = { meridian: { specs: [discounted, specs[1]] } };
  const report = deriveMeridianAdvisor(input);
  expect(report.nextResonance.steps.map((s) => s.level)).toEqual([2, 3]);
  expect(report.nextResonance.affordable).toBe(0);
  expect(report.nextResonance.remaining).toEqual(report.stock);
  expect(report.recommendation).toBeNull();
  input.res.stone = 260;
  input.hero.essence = 35;
  const route = deriveMeridianAdvisor(input).nextResonance;
  expect(route.first.level).toBe(2);
  expect(route.affordable).toBe(1);
  expect(route.remaining).toEqual({ stone: 0, essence: 0 });
});

test('斗法中只预览费用与增益，战后按同一份库存恢复可执行建议', () => {
  const input = snapshot({ ren: 1 }, 120, 15);
  input.hero.battle = { token: 'active' };
  for (const source of [input, meridianView(input)]) {
    const report = deriveMeridianAdvisor(source);
    expect(report.candidates.some((item) => item.ready)).toBe(false);
    expect(report.recommendation).toBeNull();
    expect(report.nextResonance).toMatchObject({
      id: 'rendu',
      first: null,
      ready: false,
      affordable: 0,
      remaining: { stone: 120, essence: 15 },
      missing: { stone: 0, essence: 0 },
      gain: { cultivate_pct: 5 },
    });
  }
  delete input.hero.battle;
  expect(deriveMeridianAdvisor(input).recommendation.id).toBe('du');
});

test('上一重的累计值缺失或异常时不把整行累计值当作新增收益', () => {
  for (const bad of [null, -1, NaN, Infinity, 1.5]) {
    const ren = specs[0];
    const yinwei = specs[7];
    const report = deriveMeridianAdvisor({
      ...meridianView(snapshot({ ren: 1, yinwei: 1 })),
      specs: [
        {
          ...ren,
          level_mods: [{ vigor: bad, regen: 8 }, ...ren.level_mods.slice(1)],
        },
        { ...yinwei, cultivate_pct: [bad, 20, 30] },
      ],
    });
    expect(candidate(report, 'ren').gain.mods).toEqual({ regen: 8 });
    expect(candidate(report, 'ren').gain.score).toBe(16);
    expect(candidate(report, 'yinwei').gain).toMatchObject({
      cultivate_pct: 0,
      forge_luck_pct: 4,
    });
  }
});

test('初成数据损坏时不重复计入大成全额，独立的有效奖励仍可推演', () => {
  const input = meridianView(snapshot({ yangqiao: 2, yinqiao: 3 }));
  const rule = input.resonanceRules.find(({ id }) => id === 'yinyang');
  const report = deriveMeridianAdvisor({
    ...input,
    resonanceRules: [
      { ...rule, nascent: { feed_exp_pct: Infinity, basin_pct: 5 } },
    ],
  });
  expect(report.recommendation.gain).toMatchObject({
    activates: ['yinyang'],
    feed_exp_pct: 0,
    basin_pct: 5,
  });
});

test('齐达一重同时点亮四组共鸣，阴维与两组闭关收益按百分点相加', () => {
  const report = deriveMeridianAdvisor(snapshot({}, 1000, 150));
  const route = report.routes.find((item) => item.id === 'grand_cycle');
  expect(route.steps).toHaveLength(8);
  expect(route.cost).toEqual({ stone: 2200, essence: 270 });
  expect(route.affordable).toBe(5);
  expect(route.remaining).toEqual({ stone: 80, essence: 40 });
  expect(route.missing).toEqual({ stone: 1200, essence: 120 });
  expect(route.gain).toMatchObject({
    activates: ['rendu', 'chongdai', 'yinyang', 'grand_cycle'],
    cultivate_pct: 20,
    travel_pct: 5,
    feed_exp_pct: 5,
    basin_pct: 5,
    beast_pct: 15,
    forge_luck_pct: 4,
    score: 249,
  });
});

test('二重不加共鸣，大成替换初成，多步成本逐重相加且不重复计算已得加成', () => {
  const report = deriveMeridianAdvisor(snapshot(allAt(1), 11620, 1489));
  expect(candidate(report, 'du').gain.activates).toEqual([]);
  const route = report.routes.find((item) => item.id === 'grand_cycle');
  expect(route.steps).toHaveLength(16);
  for (const { id } of specs) {
    expect(route.steps.filter((s) => s.id === id).map((s) => s.level)).toEqual([
      2, 3,
    ]);
  }
  expect(route.cost).toEqual({ stone: 11620, essence: 1490 });
  expect(route.missing).toEqual({ stone: 0, essence: 1 });
  expect(route.affordable).toBe(15);
  expect(route.gain).toMatchObject({
    cultivate_pct: 30,
    travel_pct: 5,
    feed_exp_pct: 5,
    basin_pct: 5,
    beast_pct: 30,
    forge_luck_pct: 8,
    score: 583,
  });
  const last = deriveMeridianAdvisor(snapshot({ ...allAt(3), du: 2 }));
  expect(last.recommendation.gain).toMatchObject({
    activates: ['rendu', 'grand_cycle'],
    cultivate_pct: 10,
  });
  const insight = deriveMeridianAdvisor(snapshot({ ...allAt(3), yinwei: 2 }));
  expect(insight.nextResonance.gain).toEqual(insight.recommendation.gain);
  expect(insight.recommendation.gain.cultivate_pct).toBe(15);
});

test('未解锁的经脉和缺料的穴位不进入可执行建议，空规则和满脉不补造路线', () => {
  expect(deriveMeridianAdvisor()).toMatchObject({
    empty: true,
    candidates: [],
    routes: [],
    recommendation: null,
  });
  expect(deriveMeridianAdvisor(snapshot(allAt(3)))).toMatchObject({
    allMaxed: true,
    totalLevel: 24,
    candidates: [],
    nextResonance: null,
    recommendation: null,
  });
  const locked = deriveMeridianAdvisor(
    snapshot({ ren: 3, du: 3 }, 5000, 600, 0),
  );
  expect(locked.recommendation).toBeNull();
  expect(locked.nextResonance).toMatchObject({
    locked: true,
    minRealm: 1,
    affordable: 0,
  });
  const broke = deriveMeridianAdvisor({
    info,
    hero: { realm: 3 },
    res: { stone: 5000, essence: 600 },
  });
  expect(broke.recommendation).toBeNull();
  expect(broke.nextResonance.missing).toEqual({ stone: 0, essence: 30 });
});

test.each([
  [0, 15, 120, 0],
  [120, 0, 0, 15],
  [0, 0, 120, 15],
])(
  '灵石 %i、器魂 %i 时不能预支首重',
  (stone, essence, needStone, needEssence) => {
    const report = deriveMeridianAdvisor(snapshot({ ren: 1 }, stone, essence));
    expect(report.recommendation).toBeNull();
    expect(report.nextResonance).toMatchObject({
      id: 'rendu',
      affordable: 0,
      remaining: { stone, essence },
      missing: { stone: needStone, essence: needEssence },
    });
  },
);

test('旧快照仅从实际提供的经脉推演，缺少共鸣字段时兼容旧规则，显式空规则不回填', () => {
  const slim = { meridian: { specs: [null, specs[0], specs[0], specs[1]] } };
  const hero = {
    meridian_summary: { levels: { ren: 1, yinwei: 2 } },
    essence: 15,
  };
  const raw = { info: slim, hero, res: { stone: 120 } };
  const report = deriveMeridianAdvisor(raw);
  expect(report.totalLevel).toBe(1);
  expect(report.maxLevels).toBe(6);
  expect(report.routes.map(({ id }) => id)).toEqual(['rendu']);
  expect(report.recommendation.gain.cultivate_pct).toBe(5);
  const without = deriveMeridianAdvisor({
    ...raw,
    info: { ...slim, meridian_resonance: { rules: [] } },
  });
  expect(without.routes).toEqual([]);
  expect(without.recommendation.gain.cultivate_pct).toBe(0);
  expect(
    deriveMeridianAdvisor({ ...raw, hero: { ...hero, meridians: {} } })
      .totalLevel,
  ).toBe(0);
});

test('异常库存、重数与报价安全降级，不读时钟，不把未知耗材算作免费', () => {
  for (const bad of [-1, NaN, Infinity, -Infinity, 1.5]) {
    const input = snapshot({ ren: bad, du: 999 }, bad, bad, bad);
    Object.defineProperty(input.hero, 'now', {
      get() {
        throw new Error('clock read');
      },
    });
    const report = deriveMeridianAdvisor(input);
    expect(report.totalLevel).toBe(3);
    expect(report.stock).toEqual({ stone: 0, essence: 0 });
    expect(report.recommendation).toBeNull();
    expect(candidate(report, 'ren').missing).toEqual({
      stone: 120,
      essence: 15,
    });
    const invalid = deriveMeridianAdvisor({
      specs: [
        {
          ...specs[0],
          costs: [{ stone: bad, essence: 15 }],
          level_mods: [{ vigor: bad }],
        },
        specs[1],
      ],
      stone: 1000,
      essence: 100,
    });
    expect(candidate(invalid, 'ren').cost).toBeNull();
    expect(invalid.nextResonance).toBeNull();
    expect(invalid.recommendation.id).toBe('du');
    JSON.stringify(invalid, (_, v) => {
      if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
      return v;
    });
  }
});

test('折叠不派生，选择路线只切换本地预览，重新展开使用最新库存', async () => {
  const i18n = i18next.createInstance();
  await i18n.init({
    lng: 'en',
    resources: { en },
    interpolation: { escapeValue: false },
  });
  const derive = spyOn(advisor, 'deriveMeridianAdvisor');
  const page = (stone) => (
    <I18nextProvider i18n={i18n}>
      <MeridianAdvisorPanel {...meridianView(snapshot({}, stone, 150))} />
    </I18nextProvider>
  );
  let tree;
  const byId = (name) =>
    tree.root.findByProps({ 'data-testid': 'meridian-advisor-' + name });
  const click = (name) => act(() => byId(name).props.onClick());
  try {
    act(() => {
      tree = create(page(1000));
    });
    expect(byId('toggle').props['aria-expanded']).toBe(false);
    expect(derive).toHaveBeenCalledTimes(0);
    click('toggle');
    expect(byId('goal-rendu').props['aria-pressed']).toBe(true);
    click('goal-grand_cycle');
    expect(byId('goal-grand_cycle').props['aria-pressed']).toBe(true);
    expect(byId('route').findAllByType('li')).toHaveLength(8);
    expect(JSON.stringify(tree.toJSON())).toContain(
      'Short by 1200 spirit stones and 120 Artifact Essence',
    );
    expect(derive).toHaveBeenCalledTimes(1);
    click('toggle');
    act(() => tree.update(page(1)));
    expect(derive).toHaveBeenCalledTimes(1);
    click('toggle');
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).toContain(
      'Short by 239 spirit stones and 0 Artifact Essence',
    );
    act(() => tree.update(page(120)));
    click('goal-yinyang');
    expect(byId('node-du').findByType('b').children).toEqual([
      'Alternative outside this route',
    ]);
    click('goal-rendu');
    expect(byId('node-du').findByType('b').children).toEqual(['Start here']);
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
  }
});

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
import en from '../../../i18n/locales/en.json';
import SectGardenAdvisorPanel from './SectGardenAdvisorPanel';
import * as advisor from './sect_garden_advisor';
import {
  deriveSectGardenAdvisor as derive,
  sectGardenAdvisorView,
} from './sect_garden_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN, en },
    fallbackLng: false,
  });
});

// Sect.View at field 8, 2024-01-03 UTC. The active steward (realm 3,
// talent 3), shelter chronicle, Jade Rain and wood array 3 are already in
// GardenView.Crops. Summer Sun is applied separately at harvest.
const crops = [
  {
    key: 'qingcao',
    field: 1,
    seconds: 2880,
    seed: { stone: 10 },
    yield: { herb: 160 },
  },
  {
    key: 'xueshen',
    field: 2,
    seconds: 5760,
    seed: { stone: 30, herb: 20 },
    pill: 'heal',
    n: 2,
  },
  {
    key: 'tieteng',
    field: 3,
    seconds: 8640,
    seed: { stone: 60 },
    yield: { ore: 240 },
  },
  {
    key: 'zhuguo',
    field: 4,
    seconds: 17280,
    seed: { stone: 80, herb: 40 },
    rare: 'zhuguo',
    n: 2,
  },
  {
    key: 'lingzhi',
    field: 5,
    seconds: 23040,
    seed: { stone: 150, herb: 80, ore: 20 },
    rare: 'lingzhi',
    n: 1,
  },
  {
    key: 'lotus',
    field: 7,
    seconds: 34560,
    seed: { stone: 400, herb: 200, ore: 80 },
    rare: 'lotus',
    n: 1,
  },
];
const sect = {
  founded: true,
  now: 1704240000,
  daily: { day: '2024-01-03' },
  res: { stone: 800, herb: 450, ore: 120, rep: 30 },
  buildings: [
    { key: 'hall', level: 8 },
    { key: 'field', level: 8 },
  ],
  officer_bonus: { garden_time_pct: 20, garden_yield: 19, teaching_pct: 12 },
  chronicle_bonus: { garden_yield: 5 },
  grand_array: { bonus: { garden_yield: 18, herb_prod_pct: 18 } },
  spirit_spring: { streak: 7, preview: { herb: 160 } },
  garden: {
    bumper: 10,
    water_bumper: 5,
    crops,
    almanac: { term: { key: 'summer_sun', herb_flat_bonus: 1 } },
    plots: [{}, {}, {}, {}, {}, {}],
  },
};

test('Go GardenView 已含建筑、管事、纪事、木阵和灵潮，节气与丰收只算一次', () => {
  const report = derive(sect);
  expect(report.bonus).toMatchObject({
    fieldPct: 70,
    timeCut: 20,
    steward: 19,
    wood: 18,
    chronicle: 5,
    tide: 15,
  });
  expect(report.bonus.multiplier).toBeCloseTo(2.669, 8);
  expect(report.ranking.map((c) => c.key)).toEqual([
    'qingcao',
    'tieteng',
    'zhuguo',
    'xueshen',
    'lingzhi',
    'lotus',
  ]);
  const [grass, iron, fruit, ginseng, lingzhi, lotus] = report.ranking;
  expect(grass).toMatchObject({
    base: 60,
    seconds: 2880,
    normal: 161,
    expected: 177.1,
  });
  expect(grass.net.herb).toBeCloseTo(221.375, 8);
  expect(grass.net.stone).toBe(-12.5);
  expect(grass.unitCost.stone).toBeCloseTo(10 / 177.1, 8);
  expect(iron.normal).toBe(240);
  expect(iron.net).toEqual({ stone: -25, ore: 110 });
  expect(fruit.expected).toBe(2.1);
  expect(fruit.net.zhuguo).toBeCloseTo(2.1 / 4.8, 8);
  expect(ginseng.net).toEqual({ stone: -18.75, herb: -12.5, heal: 1.3125 });
  expect(lingzhi.net.ore).toBe(-3.125);
  expect(lotus.net.lotus).toBeCloseTo(1.1 / 9.6, 8);
  expect(lotus.unitCost.herb).toBeCloseTo(200 / 1.1, 8);
  expect(report.online).toBe(grass);
  expect(report.idle).toBe(lotus);
  expect(report.idle.affordable).toBe(1);
  expect(report.rotation).toEqual([
    { key: 'lotus', count: 1 },
    { key: 'lingzhi', count: 2 },
    { key: 'zhuguo', count: 1 },
    { key: 'qingcao', count: 2 },
  ]);
  expect(
    derive({
      ...sect,
      officer_bonus: { ...sect.officer_bonus, teaching_pct: 30 },
      spirit_spring: null,
    }),
  ).toEqual(report);
});

test('节气按 Go Cost.scale 分步取整，无记账日的旧档保留基础值', () => {
  const garden = {
    plots: [{}, {}],
    crops: [{ ...crops[0], seconds: 3600, yield: { herb: 60 } }],
    almanac: { term: { key: 'spring_rain', harvest_pct: 15 } },
  };
  const snapshot = { buildings: [{ key: 'field', level: 1 }], garden };
  expect(derive(snapshot).ranking[0].normal).toBe(60);
  const seasonal = derive({ ...snapshot, daily: { day: '1970-01-01' } });
  expect(seasonal.ranking[0]).toMatchObject({ normal: 69, expected: 75.9 });
  const autumn = derive({
    ...sect,
    garden_almanac: { term: { key: 'autumn_dew', harvest_pct: 10 } },
  });
  expect(autumn.ranking[1].normal).toBe(264);
  expect(autumn.ranking[2].normal).toBe(2);
});

test('巡检按同步时刻判断成熟、浇灌丰收率和摘取宽限期，只统计确知的空地', () => {
  const plots = [
    { crop: 'qingcao', ripe: sect.now, waters: 3 },
    { crop: 'tieteng', ripe: sect.now - 1800, picks: 1, taken: 10 },
    { crop: 'lotus', ripe: sect.now - 3600 },
    { crop: 'xueshen', ripe: sect.now + 1, waters: 1 },
    {},
    { crop: 'qingcao', ripe: sect.now - 1799 },
  ];
  const report = derive({ ...sect, garden: { ...sect.garden, plots } });
  expect(report).toMatchObject({
    total: 6,
    used: 5,
    empty: 1,
    growing: 1,
    ready: 4,
    utilization: 83,
    incomplete: false,
  });
  expect(report.planted.map((p) => p.atRisk)).toEqual([
    false,
    true,
    false,
    false,
    false,
  ]);
  expect(report.planted.map((p) => p.bumper)).toEqual([25, 10, 10, 15, 10]);
  expect(report.planted[1].taken).toBe(10);
  expect(report.planted[4].index).toBe(6);
});

test('播种只比较可选灵种，按库存限制建议，灵草、玄铁和灵石都要足够', () => {
  for (const [res, key] of [
    [{ stone: 25 }, 'qingcao'],
    [{ stone: 800, herb: 450, ore: 79 }, 'lingzhi'],
    [{ stone: 800, herb: 39, ore: 80 }, 'tieteng'],
    [{ stone: 79, herb: 500, ore: 80 }, 'tieteng'],
    [{ stone: 9 }, undefined],
  ]) {
    const report = derive({ ...sect, res });
    expect(report.idle?.key).toBe(key);
    expect(report.ranking).toHaveLength(6);
  }
  expect(derive({ ...sect, res: { stone: 25 } }).online.affordable).toBe(2);
  const report = derive({ ...sect, buildings: [{ key: 'field', level: 4 }] });
  expect(report.ranking).toHaveLength(4);
  expect(report.idle.key).toBe('zhuguo');
});

test('挂机轮作只花现有库存，不重复使用种子钱，也不把未入账的收成当作本金', () => {
  const garden = {
    ...sect.garden,
    plots: [
      { crop: 'qingcao', ripe: sect.now },
      {},
      {},
      { crop: 'lotus', ripe: sect.now + 1 },
    ],
  };
  expect(
    derive({ ...sect, garden, res: { stone: 425, herb: 200, ore: 80 } })
      .rotation,
  ).toEqual([
    { key: 'lotus', count: 1 },
    { key: 'qingcao', count: 2 },
  ]);
  expect(
    derive({ ...sect, garden, res: { stone: 400, herb: 200, ore: 80 } })
      .rotation,
  ).toEqual([{ key: 'lotus', count: 1 }]);
  expect(
    derive({ ...sect, garden: { ...garden, plots: [garden.plots[3]] } })
      .rotation,
  ).toEqual([]);
});

test('Go PlotCount、主殿二级免玄铁、逐级取整及跨级扩田缺口', () => {
  const snapshot = {
    ...sect,
    buildings: [
      { key: 'hall', level: 1 },
      { key: 'field', level: 1, blocked: true },
    ],
    res: { stone: 200, herb: 100 },
    daily: {},
    officer_bonus: {},
    grand_array: {},
    chronicle_bonus: {},
  };
  expect(derive(snapshot).upgrades).toEqual([
    {
      target: 2,
      plots: 3,
      added: 1,
      hallKnown: true,
      hallNeeded: true,
      unlocks: ['xueshen'],
      cost: { stone: 455, ore: 16, rep: 34 },
      gap: { stone: 255, ore: 16, rep: 34 },
      passiveGain: 25,
      preview: { herb: 66 },
    },
  ]);
  const buildings = [
    { key: 'hall', level: 2 },
    { key: 'field', level: 2 },
  ];
  const { upgrades } = derive({ ...snapshot, buildings });
  expect(upgrades[0]).toMatchObject({
    target: 3,
    added: 0,
    unlocks: ['tieteng'],
    cost: { stone: 987, ore: 157, rep: 76 },
  });
  expect(upgrades[1]).toMatchObject({
    target: 4,
    plots: 4,
    added: 1,
    unlocks: ['zhuguo'],
    cost: { stone: 3141, ore: 501, rep: 247 },
    gap: { stone: 2941, ore: 501, rep: 247 },
    preview: { herb: 78, ore: 117 },
    passiveGain: 50,
  });
  const hallReady = derive({
    ...snapshot,
    buildings: [{ key: 'hall', level: 3 }, buildings[1]],
  });
  expect(hallReady.upgrades[0]).toMatchObject({
    hallNeeded: false,
    gap: { stone: 28, ore: 30 },
  });
  expect(hallReady.upgrades[1].cost.rep).toBe(171);
  expect(derive(sect).upgrades[1]).toMatchObject({
    target: 10,
    plots: 7,
    preview: { herb: 179, ore: 268 },
  });
  expect(
    derive({ ...sect, buildings: [{ key: 'field', level: 10 }] }),
  ).toMatchObject({ total: 7, maxed: true, upgrades: [] });
});

test('未开宗、零田块和缺字段时不猜测种植状态或生成错误推荐', () => {
  for (const input of [
    null,
    {},
    { ...sect, founded: false },
    { ...sect, buildings: [{ key: 'hall', level: 0 }] },
    { ...sect, buildings: [{ key: 'field', level: 0 }] },
  ]) {
    expect(derive(input)).toMatchObject({
      total: 0,
      used: 0,
      empty: 0,
      ranking: [],
      utilization: 0,
    });
  }
  const plots = [
    null,
    {},
    { crop: '__proto__', ripe: NaN },
    { crop: 'qingcao' },
  ];
  const report = derive({ ...sect, garden: { plots } });
  expect(report).toMatchObject({
    empty: 1,
    used: 2,
    ready: 0,
    growing: 0,
    incomplete: true,
    ranking: [],
  });
  expect(report.planted[0].key).toBeNull();
  expect(derive({ ...sect, res: null }).online).toBeUndefined();
});

test('坏档数值、未知作物、重复和稀疏数组安全降级，输入保持只读', () => {
  const plots = new Array(2 ** 31);
  plots[0] = Object.freeze({ crop: 'constructor', ripe: -1, waters: Infinity });
  plots[1] = {};
  const seeds = new Array(2 ** 31);
  seeds[0] = Object.freeze(crops[0]);
  seeds[1] = crops[0];
  seeds[2] = { ...crops[0], key: '__proto__' };
  seeds[3] = { ...crops[1], pill: 'unknown' };
  Object.defineProperty(seeds, 7, {
    get() {
      throw Error('read past Crops');
    },
  });
  Object.defineProperty(plots, 7, {
    get() {
      throw Error('read past MaxPlots');
    },
  });
  for (const bad of [-1, 0.5, NaN, Infinity, '10', {}]) {
    seeds[4] = { ...crops[2], seconds: bad };
    seeds[5] = { ...crops[3], seed: { stone: 80, herb: bad } };
    const snapshot = Object.freeze({
      ...sect,
      now: bad,
      res: { stone: bad },
      officer_bonus: { garden_yield: bad },
      garden: { plots, crops: seeds, bumper: bad, water_bumper: bad },
    });
    const report = derive(snapshot);
    expect(report.ranking.map((row) => row.key)).toEqual(['qingcao']);
    expect(report).toMatchObject({
      ready: 0,
      used: 1,
      empty: 1,
      online: undefined,
      idle: undefined,
    });
    expect(
      derive({ ...sect, buildings: [{ key: 'field', level: bad }] }).ranking,
    ).toEqual([]);
    JSON.stringify(report, (_, value) => {
      if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true);
      return value;
    });
  }
});

test('默认折叠派生零次，展开与收起仅控制本地报告，精简快照不残留上一次建议', async () => {
  const spy = spyOn(advisor, 'deriveSectGardenAdvisor');
  const page = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <SectGardenAdvisorPanel {...sectGardenAdvisorView(snapshot)} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(sect));
    });
    act(() => tree.update(page({ ...sect, res: {} })));
    act(() => tree.update(page(sect)));
    const toggle = tree.root.findByType('button');
    expect(toggle.props.type).toBe('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(spy).toHaveBeenCalledTimes(0);
    const body = tree.root.findByProps({ id: toggle.props['aria-controls'] });
    expect(body.props.hidden).toBe(true);
    act(() => toggle.props.onClick());
    expect(spy).toHaveBeenCalledTimes(1);
    expect(body.props.hidden).toBe(false);
    expect(body.findAllByType('button')).toHaveLength(0);
    expect(body.findAll((n) => n.props['data-crop'])).toHaveLength(6);
    expect(JSON.stringify(tree.toJSON())).toContain('七彩莲');
    await act(async () => i18n.changeLanguage('en'));
    expect(JSON.stringify(tree.toJSON())).toContain('Seven-Hued Lotus');
    expect(JSON.stringify(tree.toJSON())).not.toMatch(
      /games\.wendao|{{|undefined|NaN|Infinity/,
    );
    act(() => tree.update(page({ founded: true, garden: { plots: [null] } })));
    expect(body.findAll((n) => n.props['data-crop'])).toHaveLength(0);
    act(() => toggle.props.onClick());
    spy.mockClear();
    act(() => tree.update(page(sect)));
    expect(body.children).toHaveLength(0);
    expect(spy).toHaveBeenCalledTimes(0);
  } finally {
    act(() => tree?.unmount());
    spy.mockRestore();
    await i18n.changeLanguage('zh-CN');
  }
});

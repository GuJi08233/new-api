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
import en from '../../../i18n/locales/en.json';
import AlmanacAdvisorPanel from './AlmanacAdvisorPanel';
import * as advisor from './almanac_advisor';
import { deriveAlmanacAdvisor as derive } from './almanac_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en }, fallbackLng: false });
});

const day = '2026-12-25';
const start = Date.parse(day) / 1000;
const midnight = start + 86400;
const almanac = { day, term: { key: 'spring_rain', harvest_pct: 15 } };
const grass = {
  key: 'qingcao',
  field: 1,
  seconds: 3600,
  seed: { stone: 10 },
  yield: { herb: 72 },
};
const iron = {
  key: 'tieteng',
  field: 3,
  seconds: 10800,
  seed: { stone: 60 },
  yield: { ore: 108 },
};
const crops = [
  grass,
  {
    key: 'xueshen',
    field: 2,
    seconds: 7200,
    seed: { stone: 30, herb: 20 },
    pill: 'heal',
    n: 2,
  },
  iron,
  { key: 'zhuguo', field: 4, seconds: 21600, rare: 'zhuguo', n: 2 },
  { key: 'lingzhi', field: 5, seconds: 28800, rare: 'lingzhi', n: 1 },
  { key: 'lotus', field: 7, seconds: 43200, rare: 'lotus', n: 1 },
];
const garden = { crops, plots: [{}], bumper: 10, water_bumper: 5, almanac };
const snapshot = {
  founded: true,
  snapshotAt: start + 36000,
  daily: { day },
  buildings: [{ key: 'field', level: 3 }],
  res: { stone: 60 },
  garden,
};

test.each([
  ['2026-12-25', 'spring_rain', 83, 124, 'summer_sun'],
  ['2026-12-26', 'summer_sun', 73, 108, 'autumn_dew'],
  ['2026-12-27', 'autumn_dew', 79, 119, 'winter_frost'],
  ['2026-12-28', 'winter_frost', 73, 108, 'spring_rain'],
])(
  'UTC %s · %s applies once to adjusted bulk yields only',
  (date, key, herb, ore, next) => {
    const report = derive({
      ...snapshot,
      daily: { day: date },
      snapshotAt: Date.parse(date) / 1000,
      garden_almanac: { day: date, term: { key } },
    });
    expect(report.term.key).toBe(key);
    expect(report.next.key).toBe(next);
    expect(report.crops.map(({ today }) => today.normal)).toEqual([
      herb,
      2,
      ore,
      2,
      1,
      1,
    ]);
    expect(report.crops.map(({ today }) => today.bumperYield)).toEqual([
      2 * herb,
      3,
      2 * ore,
      3,
      2,
      2,
    ]);
    expect(
      report.crops.slice(3).map(({ today }) => [today.gain, today.expected]),
    ).toEqual([
      [0, 2.1],
      [0, 1.1],
      [0, 1.1],
    ]);
    expect(report.crops[1].today).toMatchObject({
      product: 'heal',
      gain: 0,
      expected: 2.1,
    });
  },
);

test('garden.go applies the term at harvest, rounds after picks separately and preserves plot numbers', () => {
  const plots = [
    null,
    { crop: 'xueshen', ripe: start - 1 },
    { crop: 'qingcao', ripe: start, taken: 20, waters: 3 },
    { crop: 'tieteng', ripe: midnight - 1 },
    { crop: 'qingcao', ripe: midnight },
    { crop: 'tieteng', ripe: midnight + 1 },
    { crop: '__proto__', ripe: start },
  ];
  const report = derive({
    ...snapshot,
    daily: { day: '2026-12-26' },
    garden: { ...garden, plots },
  });
  expect(report.empty).toBe(0);
  expect(report.plant).toBeNull();
  expect(report.harvest).toMatchObject({ index: 3, key: 'qingcao' });
  expect(report.plots.map((row) => row.state)).toEqual([
    'ready',
    'ready',
    'today',
    'tomorrow',
    'tomorrow',
    'unknown',
  ]);
  // round(83 * .8) = 66, round(166 * .8) = 133. Doubling 66 loses one.
  expect(report.plots[1].estimate).toMatchObject({
    baseline: 72.25,
    bumper: 25,
    normal: 66,
    bumperYield: 133,
    expected: 82.75,
    gain: 10.5,
  });
  expect(report.plots[2]).toMatchObject({
    time: '23:59:59',
    estimate: { normal: 124 },
  });
  expect(report.plots[3]).toMatchObject({
    time: '00:00:00',
    estimate: { normal: 73, gain: 1.1 },
  });
  expect(report.plots[4].estimate.gain).toBe(0);
  expect(report.plots[5].estimate).toBeUndefined();
});

test('播种择单茬相对增幅，用管事调整后的时长严格卡在 UTC 换日前', () => {
  const adjusted = { ...grass, seconds: 2880 };
  const view = { ...snapshot, garden: { ...garden, crops: [iron, adjusted] } };
  const report = derive({ ...view, snapshotAt: midnight - 2881 });
  expect(report.plant).toMatchObject({ key: 'qingcao', time: '23:59:59' });
  expect(report.crops[1]).toMatchObject({
    deadline: '23:11:59',
    today: { baseline: 79.2, expected: 91.3, gain: 12.1 },
    tomorrow: { expected: 80.3, gain: 1.1 },
  });
  expect(derive({ ...view, snapshotAt: midnight - 2880 }).plant).toMatchObject({
    key: 'qingcao',
    fits: false,
    time: '00:00:00',
    uplift: 1 / 72,
  });
  expect(derive(view).plant.key).toBe('qingcao');
  const ironOnly = { ...snapshot, garden: { ...garden, crops: [iron] } };
  expect(derive(ironOnly).plant.key).toBe('tieteng');
  expect(derive({ ...ironOnly, res: { stone: 59 } }).plant).toBeNull();
  expect(
    derive({ ...ironOnly, buildings: [{ key: 'field', level: 2 }] }).plant,
  ).toBeNull();
  expect(
    derive({
      ...ironOnly,
      snapshotAt: midnight,
      garden_almanac: {
        day: '2026-12-26',
        term: { key: 'summer_sun', herb_flat_bonus: 1 },
      },
    }).plant,
  ).toBeNull();
});

test('空档、未开宗、未换日、失效黄历和精简快照不产生虚假建议', () => {
  for (const input of [null, undefined, {}, { garden: null }])
    expect(derive(input).status).toBe('missing');
  expect(derive({ ...snapshot, founded: false }).status).toBe('closed');
  expect(
    derive({ ...snapshot, buildings: [{ key: 'field', level: 0 }] }).status,
  ).toBe('closed');
  expect(derive({ ...snapshot, daily: { day: '' } }).status).toBe('unrolled');
  expect(derive({ ...snapshot, snapshotAt: midnight }).status).toBe('stale');
  expect(derive({ ...snapshot, utcDayIndex: midnight / 86400 }).status).toBe(
    'stale',
  );
  for (const bad of [
    { day: '2026-02-30', term: almanac.term },
    { day, term: { key: 'constructor' } },
    { day, term: { key: 'spring_rain', harvest_pct: Infinity } },
    { day, term: { key: 'spring_rain', herb_flat_bonus: -1 } },
  ])
    expect(derive({ ...snapshot, almanac: bad }).status).toBe('missing');
  const partial = derive({
    ...snapshot,
    snapshotAt: undefined,
    garden: { almanac, plots: [{ crop: 'qingcao' }, {}] },
  });
  expect(partial).toMatchObject({
    time: null,
    crops: [],
    empty: 1,
    plant: null,
    harvest: null,
  });
});

test('不强制转换恶意对象，拒绝非法值和重复灵种，输出不带负零或非有限数', () => {
  const poison = {
    [Symbol.toPrimitive]() {
      throw new Error('coercion');
    },
  };
  for (const bad of [
    poison,
    Symbol(),
    4n,
    -1,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER,
  ]) {
    const input = {
      ...snapshot,
      res: { stone: poison },
      garden: {
        ...garden,
        bumper: -0,
        water_bumper: bad,
        plots: [
          null,
          {},
          { crop: bad },
          { crop: 'qingcao', ripe: start, taken: -0, waters: bad },
        ],
        crops: [
          null,
          { key: bad },
          { ...iron, yield: { ore: bad } },
          grass,
          grass,
        ],
      },
    };
    const report = derive(input);
    expect(report.crops.map((c) => c.key)).toEqual(['qingcao']);
    expect(report.plant).toBeNull();
    JSON.stringify(report, (_, value) => {
      if (typeof value === 'number') {
        expect(Number.isFinite(value)).toBe(true);
        expect(Object.is(value, -0)).toBe(false);
      }
      return value;
    });
  }
});

test('折叠时不派生，展开后只读，失效快照清除上一份播种建议', () => {
  const deriveSpy = spyOn(advisor, 'deriveAlmanacAdvisor');
  const original = structuredClone(snapshot);
  const page = (data) => (
    <I18nextProvider i18n={i18n}>
      <AlmanacAdvisorPanel {...data} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(snapshot));
    });
    const button = tree.root.findByType('button');
    expect(button.props['aria-expanded']).toBe(false);
    expect(deriveSpy).not.toHaveBeenCalled();
    act(() => button.props.onClick());
    expect(deriveSpy).toHaveBeenCalledTimes(1);
    expect(
      tree.root.findByProps({ id: button.props['aria-controls'] }).props.hidden,
    ).toBe(false);
    const output = JSON.stringify(tree.toJSON());
    expect(output).toContain('Azure grass');
    expect(output).toContain('22:59:59 UTC');
    expect(output).toContain('91.3');
    expect(output).not.toMatch(
      /NaN|Infinity|undefined|object Object|games\.wendao\.|wendao\.almanac\./,
    );
    expect(snapshot).toEqual(original);
    act(() => tree.update(page({ ...snapshot, snapshotAt: midnight })));
    expect(JSON.stringify(tree.toJSON())).toContain('different days');
    expect(JSON.stringify(tree.toJSON())).not.toContain('Azure grass');
    act(() => button.props.onClick());
    act(() => tree.update(page({})));
    expect(deriveSpy).toHaveBeenCalledTimes(2);
    expect(
      tree.root.findAllByProps({ 'data-testid': 'almanac-advisor-report' }),
    ).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
    deriveSpy.mockRestore();
  }
});

test('异常访问器不能中断渲染，也不能让坏档获得采收或播种建议', () => {
  const unreadable = (key) =>
    Object.defineProperty({}, key, {
      get() {
        throw new Error('unreadable ' + key);
      },
    });
  for (const input of [
    unreadable('sect'),
    { ...snapshot, almanac: unreadable('term') },
    { ...snapshot, almanac: { day, term: unreadable('key') } },
    { ...snapshot, garden: unreadable('plots'), garden_almanac: almanac },
    { ...snapshot, plots: [unreadable('crop')] },
    { ...snapshot, crops: [{ ...grass, yield: unreadable('herb') }] },
    { ...snapshot, res: unreadable('stone') },
  ]) {
    const report = derive(input);
    expect(report.harvest ?? null).toBeNull();
    expect(report.plant ?? null).toBeNull();
    expect(['missing', 'ready']).toContain(report.status);
  }
});

test('无效建筑或产量不会产生建议，精简档保留服务端时刻和调整后的收益', () => {
  const compact = {
    day,
    almanac,
    snapshotAt: start,
    field: { level: 3 },
    crops: [grass],
    plots: [{}, { crop: 'qingcao', ripe: start }],
    res: { stone: 10 },
  };
  expect(derive({ sect: compact })).toMatchObject({
    time: '00:00:00',
    plant: { key: 'qingcao' },
    harvest: { index: 2 },
  });
  for (const level of [-1, 1.5, 11, Infinity, NaN]) {
    expect(derive({ ...compact, field: { level } }).status).toBe('missing');
  }
  expect(derive({ ...compact, hall: { level: 0 } }).status).toBe('closed');
  const report = derive({
    ...compact,
    crops: [
      { ...crops[1], n: 500 },
      { ...crops[3], n: 1 },
      { ...grass, yield: { herb: Number.MAX_SAFE_INTEGER } },
      iron,
    ],
  });
  expect(report.crops.map((row) => row.key)).toEqual(['tieteng']);
  expect(report.harvest).toBeNull();
  expect(report.plant).toBeNull();
});

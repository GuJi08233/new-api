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
import { beforeAll, describe, expect, test } from 'bun:test';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../i18n/locales/zh-CN.json';
import { WendaoClockContext } from '../wendao/context';
import { RESOURCE_CAP } from './sect_economy';
import OutpostAdvisorPanel from './OutpostAdvisorPanel';
import { deriveOutpostAdvisor, outpostAdvisorView } from './outpost_advisor';

const disciple = (id, fields) => ({
  id,
  realm: 1,
  trait: 'steady',
  mission: 0,
  injured: 0,
  ...fields,
});
const post = (region, fields) => ({
  region,
  built: true,
  members: [],
  ...fields,
});
const snapshot = (disciples, regions, sect) => ({
  sect: { founded: true, now: 1000, disciples, ...sect },
  outposts: { min_realm: 1, busy: [], regions },
});

describe('SaveSchema 23 · OutpostView and Sect.View', () => {
  // Captured from Save.OutpostView(1000) after stationing a clever realm-3
  // disciple. Alliance 2, earth array 3, array manual 2. The last two affect
  // main buildings differently. The JSON Sect.View omits AllianceLevel.
  test.each([
    [1, 0, 2, -9.469616, 16.20528, 32.41056],
    [2, 2, 3, 20.240064, 29.169504, 58.339008],
    [3, 3, 4, 60.753264, 94.5308, 37.81232],
    [4, 1, 2, 28.342704, 27.0088, 54.0176],
    [5, 3, 4, 126.924824, 75.62464, 122.89004],
  ])(
    'region %i, level %i matches Go for an empty post',
    (region, level, slots, stone, herb, ore) => {
      const input = snapshot(
        [
          disciple(1, {
            realm: 3,
            job: 'array',
            trait: 'clever',
            talent: 3,
            layer: 7,
          }),
        ],
        [post(region, { level })],
        {
          rates: { stone: 322.856496, herb: 28.62, ore: 0 },
          buildings: [
            { key: 'hall', current: { stone_h: 140 } },
            { key: 'array', current: { stone_h: 60 } },
          ],
          grand_array: { bonus: { stone_ore_pct: 18, outpost_pct: 12 } },
          manual_bonuses: { prod_pct: 8 },
        },
      );
      const report = deriveOutpostAdvisor(input);
      expect(report.vacancies).toBe(slots);
      const [move] = report.recommendations;
      expect(move.region).toBe(region);
      expect(move.resident).toBeNull();
      expect(move.delta.stone).toBeCloseTo(stone, 10);
      expect(move.delta.herb).toBeCloseTo(herb, 10);
      expect(move.delta.ore).toBeCloseTo(ore, 10);
      expect(move.gain).toBeCloseTo(stone + herb + ore, 10);
    },
  );

  test('recovers alliance from an occupied region and counts each built rate once', () => {
    const input = snapshot(
      [
        disciple(1, {
          realm: 3,
          trait: 'clever',
          element: 4,
          layer: 9,
          talent: 5,
        }),
        disciple(2, { outpost: 5 }),
        disciple(3, { outpost: 1 }),
      ],
      [
        post(1, {
          members: [3],
          rate: { stone: 23.744, herb: 8.904, ore: 17.808 },
        }),
        post(5, {
          level: 3,
          slots: 4,
          yield_pct: 175,
          members: [2],
          rate: { stone: 98.686, herb: 41.552, ore: 67.522 },
        }),
        post(4, { built: false, reached: true, rate: { stone: 999 } }),
      ],
      { grand_array: { bonus: { outpost_pct: 12 } } },
    );
    input.outposts.total = { stone: 122.43, herb: 50.456, ore: 85.33 };
    const before = structuredClone(input);
    const report = deriveOutpostAdvisor(input);
    expect(input).toEqual(before);
    expect(report.posts).toHaveLength(2);
    expect(report.vacancies).toBe(4);
    expect(report.total.stone).toBeCloseTo(122.43, 10);
    expect(report.total.herb).toBeCloseTo(50.456, 10);
    expect(report.total.ore).toBeCloseTo(85.33, 10);
    const [move] = report.recommendations;
    expect(move.region).toBe(5);
    expect(move.delta.stone).toBeCloseTo(179.60852, 10);
    expect(move.delta.herb).toBeCloseTo(75.62464, 10);
    expect(move.delta.ore).toBeCloseTo(122.89004, 10);
    input.sect.disciples[0] = disciple(1, {
      realm: 3,
      trait: 'clever',
      element: 0,
      layer: 1,
      talent: 1,
    });
    expect(deriveOutpostAdvisor(input).recommendations[0].delta).toEqual(
      move.delta,
    );
  });

  test('only mission zero is home, injury ends at now and occupied IDs are not array indexes', () => {
    const input = snapshot(
      [
        disciple(101, { mission: -1 }),
        disciple(204, { mission: 1 }),
        disciple(305, { mission: 800 }),
        disciple(42, { outpost: 3 }),
        disciple(11, { injured: 1001 }),
        disciple(34, { realm: 0 }),
        disciple(15),
        disciple(17),
        disciple(18),
        disciple(19),
        disciple(20, { outpost: 1 }),
        disciple(75, { injured: 1000, job: 'field', officer_post: 'garden' }),
      ],
      [post(1, { members: [20] })],
      {
        expedition: { active: { team: [15] }, busy: [17] },
      },
    );
    input.occupied = [18];
    input.outposts.busy = [19];
    const report = deriveOutpostAdvisor(input);
    expect(report.available).toBe(1);
    expect(report.recommendations.map((m) => m.disciple.id)).toEqual([75]);
    input.outposts.busy.push(75);
    expect(deriveOutpostAdvisor(input).recommendations).toEqual([]);
  });

  test('joint top three fill slots and replace only the weaker guard without reusing anyone', () => {
    const input = snapshot(
      [
        disciple(1, { realm: 6, trait: 'clever' }),
        disciple(2),
        disciple(3),
        disciple(4),
        disciple(5, { realm: 4, outpost: 5 }),
        disciple(6, { realm: 6, trait: 'clever', outpost: 5 }),
      ],
      [post(1), post(5, { members: [5, 6] })],
    );
    const report = deriveOutpostAdvisor(input);
    expect(report.vacancies).toBe(2);
    expect(
      report.recommendations.map((m) => [
        m.region,
        m.disciple.id,
        m.resident?.id,
        m.gain,
      ]),
    ).toEqual([
      [5, 1, 5, 100],
      [1, 2, undefined, 42.5],
    ]);
    expect(report.recommendations[0].delta).toEqual({
      stone: 47.5,
      herb: 20,
      ore: 32.5,
    });
    // A single move would instead favor region 1, so greedy pairing loses yield.
    input.outposts.busy = [2, 3, 4];
    expect(deriveOutpostAdvisor(input).recommendations[0].gain).toBe(110.5);
  });

  test('full staffing with equal or better contributions has no profitable swap', () => {
    const input = snapshot(
      [
        disciple(1),
        disciple(2, { outpost: 2 }),
        disciple(3, { outpost: 2, trait: 'clever' }),
      ],
      [post(2)],
    );
    expect(deriveOutpostAdvisor(input)).toMatchObject({
      available: 1,
      vacancies: 0,
      recommendations: [],
    });
  });

  test('net move gain deducts the candidate main-sect worker output', () => {
    const input = snapshot([disciple(1, { job: 'field' })], [post(1)], {
      alliance_level: 2,
      buildings: [{ key: 'field', current: { herb_h: 25 } }],
    });
    const [move] = deriveOutpostAdvisor(input).recommendations;
    expect(move.delta.stone).toBeCloseTo(21.2, 10);
    expect(move.delta.herb).toBeCloseTo(0, 10);
    expect(move.delta.ore).toBeCloseTo(15.9, 10);
    expect(move.gain).toBeCloseTo(37.1, 10);
  });

  test('every recommendation uses a distinct outpost and alliance can be inferred from herb output', () => {
    const input = snapshot(
      [disciple(1), disciple(2), disciple(3)],
      [post(1), post(2), post(3)],
      {
        buildings: [{ key: 'field', current: { herb_h: 25 } }],
        rates: { herb: 26.5 },
      },
    );
    const report = deriveOutpostAdvisor(input);
    expect(report.recommendations).toHaveLength(3);
    expect(
      new Set(report.recommendations.map((move) => move.region)).size,
    ).toBe(report.recommendations.length);
    const regionOne = report.recommendations.find((move) => move.region === 1);
    expect(regionOne.delta.stone).toBeCloseTo(21.2, 10);
  });

  test('Sect.Tick uses a shared 12-hour window with recovery boundaries, never time since construction', () => {
    const input = snapshot(
      [
        disciple(1, { outpost: 1 }),
        disciple(2, { outpost: 1, injured: 1000 + 29 * 3600 }),
      ],
      [
        post(1, {
          created: 1,
          members: [1, 2],
          rate: { stone: 20, herb: 7.5, ore: 15 },
        }),
      ],
    );
    expect(deriveOutpostAdvisor(input).pending).toEqual({
      stone: 0,
      herb: 0,
      ore: 0,
    });
    expect(deriveOutpostAdvisor(input, 2800).pending).toEqual({
      stone: 10,
      herb: 3.75,
      ore: 7.5,
    });
    const late = deriveOutpostAdvisor(input, 1000 + 30 * 3600);
    expect(late.pending).toEqual({ stone: 260, herb: 97.5, ore: 195 });
    expect(late.total).toEqual({ stone: 40, herb: 15, ore: 30 });
    expect(late.vacancies).toBe(0);
  });

  test('stock alerts use the shared cap and whole sect rate, full stores yield no advice', () => {
    const input = snapshot(
      [disciple(1), disciple(2, { outpost: 1 })],
      [post(1, { members: [2] }), post(2)],
      {
        res: {
          stone: RESOURCE_CAP,
          herb: 0.85 * RESOURCE_CAP,
          ore: RESOURCE_CAP - 2048,
        },
        rates: { stone: 120, herb: 50, ore: 1024 },
      },
    );
    const report = deriveOutpostAdvisor(input, 4600);
    expect(report.resources[0]).toMatchObject({
      full: true,
      hoursToFull: 0,
      regions: [1],
    });
    expect(report.resources[1]).toMatchObject({
      nearFull: true,
      full: false,
      percent: 85,
    });
    expect(report.resources[2].hoursToFull).toBe(2);
    expect(report.pending).toEqual({ stone: 0, herb: 7.5, ore: 15 });
    expect(report.recommendations[0].delta).toEqual({
      stone: 25,
      herb: 10,
      ore: 20,
    });
    expect(report.recommendations[0].gain).toBe(30);
    input.sect.res = {
      stone: RESOURCE_CAP,
      herb: RESOURCE_CAP,
      ore: RESOURCE_CAP,
    };
    expect(deriveOutpostAdvisor(input, 4600)).toMatchObject({
      recommendations: [],
      pending: { stone: 0, herb: 0, ore: 0 },
    });
  });

  test('pending outpost harvest shares the remaining capacity with main-sect production', () => {
    const input = snapshot(
      [disciple(1, { outpost: 1 }), disciple(2)],
      [post(1, { members: [1], rate: { stone: 100, herb: 0, ore: 0 } })],
      {
        res: { stone: RESOURCE_CAP - 1024 },
        rates: { stone: 2000, herb: 0, ore: 0 },
      },
    );
    const report = deriveOutpostAdvisor(input, 4600);
    expect(report.pending.stone).toBeCloseTo(51.2, 10);
  });
});

test('unfounded, unreached and malformed snapshots fail closed and stay finite', () => {
  for (const input of [
    undefined,
    null,
    'bad',
    {},
    { sect: null },
    snapshot([disciple(1)], [post(1)], { founded: false }),
    snapshot(
      [disciple(1)],
      [null, post(0), post(6), { region: 1, built: false, reached: false }],
    ),
  ]) {
    expect(deriveOutpostAdvisor(input)).toMatchObject({
      posts: [],
      recommendations: [],
      total: { stone: 0, herb: 0, ore: 0 },
    });
  }
  const input = snapshot(
    [
      null,
      {},
      disciple(-1),
      disciple(1, { mission: '0' }),
      disciple(2, { mission: null }),
      disciple(3, { injured: -1 }),
      disciple(4, { realm: Infinity }),
      disciple(5, { realm: '5' }),
      disciple(6, { outpost: null }),
      disciple(7, { mission: undefined }),
      disciple(8, { injured: undefined }),
      disciple(9, { injured: NaN }),
    ],
    [
      post(1, {
        members: 'bad',
        level: -3,
        slots: Infinity,
        yield_pct: 'NaN',
        rate: { stone: -10, herb: Infinity, ore: 'no' },
      }),
      post(1),
    ],
    {
      res: { stone: null, herb: 'bad', ore: -20 },
      rates: { stone: 0, herb: -1, ore: NaN },
      now: 'bad',
      grand_array: { bonus: { outpost_pct: Number.MAX_VALUE } },
    },
  );
  const report = deriveOutpostAdvisor(input);
  expect(report.recommendations).toEqual([]);
  expect(report.vacancies).toBe(2);
  expect(report.total).toEqual({ stone: 0, herb: 0, ore: 0 });
  for (const row of report.resources) {
    expect(row.hoursToFull).toBeNull();
    expect(row.stock).toBe(0);
    expect(row.percent).toBe(0);
  }
});

test('unknown member IDs do not consume a real outpost slot', () => {
  const report = deriveOutpostAdvisor(
    snapshot([disciple(1)], [post(1, { members: [999] })]),
  );
  expect(report.vacancies).toBe(2);
  expect(report.recommendations[0].resident).toBeNull();
});

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

test('read-only disclosure presents live recommendations, storage risks and empty states', () => {
  const clock = { getSnapshot: () => 4600 };
  const input = snapshot(
    [
      disciple(1, {
        name: [0, 0, -1],
        trait: 'clever',
        job: 'field',
        officer_post: 'garden',
      }),
      disciple(2, { outpost: 1 }),
    ],
    [post(1, { members: [2] })],
    { res: { herb: RESOURCE_CAP, ore: 0.85 * RESOURCE_CAP } },
  );
  const page = () => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <OutpostAdvisorPanel {...outpostAdvisorView(input)} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page());
    });
    const text = () => JSON.stringify(tree.toJSON());
    expect(tree.root.findByType('button').props['aria-expanded']).toBe(false);
    expect(text()).not.toContain('调防建议');
    act(() => tree.root.findByType('button').props.onClick());
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    expect(text()).toContain('赤霞原 · 空位 1');
    expect(text()).toContain('预计新增 +20');
    expect(text()).toContain('宗门库房已满');
    expect(text()).toContain('即将满仓 · 85%');
    expect(text()).toContain('有效增量 +45.5/时');
    expect(text()).toContain('派驻后将停止本宗帮工');
    expect(text()).toContain('派驻后将卸任执事');
    expect(text()).not.toMatch(/NaN|Infinity|undefined|wendao\.outpostAdvisor/);
    input.outposts.busy = [1];
    act(() => tree.update(page()));
    expect(text()).toContain('暂无可派弟子');
    input.outposts.regions = [];
    act(() => tree.update(page()));
    expect(text()).toContain('尚未建院');
    input.sect.founded = false;
    act(() => tree.update(page()));
    expect(text()).toContain('开宗立派后可查看下院收成');
  } finally {
    act(() => tree?.unmount());
  }
});

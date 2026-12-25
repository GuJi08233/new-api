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
import { afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../../i18n/locales/zh-CN.json';
import * as advisor from './cave_advisor';
import CaveAdvisorPanel from './CaveAdvisorPanel';

const i18n = i18next.createInstance();
let tree;
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh },
    interpolation: { escapeValue: false },
  });
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

// Selected rows from CaveRulesOf, BeastRulesOf and ElixirRulesOf.
const info = {
  cave: {
    rooms: ['quiet', 'spring', 'furnace', 'forge', 'den'],
    max_level: 14,
    quiet_pct: 6,
    spring_hp: 3,
    costs: {
      quiet: [
        { stone: 200, herb: 60 },
        { stone: 360, herb: 108 },
        { stone: 648, herb: 194 },
      ],
      spring: [
        { stone: 160, herb: 120 },
        { stone: 288, herb: 216 },
      ],
      furnace: [
        { stone: 180, herb: 100, ore: 40 },
        { stone: 324, herb: 180, ore: 72 },
      ],
      forge: [
        { stone: 180, ore: 120 },
        { stone: 324, ore: 216 },
      ],
      den: [{ stone: 220, herb: 160 }],
    },
  },
  beast: {
    slots: [0, 1, 1, 1, 2],
    stage_levels: [10, 20, 30],
    den_level_cap: 3,
  },
  elixir: {
    slots: [0, 1, 1, 1, 1, 2],
    recipes: [{ furnace: 1 }, { furnace: 2 }],
  },
};
const stock = { stone: 500, herb: 200, ore: 120 };
const hero = { realm: 0, cave: { quiet: 2, furnace: 1 } };

function page(input) {
  return (
    <I18nextProvider i18n={i18n}>
      <CaveAdvisorPanel {...advisor.caveAdvisorView(input)} />
    </I18nextProvider>
  );
}

function textOf(node) {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

function byId(id) {
  return tree.root.findByProps({ 'data-testid': 'cave-advisor-' + id });
}

test('quotes use the current level as index, preserve inventory and rank unlocks then material efficiency', () => {
  const input = { info, hero, res: stock };
  const before = structuredClone(input);
  const result = advisor.deriveCaveAdvisor(input);
  expect(input).toEqual(before);
  expect(result.nextRoom.key).toBe('forge');
  expect(result.rooms.map(({ key, status }) => [key, status])).toEqual([
    ['forge', 'ready'],
    ['den', 'ready'],
    ['furnace', 'ready'],
    ['spring', 'ready'],
    ['quiet', 'realm'],
  ]);
  expect(result.rooms[2].benefit.recipes).toBe(1);
  expect(result.rooms[4]).toMatchObject({
    minRealm: 1,
    next: 3,
    price: { missing: { stone: 148 } },
  });
  const poor = advisor.deriveCaveAdvisor({
    info,
    hero,
    res: { stone: 179, herb: 120, ore: 40 },
  });
  expect(poor.nextRoom.key).toBe('spring');
  expect(poor.rooms.find((room) => room.key === 'furnace').price).toMatchObject(
    {
      required: { stone: 324, herb: 180, ore: 72 },
      missing: { stone: 145, herb: 60, ore: 32 },
    },
  );
  expect(poor.total).toBe(3);
  expect(poor.basin.remaining).toBe(1);
  expect(poor.basin.yields.map((row) => row.hourly)).toEqual([0, 0, 0, 0]);
  expect(poor.basin.yields.map((row) => row.roomHourly)).toEqual([
    28, 14, 14, 6,
  ]);
});

test('new furnace and den slots use rule arrays, capped rooms need a realm, breakthrough needs no rooms', () => {
  const result = advisor.deriveCaveAdvisor({
    info,
    hero: {
      realm: 2,
      cave: { furnace: 4, den: 3, forge: 6 },
      bottleneck: true,
      break_key: 'nascent_lotus',
      keys: {},
    },
  });
  expect(result.rooms.find((r) => r.key === 'den').benefit).toMatchObject({
    pens: 1,
    beastCap: 12,
  });
  expect(result.rooms.find((r) => r.key === 'furnace').benefit.slots).toBe(1);
  expect(result.rooms.find((r) => r.key === 'forge')).toMatchObject({
    status: 'realm',
    minRealm: 3,
  });
  expect(result.breakthrough).toEqual({
    realm: 3,
    cap: 8,
    bottleneck: true,
    hasKey: false,
  });
  const all = advisor.deriveCaveAdvisor({
    info,
    hero: {
      realm: 6,
      cave: {
        quiet: 14,
        spring: 14,
        forge: 14,
        furnace: 14,
        den: 14,
        other: 999,
      },
    },
  });
  expect(all.cap).toBe(14);
  expect(all.total).toBe(70);
  expect(all.maxed).toBe(5);
  expect(all.rooms.every((r) => r.status === 'maxed' && !r.next)).toBe(true);
  expect(all.nextRoom).toBeFalsy();
  expect(all.breakthrough).toBeNull();
});

test.each([
  [599, false, false],
  [600, true, false],
  [86399, true, false],
  [86400, true, true],
  [172800, true, true],
])(
  'BasinView at %i seconds respects the collection minimum and storage cap',
  (elapsed, collect, full) => {
    const { basin } = advisor.deriveCaveAdvisor({
      hero: { realm: 0, cave: { quiet: 2, spring: 2 }, basin: { elapsed } },
    });
    expect(basin).toMatchObject({ remaining: 0, capHours: 24, collect, full });
    expect(basin.yields.map((r) => r.daily)).toEqual([672, 336, 336, 144]);
  },
);

test('Go BasinRates combines resonance and passive scenery before rounding, including zero and integer-division steps', () => {
  const result = advisor.deriveCaveAdvisor({
    info,
    hero: {
      realm: 2,
      cave: { quiet: 3, spring: 2, furnace: 2 },
      cave_theme: 'qinglan',
      cave_sanctum: { unlocked: ['beiming', 'chixia', 'chixia', 'invalid'] },
      meridian_resonance: { summary: { basin_pct: 5 } },
    },
  });
  expect(result.ownedCount).toBe(3);
  expect(result.bonus).toBe(6);
  expect(result.nextTheme).toMatchObject({
    key: 'wanyao',
    minRealm: 3,
    status: 'realm',
  });
  expect(
    result.basin.yields.map((r) => [
      r.key,
      r.hourly,
      r.daily,
      r.themeHourly,
      r.themeDaily,
      r.roomHourly,
    ]),
  ).toEqual([
    ['stone', 75, 1800, 3, 72, 5],
    ['herb', 38, 912, 1, 24, 2],
    ['ore', 36, 864, 0, 0, 2],
    ['essence', 12, 288, 1, 24, 0],
  ]);
  const five = advisor.deriveCaveAdvisor({
    hero: {
      realm: 1,
      cave: { quiet: 2, spring: 3 },
      cave_themes: ['chixia'],
      meridian_resonance: { summary: { basin_pct: 5 } },
    },
  });
  expect(five.basin.yields[3]).toMatchObject({
    hourly: 9,
    roomHourly: 1,
    themeHourly: 0,
  });
});

test('five scenery themes include the free default, Guixu uses hero essence, and bonuses end at 12%', () => {
  const state = {
    realm: 4,
    cave: { quiet: 4 },
    cave_themes: ['chixia', 'beiming', 'wanyao'],
    essence: 49,
  };
  const res = { stone: 999, essence: 500 };
  const report = advisor.deriveCaveAdvisor({ hero: state, res });
  expect(report.themes).toHaveLength(5);
  expect(report.themes[0]).toMatchObject({ status: 'owned', key: 'qinglan' });
  expect(report.nextTheme).toMatchObject({
    key: 'guixu',
    status: 'short',
    price: { missing: { stone: 1, essence: 1 } },
  });
  const done = advisor.deriveCaveAdvisor({
    hero: {
      ...state,
      cave_themes: [...state.cave_themes, 'guixu', 'other'],
    },
  });
  expect(done.bonus).toBe(12);
  expect(done.nextTheme).toBeFalsy();
  expect(done.basin.yields.every((r) => r.themeDaily === 0)).toBe(true);
});

test('daily reminders use only the snapshot and go away after collection', () => {
  const pending = {
    realm: 1,
    cave: { quiet: 4 },
    basin: { full: true },
    incense: { options: [{ key: 'sandalwood', cost: {} }] },
    spirit_tree: { charges: 12, dew: { claimed_today: false } },
    fortune_tree: { remaining: 3 },
  };
  act(() => {
    tree = create(page({ info, hero: pending }));
  });
  act(() => byId('toggle').props.onClick());
  const tasks = textOf(byId('tasks'));
  for (const label of [
    '聚宝盆已满',
    '静心香炉',
    '晨露',
    '可摇 12 次',
    '今日剩 3 次',
  ]) {
    expect(tasks).toContain(label);
  }
  act(() =>
    tree.update(
      page({
        info,
        hero: {
          ...pending,
          basin: { elapsed: 0 },
          incense: { receipt: { kind: 0 } },
          spirit_tree: { charges: 0 },
          spirit_tree_dew: { claimed_today: true },
          fortune_tree: { remaining: 0 },
        },
      }),
    ),
  );
  expect(
    tree.root.findAllByProps({ 'data-testid': 'cave-advisor-tasks' }),
  ).toHaveLength(0);
});

test('collapsed renders and updates perform zero derivations, expansion is read-only and accessible', () => {
  const derive = spyOn(advisor, 'deriveCaveAdvisor');
  try {
    act(() => {
      tree = create(page({ info, hero }));
    });
    const toggle = byId('toggle');
    expect(toggle.type).toBe('button');
    expect(toggle.props.type).toBe('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    const body = byId('panel').findByProps({
      id: toggle.props['aria-controls'],
    });
    expect(body.props.hidden).toBe(true);
    act(() => tree.update(page({ info, hero, res: stock })));
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(toggle.props['aria-expanded']).toBe(true);
    expect(body.props.hidden).toBe(false);
    expect(byId('panel').findAllByType('button')).toHaveLength(1);
    expect(textOf(byId('room-forge'))).toContain('立刻可升');
    expect(textOf(byId('room-quiet'))).toContain('需筑基');
    expect(textOf(body)).toContain('还差 1 级');
    act(() => toggle.props.onClick());
    act(() =>
      tree.update(page({ info, hero: { realm: 1, cave: { quiet: 4 } } })),
    );
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(2);
    expect(textOf(byId('yields'))).toContain('赤霞丹峰');
    expect(textOf(byId('room-forge'))).toContain('还缺 灵石 ×180 · 玄铁 ×120');
    expect(textOf(body)).not.toMatch(/NaN|Infinity|undefined|wendao\./);
  } finally {
    derive.mockRestore();
  }
});

test('null, minimal and damaged snapshots ignore unknown keys and never treat corrupt costs as affordable', () => {
  const bad = {
    info: {
      cave: {
        rooms: [
          null,
          'constructor',
          'bad',
          'quiet',
          'spring',
          'quiet',
          'forge',
        ],
        costs: {
          quiet: [{ stone: NaN }],
          spring: [{ herb: -1 }],
          forge: 'oops',
        },
      },
      cave_themes: { themes: [null, { key: 'chixia', cost: null }] },
      beast: { slots: false },
      elixir: { recipes: {} },
    },
    hero: {
      cave: { quiet: NaN, spring: -3, forge: 1.5, bad: 100 },
      realm: Infinity,
      room_cap: -2,
      essence: -5,
      cave_themes: {},
      incense: { options: [null] },
      fortune_tree: { remaining: -1 },
      spirit_tree: { charges: NaN },
      basin: { elapsed: NaN },
    },
    res: { stone: -1, herb: Infinity, ore: 0.25 },
  };
  expect(advisor.deriveCaveAdvisor(null).empty).toBe(true);
  const report = advisor.deriveCaveAdvisor(bad);
  expect(report.total).toBe(0);
  expect(report.rooms).toHaveLength(3);
  expect(report.nextRoom).toBeFalsy();
  act(() => {
    tree = create(page(null));
  });
  act(() => byId('toggle').props.onClick());
  for (const input of [
    null,
    { hero: { cave: null } },
    { info: { cave: { rooms: [] } }, hero: { cave: {} } },
    bad,
  ]) {
    act(() => tree.update(page(input)));
    expect(textOf(byId('panel'))).not.toMatch(
      /NaN|Infinity|undefined|wendao\./,
    );
  }
});

test('a summary without theme IDs keeps the yield and shows an unnamed marginal gain', () => {
  const input = {
    hero: {
      realm: 2,
      basin: { total_levels: 7, theme_bonus_pct: 6, can_collect: true },
    },
    res: stock,
  };
  const report = advisor.deriveCaveAdvisor(input);
  expect(report.rooms).toHaveLength(0);
  expect(report.ownedCount).toBe(3);
  expect(report.nextTheme).toBeFalsy();
  expect(report.basin.collect).toBe(true);
  expect(report.basin.yields[0]).toMatchObject({
    hourly: 72,
    daily: 1728,
    themeHourly: 2,
  });
  act(() => {
    tree = create(page(input));
  });
  act(() => byId('toggle').props.onClick());
  expect(textOf(byId('yields'))).toContain('任一新画境');
  expect(textOf(byId('theme-chixia'))).toContain('解锁情况未知');
});

test('live rule quotes take precedence and an invalid level never creates a ready upgrade', () => {
  const state = {
    realm: 4,
    cave: { quiet: -1, spring: 1 },
    essence: 2,
    cave_themes: ['chixia', 'beiming', 'wanyao'],
  };
  const rules = {
    cave: {
      rooms: ['quiet', 'spring'],
      costs: {
        quiet: [{ stone: 1 }],
        spring: [null, { stone: 507, herb: 201 }],
      },
    },
    cave_themes: {
      themes: [{ key: 'guixu', min_realm: 4, cost: { ore: 121 }, essence: 5 }],
    },
  };
  const report = advisor.deriveCaveAdvisor({
    hero: state,
    info: { journey: rules },
    res: stock,
  });
  expect(report.nextRoom).toMatchObject({
    key: 'spring',
    status: 'short',
    price: { missing: { stone: 7, herb: 1 } },
  });
  expect(report.nextTheme.price.missing).toEqual({ ore: 1, essence: 3 });
  expect(report.rooms[1].status).toBe('unknown');
});

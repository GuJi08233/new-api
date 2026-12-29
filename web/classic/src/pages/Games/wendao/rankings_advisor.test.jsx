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
import { afterEach, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import RankingsAdvisorPanel from './RankingsAdvisorPanel';
import {
  deriveRankingsAdvisor as advise,
  rankingsWeekWindow,
} from './rankings_advisor';

function standings(board, leader, mine) {
  return {
    board,
    me: { user_id: 42, rank: 2 },
    [board]: [
      { user_id: 7, rank: 1, ...leader },
      { user_id: 42, rank: 2, ...mine },
    ],
  };
}

test.each([
  ['realm', { realm: 4, layer: 1 }, { realm: 2, layer: 9 }, 'realm', 2],
  ['realm', { realm: 4, layer: 5 }, { realm: 4, layer: 1 }, 'layer', 4],
  [
    'realm',
    { realm: 4, layer: 5, steps: 3 },
    { realm: 4, layer: 5, steps: 0 },
    'steps',
    3,
  ],
  ['gear', { score: 76, realm: 1 }, { score: 73, realm: 2 }, 'score', 3],
  ['gear', { score: 76, realm: 3 }, { score: 76, realm: 1 }, 'realm', 2],
  [
    'tower',
    { best_floor: 19, week_floor: 0 },
    { best_floor: 14, week_floor: 9 },
    'best_floor',
    5,
  ],
  [
    'tower',
    { best_floor: 15, week_floor: 7 },
    { best_floor: 15, week_floor: 0 },
    'week_floor',
    7,
  ],
  ['rift', { score: 21, floors: 2 }, { score: 19, floors: 1 }, 'score', 2],
  [
    'tribulation',
    { best_tribulation: 4 },
    { best_tribulation: 2 },
    'best_tribulation',
    2,
  ],
  [
    'tribulation',
    { best_tribulation: 1, best_floors: 5 },
    { best_tribulation: 1, best_floors: 3 },
    'best_floors',
    2,
  ],
  [
    'tribulation',
    { best_tribulation: 1, best_floors: 5, earned: 120 },
    { best_tribulation: 1, best_floors: 5, earned: 17 },
    'earned',
    103,
  ],
  [
    'arena',
    { rating: 1000, power: 2 },
    { rating: 999, power: 500 },
    'rating',
    1,
  ],
  ['arena', { rating: 1000, wins: 2 }, { rating: 1000, wins: 50 }, 'tie', 0],
])(
  '%s 按公开排序字段比较，追平不等于超越',
  (board, leader, mine, field, difference) => {
    const data = standings(board, leader, mine);
    expect(advise(data, board)).toMatchObject({
      rank: 2,
      status: 'ranked',
      targets: [{ rank: 1, places: 1, gap: { field, difference } }],
      week: null,
    });
  },
);

test('论剑升段积分独立于名次差，最高段和无效积分不推测下一档', () => {
  for (const [rating, gap] of [
    [1049, 1],
    [1050, 100],
    [1749, 1],
    [1750, null],
    [Infinity, null],
    ['1050', null],
  ]) {
    const data = standings('arena', { rating: 1900 }, { rating });
    expect(advise(data, 'arena').tierGap).toBe(gap);
  }
});

test('旧服全榜按当前标签和真实名次定位，上一名、上一档、前十与榜首去重', () => {
  const gear = Object.freeze(
    Array.from({ length: 12 }, (_, i) =>
      Object.freeze({ user_id: i + 1, rank: i + 1, score: 100 - i * 2 }),
    ).reverse(),
  );
  const data = Object.freeze({
    gear,
    arena: [{ user_id: 12, rank: 1, rating: 1500 }],
    my_ranks: { gear: 12, arena: 1 },
    self: 12,
  });
  expect(advise(data, 'gear').targets).toEqual([
    { rank: 11, places: 1, gap: { field: 'score', difference: 2 } },
    { rank: 10, places: 2, gap: { field: 'score', difference: 4 } },
    { rank: 1, places: 11, gap: { field: 'score', difference: 22 } },
  ]);
  expect(advise(data, 'arena')).toMatchObject({ rank: 1, targets: [] });
  const withinTen = { ...data, self: 6, my_ranks: { gear: 6 } };
  expect(advise(withinTen, 'gear').targets.map((t) => t.rank)).toEqual([
    5, 3, 1,
  ]);
  const eleventh = { ...data, self: 11, my_ranks: { gear: 11 } };
  expect(advise(eleventh, 'gear').targets.map((t) => t.rank)).toEqual([10, 1]);
});

test('榜外只给已知名次差，不用前二十末位或角色属性代替本人成绩', () => {
  const gear = Array.from({ length: 20 }, (_, i) => ({
    user_id: i + 1,
    rank: i + 1,
    score: 500 - i,
  }));
  const data = { board: 'gear', gear, me: { user_id: 42, rank: 25 } };
  expect(
    advise(data, 'gear', { equip_summary: { score: 200 } }).targets,
  ).toEqual([
    { rank: 24, places: 1, gap: null },
    { rank: 20, places: 5, gap: null },
    { rank: 10, places: 15, gap: null },
    { rank: 1, places: 24, gap: null },
  ]);
  expect(
    advise({ gear, my_ranks: { gear: 0 }, self: 77 }, 'gear'),
  ).toMatchObject({
    status: 'unranked',
    rank: 0,
    targets: [],
  });
  expect(advise({ gear: [] }, 'gear')).toMatchObject({
    status: 'empty',
    targets: [],
  });
});

test('仙盟用盟 ID 而非本人或盟主 ID，按等级和成员数比较，区分榜外和未入盟', () => {
  const alliance = [
    { id: 42, leader_id: 7, rank: 1, level: 3, members: 9 },
    { id: 7, leader_id: 99, rank: 2, level: 3, members: 4 },
    { id: 5, leader_id: 42, rank: 3, level: 2, members: 10 },
  ];
  const me = { user_id: 42, rank: 2, alliance_id: 7 };
  expect(advise({ board: 'alliance', alliance, me }, 'alliance')).toMatchObject(
    {
      rank: 2,
      targets: [
        { rank: 1, places: 1, gap: { field: 'members', difference: 5 } },
      ],
    },
  );
  const legacy = { alliance, self: 42, my_ranks: { alliance_id: 5 } };
  expect(advise(legacy, 'alliance').targets[0].gap).toEqual({
    field: 'level',
    difference: 1,
  });
  expect(
    advise({ alliance, me: { user_id: 42, rank: 0 } }, 'alliance').status,
  ).toBe('unaffiliated');
  expect(
    advise({ alliance: [], me: { user_id: 42, rank: 0 } }, 'alliance').status,
  ).toBe('unaffiliated');
  const outside = { ...legacy, my_ranks: { alliance_id: 51 } };
  expect(advise(outside, 'alliance')).toMatchObject({
    status: 'outside',
    rank: 0,
    targets: [],
  });
});

test('无效成绩、倒挂或缺少高优先级字段时只保留名次差，不回退到次要字段', () => {
  for (const score of [
    NaN,
    Infinity,
    -Infinity,
    -1,
    1.5,
    2 ** 53,
    '10',
    null,
    undefined,
    111,
  ]) {
    const data = standings(
      'gear',
      { score: 110, realm: 5 },
      { score, realm: 1 },
    );
    expect(advise(data, 'gear').targets).toEqual([
      { rank: 1, places: 1, gap: null },
    ]);
  }
  const big = standings(
    'arena',
    { rating: Number.MAX_SAFE_INTEGER },
    { rating: 0 },
  );
  expect(advise(big, 'arena').targets[0].gap.difference).toBe(
    Number.MAX_SAFE_INTEGER,
  );
});

test('拒绝异常榜单、冲突身份、重复席位、继承字段、稀疏行与超长列表', () => {
  const good = standings('arena', { rating: 10 }, { rating: 9 });
  const [first, second] = good.arena;
  const sparse = new Array(2);
  Object.setPrototypeOf(sparse, good.arena);
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const getItem = mock(() => first);
  const oversized = Object.defineProperty(new Array(21), 0, { get: getItem });
  for (const data of [
    null,
    'bad',
    [],
    revoked.proxy,
    Object.create(good),
    { ...good, board: 'gear' },
    { ...good, me: { rank: 1, user_id: 42 } },
    { ...good, me: Object.create(good.me) },
    { ...good, me: { rank: 2, user_id: 3 } },
    { ...good, arena: [], me: { rank: 1, user_id: 42 } },
    { ...good, arena: [first, Object.create(second)] },
    { ...good, arena: [first, { ...second, rank: 1 }] },
    { ...good, arena: [first, { ...second, user_id: 7 }] },
    { ...good, arena: [first, first] },
    { ...good, arena: sparse },
    { ...good, arena: oversized },
  ])
    expect(advise(data, 'arena')).toBeNull();
  for (const n of [NaN, Infinity, -1, 0.5, 2 ** 53, '1', null]) {
    expect(
      advise({ ...good, me: { rank: n, user_id: 42 } }, 'arena'),
    ).toBeNull();
    expect(
      advise({ ...good, arena: [{ ...first, user_id: n }, second] }, 'arena'),
    ).toBeNull();
    expect(
      advise({ ...good, arena: [{ ...first, rank: n }, second] }, 'arena'),
    ).toBeNull();
  }
  expect(
    advise({ ...good, arena: [], me: { rank: 0, user_id: 0 } }, 'arena'),
  ).toBeNull();
  expect(getItem).not.toHaveBeenCalled();
  for (const board of ['constructor', '__proto__', 'toString', ['arena']]) {
    expect(advise(good, board)).toBeNull();
  }
  const inherited = Object.assign(Object.create({ rating: 111 }), {
    user_id: 7,
    rank: 1,
  });
  expect(
    advise({ ...good, arena: [inherited, second] }, 'arena').targets[0].gap,
  ).toBeNull();
});

test('多个目标和共享周视图只读取每个 getter 一次，读取失败不重试', () => {
  const fail = mock(() => {
    throw new Error('snapshot');
  });
  const rating = mock(() => 5);
  const mine = Object.defineProperty({ rank: 6, user_id: 42 }, 'rating', {
    get: rating,
    configurable: true,
  });
  const arena = [
    { rank: 1, user_id: 1, rating: 22 },
    { rank: 3, user_id: 2, rating: 21 },
    { rank: 5, user_id: 3, rating: 19 },
    mine,
  ];
  const rows = mock(() => arena);
  const data = Object.defineProperty(
    { me: { user_id: 42, rank: 6 } },
    'arena',
    { get: rows },
  );
  const week = Object.defineProperty({}, 'ends', { get: fail });
  const report = advise(data, 'arena', { now: 100, tower: week, weekly: week });
  expect(report.targets.map((t) => t.gap.difference)).toEqual([14, 16, 17]);
  expect(report.week).toBeNull();
  for (const read of [rating, rows, fail])
    expect(read).toHaveBeenCalledTimes(1);
  fail.mockClear();
  Object.defineProperty(mine, 'rating', { get: fail });
  expect(advise(data, 'arena').targets.map((t) => t.gap)).toEqual([
    null,
    null,
    null,
  ]);
  expect(fail).toHaveBeenCalledTimes(1);
  const broken = Object.defineProperty({}, 'arena', { get: fail });
  expect(advise(broken, 'arena')).toBeNull();
  expect(fail).toHaveBeenCalledTimes(2);
});

test('周结算以服务器截止秒为准，支持跨周试炼、星渊和缺少时间的旧快照', () => {
  const data = { tower: [] };
  const now = 1700000000;
  const ends = now + 86401;
  const hero = { now, weekly: { ends: 0 }, tower: { ends } };
  const { week } = advise(data, 'tower', hero);
  expect(rankingsWeekWindow(week, now)).toBe('open');
  expect(rankingsWeekWindow(week, now + 1)).toBe('closing');
  expect(rankingsWeekWindow(week, ends - 1)).toBe('closing');
  expect(rankingsWeekWindow(week, ends)).toBe('closed');
  const stale = advise(data, 'tower', { now: ends, weekly: { ends } });
  expect(rankingsWeekWindow(stale.week, now)).toBe('closed');
  for (const value of [0, -1, 1.5, Infinity, 2 ** 53, NaN, '1', undefined]) {
    expect(
      advise(data, 'tower', { now, weekly: { ends: value } }).week,
    ).toBeNull();
    expect(
      advise(data, 'tower', { now: value, tower: { ends } }).week,
    ).toBeNull();
  }
  expect(rankingsWeekWindow(null, now)).toBe('unknown');
});

let tree;
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

test('折叠不读取榜单，展开关联唯一标题和受控区域，切榜、刷新及收起不残留旧差距', async () => {
  const i18n = i18next.createInstance();
  await i18n.init({ lng: 'en', resources: { en } });
  const rows = mock(() => [
    { rank: 1, user_id: 1, rating: 2100 },
    { rank: 2, user_id: 2, rating: 1950 },
  ]);
  const data = Object.defineProperty({ me: { rank: 2, user_id: 2 } }, 'arena', {
    get: rows,
  });
  const view = (snapshot, board) => (
    <I18nextProvider i18n={i18n}>
      <RankingsAdvisorPanel board={board} data={snapshot} />
      <RankingsAdvisorPanel board='arena' data={data} />
    </I18nextProvider>
  );
  act(() => {
    tree = create(view(data, 'arena'));
  });
  const [first, second] = tree.root.findAllByType('section');
  const toggle = first.findByType('button');
  expect(toggle.props.type).toBe('button');
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(first.props['aria-labelledby']).toBe(
    toggle.findByType('strong').props.id,
  );
  const controls = toggle.props['aria-controls'];
  expect(controls).not.toBe(second.findByType('button').props['aria-controls']);
  const region = first.findByProps({ id: controls });
  expect(region.props.hidden).toBe(true);
  expect(region.children).toHaveLength(0);
  expect(rows).not.toHaveBeenCalled();
  act(() => toggle.props.onClick());
  expect(rows).toHaveBeenCalledTimes(1);
  expect(toggle.props['aria-expanded']).toBe(true);
  expect(region.props.hidden).toBe(false);
  const text = () =>
    region.findAllByType('dd').flatMap((node) => node.children);
  expect(text()).toEqual(['Rank gap · 1', 'Duel rating gap · 150']);
  act(() => toggle.props.onClick());
  act(() => toggle.props.onClick());
  expect(rows).toHaveBeenCalledTimes(1);
  const gear = standings('gear', { score: 33 }, { score: 30 });
  act(() => tree.update(view(gear, 'gear')));
  expect(text()).toEqual(['Rank gap · 1', 'Score gap · 3']);
  act(() => tree.update(view({ ...gear, gear: null }, 'gear')));
  expect(text()).toEqual([]);
  expect(region.findByType('p').children).toEqual([
    en.translation['games.wendao.rankingsAdvisor.invalid'],
  ]);
  act(() => toggle.props.onClick());
  act(() => tree.update(view(data, 'arena')));
  expect(region.children).toHaveLength(0);
  expect(rows).toHaveBeenCalledTimes(1);
});

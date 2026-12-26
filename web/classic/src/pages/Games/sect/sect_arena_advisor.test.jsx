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
import en from '../../../i18n/locales/en.json';
import zhCN from '../../../i18n/locales/zh-CN.json';
import * as advisor from './sect_arena_advisor';
import {
  arenaLobbyView,
  deriveSectArenaAdvisor as derive,
  sectArenaAdvisorView,
} from './sect_arena_advisor';
import SectArenaAdvisorPanel from './SectArenaAdvisorPanel';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    fallbackLng: false,
    resources: { 'zh-CN': zhCN, en },
  });
});

const day = '2026-12-25';
const metal = {
  id: 1,
  element: 0,
  power: 80,
  combat_power: 100,
  name: [0, 0, -1],
};
const wood = { id: 2, element: 1, power: 90 };
const sect = {
  founded: true,
  now: 100,
  buildings: [{ key: 'hall', level: 3 }],
  disciples: [metal, wood],
  daily: { day, reset_at: 200 },
  arena: { day, day_runs: 4 },
};
const enemy = (element, power) => ({ element, power });
const rival = (id, defenders, rating = 1000) => ({
  row: { user_id: id, rating, power: 99999 },
  defenders,
});
const overview = {
  self: 1,
  me: { row: { user_id: 1, rating: 1000 } },
  opponents: [
    rival(2, [enemy(3, 100)]),
    rival(3, [enemy(1, 100), enemy(4, 90)], 1400),
    rival(4, [enemy(1, 130)]),
  ],
  names: { 2: '落霞峰', 3: '青云门' },
  daily_runs: 5,
  season: { season: '2026-12', battles: 7, wins: 3, peak: 1149, claimed: 1 },
};

function page(input) {
  return (
    <I18nextProvider i18n={i18n}>
      <SectArenaAdvisorPanel {...sectArenaAdvisorView(input)} />
    </I18nextProvider>
  );
}

test('对照 Go TestElementEdge 的所有五行，双向倍率保留十分位，守擂按实时战力', () => {
  const counters = [1, 4, 3, 0, 2];
  for (const [element, target] of counters.entries()) {
    const home = { disciples: [{ ...metal, element, combat_power: 101 }] };
    const rivalTeam = [
      enemy(target, 96),
      enemy(counters.indexOf(element), 96),
      enemy(element, 96),
    ];
    const [plan] = derive({
      sect: home,
      overview: { opponents: [rival(9, rivalTeam)] },
    }).opponents;
    expect(plan.power).toBe(288);
    expect(
      plan.rounds.map(({ matches }) => {
        const { outgoing, incoming, gap } = matches[0];
        return [outgoing, incoming, gap];
      }),
    ).toEqual([
      [1.3, 0.8, 54.5],
      [0.8, 1.3, -44],
      [1, 1, 5],
    ]);
  }
});

test('逐轮比较所有在宗弟子，排除历练、远征、驻守、伤员与重复编号，不重复计算加成', () => {
  const disciples = Object.freeze([
    null,
    wood,
    { ...metal, injured: 100 },
    ...[{ mission: -1 }, { mission: 4 }, { outpost: 2 }, { injured: 101 }].map(
      (extra, i) => ({ ...metal, id: 3 + i, combat_power: 500, ...extra }),
    ),
    { ...metal, combat_power: 999 },
  ]);
  const report = derive({
    sect: { ...sect, disciples, officer_bonus: { combat_pct: 15 } },
    overview,
  });
  const [best] = report.opponents;
  expect(report.opponents.map((p) => [p.id, p.band])).toEqual([
    [3, 'strong'],
    [4, 'close'],
    [2, 'risk'],
  ]);
  expect(best.team.map((f) => [f.id, f.power, f.hp])).toEqual([
    [1, 100, 800],
    [2, 90, 720],
  ]);
  expect(best.order.map((m) => [m.fighter.id, m.gap])).toEqual([
    [1, 50],
    [2, 45],
  ]);
  expect(best.rounds[0].matches).toHaveLength(2);
  expect(best.margin).toBe(0.23);
  expect(best.name).toBe('青云门');
  expect(report.opponents[1].name).toBe('#4');
  expect(
    derive({ sect: { ...sect, disciples }, overview, now: 101 }).opponents[0]
      .team[0].id,
  ).toBe(6);
});

test('双倒判胜留 1 点，赢一轮回 5%，再战沿用伤势，败即停', () => {
  const plan = (powers) =>
    derive({
      sect: { disciples: [metal] },
      overview: {
        opponents: [
          rival(
            9,
            powers.map((p) => enemy(0, p)),
          ),
        ],
      },
    }).opponents[0];
  expect(plan([100])).toMatchObject({
    wins: 1,
    margin: 1 / 800,
    band: 'close',
  });
  // 1 + floor(800 × 5%) = 41. A second full-health defender of power
  // 21 takes two strikes, hitting back for 42, so the double KO still wins.
  const double = plan([100, 21]);
  expect(double.wins).toBe(2);
  expect(double.order.map((o) => o.fighter.id)).toEqual([1, 1]);
  expect(double.team).toHaveLength(1);
  const lost = plan([100, 41, 1]);
  expect(lost).toMatchObject({ wins: 1, band: 'risk' });
  expect(lost.order).toHaveLength(2);
  expect(lost.rounds).toHaveLength(3);
});

test('跨轮统筹可保留克制弟子，三轮之间的休战也有回血', () => {
  const plan = derive({
    sect,
    overview: {
      opponents: [rival(9, [enemy(1, 95), enemy(1, 75), enemy(1, 60)])],
    },
  }).opponents[0];
  expect(plan.order.map((m) => m.fighter.id)).toEqual([1, 2, 1]);
  expect(plan).toMatchObject({ wins: 3, band: 'strong', margin: 27 / 800 });
});

test('仅分析可挑战阵容，不虚构榜单、本人、重复或残缺对手的胜算', () => {
  const good = rival(5, [enemy(2, 75)]);
  const report = derive({
    sect,
    overview: {
      ...overview,
      top: [{ user_id: 3, power: 1 }],
      opponents: [
        rival(1, [enemy(1, 1)]),
        rival(2, []),
        rival(3, [enemy(1, 1), null]),
        rival(4, Array(4).fill(enemy(1, 1))),
        good,
        good,
      ],
    },
  });
  const duplicate = { id: 12, element: 1, power: 99 };
  expect(
    derive({
      sect,
      overview: { opponents: [rival(2, [duplicate, duplicate])] },
    }).state,
  ).toBe('missing');
  expect(report.partial).toBe(true);
  expect(report.opponents.map((p) => p.id)).toEqual([5]);
  expect(report.opponents[0].order[0]).toMatchObject({
    incoming: 1,
    outgoing: 1,
  });
});

test('对照 Go TestSectArenaEloDelta，初次挑战按 1000 分，扣分后不低于零', () => {
  for (const [rating, other, win, loss] of [
    [null, 1000, 16, -16],
    [1000, 1400, 29, -3],
    [1400, 1000, 3, -29],
    [0, 0, 16, 0],
  ]) {
    const me = rating === null ? null : { row: { rating } };
    const plan = derive({
      sect,
      overview: { me, opponents: [rival(2, [enemy(1, 100)], other)] },
    }).opponents[0];
    expect(plan.change).toEqual({ win, loss });
  }
});

test('对照 ArenaRankOf 六档晋升边界，未知段位以合法积分为准', () => {
  for (const [rating, rank, gap] of [
    [0, 'bronze', 1050],
    [1049, 'bronze', 1],
    [1050, 'silver', 100],
    [1150, 'gold', 150],
    [1300, 'jade', 200],
    [1500, 'purple', 250],
    [1749, 'purple', 1],
    [1750, 'apex', null],
  ]) {
    const me = { row: { rating }, rank: { key: '__proto__' } };
    expect(derive({ sect, overview: { me } })).toMatchObject({
      rating,
      rank,
      gap,
    });
  }
});

test('按游戏中心日、主殿和击败人数算资源，前五次之后仍计积分', () => {
  const opponents = [1, 2, 3].map((n) =>
    rival(10 + n, Array(n).fill(enemy(1, 20))),
  );
  const run = (arena, now = 100) =>
    derive({
      sect: { ...sect, arena },
      overview: { ...overview, opponents },
      now,
    });
  const last = run(sect.arena);
  expect(last.remaining).toBe(1);
  const payout = (id) => last.opponents.find((p) => p.id === id).rewards;
  expect(payout(11)).toEqual([{ wins: 1, rep: 12, stone: 60 }]);
  expect(payout(12)[1]).toEqual({ wins: 2, rep: 16, stone: 120 });
  expect(payout(13)).toEqual([
    { wins: 1, rep: 4, stone: 60 },
    { wins: 2, rep: 8, stone: 120 },
    { wins: 3, rep: 20, stone: 180 },
  ]);
  const done = run({ day, day_runs: 5 });
  expect(done.remaining).toBe(0);
  expect(done.opponents[0]).toMatchObject({
    rewards: [],
    change: { win: 16, loss: -16 },
  });
  expect(run({ day: '2026-12-24', day_runs: 20 }).remaining).toBe(5);
  expect(run(sect.arena, 200).remaining).toBeNull();
  expect(run({ day: '2026-02-30', day_runs: 0 }).remaining).toBeNull();
  expect(run(null).remaining).toBeNull();
});

test('四个月度目标按各自进度与领取位图计算，跨月不沿用上月峰值或已领记录', () => {
  const goals = derive({ sect, overview }).goals;
  expect(goals.map((g) => [g.id, g.remaining, g.claimed])).toEqual([
    [1, 0, true],
    [2, 2, false],
    [3, 5, false],
    [4, 1, false],
  ]);
  const season = {
    goals: [
      { id: 4, kind: 'peak', target: 1150, progress: 1180, claimed: false },
    ],
  };
  expect(derive({ sect, overview: { season } }).goals).toEqual([
    { id: 4, kind: 'peak', target: 1150, remaining: 0, claimed: false },
  ]);
  const fresh = { ...sect, daily: { day: '2027-01-01' } };
  expect(derive({ sect: fresh, overview }).goals).toEqual([]);
  const arena = { season: '2027-01', season_battles: 1, season_peak: 1010 };
  const january = derive({ sect: { ...fresh, arena }, overview });
  expect(january.goals.find((g) => g.id === 1)).toMatchObject({
    remaining: 4,
    claimed: false,
  });
  expect(january.goals.find((g) => g.id === 4).remaining).toBe(140);
});

test('折叠与折叠期快照更新的派生计数为零，切换目标只改本地展示', async () => {
  const deriveSpy = spyOn(advisor, 'deriveSectArenaAdvisor');
  const input = { sect, overview };
  const before = JSON.stringify(input);
  let tree;
  try {
    act(() => {
      tree = create(page(null));
    });
    act(() => tree.update(page(input)));
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-arena-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(
      tree.root.findByProps({ id: toggle.props['aria-controls'] }).props.hidden,
    ).toBe(true);
    expect(deriveSpy).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(deriveSpy).toHaveBeenCalledTimes(1);
    const text = () => JSON.stringify(tree.toJSON());
    expect(text()).toContain('晋升白银剑士还差 50 分');
    expect(text()).toContain('战力差 +50');
    expect(text()).toContain('击败 2 人 · 声望 +16 · 灵石 +120');
    const choices = tree.root
      .findByProps({ role: 'group' })
      .findAllByType('button');
    expect(choices.map((c) => c.props['aria-pressed'])).toEqual([
      true,
      false,
      false,
    ]);
    act(() => choices[2].props.onClick());
    expect(choices[2].props['aria-pressed']).toBe(true);
    expect(text()).toContain('击败 1 人 · 声望 +12');
    expect(deriveSpy).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(input)).toBe(before);
    await act(async () => i18n.changeLanguage('en'));
    expect(text()).toContain('Spirit stones +60');
    act(() => toggle.props.onClick());
    const count = deriveSpy.mock.calls.length;
    act(() => tree.update(page({ sect, overview: {} })));
    expect(deriveSpy).toHaveBeenCalledTimes(count);
    act(() => toggle.props.onClick());
    expect(text()).toContain('No defending lineups');
    expect(text()).not.toContain('Spirit stones +60');
  } finally {
    deriveSpy.mockRestore();
    act(() => tree?.unmount());
    await i18n.changeLanguage('zh-CN');
  }
});

test('坏档和精简快照安全降级，未知五行或战力不会被当成可预测', () => {
  const cases = [
    null,
    {},
    { sect: null },
    { sect: { founded: false }, overview },
    { sect: { disciples: null } },
    { sect, overview: { opponents: [] } },
  ];
  for (const bad of [
    -1,
    0.5,
    Infinity,
    NaN,
    Number.MAX_SAFE_INTEGER,
    {},
    'constructor',
  ]) {
    const broken = { ...metal, combat_power: bad, name: {}, element: bad };
    const snapshot = {
      sect: {
        ...sect,
        disciples: [null, broken],
        arena: { day, day_runs: bad },
      },
      overview: {
        me: { row: { rating: bad } },
        opponents: [rival(2, [enemy(bad, 1)])],
      },
    };
    cases.push(snapshot);
    expect(derive(snapshot).opponents).toEqual([]);
    const missing = derive({
      sect,
      overview: { opponents: [rival(2, [enemy(bad, 100)])] },
    });
    expect(missing.state).toBe('missing');
    expect(
      derive({ sect, overview: { opponents: [rival(2, [enemy(1, bad)])] } })
        .opponents,
    ).toEqual([]);
  }
  expect(derive({ sect: { founded: false }, overview }).state).toBe(
    'unfounded',
  );
  expect(derive({ sect: { disciples: [] }, overview }).state).toBe('empty');
  expect(
    arenaLobbyView({ opponents: [null], top: null, battles: {} }),
  ).toMatchObject({
    opponents: [],
    top: [],
    battles: [],
  });
  let tree;
  try {
    act(() => {
      tree = create(page({ sect, overview }));
    });
    act(() => tree.root.findByType('button').props.onClick());
    for (const input of cases) {
      act(() => tree.update(page(input)));
      expect(JSON.stringify(tree.toJSON())).not.toMatch(
        /NaN|Infinity|undefined|\[object Object\]|games\.wendao|\{\{/,
      );
    }
  } finally {
    act(() => tree?.unmount());
  }
});

test('超长名单按 Go 容量读取，绝不遍历超限尾部，非法超长防守队不会截成可胜阵容', () => {
  const huge = (rows) => {
    const stop = rows.length;
    Object.defineProperty(rows, stop, {
      get() {
        throw Error('unexpected read');
      },
    });
    rows.length = 10000000;
    return rows;
  };
  const disciples = huge(
    Array.from({ length: 12 }, (_, i) => ({ ...metal, id: i + 1 })),
  );
  const opponents = huge(
    Array.from({ length: 6 }, (_, i) =>
      rival(i + 10, [enemy(1, 10), enemy(1, 10), enemy(1, 300)]),
    ),
  );
  const snapshot = { sect: { disciples }, overview: { opponents } };
  const report = derive(snapshot);
  expect(report.opponents).toHaveLength(6);
  expect(report.opponents[0].rounds[0].matches).toHaveLength(12);
  expect(arenaLobbyView(snapshot.overview).opponents).toHaveLength(6);
  expect(
    derive({ sect, overview: { opponents: [rival(2, huge([]))] } }).opponents,
  ).toEqual([]);
});

test('异常战力单独降级，保留合法守擂编号，避免坏值参与排序和推演', () => {
  for (const bad of [
    -1,
    NaN,
    Infinity,
    3.5,
    Number.MAX_SAFE_INTEGER,
    { toString: null },
  ]) {
    const disciples = [{ ...metal, combat_power: bad }, wood];
    const roster = advisor.arenaRoster(disciples);
    expect(roster.map((d) => d.id)).toEqual([1, 2]);
    expect(roster[0].power).toBeNull();
    const report = derive({ sect: { ...sect, disciples }, overview });
    expect(report.partial).toBe(true);
    expect(
      report.opponents[0].rounds[0].matches.map((m) => m.fighter.id),
    ).toEqual([2]);
  }
});

test('赛季摘要缺失时本月峰值至少为当前积分，未上榜不把初始匹配分算作峰值', () => {
  const saved = { ...sect, arena: { season: '2026-12', season_peak: 1020 } };
  const peak = (me, arena = saved.arena) =>
    derive({ sect: { ...saved, arena }, overview: { me } }).goals.find(
      (g) => g.id === 4,
    );
  expect(peak({ row: { rating: 1150 } }).remaining).toBe(0);
  expect(peak({ row: { rating: 1000 } }).remaining).toBe(130);
  expect(peak(null, { season: '2026-12' }).remaining).toBe(1150);
});

test('坏档不能改变每日五场上限、伪造当前段位或把非法名称带入推演', () => {
  const report = derive({
    sect,
    overview: {
      ...overview,
      me: { row: { rating: Infinity }, rank: { key: 'apex' } },
      daily_runs: 3,
      names: { 3: 'x'.repeat(10000) },
    },
  });
  expect(report.rating).toBeNull();
  expect(report.rank).toBeUndefined();
  expect(report.remaining).toBeNull();
  expect(
    derive({ sect, overview: arenaLobbyView({ daily_runs: 3 }) }).remaining,
  ).toBeNull();
  expect(report.opponents[0]).toMatchObject({
    id: 3,
    name: '#3',
    change: null,
  });
});

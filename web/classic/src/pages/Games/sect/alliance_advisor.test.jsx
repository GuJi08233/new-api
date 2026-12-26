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
import * as advisor from './alliance_advisor';
import { allianceAdvisorView, deriveAllianceAdvisor } from './alliance_advisor';
import AllianceAdvisorPanel from './AllianceAdvisorPanel';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en } });
});

const day = '2026-12-28';
const week = '2026-W53';
const utcDay = '2026-12-27';
const member = { user_id: 7, attack_day: '', contribution: 110 };
const alliance = { id: 11, level: 3 };
const boss = {
  kind: 'iron_shell',
  hp: 1000,
  max_hp: 1000,
  my_attacks: 0,
  stages: [
    { damage_pct: 30, stone: 240, rep: 24, pills: 0 },
    { damage_pct: 60, stone: 400, rep: 40, pills: 0 },
    { damage_pct: 100, stone: 800, rep: 80, pills: 1 },
  ],
};
const fighter = (id, power, element = 0) => ({
  id,
  power,
  element,
  mission: 0,
  injured: 0,
});
const disciples = [fighter(1, 5), fighter(2, 10), fighter(3, 15)];
const vault = [
  { id: 'vault_essence', amount: 30, cost: 60, min_level: 1, weekly_limit: 3 },
  { id: 'vault_qi', amount: 2, cost: 50, min_level: 1, weekly_limit: 3 },
  { id: 'vault_break', amount: 1, cost: 100, min_level: 2, weekly_limit: 2 },
  { id: 'vault_fruit', amount: 2, cost: 90, min_level: 2, weekly_limit: 2 },
  { id: 'vault_lotus', amount: 1, cost: 180, min_level: 3, weekly_limit: 1 },
].map((row) => ({
  ...row,
  unlocked: true,
  bought: 0,
  remaining: row.weekly_limit,
}));
const wish = {
  day: utcDay,
  published: true,
  mine: { kind: 'aura', boosts: 2 },
  claimable: true,
  boost_used: 0,
  boost_limit: 3,
  required: 2,
  wishes: [
    { user_id: 7, boosts: 0 },
    { user_id: 1, boosts: 1, boosted: true },
    { user_id: 2, boosts: 2 },
    { user_id: 3, boosts: 1 },
    { user_id: 3, boosts: 1 },
    { user_id: 8, boosts: 0 },
  ],
};
const gift = {
  day: utcDay,
  remaining: 3,
  sent: false,
  sendable: true,
  claimed: 1,
  claim_limit: 3,
  claimable: true,
  contribution: 2,
  reward: { stone: 20, herb: 5 },
};
const mentor = {
  day: utcDay,
  learnable: true,
  postable: true,
  generates: [2, 3, 1, 4, 0],
  posts: [{ user_id: 2, element: 0 }],
  reward: { stone: 80, herb: 20, ore: 12, essence: 4, contribution: 6 },
  bonus_reward: {
    stone: 108,
    herb: 27,
    ore: 16,
    essence: 5,
    contribution: 8,
    bonus_pct: 35,
  },
};
const astrolabe = {
  day: utcDay,
  week: '2026-W52',
  points: 7,
  infused: false,
  participated: true,
  infuse_reward: { stone: 30, rep: 3 },
  infuse_contribution: 6,
  tiers: [
    {
      target: 3,
      reward: { stone: 50, herb: 10 },
      contribution: 10,
      reached: true,
      claimable: true,
    },
    {
      target: 8,
      reward: { stone: 90, herb: 20 },
      contribution: 18,
      reached: false,
      claimable: false,
    },
    {
      target: 15,
      reward: { stone: 140, herb: 35 },
      contribution: 30,
      reached: false,
      claimable: false,
    },
  ],
};
const banquet = {
  day,
  count: 4,
  toasted: false,
  tea: { stone: 90, herb: 24, rep: 10 },
  tiers: [
    {
      target: 3,
      reward: { stone: 60, herb: 15, rep: 6 },
      reached: true,
      claimed: false,
    },
    {
      target: 5,
      reward: { stone: 100, herb: 25, rep: 10 },
      reached: false,
      claimed: false,
    },
  ],
};
const tasks = {
  assist_used: 1,
  assist_limit: 3,
  assisted_ids: [1],
  members: [7, 1, 2, 2, 3].map((user_id) => ({ user_id })),
  wish,
  gift,
  mentor,
  astrolabe,
  banquet,
  bounty_week: week,
  bounty_active: true,
  bounties: [
    {
      completed: true,
      claimable: true,
      contribution: 20,
      reward: { stone: 160, herb: 40, rep: 16 },
    },
    { completed: true, claimed: true, claimable: false, contribution: 20 },
    { completed: false, claimed: false, claimable: false, contribution: 20 },
  ],
};

function snapshot(overrides = {}, sect = {}) {
  return allianceAdvisorView({
    view: {
      alliance,
      self: 7,
      member,
      day,
      week,
      has_hero: true,
      ...overrides,
    },
    sect: { now: 100, disciples, pills: {}, rare: {}, ...sect },
    utcDay,
    heroEssence: 0,
  });
}

test('按可得贡献和资源排序，互助、助愿去重，赠礼和领取分别计收益', () => {
  const data = snapshot(tasks);
  const original = structuredClone(data);
  const { daily } = deriveAllianceAdvisor(data);
  expect(data).toEqual(original);
  expect(daily.actions.map((a) => a.id)).toEqual([
    'assist',
    'infuseClaim',
    'bounty',
    'stars',
    'boost',
    'learnBonus',
    'send',
    'toast',
    'receive',
    'wish',
    'post',
  ]);
  expect(daily.contribution).toBe(114);
  const byId = Object.fromEntries(daily.actions.map((a) => [a.id, a.gain]));
  expect(byId).toEqual({
    assist: { contribution: 40, stone: 160, rep: 20 },
    boost: { contribution: 10, stone: 20, rep: 5 },
    wish: { rep: 30 },
    post: {},
    learnBonus: { contribution: 8, stone: 108, herb: 27, ore: 16, essence: 5 },
    send: { contribution: 2 },
    receive: { stone: 20, herb: 5 },
    toast: { stone: 250, herb: 64, rep: 26 },
    stars: { contribution: 10, stone: 50, herb: 10 },
    infuseClaim: { contribution: 24, stone: 120, herb: 20, rep: 3 },
    bounty: { contribution: 20, stone: 160, herb: 40, rep: 16 },
  });
});

test('已用尽的资格、未参战的周悬赏及已领星辉礼均不亮红点', () => {
  const view = snapshot({
    ...tasks,
    assist_used: 3,
    bounty_active: false,
    wish: { ...wish, boost_used: 3, claimed: true },
    mentor: { ...mentor, posted: true, learned: true },
    gift: { ...gift, sent: true, claimed: 3 },
    astrolabe: {
      ...astrolabe,
      infused: true,
      tiers: [{ ...astrolabe.tiers[0], claimed: true }],
    },
    banquet: { ...banquet, toasted: true, claimable: false },
    boss,
    member: { ...member, attack_day: day },
  });
  const { daily } = deriveAllianceAdvisor(view);
  expect(daily.actions).toEqual([]);
  expect(daily.contribution).toBe(0);
  expect(daily.capped.sort()).toEqual([
    'assist',
    'attack',
    'boost',
    'infuse',
    'learn',
    'post',
    'receive',
    'send',
    'toast',
    'wish',
  ]);
});

test('锁定、满仓、仅有自己的礼物与跨日快照不虚报收益，宴席补领不重复茶礼', () => {
  const data = snapshot({
    gift: { ...gift, sent: true, claimable: false, remaining: 1 },
    mentor: { ...mentor, locked: true },
    wish: { ...wish, day },
    astrolabe: { ...astrolabe, day },
    banquet: {
      ...banquet,
      toasted: true,
      claimable: true,
      count: 5,
      tiers: [
        { ...banquet.tiers[0], claimed: true },
        { ...banquet.tiers[1], reached: true },
      ],
    },
  });
  expect(deriveAllianceAdvisor(data).daily.actions.map((a) => a.gain)).toEqual([
    { stone: 100, herb: 25, rep: 10 },
  ]);
  const full = snapshot({
    gift: { ...gift, sent: true, stock_full: true },
    mentor: { ...mentor, stock_full: true, posted: true },
    wish: { day: utcDay, kinds: ['stone'], published: false },
    astrolabe: { ...astrolabe, points: 15, tiers: [], participated: false },
  });
  expect(deriveAllianceAdvisor(full).daily.actions.map((a) => a.id)).toEqual([
    'infuse',
    'publish',
  ]);
});

test.each([
  ['2025-W51', 'blood_fury'],
  ['2025-W52', 'spirit_tide'],
  ['2026-W01', 'iron_shell'],
  ['2026-W52', 'iron_shell'],
  ['2026-W53', 'blood_fury'],
  ['2027-W01', 'spirit_tide'],
])('与 Go 的跨年 ISO 轮换一致 %s', (isoWeek, expected) => {
  const { battle } = deriveAllianceAdvisor(
    snapshot({ week: isoWeek, boss: { hp: 1, max_hp: 1000 } }),
  );
  expect(battle.kind).toBe(expected);
});

test('旧快照按首领等级补齐击杀奖，有阶段快照时保留原值，退盟携带的个人印记独立计算', () => {
  const raw = {
    alliance,
    self: 7,
    member,
    day,
    week,
    boss: { level: 2, hp: 400, max_hp: 1000, my_attacks: 3 },
    array: { strokes: 1, my_strokes: 3 },
  };
  const { battle } = deriveAllianceAdvisor(raw);
  expect(battle).toMatchObject({
    kind: 'blood_fury',
    strokes: 1,
    mine: 3,
    personalGap: 2,
    stage: { pct: 100, stone: 800, rep: 80, pills: 1 },
  });
  const saved = { damage_pct: 100, stone: 400, rep: 40, pills: 1 };
  const current = deriveAllianceAdvisor({
    view: { ...raw, boss: { ...raw.boss, stages: [saved] } },
  });
  expect(current.battle.stage).toMatchObject({ stone: 400, rep: 40, pills: 1 });
});

test('仙盟顾问精简快照按本周成员资格补档，缺少出击日期或灵潮先手数据不推荐立即讨伐', () => {
  const partial = {
    boss: { kind: 'iron_shell', level: 3, hp: 1000, max_hp: 1000 },
    member: { week, week_attacks: 2, week_stage_mask: 1 },
  };
  const { battle, daily } = deriveAllianceAdvisor(snapshot(partial));
  expect(battle).toMatchObject({
    mine: 2,
    personalGap: 1,
    today: 0,
    remaining: 0,
    stage: { pct: 30, earned: true, stone: 360, rep: 36 },
  });
  expect(daily.actions.map((a) => a.id)).not.toContain('attack');
  const tide = deriveAllianceAdvisor(
    snapshot({
      boss: { ...partial.boss, kind: 'spirit_tide', attackers: 4 },
      array: { my_strokes: 4, strokes: 12 },
      member: { ...partial.member, week: '2026-W52', attack_day: '' },
    }),
  );
  expect(tide.battle).toMatchObject({
    mine: 4,
    personalGap: 1,
    today: 1,
    team: [],
    stage: { earned: false },
  });
  expect(tide.daily.actions.map((a) => a.id)).not.toContain('attack');
});

test('玄甲优先实战战力，排除驻守、受伤、外派及重复弟子，基础伤害先四舍五入再整除', () => {
  const data = snapshot(
    { boss, array: { strokes: 9, my_strokes: 0 } },
    {
      disciples: [
        { ...fighter(1, 1), combat_power: 10 },
        fighter(2, 10),
        fighter(3, 11),
        fighter(3, 100),
        { ...fighter(4, 90), outpost: 2 },
        { ...fighter(5, 80), mission: -1 },
        { ...fighter(6, 70), injured: 101 },
      ],
    },
  );
  const { battle, daily } = deriveAllianceAdvisor(data);
  expect(battle.team.map((d) => d.id)).toEqual([3, 1, 2]);
  expect(battle).toMatchObject({
    bonus: 20,
    low: 267,
    high: 327,
    minHits: 1,
    maxHits: 2,
    stage: { pct: 30, gap: 300, stone: 240, rep: 24 },
    today: 1,
    remaining: 7,
    personalGap: 1,
    strokes: 9,
  });
  expect(daily.actions[0].gain).toEqual({ stone: 66, rep: 6 });
});

test('血怒在恰好半血时不生效，跨线的下一击才增伤，阶段伤害向上取整', () => {
  const plan = (hp, max_hp = 1000) =>
    deriveAllianceAdvisor(
      snapshot(
        { boss: { ...boss, hp, max_hp, kind: 'blood_fury' } },
        { disciples: [fighter(1, 5)] },
      ),
    ).battle;
  expect(plan(500)).toMatchObject({
    bonus: 0,
    low: 36,
    high: 44,
    stage: { pct: 60, gap: 100 },
  });
  expect(plan(499)).toMatchObject({ bonus: 25, low: 45, high: 55 });
  expect(plan(525).maxHits).toBe(3);
  expect(plan(500).maxHits).toBe(3);
  expect(plan(500).minHits).toBe(3);
  expect(plan(701, 1001).stage).toMatchObject({ pct: 30, gap: 1 });
  expect(plan(700, 1001).stage).toMatchObject({ pct: 60, gap: 300 });
  expect(plan(400).stage).toMatchObject({ pct: 100, gap: 400, pills: 1 });
  expect(plan(1)).toMatchObject({ low: 1, high: 1, minHits: 1, maxHits: 1 });
});

test('灵潮只计其他在籍出手者；换五行有净增益才换阵容', () => {
  const tide = {
    ...boss,
    kind: 'spirit_tide',
    other_attackers: 5,
    attackers: 6,
  };
  const roster = [fighter(1, 100), fighter(2, 90), fighter(3, 80)];
  const plan = (power) =>
    deriveAllianceAdvisor(
      snapshot(
        { boss: tide },
        { disciples: [...roster, fighter(4, power, 2)] },
      ),
    ).battle;
  expect(plan(79).bonus).toBe(40);
  expect(plan(79).team.map((d) => d.id)).toEqual([1, 2, 4]);
  expect(plan(10).bonus).toBe(30);
  expect(plan(10).team.map((d) => d.id)).toEqual([1, 2, 3]);
  const solo = snapshot({ boss: { ...tide, other_attackers: 0 } });
  expect(deriveAllianceAdvisor(solo).battle.bonus).toBe(0);
});

test('跨盟延续个人资格，五印不封顶，周日和击杀后不虚报出击次数', () => {
  const sunday = '2027-01-03';
  const data = snapshot(
    {
      boss: {
        ...boss,
        my_attacks: 5,
        stages: [{ damage_pct: 30, earned: true }],
        weekly_report: { entries: [null, { damage: 110 }, { damage: 150 }] },
      },
      member: { ...member, attack_day: day, pending_pills: 1 },
    },
    { disciples: [] },
  );
  const { battle, daily } = deriveAllianceAdvisor(data);
  expect(battle).toMatchObject({
    today: 0,
    remaining: 6,
    personalGap: 0,
    stage: { earned: true },
    averageHits: 3,
  });
  expect(daily.actions[0]).toMatchObject({ id: 'pending', gain: { pills: 1 } });
  expect(deriveAllianceAdvisor({ ...data, day: sunday }).battle.remaining).toBe(
    1,
  );
  expect(
    deriveAllianceAdvisor({ ...data, day: sunday, attackDay: sunday }).battle
      .remaining,
  ).toBe(0);
  const dead = deriveAllianceAdvisor(snapshot({ boss: { ...boss, hp: 0 } }));
  expect(dead.battle).toMatchObject({ today: 0, remaining: 0, team: [] });
  expect(dead.battle.stage).toBeUndefined();
  expect(dead.daily.actions).toEqual([]);
});

test('限兑组合用现有贡献最大化份数，再最大化花费，缺口允许重排组合', () => {
  const data = snapshot({ ...tasks, vault });
  const { vault: plan } = deriveAllianceAdvisor(data);
  expect(plan).toMatchObject({
    budget: 110,
    lots: 2,
    spent: 110,
    left: 0,
    gap: 40,
  });
  expect(plan.goods.map((g) => g.quantity)).toEqual([1, 1, 0, 0, 0]);
  const low = deriveAllianceAdvisor({ ...data, contribution: 49 }).vault;
  expect(low).toMatchObject({ lots: 0, gap: 1, left: 49 });
  const full = deriveAllianceAdvisor({
    ...data,
    contribution: Number.MAX_SAFE_INTEGER,
  }).vault;
  expect(full).toMatchObject({ lots: 11, spent: 890, gap: 0 });
});

test('周限取跨盟已兑与货架剩余的交集，逐份核算库存、主角及仙盟等级', () => {
  const data = snapshot(
    {
      vault,
      vault_bought: { vault_fruit: 1, vault_lotus: 1 },
      member: { ...member, contribution: 1000 },
      has_hero: false,
    },
    { pills: { qi: 97, break: 99 }, rare: { zhuguo: 100 } },
  );
  const plan = deriveAllianceAdvisor(data).vault;
  expect(plan.goods.map((g) => [g.id, g.quantity])).toEqual([
    ['vault_qi', 1],
    ['vault_fruit', 1],
  ]);
  expect(plan.spent).toBe(140);
  const locked = deriveAllianceAdvisor({
    ...data,
    level: 1,
    pills: { qi: 98 },
  }).vault;
  expect(locked.goods).toEqual([]);
  const fresh = snapshot({
    vault: [
      { ...vault[1], bought: 2, remaining: 2 },
      { ...vault[0], remaining: 0 },
      { ...vault[2], unlocked: false },
    ],
  });
  expect(deriveAllianceAdvisor(fresh).vault).toMatchObject({
    spent: 50,
    lots: 1,
    gap: 0,
  });
  expect(
    deriveAllianceAdvisor(
      allianceAdvisorView({
        view: { alliance, self: 7, member, vault },
        refreshRequired: true,
      }),
    ).vault,
  ).toBeNull();
});

const page = (view) => (
  <I18nextProvider i18n={i18n}>
    <AllianceAdvisorPanel {...view} />
  </I18nextProvider>
);

test('折叠和折叠期间的快照刷新调用零次；展开只派生一次且只有一个原生按钮', () => {
  const derive = spyOn(advisor, 'deriveAllianceAdvisor');
  let tree;
  try {
    const data = snapshot({ ...tasks, vault, boss });
    act(() => {
      tree = create(page(data));
    });
    const button = tree.root.findByType('button');
    const body = tree.root.findByProps({ id: button.props['aria-controls'] });
    expect(button.props.type).toBe('button');
    expect(button.props['aria-expanded']).toBe(false);
    expect(body.props.hidden).toBe(true);
    act(() => tree.update(page({ ...data, contribution: 49 })));
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => button.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(button.props['aria-expanded']).toBe(true);
    expect(body.props.hidden).toBe(false);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('at least 1 extra contribution');
    expect(text).toContain('Iron-Shell Demon King');
    expect(text).toContain('Light incense');
    expect(text).not.toMatch(
      /NaN|undefined|Infinity|wendao\.allianceAdvisor|\{\{/,
    );
    act(() => button.props.onClick());
    act(() => tree.update(page(data)));
    expect(derive).toHaveBeenCalledTimes(1);
    expect(body.props.hidden).toBe(true);
    act(() => button.props.onClick());
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).toContain(
      'at least 40 extra contribution',
    );
  } finally {
    derive.mockRestore();
    act(() => tree?.unmount());
  }
});

test('空档、未入盟、非法数值及畸形数组均可展开且不产生无效数字或文本', () => {
  expect(deriveAllianceAdvisor(null).joined).toBe(false);
  const noAlliance = allianceAdvisorView({ view: { self: 7, vault, member } });
  expect(deriveAllianceAdvisor(noAlliance).joined).toBe(false);
  const bad = snapshot({
    ...tasks,
    boss: { hp: Infinity, max_hp: -5 },
    vault: [
      null,
      { ...vault[1], weekly_limit: Number.MAX_SAFE_INTEGER, cost: 0 },
    ],
    members: [null, {}, { user_id: NaN }],
    assisted_ids: {},
    astrolabe: { ...astrolabe, tiers: [null, 5, { reward: { rep: NaN } }] },
    wish: { ...wish, wishes: [null], mine: { kind: '__proto__' } },
    mentor: {
      ...mentor,
      posts: [null],
      reward: { stone: Infinity, contribution: -1 },
    },
    banquet: { ...banquet, tiers: [null] },
    bounties: [
      null,
      { completed: true, claimable: true, contribution: Infinity },
    ],
    gift: { ...gift, claimed: NaN, contribution: {} },
  });
  const malformedTeam = snapshot(
    { boss },
    {
      disciples: [
        null,
        fighter(0, 100),
        fighter(1, Number.MAX_SAFE_INTEGER),
        { ...fighter(2, 1), name: [null, 1, 3] },
      ],
    },
  );
  let tree;
  try {
    act(() => {
      tree = create(page(null));
    });
    act(() => tree.root.findByType('button').props.onClick());
    for (const data of [noAlliance, {}, snapshot(), bad, malformedTeam]) {
      act(() => tree.update(page(data)));
      expect(JSON.stringify(tree.toJSON())).not.toMatch(
        /NaN|undefined|Infinity|wendao\.allianceAdvisor/,
      );
    }
    expect(deriveAllianceAdvisor(bad).vault.goods).toEqual([]);
    expect(
      deriveAllianceAdvisor(malformedTeam).battle.team.map((d) => d.id),
    ).toEqual([2]);
  } finally {
    act(() => tree?.unmount());
  }
});

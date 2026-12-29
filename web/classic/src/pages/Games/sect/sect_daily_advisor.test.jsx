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
import SectDailyAdvisorPanel from './SectDailyAdvisorPanel';
import * as advisor from './sect_daily_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN },
    fallbackLng: false,
  });
});

const day = '2026-12-25';
const midnight = Date.parse(day) / 1000;
const daily = {
  day,
  reset_at: midnight + 86400,
  chest: false,
  streak: 6,
  streak_bonus: 7,
  reward: { stone: 60, herb: 30, rep: 2 },
  tasks: [
    { key: 'sect', have: 0, need: 1, claimed: false },
    { key: 'bounty', have: 0, need: 1, claimed: false },
    { key: 'water', have: 2, need: 2, claimed: false },
  ],
};
const task = {
  kind: 'task',
  id: 't1',
  tier: 1,
  region: 1,
  tries: 2,
  reward: { stone: 20 },
  merit: 30,
};
const bounty = {
  kind: 'bounty',
  id: 'b1',
  tier: 2,
  region: 1,
  tries: 2,
  reward: { stone: 80, herb: 32, ore: 16 },
};
const book = {
  day,
  trials: { tianjian: 2 },
  open: [true, true, false],
  spar_wins: 1,
  spar_limit: 3,
  tasks: [
    task,
    { ...task, id: 't2', tier: 3, tries: 1, merit: 90, reward: { stone: 60 } },
    { ...task, id: 't3', tries: 0 },
  ],
  bounties: [
    bounty,
    { ...bounty, id: 'b2', done: true },
    { ...bounty, id: 'b3', region: 2 },
  ],
  arms: { weapons: ['flying_sword'], skills: ['blades'] },
};
const res = { stone: 39, herb: 29, ore: 14 };
const rules = {
  sects: [
    {
      id: 'tianjian',
      goods: [
        { id: 'pill_heal', merit: 20, rank: 0 },
        { id: 'pill_qi', merit: 60, rank: 0 },
        { id: 'arm_flying_sword', merit: 180, rank: 0 },
        { id: 'arm_spear', merit: 260, rank: 1 },
      ],
    },
    { id: 'jingang' },
  ],
  donate_rate: { stone: 20, herb: 10, ore: 5 },
  daily_merit: 20,
  rank_merit: [0, 300, 1200, 4000],
  rank_realm: [0, 1, 2, 3],
  rank_stipend: [{ stone: 40 }, { stone: 80, herb: 20 }],
};
const standing = {
  identity: 'disciple',
  realm: 1,
  path: { sect: 'tianjian', earned: 195, merit: 56 },
  stipend_ready: true,
};
const challenge = {
  day,
  omens: ['ember', 'jade', 'star'],
  style: 'sword',
  claimed: false,
};
const snapshot = {
  sect: { daily, res },
  hero: { spar_bounty: challenge, layer: 1 },
  snapshotAt: midnight + 23,
  book,
  rules,
  standing,
};
const derive = (changes = {}) =>
  advisor.deriveSectDailyAdvisor({ ...snapshot, ...changes });
const withSheet = (changes) =>
  derive({ sect: { daily: { ...daily, ...changes }, res } });

test('领功课、契约获胜、领俸和开箱各算一次，已做、锁区和次数耗尽不计入', () => {
  const before = structuredClone(snapshot);
  const report = derive();
  expect(report.claimable).toMatchObject({
    merit: 20,
    stone: 100,
    herb: 30,
    rep: 2,
    qi: 0,
  });
  expect(report.remaining).toEqual({
    merit: 180,
    // The listed wins and claims trigger promotion before taking the stipend.
    stone: 420,
    herb: 142,
    ore: 16,
    rep: 6,
    essence: 0,
    qi: 1,
    rare: 1,
    marrow: 1,
  });
  expect(report.rows.map((row) => row.id ?? row.kind)).toEqual([
    't2',
    't1',
    'b1',
    'claim',
    'stipend',
    'chest',
  ]);
  expect(report.rows[0]).toMatchObject({
    linked: true,
    reward: { merit: 110, stone: 120, herb: 30, rep: 2 },
    payout: { merit: 90, stone: 60 },
  });
  expect(report.rows[1].linked).toBe(false);
  expect(report.boards).toEqual([
    { kind: 'task', done: 0, total: 3, ready: 2 },
    { kind: 'bounty', done: 1, total: 3, ready: 1 },
  ]);
  expect(snapshot).toEqual(before);
});

test('即领按现阶，先获贡献再领俸按实际可连升品阶，未达境界或没有正增量不晋升', () => {
  const project = (realm, earned, dailyMerit) =>
    derive({
      standing: { ...standing, realm, path: { sect: 'tianjian', earned } },
      rules: {
        ...rules,
        daily_merit: dailyMerit,
        rank_stipend: [
          ...rules.rank_stipend,
          { stone: 140, herb: 40, ore: 10 },
        ],
      },
      book: null,
      sect: { daily: { ...daily, tasks: [daily.tasks[2]] }, res },
    });
  const promoted = project(2, 1180, 20);
  expect(promoted.claimable).toMatchObject({ stone: 100, herb: 30, ore: 0 });
  expect(promoted.remaining).toMatchObject({ stone: 200, herb: 70, ore: 10 });
  expect(project(1, 1180, 20).remaining.stone).toBe(140);
  expect(project(0, 1180, 20).remaining.stone).toBe(100);
  expect(project(2, 1200, 0).remaining.stone).toBe(100);
});

test('连开里程碑只随宝箱结算，已领取的功课不可重复累计；精简的一件也可开箱', () => {
  const tasks = [{ key: 'travel', have: 1, need: 1, claimed: true }];
  for (const [streak, days, bonus] of [
    [0, 7, false],
    [6, 1, true],
    [7, 7, false],
    [13, 1, true],
  ]) {
    const report = withSheet({ tasks, streak });
    expect(report.chest).toMatchObject({
      ready: true,
      days,
      bonus,
      opened: false,
    });
    expect(report.claimable).toMatchObject({
      qi: 1,
      rare: 1,
      marrow: Number(bonus),
      merit: 0,
    });
  }
  const cleared = derive({
    sect: { daily: { ...daily, tasks, chest: true, streak: 14 } },
    standing: { ...standing, stipend_ready: false },
    book: { day, tasks: [], bounties: [], spar_wins: 3 },
  });
  expect(cleared.chest).toMatchObject({
    days: 7,
    bonus: false,
    ready: false,
    opened: true,
  });
  expect(cleared.rows).toEqual([]);
  expect(Object.values(cleared.remaining).every((n) => n === 0)).toBe(true);
  expect(cleared.mirror.remaining).toBe(0);
  expect(withSheet({ tasks, streak_bonus: 0 }).chest.days).toBeNull();
});

test('功课全领合并计贡献，活跃只取本日来源与可领档，满仓不加奖励', () => {
  const tasks = daily.tasks.map((row) => ({ ...row, have: row.need }));
  const activity = {
    day,
    points: 100,
    max_points: 100,
    sources: [{ key: 'daily', points: 45, max_points: 45 }],
    tiers: [
      {
        tier: 0,
        threshold: 30,
        claimed: true,
        reward: { stone: 100, herb: 50 },
      },
      {
        tier: 1,
        threshold: 60,
        claimable: true,
        reward: { stone: 150, ore: 50, essence: 10 },
      },
      {
        tier: 2,
        threshold: 100,
        claimable: false,
        pill_full: true,
        reward: { stone: 240, qi: 1 },
      },
    ],
  };
  const current = derive({
    sect: { daily: { ...daily, tasks } },
    hero: { activity_chests: activity },
  });
  expect(current.claimable).toMatchObject({
    merit: 60,
    stone: 370,
    herb: 90,
    ore: 50,
    rep: 6,
    essence: 10,
    qi: 0,
  });
  expect(current.chest.ready).toBe(false);
  expect(current.activityLeft).toBe(0);
  expect(current.rows.find((row) => row.kind === 'claim').claims).toBe(3);
  const capped = derive({
    hero: {
      activity_chests: {
        ...activity,
        points: 90,
        sources: [{ key: 'daily', points: 15, max_points: 45 }],
      },
    },
  });
  expect(capped.activityLeft).toBe(10);
  const fighting = derive({ hero: { battle: {}, activity_chests: activity } });
  expect(fighting.claimable.essence).toBe(0);
  expect(
    fighting.rows.some((row) => row.kind === 'activity' && row.ready),
  ).toBe(false);
  expect(
    derive({ hero: { activity_chests: { ...activity, day: '2026-12-24' } } })
      .claimable.essence,
  ).toBe(0);
});

test('逐项整除上交，精确留库，漏传零库存、刚好整份、无整份和大量库存', () => {
  expect(derive().donation).toEqual({
    merit: 5,
    rows: [
      {
        key: 'stone',
        amount: 39,
        rate: 20,
        merit: 1,
        spent: 20,
        remainder: 19,
      },
      { key: 'herb', amount: 29, rate: 10, merit: 2, spent: 20, remainder: 9 },
      { key: 'ore', amount: 14, rate: 5, merit: 2, spent: 10, remainder: 4 },
    ],
  });
  for (const [stock, merit] of [
    [{}, 0],
    [{ stone: 19, herb: 9, ore: 4 }, 0],
    [{ stone: 20, herb: 10, ore: 5 }, 3],
    [{ stone: 20000000 }, 1000000],
  ]) {
    expect(derive({ sect: { daily, res: stock } }).donation.merit).toBe(merit);
  }
  expect(
    derive({ rules: { ...rules, donate_rate: { stone: 3, herb: 4, ore: 7 } } })
      .donation.merit,
  ).toBe(22);
});

test('晋升按累计贡献、境界和正增量，兑换按余额和已拥有的藏经阁货物，按最少操作规划', () => {
  const [rank, item] = derive().goals;
  expect(rank).toMatchObject({
    next: 1,
    gap: 105,
    route: { claim: 2, steps: 2, donate: 0, short: 0 },
  });
  expect(rank.route.actions.map((row) => row.id)).toEqual(['t2']);
  expect(item).toMatchObject({
    id: 'pill_qi',
    gap: 4,
    route: { claim: 1, steps: 1, donate: 0 },
  });
  const gate = derive({ standing: { ...standing, realm: 0 } }).goals[0];
  expect(gate.realmReady).toBe(false);
  expect(gate.route).toBeUndefined();
  const atRank = (rank, merit, earned) =>
    derive({
      standing: {
        ...standing,
        path: { sect: 'tianjian', rank, merit, earned },
      },
    }).goals;
  expect(atRank(0, 60, 300)).toHaveLength(1);
  expect(atRank(0, 60, 300)[0].route.steps).toBe(1);
  expect(atRank(1, 120, 520)[1]).toMatchObject({ id: 'arm_spear', gap: 140 });
  expect(atRank(3, 500, 4100)).toEqual([]);
  expect(atRank(0, 60, 0)[0].route.short).toBe(115);
  const onlyStock = derive({
    book: { day, tasks: [], bounties: [] },
    sect: {
      daily: {
        ...daily,
        tasks: [{ ...daily.tasks[2], claimed: true }],
        chest: true,
      },
      res,
    },
  });
  expect(onlyStock.goals[1].route).toMatchObject({
    donate: 4,
    steps: 1,
    gift: { stone: 20, herb: 20, ore: 5 },
  });
});

test('散修和掌门无上交、晋升、弟子功课贡献；各宗试炼次数独立，切磋按对手境界另计', () => {
  const loose = derive({ standing: { identity: 'loose' } });
  expect(loose.trials).toEqual([
    { id: 'tianjian', left: 3 },
    { id: 'jingang', left: 5 },
  ]);
  const former = {
    standing: { identity: 'loose', path: { left: midnight } },
    rules: { ...rules, rejoin_wait: 604800 },
  };
  expect(derive(former).rejoinAt).toBe(midnight + 604800);
  expect(derive(former).remaining.stone).toBe(loose.remaining.stone);
  expect(
    derive({
      ...former,
      standing: { identity: 'loose', path: { left: midnight - 604800 + 23 } },
    }).rejoinAt,
  ).toBeNull();
  const master = derive({ sect: { founded: true, daily, res } });
  expect(master.trials).toEqual([]);
  for (const report of [loose, master]) {
    expect(report.donation).toBeNull();
    expect(report.goals).toEqual([]);
    expect(report.remaining.merit).toBe(0);
    expect(report.rows.some((row) => row.kind === 'task')).toBe(false);
    expect(report.mirror).toMatchObject({
      remaining: 2,
      step: 40,
      minimum: { stone: 240, rep: 30, essence: 30 },
    });
  }
});

test('演武三档按 UTC 日和九层修为容量，已结算不再列为收益', () => {
  expect(derive().challenge.outcomes).toEqual([
    { stone: 15, herb: 8, exp: 25 },
    { stone: 50, herb: 20, exp: 70 },
    { stone: 80, herb: 30, exp: 120 },
  ]);
  const capped = derive({
    hero: { spar_bounty: challenge, layer: 9, exp: 209.5, need: 260 },
  });
  expect(capped.challenge.outcomes.map((r) => r.exp)).toEqual([25, 50.5, 50.5]);
  expect(
    derive({ hero: { spar_bounty: { ...challenge, claimed: true } } }).challenge
      .outcomes,
  ).toEqual([]);
  expect(
    derive({ hero: { spar_bounty: { ...challenge, day: '2026-12-24' } } })
      .challenge,
  ).toBeNull();
  const local = derive({
    snapshotAt: midnight + 86400,
    sect: { daily: { ...daily, reset_at: midnight + 90000 } },
  });
  expect(local.stale).toBe(false);
  expect(local.challenge).toBeNull();
  expect(derive({ snapshotAt: midnight + 86400 }).stale).toBe(true);
  expect(derive({ snapshotAt: midnight + 86399 }).stale).toBe(false);
  const compact = { ...daily, reset_at: undefined };
  expect(
    derive({ sect: { daily: compact }, snapshotAt: midnight + 86400 }).stale,
  ).toBe(true);
  expect(derive({ snapshotAt: Infinity }).stale).toBe(true);
  expect(withSheet({ reset_at: Number.MAX_SAFE_INTEGER }).stale).toBe(true);
  for (const layer of [0, 10, undefined, NaN, Infinity, -1]) {
    expect(
      derive({ hero: { spar_bounty: challenge, layer } }).challenge,
    ).toBeNull();
  }
  const full = derive({
    hero: { spar_bounty: challenge, layer: 9, bottleneck: true },
  });
  expect(full.challenge.outcomes.map((r) => r.exp)).toEqual([0, 0, 0]);
});

test('缺少开箱状态、弟子身份明细或藏经阁持有记录时，不假定可重复领取或兑换', () => {
  const tasks = [{ ...daily.tasks[2], claimed: true }];
  const unknown = withSheet({ tasks, chest: undefined });
  expect(unknown.partial).toBe(true);
  expect(unknown.claimable.qi).toBe(0);
  expect(unknown.chest.ready).toBe(false);
  const missing = derive({ standing: { ...standing, path: undefined } });
  expect(missing.goals).toEqual([]);
  expect(missing.claimable.stone).toBe(60);
  const torn = derive({
    standing: { ...standing, path: { sect: 'tianjian', merit: 60 } },
    book: { ...book, arms: { weapons: new Array(2) } },
  });
  expect(torn.goals.map((goal) => goal.id ?? goal.next)).toEqual([1]);
});

test('掌门的派遣功课与待领取奖励独立显示，不复用同名行', () => {
  const tasks = [
    { key: 'claim', need: 2, have: 1, claimed: false },
    daily.tasks[2],
  ];
  const view = advisor.sectDailyAdvisorView({
    ...snapshot,
    sect: { founded: true, daily: { ...daily, tasks } },
  });
  const error = spyOn(console, 'error');
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <SectDailyAdvisorPanel {...view} />
        </I18nextProvider>,
      );
    });
    act(() =>
      tree.root.findByProps({ 'aria-expanded': false }).props.onClick(),
    );
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('领取派遣收获 1 次');
    expect(text).toContain('领取 1 份功课奖励');
    expect(error.mock.calls.flat().join(' ')).not.toContain('same key');
  } finally {
    act(() => tree?.unmount());
    error.mockRestore();
  }
});

test('过期榜单、占用和非当日快照不推荐契约，不给误导的累计收益', () => {
  for (const day of ['2026-12-24', '2026-02-30', undefined]) {
    const report = derive({ book: { ...book, day } });
    expect(report.stale).toBe(true);
    expect(report.remaining).toBeUndefined();
    expect(report.goals).toBeUndefined();
    expect(report.donation).toBeUndefined();
  }
  for (const changes of [
    { travel: {} },
    { meditation: {} },
    { hero: { battle: {} } },
    { book: { ...book, active: { kind: 'task', id: 't1' } } },
  ]) {
    const report = derive(changes);
    expect(report.blocked).toBe(true);
    expect(report.remaining.merit).toBe(20);
    expect(report.rows.map((row) => row.kind)).toEqual(['claim', 'stipend']);
  }
});

test('空、缺字段、非有限数、稀疏数组和极大值一律有界，不向视图输出无效数量', () => {
  for (const input of [
    null,
    {},
    { daily: { tasks: [] } },
    { daily: { tasks: new Array(2 ** 32 - 1) } },
  ]) {
    expect(advisor.deriveSectDailyAdvisor(input)).toBeNull();
  }
  for (const task of [
    null,
    { key: 'constructor', need: 1, have: 1 },
    { key: 'travel', need: 1, have: 2 },
  ]) {
    expect(withSheet({ tasks: [task] })).toBeNull();
  }
  const huge = new Array(2 ** 32 - 1);
  huge[0] = task;
  const report = derive({ book: { ...book, tasks: huge, bounties: null } });
  expect(report.partial).toBe(true);
  expect(report.remaining.merit).toBe(70);
  expect(derive({ book: undefined }).claimable.merit).toBe(20);
  expect(derive({ rules: {} }).donation).toBeNull();
  for (const n of [-1, Infinity, NaN, 1.25, Number.MAX_SAFE_INTEGER + 1]) {
    expect(derive({ sect: { daily, res: { ore: n } } }).donation).toBeNull();
    expect(
      derive({
        rules: { ...rules, donate_rate: { ...rules.donate_rate, stone: n } },
      }).donation,
    ).toBeNull();
    expect(derive({ book: { ...book, spar_wins: n } }).mirror).toBeNull();
    expect(withSheet({ streak: n }).chest.days).toBeNull();
  }
  expect(
    derive({ rules: { ...rules, daily_merit: Number.MAX_SAFE_INTEGER } })
      .remaining,
  ).toBeNull();
  const view = advisor.sectDailyAdvisorView(snapshot);
  const withZeros = advisor.deriveSectDailyAdvisor({
    ...view,
    stone: -0,
    daily: { ...daily, streak: -0, reward: { stone: 60, herb: -0 } },
    book: {
      ...book,
      spar_wins: -0,
      tasks: [{ ...task, region: -0, reward: { stone: 10, ore: -0 } }],
    },
  });
  expect(withZeros.donation.rows[0]).toMatchObject({
    amount: 0,
    merit: 0,
    spent: 0,
    remainder: 0,
  });
  expect(withZeros.chest.streak).toBe(0);
  expect(withZeros.rows.find((row) => row.id === 't1')).toMatchObject({
    region: 0,
    payout: { ore: 0 },
    reward: { herb: 0 },
  });
  expect(withZeros.mirror.remaining).toBe(3);
});

test('精简书册只累计已知部分，缺少俸禄或功课报价不补造资源，待做事项按剩余次数规划', () => {
  const tasks = [
    { key: 'water', need: 2, have: 0, claimed: false },
    { key: 'journey', need: 2, have: 1, claimed: false },
    { key: 'travel', need: 1, have: 1, claimed: false },
  ];
  const compact = {
    book: null,
    standing: {
      ...standing,
      stipend_ready: undefined,
      path: { ...standing.path, earned: 260 },
    },
    sect: { daily: { ...daily, tasks, reward: undefined }, res: {} },
  };
  const report = derive(compact);
  expect(report.partial).toBe(true);
  expect(report.remaining).toMatchObject({ merit: 60, stone: 0 });
  expect(report.goals[0].route).toMatchObject({
    steps: 2,
    claim: 2,
    actions: [{ key: 'journey', left: 1 }],
  });
  const missingRules = derive({
    ...compact,
    sect: { daily: { ...daily, tasks } },
    rules: {},
  });
  expect(missingRules.remaining).toMatchObject({
    merit: 0,
    stone: 180,
    herb: 90,
    rep: 6,
  });
  expect(missingRules.partial).toBe(true);
  expect(missingRules.goals).toEqual([]);
});

test('折叠零派生，切页复用同一份结果，旧书册撤下建议，精简快照无损降级', () => {
  const spy = spyOn(advisor, 'deriveSectDailyAdvisor');
  const page = (input) => (
    <I18nextProvider i18n={i18n}>
      <SectDailyAdvisorPanel {...advisor.sectDailyAdvisorView(input)} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(snapshot));
    });
    const button = (id) =>
      tree.root.findByProps({ 'data-testid': 'sect-daily-advisor-' + id });
    const content = () => JSON.stringify(tree.toJSON());
    expect(button('toggle').props['aria-expanded']).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    act(() => button('toggle').props.onClick());
    expect(content()).toContain('晋升内门弟子');
    expect(content()).toContain('兑换聚气丹');
    act(() => button('stock').props.onClick());
    expect(content()).toContain('留库 19，再攒 1');
    expect(spy).toHaveBeenCalledTimes(1);
    act(() => tree.root.findByProps({ 'aria-pressed': false }).props.onClick());
    act(() =>
      tree.update(page({ ...snapshot, book: { ...book, day: '2026-12-24' } })),
    );
    expect(content()).toContain('状态未知');
    expect(content()).not.toContain('晋升内门弟子');
    act(() =>
      tree.update(page({ sect: { daily: { tasks: [daily.tasks[2]] } } })),
    );
    expect(content()).not.toMatch(/NaN|Infinity|undefined|games\.wendao/);
    act(() => button('toggle').props.onClick());
    act(() => tree.update(page(snapshot)));
    expect(spy).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    spy.mockRestore();
  }
});

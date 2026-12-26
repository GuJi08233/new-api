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
import SectPathAdvisorPanel from './SectPathAdvisorPanel';
import * as advisor from './sect_path_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

const day = '2026-12-25';
const rules = {
  found_cost: 1000,
  found_realm: 2,
  rejoin_wait: 604800,
  rank_stipend: [
    { stone: 40 },
    { stone: 80, herb: 20 },
    { stone: 140, herb: 40, ore: 10 },
    { stone: 220, herb: 60, ore: 30 },
  ],
  rank_merit: [0, 300, 1200, 4000],
  rank_realm: [0, 1, 2, 3],
  daily_merit: 20,
  sects: [
    { id: 'tianjian', style: 'ranger' },
    { id: 'jingang', style: 'warrior' },
    { id: 'taixu', style: 'mage' },
    { id: 'wanhua', style: '' },
  ],
};
const task = {
  kind: 'task',
  id: 't1',
  tier: 1,
  region: 1,
  tries: 2,
  merit: 30,
  reward: { stone: 20 },
};
const bounty = {
  kind: 'bounty',
  id: 'b1',
  tier: 2,
  region: 1,
  tries: 1,
  reward: { stone: 80, herb: 32, ore: 16 },
};
const book = {
  day,
  open: [true, true, false, false, false, false],
  trials: { tianjian: 1, jingang: 5 },
  tasks: [task],
  bounties: [bounty],
  spar_limit: 3,
  spar_wins: 1,
};
const standing = {
  identity: 'disciple',
  realm: 1,
  stipend_ready: true,
  path: { sect: 'tianjian', earned: 250, merit: 10 },
};
const daily = {
  day,
  chest: false,
  tasks: [
    { key: 'water', have: 2, need: 2, claimed: false },
    { key: 'sect', have: 0, need: 1, claimed: false },
    { key: 'bounty', have: 1, need: 1, claimed: true },
  ],
};
const sect = { founded: false, res: { stone: 1000 }, daily };
const loose = { identity: 'loose', realm: 2 };
const base = { standing, sect, rules, book };
const view = (patch) => advisor.sectPathAdvisorView({ ...base, ...patch });
const report = (patch) => advisor.deriveSectPathAdvisor(view(patch));
const page = (patch) => (
  <I18nextProvider i18n={i18n}>
    <SectPathAdvisorPanel {...view(patch)} />
  </I18nextProvider>
);
const textOf = (node) =>
  typeof node === 'string' ? node : (node.children ?? []).map(textOf).join('');

test('任务先看贡献再看灵石，悬赏按灵石排序。每张只计一次报酬，原榜顺序和次数不变', () => {
  const tasks = Object.freeze([
    Object.freeze(task),
    { ...task, id: 't2', region: 0, tier: 3, merit: 90, reward: { stone: 30 } },
    { ...task, id: 't3', tier: 3, merit: 90, reward: { stone: 60 }, tries: 1 },
  ]);
  const bounties = [
    bounty,
    { ...bounty, id: 'b2', tier: 3, reward: { stone: 120, herb: 48, ore: 24 } },
    { ...bounty, id: 'b3', done: true },
  ];
  const result = report({ book: { ...book, tasks, bounties } });
  expect(result.tasks.rows.map((row) => row.id)).toEqual(['t3', 't2', 't1']);
  expect(result.tasks.ready).toBe(3);
  expect(result.tasks.total).toMatchObject({ merit: 210, stone: 110 });
  expect(result.bounties.rows.map((row) => row.id)).toEqual(['b2', 'b1', 'b3']);
  expect(result.bounties.ready).toBe(2);
  expect(result.bounties.total).toEqual({
    merit: 0,
    stone: 200,
    herb: 80,
    ore: 40,
    rep: 0,
  });
  expect(tasks[0]).toBe(task);
  expect(task.tries).toBe(2);
  expect(result.mods).toEqual({ hp: 12, damage: 4 });
});

test('晋升按累计贡献与境界，俸禄按领取时身份，已领功课不再计入', () => {
  const result = report();
  expect(result.claims).toEqual({ count: 1, merit: 20 });
  expect(result.disciple).toMatchObject({
    rank: 0,
    stipend: { stone: 40 },
    stipendReady: true,
    promotion: {
      next: 1,
      gap: 50,
      need: 1,
      realmReady: true,
      defer: { stone: 80, herb: 20 },
    },
  });
  for (const patch of [
    { standing: { ...standing, realm: 0 } },
    { standing: { ...standing, stipend_ready: false } },
    { standing: { ...standing, path: { ...standing.path, earned: 249 } } },
    { book: { ...book, tasks: [] } },
    { travel: { region: 1 } },
  ]) {
    expect(report(patch).disciple.promotion.defer).toBeNull();
  }
  const elder = report({
    standing: { ...standing, path: { sect: 'taixu', rank: 3 } },
  });
  expect(elder.disciple.stipend).toMatchObject({
    stone: 220,
    herb: 60,
    ore: 30,
  });
  expect(elder.disciple.promotion).toBeNull();
  expect(
    report({ sect: { daily: { ...daily, tasks: [daily.tasks[2]] } } }).claims,
  ).toEqual({ chest: true });
});

test('突破后累计贡献已达标，仍需一次正贡献才会连升，俸禄按最终身份算', () => {
  const atRealm = (realm, earned, patch) =>
    report({
      standing: { ...standing, realm, path: { ...standing.path, earned } },
      ...patch,
    }).disciple.promotion;
  expect(atRealm(1, 300)).toMatchObject({
    gap: 0,
    defer: { stone: 80, herb: 20 },
  });
  expect(atRealm(2, 4000).defer).toMatchObject({
    stone: 140,
    herb: 40,
    ore: 10,
  });
  expect(atRealm(3, 3950).defer).toMatchObject({
    stone: 220,
    herb: 60,
    ore: 30,
  });
  expect(atRealm(3, 3949).defer).toMatchObject({
    stone: 140,
    herb: 40,
    ore: 10,
  });
  expect(atRealm(3, 4000, { sect: {}, book: null }).defer).toBeNull();
  expect(atRealm(3, Number.MAX_SAFE_INTEGER).defer).toBeNull();
});

test('长老不读取第五阶的门槛或俸禄，合体加成仍按六境算', () => {
  const guarded = { ...rules };
  for (const key of ['rank_merit', 'rank_realm', 'rank_stipend']) {
    guarded[key] = Object.defineProperty([...rules[key]], 4, {
      get() {
        throw new Error('read past elder');
      },
    });
  }
  const result = report({
    rules: guarded,
    standing: { ...standing, realm: 6, path: { sect: 'wanhua', rank: 3 } },
  });
  expect(result.disciple.promotion).toBeNull();
  expect(result.mods).toEqual({ hp: 72, damage: 24 });
});

test('入门用已试次数，冷却精确到退宗后七天，境界与灵石只限制开宗', () => {
  const left = 1700000000;
  const former = { ...loose, path: { left } };
  const before = report({ standing: former, snapshotAt: left + 604799 });
  expect(before.loose.cooldown).toBe(true);
  expect(before.loose.found.ready).toBe(true);
  expect(before.loose.trials.map((row) => row.status)).toEqual([
    'blocked',
    'spent',
    'blocked',
    'blocked',
  ]);
  expect(before.bounties.ready).toBe(1);
  expect(before.tasks).toBeNull();
  const boundary = report({ standing: former, snapshotAt: left + 604800 });
  expect(boundary.loose.trials.map(({ remaining }) => remaining)).toEqual([
    4, 0, 5, 5,
  ]);
  expect(boundary.loose.trials[0].status).toBe('ready');
  expect(boundary.loose.cooldown).toBe(false);
  const starter = report({
    standing: { identity: 'loose', realm: 0 },
    sect: { res: {} },
  });
  expect(starter.loose.found).toEqual({
    ready: false,
    gap: 1000,
    need: 2,
    cost: 1000,
  });
  expect(starter.loose.trials[2].status).toBe('ready');
  expect(starter.claims).toBeNull();
});

test('沿用快照门槛与限次，归墟海按开放标记判断，低境界也可能已经通过退潮礁滩', () => {
  const sea = {
    ...bounty,
    region: 5,
    reward: { stone: 240, herb: 96, ore: 48 },
  };
  const patch = {
    standing: { identity: 'loose', realm: 1 },
    world: { trial_tries: 4, contract_tries: 1 },
    rules: { ...rules, found_cost: 500, found_realm: 1 },
    book: { ...book, bounties: [sea] },
  };
  const locked = report(patch);
  expect(locked.bounties.rows[0].status).toBe('locked');
  expect(locked.bounties.total).toBeNull();
  expect(locked.bounties.limit).toBe(1);
  expect(locked.loose.trials[0].remaining).toBe(3);
  expect(locked.loose.found.ready).toBe(true);
  patch.book.open = [true, true, false, false, false, true];
  expect(report(patch).bounties.ready).toBe(1);
});

test('进行中最后一次挑战仍标为进行中，不重复扣次或把未结算报酬计入可接收益', () => {
  const active = { kind: 'task', id: 't1', token: 'secret' };
  const result = report({
    book: { ...book, tasks: [{ ...task, tries: 0 }], active },
  });
  expect(result.tasks.rows[0]).toMatchObject({ status: 'active', tries: 0 });
  expect(result.tasks.total).toBeNull();
  expect(result.bounties.rows[0].status).toBe('blocked');
  expect(result.disciple.stipendReady).toBe(true);
  expect(result.spar).toMatchObject({ blocked: true, remaining: 2 });
  expect(JSON.stringify(result)).not.toContain('secret');
  for (const kind of ['trial', 'spar', 'bounty']) {
    const blocked = report({
      standing: loose,
      book: { ...book, active: { kind, id: 'tianjian' } },
    });
    expect(blocked.activeKind).toBe(kind);
    expect(blocked.loose.found.ready).toBe(kind !== 'trial');
    expect(blocked.loose.trials[0].status).toBe(
      kind === 'trial' ? 'active' : 'blocked',
    );
  }
});

test('游历、打坐、历练战斗阻止接取，换日错位不展示过期可领奖励', () => {
  for (const [reason, patch] of [
    ['travel', { travel: {} }],
    ['meditation', { meditation: {} }],
    ['travel', { hero: { travel: { region: 0 } } }],
    ['meditation', { hero: { meditation: { region: 1 } } }],
    ['battle', { hero: { battle: {} } }],
    ['stale', { book: { ...book, day: '2026-12-24' } }],
  ]) {
    const result = report(patch);
    expect(result.blockers).toEqual([reason]);
    expect(result.tasks.ready).toBe(0);
    expect(result.bounties.ready).toBe(0);
    expect(result.spar?.blocked ?? true).toBe(true);
    if (reason === 'stale') expect(result.claims).toBeNull();
    else expect(result.claims.merit).toBe(20);
  }
});

test('演武悬赏按快照 UTC 日过期，契约沿用服务器日，异常日期的功课不计贡献', () => {
  const hero = {
    spar_bounty: {
      day: '2026-12-24',
      claimed: false,
      style: 'wind',
      omens: ['ember', 'star', 'jade'],
    },
  };
  const midnight = Date.parse(day + 'T00:00:00Z') / 1000;
  const before = report({ hero, snapshotAt: midnight - 1 });
  expect(before.challenge?.blocked).toBe(false);
  expect(before.spar.remaining).toBe(2);
  expect(report({ hero, snapshotAt: midnight }).challenge).toBeNull();
  const invalid = report({ sect: { daily: { ...daily, day: '2026-02-30' } } });
  expect(invalid.claims).toBeNull();
  expect(invalid.disciple.promotion.defer).toBeNull();
});

test('镜像仅限制当日有奖胜场，不与 UTC 演武悬赏的累计全胜混用', () => {
  const result = report({
    hero: { spar_bounty: { day: '2026-12-24', wins: 25, claimed: true } },
    book: { ...book, spar_wins: 3 },
  });
  expect(result.spar).toEqual({
    remaining: 0,
    limit: 3,
    blocked: false,
    base: 120,
    perRealm: 40,
    rep: 15,
    essence: 15,
  });
  expect(result.challenge.claimed).toBe(true);
  const challenge = {
    day,
    claimed: false,
    style: 'sword',
    omens: ['ember', 'jade', 'star'],
  };
  expect(
    report({
      hero: { spar_bounty: challenge },
      book: { ...book, active: { kind: 'spar' } },
    }).challenge,
  ).toEqual({ day, claimed: false, blocked: false });
  expect(
    report({ hero: { battle: {}, spar_bounty: challenge } }).challenge.blocked,
  ).toBe(true);
  expect(
    report({ hero: { spar_bounty: { ...challenge, omens: [] } } }).challenge,
  ).toBeNull();
  expect(report({ book: { ...book, spar_limit: 2 } }).spar.remaining).toBe(1);
  expect(report({ book: { ...book, spar_wins: undefined } }).spar).toBeNull();
});

test('空榜、完成、有次数但已完成、次数耗尽和快照缺失分别处理', () => {
  for (const input of [
    undefined,
    null,
    {},
    { identity: 'master' },
    { identity: 'constructor' },
  ]) {
    expect(advisor.deriveSectPathAdvisor(input)).toBeNull();
  }
  expect(report({ sect: { founded: true } })).toBeNull();
  expect(report({ book: null }).tasks.partial).toBe(true);
  const result = report({
    book: { ...book, tasks: [{ ...task, done: true }], bounties: [] },
  });
  expect(result.tasks).toMatchObject({ ready: 0, total: null, complete: true });
  expect(result.bounties).toMatchObject({
    rows: [],
    complete: false,
    partial: false,
  });
  expect(
    report({ book: { ...book, tasks: [{ ...task, tries: 0 }] } }).tasks.rows[0]
      .status,
  ).toBe('spent');
});

test('残缺、重复和未完成就标为已领的功课不计贡献也不提示开箱', () => {
  const claimed = daily.tasks[2];
  for (const tasks of [
    undefined,
    [claimed, null],
    [claimed, claimed],
    [claimed, , claimed],
    [{ ...claimed, have: 0 }],
    [{ ...claimed, have: Infinity }],
    [{ ...claimed, need: NaN }],
    new Array(2 ** 32 - 1),
  ]) {
    const result = report({ sect: { daily: { ...daily, tasks } } });
    expect(result.claims).toBeNull();
    expect(result.disciple.promotion.defer).toBeNull();
  }
});

test('损坏的次数、报酬、境界或开宗库存不会产生可执行建议', () => {
  for (const bad of [
    -1,
    0.5,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    '1',
    { toString: null },
  ]) {
    const broken = {
      ...book,
      spar_wins: bad,
      trials: { tianjian: bad },
      tasks: [{ ...task, tries: bad }],
      bounties: [{ ...bounty, reward: { stone: bad } }],
    };
    const result = report({ book: broken });
    expect(result.tasks.ready).toBe(0);
    expect(result.bounties.total).toBeNull();
    expect(result.spar).toBeNull();
    const trial = report({
      book: broken,
      standing: loose,
      sect: { res: { stone: bad } },
    });
    expect(trial.loose.found).toBeNull();
    expect(trial.loose.trials[0].status).toBe('unknown');
    expect(report({ standing: { ...standing, realm: bad } }).mods).toBeNull();
  }
});

test('只访问 Go 槽位内的数组元素，重复、未知与原型键不会变成推荐', () => {
  const guarded = (values) => {
    const list = [...values];
    Object.defineProperty(list, values.length, {
      get() {
        throw new Error('read beyond Go slots');
      },
    });
    list.length = 2 ** 32 - 1;
    return list;
  };
  const huge = {
    ...book,
    tasks: guarded([null, task, task]),
    bounties: guarded([
      { ...bounty, id: '__proto__' },
      { ...bounty, tier: 4 },
      { ...bounty, region: 6 },
    ]),
    open: guarded([true, true]),
  };
  const result = report({ book: huge });
  expect(result.tasks).toMatchObject({
    partial: true,
    ready: 1,
    total: { merit: 30 },
  });
  expect(result.bounties.rows).toEqual([]);
  const trial = report({
    standing: loose,
    book: huge,
    rules: {
      ...rules,
      sects: guarded([
        { id: 'constructor' },
        rules.sects[0],
        rules.sects[0],
        null,
      ]),
    },
  });
  expect(trial.loose.trials.map((row) => row.id)).toEqual(['tianjian']);
});

test('静态 UTC 解禁时间精确到秒，期限到达撤下提示，贡献已足时说明晋升触发条件', () => {
  const left = Date.parse('2026-12-18T01:02:03Z') / 1000;
  const former = { ...loose, path: { left } };
  let tree;
  try {
    act(() => {
      tree = create(page({ standing: former, snapshotAt: left + 604799 }));
    });
    act(() => tree.root.findByType('button').props.onClick());
    expect(textOf(tree.root)).toContain('退宗冷却至 2026-12-25 01:02:03 UTC');
    act(() =>
      tree.update(page({ standing: former, snapshotAt: left + 604800 })),
    );
    expect(textOf(tree.root)).not.toContain('退宗冷却');
    for (const bad of [-1, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
      act(() => tree.update(page({ standing: former, snapshotAt: bad })));
      expect(textOf(tree.root)).not.toMatch(
        /Invalid Date|NaN|Infinity|退宗冷却/,
      );
      expect(tree.root.findAllByType('li')[0].props['data-status']).toBe(
        'unknown',
      );
    }
    act(() =>
      tree.update(
        page({
          standing: { ...standing, path: { ...standing.path, earned: 300 } },
        }),
      ),
    );
    expect(textOf(tree.root)).toContain('下次获得贡献时自动晋升');
    expect(textOf(tree.root)).not.toContain('还差 0');
  } finally {
    act(() => tree?.unmount());
  }
});

test('折叠时零派生，原生按钮只切换说明，快照残缺时撤下旧收益和建议', () => {
  const derive = spyOn(advisor, 'deriveSectPathAdvisor');
  let tree;
  try {
    act(() => {
      tree = create(page({ book: null }));
    });
    act(() => tree.update(page()));
    const button = tree.root.findByType('button');
    const body = tree.root.findByProps({ id: button.props['aria-controls'] });
    expect(button.props.type).toBe('button');
    expect(button.props['aria-expanded']).toBe(false);
    expect(body.props.hidden).toBe(true);
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => button.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(button.props['aria-expanded']).toBe(true);
    expect(body.props.hidden).toBe(false);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    expect(textOf(body)).toContain('晋升后再领俸禄');
    expect(textOf(body)).toContain('今日有奖胜场剩余 2/3');
    act(() =>
      tree.update(
        page({ book: { ...book, active: { kind: 'spar', id: '9' } } }),
      ),
    );
    expect(textOf(body)).toContain('道友切磋尚未结束');
    expect(textOf(body)).not.toContain('全胜可得');
    act(() => tree.update(page({ book: { ...book, spar_wins: 3 } })));
    expect(textOf(body)).toContain('无限友谊切磋');
    for (const patch of [
      { standing: loose, rules: {}, book: { arms: {} } },
      {
        standing: { identity: 'disciple' },
        sect: null,
        rules: null,
        book: null,
      },
      {
        book: {
          ...book,
          active: { kind: '__proto__' },
          open: null,
          tasks: [null],
        },
        standing: { ...standing, path: { sect: 'constructor', rank: NaN } },
      },
    ]) {
      act(() => tree.update(page(patch)));
      expect(textOf(body)).toContain('资料不全');
      expect(textOf(body)).not.toMatch(
        /NaN|Infinity|undefined|object Object|\{\{|__proto__|constructor|全胜可得/,
      );
    }
    act(() => button.props.onClick());
    derive.mockClear();
    act(() => tree.update(page()));
    expect(derive).toHaveBeenCalledTimes(0);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
  }
});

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
import zhCN from '../../../i18n/locales/zh-CN.json';
import AllianceBossPanel from './AllianceBossPanel';
import AllianceBossAdvisorPanel from './AllianceBossAdvisorPanel';
import * as advisor from './alliance_boss_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

const fighter = (id, power, element = 0) => ({ id, power, element });
const boss = {
  kind: 'iron_shell',
  level: 2,
  hp: 1000,
  max_hp: 1000,
  my_attacks: 0,
};
const snapshot = {
  boss,
  day: '2026-12-28',
  week: '2026-W53',
  member: { attack_day: '' },
  selectedDisciples: [fighter(1, 10)],
};
const derive = (changes = {}, props = {}) =>
  advisor.deriveAllianceBossAdvisor({
    ...snapshot,
    boss: { ...boss, ...changes },
    ...props,
  });

test('三才破甲先取实战战力 × 8，逐档四舍五入后再整除，21 个结果分别计入期望与达标率', () => {
  const team = Object.freeze([
    Object.freeze({ ...fighter(1, 999), combat_power: 10 }),
    fighter(2, 10),
    fighter(3, 11),
  ]);
  const result = derive({}, { selectedDisciples: team });
  expect(result.hit).toEqual({
    bonus: 20,
    baseLow: 223,
    baseHigh: 273,
    low: 267,
    high: 327,
    expected: 6242 / 21,
  });
  expect(result.stage).toMatchObject({
    pct: 30,
    gap: 300,
    minHits: 1,
    maxHits: 2,
    chance: 10 / 21,
    stone: 240,
    rep: 24,
  });
  expect(result.kill).toMatchObject({
    gap: 1000,
    minHits: 4,
    maxHits: 4,
    stone: 800,
    rep: 80,
    pills: 1,
  });
  expect(derive().hit).toMatchObject({
    bonus: 0,
    low: 72,
    high: 88,
    expected: 80,
  });
  expect(
    derive({}, { selectedDisciples: team.slice(0, 2), candidates: team })
      .change,
  ).toMatchObject({
    add: { id: 3 },
    remove: null,
    bonus: 20,
    expected: 6242 / 21,
  });
});

test('仅计实际扣血，过量伤害不进均值，稳杀时不推荐换人或等共鸣', () => {
  const report = derive({ hp: 80 });
  expect(report.hit).toMatchObject({ low: 72, high: 80, expected: 1636 / 21 });
  expect(report.stage).toMatchObject({ pct: 100, chance: 11 / 21 });
  expect(report.advice).toEqual(['possible']);
  const finish = derive(
    { hp: 1, kind: 'spirit_tide', other_attackers: 1 },
    { candidates: [fighter(2, 100, 1)] },
  );
  expect(finish.hit).toMatchObject({ low: 1, high: 1, expected: 1 });
  expect(finish.advice).toEqual(['finish']);
});

test('血怒严格低于半血才生效，跨线后逐段推算余次能打掉的气血', () => {
  const blood = (hp, max_hp = 1000) =>
    derive(
      { hp, max_hp, kind: 'blood_fury' },
      { day: '2027-01-02', selectedDisciples: [fighter(1, 5)] },
    );
  expect(blood(500)).toMatchObject({
    hpPct: 50,
    furyGap: 1,
    remaining: 2,
    hit: { bonus: 0, expected: 40 },
    stage: {
      pct: 60,
      gap: 100,
      minHits: 3,
      maxHits: 3,
      shortHits: 1,
      shortDamage: 1,
      worstShortDamage: 19,
    },
    kill: {
      minHits: 10,
      maxHits: 12,
      shortHits: 8,
      shortDamage: 401,
      worstShortDamage: 419,
    },
  });
  expect(blood(499)).toMatchObject({
    furyGap: 0,
    hit: { bonus: 25, low: 45, high: 55, expected: 1043 / 21 },
  });
  expect(blood(544).kill.shortDamage).toBe(456);
  expect(blood(701, 1001).stage).toMatchObject({ pct: 30, gap: 1 });
  expect(blood(700, 1001).stage).toMatchObject({ pct: 60, gap: 300 });
  expect(blood(400, 1001).stage.pct).toBe(100);
});

test('灵潮只计在籍他人先手，混合五行另加一成，换人比较实际收益', () => {
  const tide = {
    kind: 'spirit_tide',
    hp: 300,
    max_hp: 300,
    other_attackers: 1,
    attackers: 5,
    weekly_report: { contributors: 9 },
  };
  const next = derive(tide);
  expect(next).toMatchObject({
    peerBonus: 10,
    elementBonus: 0,
    hit: { bonus: 10, expected: 1838 / 21 },
    nextPeer: { bonus: 20, expected: 2007 / 21 },
    advice: ['peer'],
  });
  const mixed = derive(
    { ...tide, other_attackers: 5 },
    {
      selectedDisciples: [fighter(1, 5), fighter(2, 5, 4)],
    },
  );
  expect(mixed).toMatchObject({
    peerBonus: 30,
    elementBonus: 10,
    hit: { bonus: 40, low: 100, high: 123, expected: 2343 / 21 },
  });
  expect(mixed.nextPeer).toBeUndefined();
  const team = [fighter(1, 10), fighter(2, 9), fighter(3, 8)];
  const plan = (power) =>
    derive(
      { kind: 'spirit_tide', other_attackers: 0 },
      {
        selectedDisciples: team,
        candidates: [
          ...team,
          fighter(4, power, 1),
          { ...fighter(5, 200, 2), outpost: 2 },
        ],
      },
    );
  expect(plan(7).change).toMatchObject({
    remove: { id: 3 },
    add: { id: 4 },
    bonus: 10,
  });
  expect(plan(1).change).toBeUndefined();
  expect(plan(7).advice).toEqual(['swap', 'peer']);
});

test('服务器日每天一次，跨年周日结算，次数顶档并非周上限', () => {
  expect(derive()).toMatchObject({
    today: 1,
    remaining: 7,
    personal: { target: 1, gap: 1, stone: 200 },
  });
  const sunday = '2027-01-03';
  const last = derive({ my_attacks: 3 }, { day: sunday });
  expect(last).toMatchObject({
    today: 1,
    remaining: 1,
    personal: {
      target: 5,
      gap: 2,
      shortHits: 1,
      stone: 700,
      rep: 70,
      pills: 1,
    },
    stage: { minHits: 4, maxHits: 5, shortHits: 3, shortDamage: 212 },
    kill: { minHits: 12, maxHits: 14, shortHits: 11, shortDamage: 912 },
    advice: ['help'],
  });
  expect(derive({ my_attacks: 5 }, { day: sunday })).toMatchObject({
    today: 1,
    remaining: 1,
    personal: null,
  });
  expect(
    derive({ my_attacks: 6 }, { day: sunday, member: { attack_day: sunday } }),
  ).toMatchObject({
    today: 0,
    remaining: 0,
    advice: ['weekOver'],
    kill: { shortDamage: 1000 },
  });
  expect(
    derive({ my_attacks: 1 }, { member: { attack_day: snapshot.day } }),
  ).toMatchObject({
    today: 0,
    remaining: 6,
    advice: ['spent'],
    personal: { target: 3, gap: 2 },
  });
});

test('以服务器档位奖励快照和跨盟已获标记为准，伏诛后只提示实际待领', () => {
  const report = derive({
    my_attacks: 2,
    personal: [null, { attacks: 3, stone: 401, rep: 40, pills: 0 }],
    stages: [
      { damage_pct: 30, stone: 120, rep: 12, earned: true },
      { damage_pct: 100, stone: 400, rep: 40, pills: 1 },
    ],
  });
  expect(report.stage).toMatchObject({ earned: true, stone: 120 });
  expect(report.kill).toMatchObject({ stone: 400, pills: 1 });
  expect(report.personal).toMatchObject({ gap: 1, target: 3, stone: 401 });
  expect(
    derive(
      { stages: null },
      { member: { week: snapshot.week, week_stage_mask: 4 } },
    ).kill.earned,
  ).toBe(true);
  expect(derive({ hp: 0 })).toMatchObject({
    remaining: 0,
    advice: ['defeated'],
  });
  expect(derive({ hp: 0 }, { member: { pending_pills: 1 } }).advice).toEqual([
    'claim',
  ]);
});

test('精简快照按 ISO 周轮换，缺失或非法数据不虚报出击，迭代有界', () => {
  expect(derive({ kind: undefined }).kind).toBe('blood_fury');
  expect(advisor.deriveAllianceBossAdvisor(null).advice).toEqual([
    'unavailable',
  ]);
  expect(advisor.deriveAllianceBossAdvisor({ alliance: null }).advice).toEqual([
    'join',
  ]);
  for (const hp of [
    undefined,
    -1,
    NaN,
    Infinity,
    1001,
    Number.MAX_SAFE_INTEGER,
  ])
    expect(derive({ hp }).advice).toEqual(['unavailable']);
  for (const props of [
    { day: '2026-02-30' },
    { day: '' },
    { member: { attack_day: '2026-12-29' } },
  ])
    expect(derive({}, props).advice).toEqual(['unavailable']);
  const oversized = new Array(1000000);
  Object.defineProperty(oversized, 999999, {
    get() {
      throw Error('越界读取');
    },
  });
  for (const selectedDisciples of [
    undefined,
    {},
    [],
    oversized,
    new Array(2),
    [null],
    [fighter(1, 3), fighter(1, 2)],
    [fighter(1, Infinity)],
    [fighter(1, -3)],
    [{ ...fighter(1, 5), combat_power: NaN }],
    [{ ...fighter(2, 5), mission: -1 }],
  ]) {
    const result = derive(
      { personal: oversized, stages: oversized },
      { selectedDisciples },
    );
    expect(result.hit).toBeUndefined();
    expect(result.advice).toEqual(['pick']);
  }
  const result = derive(
    { my_attacks: -0, other_attackers: -Infinity, stages: [null] },
    { candidates: oversized },
  );
  expect(Object.is(result.mine, -0)).toBe(false);
  expect(result.hit.expected).toBe(80);
});

test('默认折叠和折叠中刷新零派生，展开只读，精简快照和异常字段均可收起', () => {
  const spy = spyOn(advisor, 'deriveAllianceBossAdvisor');
  const page = (props) => (
    <I18nextProvider i18n={i18n}>
      <AllianceBossAdvisorPanel {...props} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page({}));
    });
    const toggle = tree.root.findByType('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() => tree.update(page(snapshot)));
    expect(spy).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(spy).toHaveBeenCalledTimes(1);
    expect(toggle.props['aria-expanded']).toBe(true);
    expect(JSON.stringify(tree.toJSON())).toContain('本阵单击 72–88');
    for (const props of [
      {},
      { boss: { weekly_report: {} } },
      { ...snapshot, selectedDisciples: null },
      { ...snapshot, boss: { ...boss, hp: -0, my_attacks: Infinity } },
    ]) {
      act(() => tree.update(page(props)));
      expect(JSON.stringify(tree.toJSON())).not.toMatch(
        /NaN|Infinity|-0\b|undefined|games\.wendao|\{\{/,
      );
    }
    act(() => toggle.props.onClick());
    expect(spy).toHaveBeenCalledTimes(5);
    act(() =>
      tree.update(
        <I18nextProvider i18n={i18n}>
          <AllianceBossPanel
            boss={{ weekly_report: {} }}
            t={i18n.t.bind(i18n)}
          />
        </I18nextProvider>,
      ),
    );
    expect(tree.root.findByType('button').props['aria-expanded']).toBe(false);
    expect(spy).toHaveBeenCalledTimes(5);
  } finally {
    act(() => tree?.unmount());
    spy.mockRestore();
  }
});

test('等先手需有可协作的盟友，刚过半血的收益也按剩余气血封顶', () => {
  const tide = { kind: 'spirit_tide', other_attackers: 1 };
  expect(derive(tide, { memberCount: 2 }).nextPeer).toBeUndefined();
  expect(derive(tide, { memberCount: 3 }).nextPeer.bonus).toBe(20);
  const blood = { kind: 'blood_fury', hp: 501 };
  expect(derive(blood, { memberCount: 1 }).advice).toEqual(['strike']);
  expect(
    derive(blood, { memberCount: 2, selectedDisciples: [fighter(1, 5)] }),
  ).toMatchObject({ furyGap: 2, furyExpected: 1043 / 21, advice: ['fury'] });
  expect(derive({ ...blood, max_hp: 100, hp: 100 }).advice).toEqual(['strike']);
});

test('日历有余次但本阵必然提前击杀时，个人档位仍有缺口', () => {
  const report = derive({ hp: 72, my_attacks: 3 });
  expect(report.remaining).toBe(7);
  expect(report.personal).toMatchObject({ target: 5, gap: 2, shortHits: 1 });
  expect(report.advice).toEqual(['finish']);
});

test('精简战报保留同周跨盟参战次数、已得档位和部分奖励，换周不沿用旧资格', () => {
  const member = {
    week: snapshot.week,
    week_attacks: 4,
    week_stage_mask: 5,
    attack_day: '',
  };
  const data = {
    my_attacks: undefined,
    stages: [{ damage_pct: 30, stone: 217 }, { damage_pct: 100 }],
    personal: [{ attacks: 5, stone: 0 }],
  };
  expect(derive(data, { member })).toMatchObject({
    mine: 4,
    stage: { earned: true, stone: 217, rep: 24, pills: 0 },
    kill: { earned: true, stone: 800, rep: 80, pills: 1 },
    personal: { target: 5, gap: 1, stone: 0, rep: 70, pills: 1 },
  });
  expect(
    derive(data, { member: { ...member, week: '2026-W52' } }),
  ).toMatchObject({
    mine: 0,
    stage: { earned: false },
    personal: { target: 1 },
  });
  expect(
    derive(data, { array: { strokes: 12, my_strokes: 2 } }).personal,
  ).toMatchObject({ target: 3, gap: 1 });
  expect(derive({ my_attacks: 0 }, { member }).mine).toBe(0);
});

test('受伤弟子不能入阵或推荐，恰好伤愈后按实战战力计算', () => {
  const injured = { ...fighter(2, 30), injured: 101, combat_power: 40 };
  for (const until of [101, -1, Infinity, NaN]) {
    const d = { ...injured, injured: until };
    expect(
      derive({}, { snapshotAt: 100, candidates: [d] }).change,
    ).toBeUndefined();
    expect(
      derive({}, { snapshotAt: 100, selectedDisciples: [d] }).advice,
    ).toEqual(['pick']);
  }
  expect(
    derive({}, { snapshotAt: 101, candidates: [injured] }).change,
  ).toMatchObject({ add: { id: 2, power: 40 }, expected: 400 });
});

test('缺失等级不猜奖励，缺出击日期、灵潮先手或未知机制不猜伤害', () => {
  expect(
    derive({ my_attacks: undefined }, { member: { attack_day: snapshot.day } })
      .personal,
  ).toBeUndefined();
  expect(derive({ level: undefined, my_attacks: 4 })).toMatchObject({
    stage: { stone: 0, rep: 0 },
    kill: { stone: 0, rep: 0, pills: 1 },
    personal: { stone: 0, rep: 0, pills: 1 },
  });
  for (const report of [
    derive({ my_attacks: 2 }, { member: {} }),
    derive({ kind: 'unknown' }),
    ...[undefined, -1, NaN, Infinity].map((other_attackers) =>
      derive({ kind: 'spirit_tide', other_attackers, attackers: 4 }),
    ),
  ]) {
    expect(report.hit).toBeUndefined();
    expect(report.advice).toEqual(['unavailable']);
  }
});

test('精简战况下机制预览与顾问共用周轮换，已伏诛和周末无余次时不再提示可出击概率', () => {
  const page = (props) => (
    <I18nextProvider i18n={i18n}>
      <AllianceBossPanel {...snapshot} {...props} t={i18n.t.bind(i18n)} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page({ boss: { ...boss, kind: undefined, hp: 499 } }));
    });
    act(() => tree.root.findByType('button').props.onClick());
    const rendered = () => JSON.stringify(tree.toJSON());
    expect(rendered()).toContain('狂血魔尊');
    expect(rendered()).toContain('当前阵容可触发机制增伤 +25%');
    expect(rendered()).toContain('本阵单击 90–110');
    const sunday = '2027-01-03';
    const spent = { day: sunday, member: { attack_day: sunday } };
    act(() => tree.update(page(spent)));
    expect(rendered()).toContain('本周出击次数已用尽');
    expect(rendered()).not.toContain('一击达成率');
    act(() => tree.update(page({ ...spent, boss: { ...boss, hp: 0 } })));
    expect(rendered()).toContain('妖王已伏诛');
    expect(rendered()).not.toContain('还差');
  } finally {
    act(() => tree?.unmount());
  }
});

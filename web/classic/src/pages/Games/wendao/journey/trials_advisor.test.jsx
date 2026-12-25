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
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import zh from '../../../../i18n/locales/zh-CN.json';
import * as advisor from './trials_advisor';
import TrialsAdvisorPanel from './TrialsAdvisorPanel';

// WeeklyRulesOf and TestWeeklyTrialsOpenAfterTheFirstBoss (2026-W45).
const info = {
  companion_max: 2,
  weekly: {
    chest: 'marrow',
    signs: [
      { key: 'iron', hp: 140, dmg: 80 },
      { key: 'fury', hp: 70, dmg: 120 },
      { key: 'horde', hp: 70, dmg: 85, extra: true },
      { key: 'bare', hp: 90, dmg: 90, bare: true },
      { key: 'blessed', hp: 110, dmg: 100, strength: 2, block: 12 },
    ],
  },
};
const weekly = {
  week: '2026-W45',
  chapter: 0,
  cleared: [false, false, false],
  trials: [
    {
      kind: 'combat',
      sign: 'bare',
      enemies: ['slime'],
      hp: 90,
      dmg: 85,
      reward: { stone: 60 },
    },
    {
      kind: 'elite',
      sign: 'iron',
      enemies: ['goblin_chief'],
      hp: 140,
      dmg: 80,
      reward: { stone: 120, ore: 30, rep: 5 },
      pill: 'qi',
    },
    {
      kind: 'boss',
      sign: 'horde',
      enemies: ['slime_king', 'slime'],
      hp: 63,
      dmg: 72,
      reward: { stone: 180, herb: 90, ore: 48, rep: 12 },
      pill: 'break',
    },
  ],
};
const companions = Object.freeze([
  { id: 1, ready: false, realm: 6, layer: 9 },
  { id: 2, ready: true, realm: 1, layer: 9 },
  { id: 9, ready: true, realm: 2, layer: 1 },
  { id: 8, ready: true, realm: 2, layer: 1, damage_pct: 5, hp: 9 },
  { id: 7, ready: true, realm: 2, layer: 2 },
]);
const hero = { weekly, companions };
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

function render(snapshot = hero, rules = info) {
  const view = advisor.trialsAdvisorView({ info: rules, hero: snapshot });
  const panel = (
    <I18nextProvider i18n={i18n}>
      <TrialsAdvisorPanel {...view} />
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(panel);
    else tree = create(panel);
  });
}

const toggle = () => act(() => tree.root.findByType('button').props.onClick());
const text = (node) =>
  typeof node === 'string' ? node : node.children.map(text).join('');

test('W45 keeps the stored enemy scales and group counts and ranks only uncleared stages', () => {
  const report = advisor.deriveTrialsAdvisor({ info, hero });
  expect(report.cleared).toBe(0);
  expect(report.resources).toEqual({ stone: 360, herb: 90, ore: 78, rep: 17 });
  expect(report.pills).toEqual({ qi: 1, break: 1 });
  expect(report.chest).toBe('marrow');
  const [elite, boss, combat] = report.pending;
  expect(elite).toMatchObject({
    number: 2,
    risk: 'medium',
    sign: { key: 'iron', hp: 140, dmg: 80 },
  });
  expect(boss).toMatchObject({
    number: 3,
    risk: 'high',
    sign: { extra: true, hp: 70, dmg: 85 },
    hp: 63,
    dmg: 72,
    finalWave: 2,
  });
  expect(combat).toMatchObject({
    number: 1,
    risk: 'high',
    sign: { bare: true, hp: 90, dmg: 90 },
    hp: 90,
    dmg: 85,
    finalWave: 3,
    team: null,
  });
  expect(elite.team.members.map((d) => d.id)).toEqual([7, 8]);
  expect(elite.team).toMatchObject({ damage: 10, hp: 18 });

  const after = advisor.deriveTrialsAdvisor({
    info: { ...info, companion_max: 1 },
    hero: { ...hero, weekly: { ...weekly, cleared: [false, true, false] } },
  });
  expect(after.cleared).toBe(1);
  expect(after.resources).toEqual({ stone: 240, herb: 90, ore: 48, rep: 12 });
  expect(after.pills).toEqual({ break: 1 });
  expect(after.pending.map((row) => row.number)).toEqual([3, 1]);
  expect(after.pending[0].team.members.map((d) => d.id)).toEqual([7]);
});

test('精简快照保留关卡编号、服务端助战加成和周箱，外出后即时换人', () => {
  const snapshot = {
    ...hero,
    weekly: { ...weekly, trials: [null, weekly.trials[1]] },
    companions: [
      { ...companions[4], name: [0, 0, 0], damage_pct: 6, hp: 10 },
      companions[2],
    ],
  };
  const rules = {
    companion_max: 1,
    weekly: { signs: [{ key: 'iron' }], chest: 'break' },
  };
  render(snapshot, rules);
  toggle();
  const stage = () => text(tree.root.findByType('li'));
  expect(stage()).toContain('第 2 关');
  expect(stage()).toContain('合计伤害 +6% · 生命 +10');
  expect(text(tree.root)).toContain('破境丹 ×1 · 随机灵药 ×1');
  expect(text(tree.root)).not.toContain('本周宝箱已领');
  render(
    {
      ...snapshot,
      companions: [{ ...snapshot.companions[0], ready: false }, companions[2]],
    },
    rules,
  );
  expect(stage()).toContain('助战顺位 #9');
  expect(stage()).toContain('合计伤害 +5% · 生命 +9');
  expect(snapshot.companions[0].ready).toBe(true);
});

test('天助与血月从本周规则取值，开战增益与敌方最终倍率分列', () => {
  const trials = [
    { ...weekly.trials[0], sign: 'blessed', hp: 110, dmg: 95 },
    { ...weekly.trials[1], sign: 'fury', hp: 70, dmg: 120 },
    { ...weekly.trials[2], sign: 'bare', hp: 81, dmg: 76 },
  ];
  const snapshot = { ...hero, weekly: { ...weekly, trials } };
  const { pending } = advisor.deriveTrialsAdvisor({ info, hero: snapshot });
  expect(pending.map((row) => row.risk)).toEqual(['low', 'medium', 'high']);
  expect(pending[0].sign).toMatchObject({
    hp: 110,
    dmg: 100,
    strength: 2,
    block: 12,
  });
  expect(pending[1].sign).toMatchObject({ hp: 70, dmg: 120 });
  render(snapshot);
  toggle();
  const [first, second, last] = tree.root.findAllByType('li').map(text);
  expect(first).toContain('开战力量 +2 · 护体 +12');
  expect(first).toContain('敌方生命 110% · 伤害 95%');
  expect(second).toContain('抢先手');
  expect(last).toContain('孤身应战（不可带助战）');
  expect(last).not.toContain('助战顺位');
});

test('collapsed renders and snapshot changes skip derivation, opening never selects or starts a fight', () => {
  const derive = spyOn(advisor, 'deriveTrialsAdvisor');
  try {
    render();
    const button = tree.root.findByType('button');
    expect(button.props['aria-expanded']).toBe(false);
    render({ ...hero, travel: { region: 0 } });
    expect(derive).toHaveBeenCalledTimes(0);
    toggle();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(button.props['aria-expanded']).toBe(true);
    expect(
      tree.root.findByProps({ id: button.props['aria-controls'] }).props.hidden,
    ).toBe(false);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    expect(text(tree.root)).toContain('结束游历');
    expect(text(tree.root)).toContain('0/3');
    expect(text(tree.root)).toContain('合计伤害 +10% · 生命 +18');
    render({
      ...hero,
      meditation: { region: 1 },
      weekly: { ...weekly, cleared: [true, true, false] },
    });
    expect(text(tree.root)).toContain('2/3');
    expect(text(tree.root)).toContain('离座');
    expect(text(tree.root)).not.toContain('结束游历');
    expect(text(tree.root)).toContain('洗髓丹 ×1 · 随机灵药 ×1');
    expect(text(tree.root)).not.toContain('聚气丹');
    expect(tree.root.findAllByType('li')).toHaveLength(1);
    toggle();
    const calls = derive.mock.calls.length;
    render();
    expect(derive).toHaveBeenCalledTimes(calls);
    expect(tree.root.findAllByType('li')).toHaveLength(0);
  } finally {
    derive.mockRestore();
  }
});

test('three clears have no pending rewards or advice and show the chest as received', () => {
  const done = { ...hero, weekly: { ...weekly, cleared: [true, true, true] } };
  const report = advisor.deriveTrialsAdvisor({ info, hero: done });
  expect(report).toMatchObject({
    complete: true,
    resources: {},
    pills: {},
    pending: [],
  });
  render(done);
  toggle();
  expect(text(tree.root)).toContain('3/3');
  expect(text(tree.root)).toContain('本周宝箱已领');
  expect(text(tree.root)).not.toContain('建议挑战顺序');
  expect(text(tree.root)).not.toContain('剩余首通奖励');
});

test('缺规则表时保留五种天象，关卡倍率、敌群与首通奖励始终取存档', () => {
  for (const rule of info.weekly.signs) {
    const trial = { ...weekly.trials[0], sign: rule.key, hp: 50, dmg: 2000 };
    const report = advisor.deriveTrialsAdvisor({
      hero: { ...hero, weekly: { ...weekly, trials: [trial] } },
      info: { companion_max: 1 },
    });
    const [stage] = report.pending;
    expect(stage.sign).toMatchObject(rule);
    expect(stage).toMatchObject({ hp: 50, dmg: 2000, finalWave: 3 });
    expect(stage.team === null).toBe(rule.key === 'bare');
    expect(report.resources).toEqual({ stone: 60 });
    expect(report.partial).toBe(true);
  }
  const trial = advisor.trialCardData(
    { kind: 'combat', sign: 'blessed', hp: 49, dmg: 2001 },
    [{ key: 'blessed', hp: 112, dmg: 105, strength: 3, block: 14 }],
  );
  expect(trial).toMatchObject({
    hp: null,
    dmg: null,
    sign: { hp: 112, dmg: 105, strength: 3, block: 14 },
  });
});

test('首通奖励逐项汇总，超出安全整数的资源不报小计，周箱只算一次', () => {
  const trials = [
    { ...weekly.trials[0], reward: { stone: Number.MAX_SAFE_INTEGER, rep: 4 } },
    { ...weekly.trials[1], reward: { stone: 1, ore: 6 } },
    { ...weekly.trials[2], reward: undefined, pill: 'qi' },
  ];
  const snapshot = { ...hero, weekly: { ...weekly, trials } };
  const report = advisor.deriveTrialsAdvisor({ hero: snapshot, info });
  expect(report.resources).toEqual({ rep: 4, ore: 6 });
  expect(report.pills).toEqual({ qi: 2 });
  expect(report.partial).toBe(true);
  render(snapshot);
  toggle();
  const output = text(tree.root);
  expect(output).toContain('聚气丹 ×2');
  expect(output.split('洗髓丹 ×1 · 随机灵药 ×1')).toHaveLength(2);
  expect(output).not.toContain('灵石 ×');
});

test('超大快照只处理三关和每关前三组，名单尾部的最强道友仍可入选', () => {
  const count = 20000;
  const trials = Array(count).fill(weekly.trials[2]);
  trials[0] = {
    ...weekly.trials[0],
    enemies: Array(count).fill('slime'),
    sign: 'horde',
  };
  trials[1] = weekly.trials[1];
  const roster = Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    ready: true,
    realm: 2,
    layer: 4,
  }));
  roster[count - 1].realm = 6;
  roster[count - 2].ready = false;
  roster[count - 2].realm = 6;
  const rules = {
    ...info,
    companion_max: count,
    weekly: {
      chest: 'marrow',
      signs: [...Array(count).fill(null), { key: 'iron', bare: true }],
    },
  };
  const report = advisor.deriveTrialsAdvisor({
    info: { journey: rules },
    hero: {
      companions: roster,
      weekly: { ...weekly, trials, cleared: Array(count).fill(false) },
    },
  });
  expect(report.stages).toHaveLength(3);
  expect(report.stages[0].finalWave).toBe(9);
  expect(report.resources).toEqual({ stone: 360, herb: 90, ore: 78, rep: 17 });
  const first = report.pending.find((stage) => stage.number === 1);
  expect(first.team.members.map((d) => d.id)).toEqual([count, 1]);
  expect(first.team).toMatchObject({ damage: 14, hp: 26 });
  expect(report.pending.find((stage) => stage.number === 2).team).toBeNull();
  expect(advisor.trialCompanions(roster)).toHaveLength(12);
});

test('只有编号与就绪状态的弟子仍可助战，缺失境界时不虚报加成', () => {
  const snapshot = {
    ...hero,
    companions: [
      { id: 7, ready: true },
      { id: 8, ready: false },
    ],
  };
  render(snapshot);
  toggle();
  const stage = text(
    tree.root.findByProps({ 'data-testid': 'trials-advisor-stage-2' }),
  );
  expect(stage).toContain('助战顺位 #7');
  expect(stage).not.toContain('合计伤害');
  expect(stage).not.toContain('#8');
});

test('locked, partial and invalid snapshots neither leak unknown keys nor infer clears or duplicate teams', () => {
  expect(advisor.deriveTrialsAdvisor(null)).toBeNull();
  render(null, null);
  expect(tree.toJSON()).toBeNull();
  render({ weekly: { unlocked: false } });
  expect(tree.toJSON()).toBeNull();
  render({ weekly: {} }, null);
  toggle();
  expect(text(tree.root)).toContain('部分记录缺失');
  render({ weekly: { ...weekly, trials: [weekly.trials[0]] } }, {});
  expect(text(tree.root)).toContain('孤身应战');
  expect(text(tree.root)).not.toContain('已领');

  const rules = {
    ...info,
    weekly: {
      signs: [null, { key: 'constructor', bare: true, dmg: Infinity, hp: -2 }],
      chest: '__proto__',
    },
  };
  const broken = {
    weekly: {
      trials: [
        {
          kind: 'combat',
          sign: 'constructor',
          enemies: {},
          hp: 1.25,
          dmg: NaN,
          reward: { stone: -1, herb: 2.5, ore: Infinity, rep: 1 },
          pill: '__proto__',
        },
        { kind: 'elite', sign: 'future', hp: -1, dmg: Infinity },
        null,
      ],
      cleared: [false, false, 'yes', true],
    },
    companions: [
      null,
      { ...companions[1], ready: 'true' },
      { ...companions[2], id: -1 },
      { ...companions[3], realm: NaN },
      { ...companions[3], layer: 1.5 },
      { ...companions[4], name: {}, hp: NaN, damage_pct: Infinity },
      companions[4],
    ],
  };
  const report = advisor.deriveTrialsAdvisor({ hero: broken, info: rules });
  expect(report).toMatchObject({
    cleared: 0,
    partial: true,
    resources: { rep: 1 },
    pills: {},
    chest: null,
  });
  expect(report.stages[0].sign.bare).toBe(true);
  expect(report.pending.find((row) => row.number === 1).team).toBeNull();
  const team = report.pending.find((row) => row.number === 2).team;
  expect(team.members.map((d) => d.id)).toEqual([7]);
  expect(team).toMatchObject({ damage: 5, hp: 9 });
  render(broken, rules);
  expect(text(tree.root)).toContain('未知天象');
  expect(text(tree.root)).not.toMatch(
    /NaN|undefined|Infinity|constructor|__proto__|future|\{\{/,
  );
  for (const max of [0, -1, 1.5, NaN, Infinity, undefined]) {
    render(broken, { ...rules, companion_max: max });
    expect(text(tree.root)).toContain('暂无可推荐');
    expect(text(tree.root)).not.toContain('助战顺位');
  }
});

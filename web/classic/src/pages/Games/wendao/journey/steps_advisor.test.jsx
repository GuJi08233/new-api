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
import StepsAdvisorPanel from './StepsAdvisorPanel';
import * as advisor from './steps_advisor';
import {
  deriveStepsAdvisor,
  stepsAdvisorView,
  stepsProgress,
} from './steps_advisor';

const i18n = i18next.createInstance();
let tree;
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh } });
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

// First fifteen rows from wendao.Steps(), without reimplementing StepOf.
const steps = [
  ['combat', ['treant', 'viper'], 128, 102, 24000, 2100, 640, 640],
  ['combat', ['nether_hound', 'nether_hound'], 131, 104, 24000, 2200, 680, 680],
  ['combat', ['fox_guard', 'hungry_ghost'], 134, 106, 24000, 2300, 720, 720],
  ['combat', ['abyss_guard', 'void_walker'], 137, 108, 24000, 2400, 760, 760],
  ['elite', ['lich'], 150, 120, 60000, 5000, 1600, 1600, 40, 'break'],
  ['combat', ['crystal_golem'], 143, 112, 24000, 2600, 840, 840],
  ['combat', ['treant', 'fox_guard'], 146, 114, 24000, 2700, 880, 880],
  ['combat', ['hungry_ghost', 'soul_eater'], 149, 116, 24000, 2800, 920, 920],
  ['combat', ['treant', 'viper'], 152, 118, 24000, 2900, 960, 960],
  ['boss', ['flame_lord'], 120, 95, 150000, 9000, 3000, 3000, 100, 'marrow'],
  ['combat', ['fox_guard', 'hungry_ghost'], 158, 122, 24000, 3100, 1040, 1040],
  ['combat', ['abyss_guard', 'void_walker'], 161, 124, 24000, 3200, 1080, 1080],
  ['combat', ['soul_eater', 'viper'], 164, 126, 24000, 3300, 1120, 1120],
  ['combat', ['crystal_golem'], 167, 128, 24000, 3400, 1160, 1160],
  ['elite', ['bear'], 180, 140, 60000, 7000, 2400, 2400, 40, 'break'],
].map(([kind, enemies, hp, dmg, exp, stone, herb, ore, rep, pill], i) => ({
  step: i + 1,
  kind,
  enemies,
  hp,
  dmg,
  exp,
  reward: { stone, herb, ore, rep },
  pill,
}));
const info = { steps, companion_max: 2 };
const hero = { steps_open: true, steps: 3 };
const companions = [
  { id: 1, ready: false, realm: 6, layer: 9, outpost: 1 },
  { id: 9, ready: true, realm: 2, layer: 8 },
  { id: 8, ready: true, realm: 2, layer: 9 },
  { id: 7, ready: true, realm: 2, layer: 9, name: [0, 1, -1] },
  { id: 4, ready: true, realm: 3, layer: 1, damage_pct: 6, hp: 11 },
];

function page(snapshot) {
  return (
    <I18nextProvider i18n={i18n}>
      <StepsAdvisorPanel {...stepsAdvisorView(snapshot)} />
    </I18nextProvider>
  );
}

function open(snapshot) {
  act(() => {
    tree = create(page(snapshot));
  });
  act(() => tree.root.findByType('button').props.onClick());
}

const text = (node) =>
  typeof node === 'string' ? node : node.children.map(text).join('');

test('路线从下一阶起按距离排列，两段累计包含各自终点且不重复计已领奖励', () => {
  const before = structuredClone(info);
  const report = deriveStepsAdvisor({ info, hero });
  expect(report.route).toMatchObject([
    {
      step: 4,
      distance: 1,
      enemies: ['abyss_guard', 'void_walker'],
      hp: 137,
      dmg: 108,
    },
    {
      step: 5,
      distance: 2,
      kind: 'elite',
      enemies: ['lich'],
      hp: 150,
      dmg: 120,
    },
    {
      step: 10,
      distance: 7,
      kind: 'boss',
      enemies: ['flame_lord'],
      hp: 120,
      dmg: 95,
    },
  ]);
  expect(report.toBoss).toEqual({
    step: 10,
    exp: 330000,
    stone: 27400,
    herb: 8960,
    ore: 8960,
    rep: 140,
    pills: { break: 1, marrow: 1 },
    partial: false,
  });
  expect(report.remaining).toEqual({
    exp: 486000,
    stone: 47400,
    herb: 15760,
    ore: 15760,
    rep: 180,
    pills: { break: 2, marrow: 1 },
    partial: false,
  });
  expect(info).toEqual(before);
});

test('跨过强敌后先遇首领，紧邻的关键阶只列一次，余下丹药单独累计', () => {
  const report = deriveStepsAdvisor({ info, hero: { ...hero, steps: 9 } });
  expect(report.route.map(({ step, distance }) => [step, distance])).toEqual([
    [10, 1],
    [15, 6],
  ]);
  expect(report.toBoss.pills).toEqual({ marrow: 1 });
  expect(report.remaining.pills).toEqual({ marrow: 1, break: 1 });
  expect(report.toBoss.exp).toBe(150000);
  expect(report.remaining.exp).toBe(306000);
});

test('精简快照按下发的阶型、倍率和奖励计算，不推算缺失的整十级或丹药', () => {
  const input = {
    info: {
      steps: [
        {
          step: 1,
          kind: 'boss',
          hp: 103,
          dmg: 81,
          enemies: ['bear', 'bear'],
          reward: { rep: 3 },
          exp: 4,
        },
        { step: 2, kind: 'elite', reward: { ore: 7 }, exp: 2, pill: 'qi' },
      ],
    },
    hero: { steps_open: true, steps: 0 },
  };
  const report = deriveStepsAdvisor(input);
  expect(report.route[0]).toMatchObject({
    hp: 103,
    dmg: 81,
    enemies: ['bear', 'bear'],
  });
  expect(report.toBoss).toMatchObject({ step: 1, exp: 4, rep: 3, pills: {} });
  expect(report.remaining).toMatchObject({
    ore: 7,
    herb: 0,
    exp: 6,
    pills: { qi: 1 },
  });
  input.hero.steps = 1;
  expect(deriveStepsAdvisor(input).toBoss).toBeNull();
});

test('只推荐 ready 的弟子，依境界、层数、编号排序，遵守上限且不修改原队列', () => {
  const before = structuredClone(companions);
  const snapshot = { info, hero: { ...hero, companions } };
  const report = deriveStepsAdvisor(snapshot);
  expect(report.team.map((d) => d.id)).toEqual([4, 7]);
  expect(report.bonus).toEqual({ damage: 11, hp: 20 });
  expect(companions).toEqual(before);
  const unavailable = companions.map((d) =>
    d.id === 4 ? { ...d, ready: false } : d,
  );
  expect(
    deriveStepsAdvisor({
      info: { ...info, companion_max: 1 },
      hero: { ...hero, companions: unavailable },
    }).team.map((d) => d.id),
  ).toEqual([7]);
  for (const cap of [undefined, -1, 0, 1.5, NaN, Infinity]) {
    expect(
      deriveStepsAdvisor({
        info: { steps, companion_max: cap },
        hero: snapshot.hero,
      }).team,
    ).toEqual([]);
  }
});

test('折叠不派生，展开显示准确倍率、区间总额和助战顺位，收起后继续跳过计算', () => {
  const derive = spyOn(advisor, 'deriveStepsAdvisor');
  try {
    act(() => {
      tree = create(page({ info, hero }));
    });
    act(() => tree.update(page({ info, hero: { ...hero, companions } })));
    const toggle = tree.root.findByType('button');
    expect(toggle.props.type).toBe('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    const body = tree.root.findByProps({ id: toggle.props['aria-controls'] });
    expect(body.props.hidden).toBe(true);
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(body.props.hidden).toBe(false);
    expect(toggle.props['aria-expanded']).toBe(true);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    const report = text(body);
    for (const value of [
      '已登 3 / 15 级',
      '还差 2 级',
      '还差 7 级',
      '白骨尊者的心魔',
      '生命 ×150% · 伤害 ×120%',
      '赤炎魔君的心魔',
      '至首领（第 10 级）',
      '至登顶（第 15 级）',
      '330,000',
      '486,000',
      '破境丹×1×2',
      '洗髓丹×1×1',
      '#4',
      '伤害 +11% · 生命 +20',
    ])
      expect(report).toContain(value);
    act(() => toggle.props.onClick());
    act(() => tree.update(page({ info, hero: { ...hero, steps: 9 } })));
    expect(body.props.hidden).toBe(true);
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(2);
    expect(text(body)).toContain('150,000');
    expect(text(body)).not.toContain('330,000');
  } finally {
    derive.mockRestore();
  }
});

test('游历与打坐提示随快照切换，50/50 时只显示登顶状态', () => {
  open({ info, hero: { ...hero, travel: {} } });
  expect(text(tree.root)).toContain('正在游历');
  act(() => tree.update(page({ info, hero: { ...hero, meditation: {} } })));
  expect(text(tree.root)).not.toContain('正在游历');
  expect(text(tree.root)).toContain('正在打坐');
  const full = Array.from({ length: 50 }, (_, i) => ({
    step: i + 1,
    kind: 'combat',
  }));
  act(() =>
    tree.update(page({ info: { steps: full }, hero: { ...hero, steps: 50 } })),
  );
  expect(text(tree.root)).toContain('已登顶 50 / 50');
  expect(tree.root.findAllByType('table')).toHaveLength(0);
  expect(tree.root.findAllByType('ol')).toHaveLength(0);
});

test('缺失、锁定、空阶表、坏行和异常进度不误判为登顶或显示可登阶路线', () => {
  expect(deriveStepsAdvisor(null).status).toBe('locked');
  open(null);
  expect(text(tree.root)).toContain('第五章');
  for (const snapshot of [
    { hero, info: null },
    ...[
      [],
      null,
      {},
      [null],
      [{ step: 1, kind: 'constructor' }],
      [steps[1]],
      new Array(2),
    ].map((steps) => ({ info: { steps }, hero: { ...hero, steps: 0 } })),
    ...[undefined, null, -1, 16, '3', 2.5, NaN, Infinity].map((steps) => ({
      info,
      hero: { ...hero, steps },
    })),
  ]) {
    act(() => tree.update(page(snapshot)));
    expect(text(tree.root)).toContain('请刷新');
    expect(text(tree.root)).not.toMatch(/NaN|undefined|Infinity|已登顶/);
    expect(tree.root.findAllByType('table')).toHaveLength(0);
  }
});

test('缺省部分奖励与异常数字只汇总有效字段，坏档不会显示非法数值或重复弟子', () => {
  const input = {
    info: {
      companion_max: 2,
      steps: [
        {
          step: 1,
          kind: 'elite',
          exp: 33,
          enemies: ['constructor', null],
          hp: NaN,
          dmg: Infinity,
          pill: 'constructor',
        },
        {
          step: 2,
          kind: 'boss',
          exp: -1,
          reward: { stone: -2, herb: Infinity, ore: 3.5, rep: 8 },
          pill: 'marrow',
        },
      ],
    },
    hero: {
      steps_open: true,
      steps: 0,
      companions: [
        null,
        { ...companions[0], ready: 'true' },
        { id: NaN },
        { ...companions[1], realm: Infinity },
        { ...companions[4], damage_pct: NaN, name: {} },
        companions[4],
      ],
    },
  };
  const report = deriveStepsAdvisor(input);
  expect(report.remaining).toEqual({
    partial: true,
    stone: 0,
    herb: 0,
    ore: 0,
    rep: 8,
    exp: 33,
    pills: { marrow: 1 },
  });
  expect(report.team.map((d) => d.id)).toEqual([4]);
  open(input);
  expect(text(tree.root)).toContain('仅汇总已知数值');
  expect(text(tree.root)).not.toMatch(
    /NaN|undefined|Infinity|constructor|\{\{/,
  );
  act(() =>
    tree.update(
      page({
        info: { steps: [steps[0]] },
        hero: { steps: 0, steps_open: true },
      }),
    ),
  );
  expect(text(tree.root)).toContain('独自登阶');
  expect(text(tree.root)).not.toMatch(/NaN|undefined|Infinity/);
});

test('超出五十级的快照在扫描前安全降级，精简快照不伪报五十级登顶', () => {
  const oversized = Array.from({ length: 100_000 }, (_, i) => ({
    step: i + 1,
    kind: 'combat',
  }));
  expect(stepsProgress({ steps: oversized, stepsOpen: true, cleared: 0 })).toBe(
    'unavailable',
  );
  const compact = steps.slice(0, 2).map((row) => ({ ...row }));
  expect(
    stepsProgress({ steps: compact, stepsOpen: true, cleared: compact.length }),
  ).toBe('ready');
  expect(
    deriveStepsAdvisor({
      info: { steps: compact, companion_max: 2 },
      hero: { steps_open: true, steps: compact.length },
    }).status,
  ).toBe('ready');
});

test('助战上限与境界字段越界时降级为安全的空推荐', () => {
  const input = {
    info: { steps, companion_max: 3 },
    hero: {
      steps_open: true,
      steps: 0,
      companions: [
        { id: 1, ready: true, realm: 7, layer: 9 },
        { id: 2, ready: true, realm: 6, layer: 10 },
        { id: 3, ready: true, realm: 6, layer: 9 },
      ],
    },
  };
  const report = deriveStepsAdvisor(input);
  expect(report.max).toBe(0);
  expect(report.team).toEqual([]);
  input.info.companion_max = 2;
  expect(deriveStepsAdvisor(input).team.map((d) => d.id)).toEqual([3]);
});

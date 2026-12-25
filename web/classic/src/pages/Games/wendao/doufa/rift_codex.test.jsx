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
import { afterEach, beforeAll, expect, test } from 'bun:test';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import RiftCodexPanel from './RiftCodexPanel';
import {
  deriveRiftCodex,
  simulateRiftLoot,
  previewRiftBuild,
  riftCoinTier,
  riftSimulation,
} from './rift_codex';
import { content } from './engine';

const i18n = i18next.createInstance();
let renderer;

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN },
    interpolation: { escapeValue: false },
  });
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = null;
});

const textOf = (node) =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');

test('静态表与 RiftLootOf 对齐，包含全部二十项祝福和四档劫数', () => {
  const report = deriveRiftCodex({
    classId: 'warrior',
    floors: 2,
    cleared: 9,
    history: null,
  });
  expect(report.blessings).toHaveLength(20);
  expect(report.classInfo).toMatchObject({
    hp: 140,
    mp: 70,
    speed: 225,
    weapons: ['sword', 'talisman'],
    skill: { kind: 'quake', cost: 30, cooldown: 300, damage: 34 },
  });
  expect(report.categories.map((item) => item.count)).toEqual([6, 4, 3, 2, 5]);
  expect(
    report.simulation.byTribulation.map(({ stone, herb, ore }) => [
      stone,
      herb,
      ore,
    ]),
  ).toEqual([
    [408, 145, 147],
    [489, 174, 176],
    [571, 203, 205],
    [652, 232, 235],
  ]);
  expect(simulateRiftLoot(9, 2, 3)).toMatchObject({
    stone: 652,
    herb: 232,
    ore: 235,
  });
});

test('坏档、未知 ID 和空历史只产生有限的可渲染结果', () => {
  const report = deriveRiftCodex({
    classId: 'not-a-class',
    history: [
      null,
      { class: 'lost', floor: 'x' },
      { class: 'mage', floor: 2, won: true },
    ],
    floors: NaN,
    cleared: Infinity,
    tribulation: 99,
  });
  expect(report.classId).toBe('warrior');
  expect(report.history.records).toBe(1);
  expect(
    report.simulation.byTribulation.every((row) =>
      [row.stone, row.herb, row.ore].every(Number.isFinite),
    ),
  ).toBe(true);
  expect(JSON.stringify(report)).not.toMatch(/NaN|undefined/);
});

test('折叠时不渲染重型内容，展开后显示图鉴、模拟器和复盘', () => {
  act(() => {
    renderer = create(
      <I18nextProvider i18n={i18n}>
        <RiftCodexPanel
          classId='ranger'
          history={[
            { class: 'ranger', floor: 3, cleared: 9, won: true },
            { class: 'ranger', floor: 1, cleared: 3, won: false },
          ]}
        />
      </I18nextProvider>,
    );
  });
  const root = renderer.root;
  const toggle = root.findByProps({ 'data-testid': 'rift-codex-toggle' });
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(root.findAllByType('article')).toHaveLength(0);
  act(() => toggle.props.onClick());
  expect(toggle.props['aria-expanded']).toBe(true);
  expect(root.findAllByType('article')).toHaveLength(23);
  expect(textOf(root)).toContain('祝福图鉴');
  expect(textOf(root)).toContain('道韵与每种宗门材料');
  expect(textOf(root)).toContain('劫数不加成');
  expect(textOf(root)).not.toMatch(
    /RiftLootOf|jade_barrier|wind|thunder|sword|vital/,
  );
  act(() =>
    root
      .findByProps({ 'data-testid': 'rift-codex-category-shield' })
      .props.onClick(),
  );
  expect(root.findAllByProps({ 'data-category': 'shield' })).toHaveLength(3);
});

test('当前重数与已打通重数分别处理，四档敌人倍率和道韵只取整一次', () => {
  const run = { cls: 'mage', floor: 3, cleared: 9, tribulation: 2 };
  const report = deriveRiftCodex({ run });
  expect(report.classId).toBe('mage');
  expect(report.simulation).toMatchObject({
    floors: 2,
    cleared: 9,
    tribulation: 2,
    reachable: true,
  });
  expect(report.simulation.byTribulation[2]).toEqual(simulateRiftLoot(run));
  expect(simulateRiftLoot({ run, floors: 2 })).toEqual(simulateRiftLoot(run));
  expect(
    report.simulation.byTribulation.map(({ hpPct, dmgPct, crystals }) => [
      hpPct,
      dmgPct,
      crystals,
    ]),
  ).toEqual([
    [160, 124, 42],
    [175, 136, 50],
    [190, 148, 58],
    [205, 160, 67],
  ]);
  expect(simulateRiftLoot(1, 0, 9)).toMatchObject({
    tribulation: 3,
    stone: 19,
    herb: 8,
    ore: 4,
    crystals: 3,
  });
  expect(simulateRiftLoot(0, 0, -1)).toMatchObject({
    stone: 0,
    herb: 0,
    ore: 0,
    crystals: 0,
    hpPct: 100,
    dmgPct: 100,
  });
  expect(simulateRiftLoot(30, 29, 2)).toMatchObject({
    hpPct: 1000,
    dmgPct: 472,
  });
  expect(simulateRiftLoot(73, 72, 3)).toMatchObject({
    hpPct: 1000,
    dmgPct: 1000,
  });
  expect(simulateRiftLoot(2147483647, 2147483646, 3)).toMatchObject({
    stone: 556627761062,
    herb: 188978560856,
    ore: 216466351521,
    crystals: 48103633673,
  });
});

test('七步不等于七场战斗，首战和每位首领必须取胜', () => {
  for (const [floors, min, max] of [
    [0, 0, 6],
    [1, 2, 13],
    [5, 6, 41],
  ]) {
    for (const cleared of [min, max]) {
      expect(riftSimulation(cleared, floors, 0).reachable).toBe(true);
    }
    for (const cleared of [min - 1, max + 1]) {
      expect(riftSimulation(cleared, floors, 0).reachable).toBe(false);
    }
  }
});

test('游戏币按已打通重数取最高可达档，残缺和错误配置不承诺奖励', () => {
  const tiers = [
    { score: 1, coins: 0.29 },
    { score: 3, coins: 2.25 },
  ];
  expect([0, 1, 2, 3, 100].map((n) => riftCoinTier(n, tiers))).toEqual([
    0, 0.29, 0.29, 2.25, 2.25,
  ]);
  for (const bad of [
    undefined,
    {},
    [],
    [null],
    [...tiers].reverse(),
    [{ score: 3, coins: 0.345 }],
    [{ score: 1, coins: Infinity }],
  ]) {
    expect(riftCoinTier(3, bad)).toBeNull();
  }
});

test('四系羁绊按不同祝福计数，三件效果替换两件效果，额外治疗仅计胜场', () => {
  const ids = ['vigor', 'vigor', 'aegis', 'missing', '__proto__', null];
  const duo = previewRiftBuild(ids);
  expect(duo.mods).toEqual({ vigor: 55, ward: 2 });
  expect(duo.roomHealPct).toBe(8);
  expect(duo.synergies[2]).toMatchObject({ count: 2, tier: 1, next_need: 1 });
  const trio = previewRiftBuild([...ids, 'jade_barrier']);
  expect(trio.mods).toEqual({ vigor: 90, ward: 5 });
  expect(trio.roomHealPct).toBe(15);
  const all = previewRiftBuild(content.blessings.map((item) => item.id));
  expect(
    all.synergies.map(({ tag, tier, next_need }) => [tag, tier, next_need]),
  ).toEqual([
    ['sword', 2, 0],
    ['thunder', 2, 0],
    ['vital', 2, 0],
    ['wind', 2, 0],
  ]);
  expect(all.mods).toEqual({
    damage: 80,
    speed: 63,
    haste: 38,
    pierce: 5,
    regen: 155,
    vigor: 110,
    dodge: 80,
    focus: 80,
    reach: 65,
    ward: 5,
  });
  for (const { id, mods } of content.blessings) {
    expect(previewRiftBuild([id]).mods, id).toEqual(mods);
  }
});

test('坏数值与未知词条安全降级，超长列表只保留已知祝福和最新五局', () => {
  for (const value of [
    -1,
    1.5,
    '3',
    NaN,
    Infinity,
    -Infinity,
    2 ** 53,
    { toString: null },
  ]) {
    const report = deriveRiftCodex({
      classId: value,
      simulation: { floors: value, cleared: value, tribulation: value },
    });
    expect(report.classId).toBe('warrior');
    expect(report.simulation).toMatchObject({
      floors: 0,
      cleared: 0,
      tribulation: 0,
    });
    expect(report.simulation.byTribulation[0].stone).toBe(0);
    expect(riftSimulation(value, value, value).reachable).toBe(false);
  }
  const ids = new Array(50000).fill('missing');
  ids[0] = 'edge';
  ids[49999] = 'reach';
  expect(previewRiftBuild(ids).mods).toEqual({ damage: 32, reach: 25 });
  const history = new Array(50000).fill({ class: 'mage', floor: 1, at: 10 });
  history[0] = { class: 'mage', floor: 20, at: 1 };
  history[49999] = { cls: 'ranger', floor: 5, at: 30 };
  const report = deriveRiftCodex({
    history,
    curses: ids,
    modifiers: ids,
    tribulation: ids,
  });
  expect(report.history).toMatchObject({ records: 5, losses: 4, maxFloor: 5 });
  expect(report.simulation.tribulation).toBe(0);
  expect(report.blessings).toHaveLength(20);
  expect(deriveRiftCodex(null).history.records).toBe(0);
});

test('精简战报按到达重数复原胜负，放弃不算胜，缺字段不猜测首领战', () => {
  const history = [
    { class: 'mage', floor: 2 },
    { class: 'mage', floor: 3, abandoned: true },
    { cls: 'mage', floor: 1, cleared: 6 },
    { cls: 'ranger', floor: 1 },
    { cls: 'ranger', floor: 1, cleared: 2 },
    { class: 'mage', floor: 4, at: 0 },
    { class: 'mage', floor: 99, crystals: -1, at: 8 },
  ];
  const report = deriveRiftCodex({ history });
  expect(report.history.rows[1]).toEqual({
    classId: 'mage',
    attempts: 3,
    wins: 1,
    winRate: 33.3,
    avgFloor: 2,
  });
  expect(report.history.maxFloor).toBe(3);
  expect(report.history.bottleneck).toEqual({ kind: 'rooms', count: 2 });
  expect(
    deriveRiftCodex({ history: [history[2]] }).history.bottleneck.kind,
  ).toBe('boss');
  const { core, avoid } = report.recommendation;
  expect(core.every((boon) => boon.mods.ward || boon.mods.vigor)).toBe(true);
  expect(avoid.some((boon) => core.includes(boon))).toBe(false);
});

test('试算可编辑且不显示无效组合的收益，更新战报保留输入与键盘语义', () => {
  const tiers = [
    { score: 1, coins: 0.5 },
    { score: 3, coins: 2 },
  ];
  const page = (history) => (
    <I18nextProvider i18n={i18n}>
      <RiftCodexPanel history={history} classId='mage' tiers={tiers} />
    </I18nextProvider>
  );
  act(() => {
    renderer = create(page());
  });
  const root = renderer.root;
  const toggle = root.findByType('button');
  expect(
    root.findByProps({ id: toggle.props['aria-controls'] }).props.hidden,
  ).toBe(true);
  act(() => toggle.props.onClick());
  const [floors, cleared] = root.findAllByType('input');
  const change = (field, value) =>
    act(() => field.props.onChange({ target: { value } }));
  const preview = () =>
    textOf(root.findByProps({ className: 'wd-rift-codex-loot-preview' }));
  change(floors, '2');
  for (const invalid of ['', '-1', '3.5', '1e99', '2147483648']) {
    change(cleared, invalid);
    expect(cleared.props['aria-invalid']).toBe(true);
    expect(preview()).not.toContain('灵石');
  }
  change(cleared, '2');
  expect(preview()).toContain('3–20');
  change(cleared, '9');
  const rows = root
    .findByProps({ className: 'wd-rift-codex-loot-table' })
    .findAllByType('button');
  expect(rows).toHaveLength(4);
  act(() => rows[3].props.onClick({ currentTarget: { value: '3' } }));
  expect(rows[3].props['aria-pressed']).toBe(true);
  expect(preview()).toContain('灵石 652');
  expect(preview()).toContain('道韵 +67');
  expect(preview()).toContain('游戏币档位 0.5');
  act(() => renderer.update(page([{ class: 'mage', floor: 2 }])));
  expect(preview()).toContain('灵石 652');
  expect(root.findByType('select').props.value).toBe(3);
  expect(textOf(root)).toContain('灵莲 · 太虚凝神 · 凝神');
  expect(root.findAllByProps({ role: 'row' })).toHaveLength(0);
  const ids = root
    .findAll((node) => typeof node.type === 'string' && !!node.props.id)
    .map((node) => node.props.id);
  expect(new Set(ids).size).toBe(ids.length);
});

test.each(['en', 'fr', 'ja', 'ru', 'vi', 'zh-CN', 'zh-TW'])(
  '图鉴实际渲染使用 %s 的法宝、祝福、羁绊与开局建议',
  async (lang) => {
    const resources = await import(`../../../../i18n/locales/${lang}.json`);
    const locale = i18next.createInstance();
    await locale.init({
      lng: lang,
      fallbackLng: false,
      resources: { [lang]: resources.default },
      interpolation: { escapeValue: false },
    });
    act(() => {
      renderer = create(
        <I18nextProvider i18n={locale}>
          <RiftCodexPanel
            classId='warrior'
            history={[{ class: 'warrior', floor: 2, cleared: 5 }]}
          />
        </I18nextProvider>,
      );
    });
    act(() => renderer.root.findByType('button').props.onClick());
    const text = textOf(renderer.root);
    expect(text).not.toMatch(
      /wendao\.|[{}]|RiftLootOf|jade_barrier|talisman|\b(?:warrior|quake|wind|sword|vital|thunder)\b/,
    );
    expect(text).toContain(locale.t('玄玉护体'));
    expect(text).toContain(locale.t('wendao.riftSynergy.vital'));
    if (lang === 'ja') {
      expect(text).not.toMatch(/[a-z]/i);
    } else if (!lang.startsWith('zh-')) {
      expect(text).not.toMatch(/\p{Script=Han}/u);
    }
  },
);

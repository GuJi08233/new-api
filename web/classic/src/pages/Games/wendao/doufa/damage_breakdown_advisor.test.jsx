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
import { beforeAll, expect, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import DoufaPractice from './index';
import Fight from './Fight';
import DamageBreakdown from './DamageBreakdown';
import DamageBreakdownAdvisorPanel from './DamageBreakdownAdvisorPanel';
import { deriveDamageBreakdownAdvisor as diagnose } from './damage_breakdown_advisor';

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

const run = Object.freeze({
  weaponDmg: 18,
  skillDmg: 34,
  beastDmg: 52,
  dealt: 104,
  hits: 3,
  kills: 1,
  maxHit: 52,
});

test('沿用拆解图的累计舍入，按实际伤害判定主力和低于一半的来源', () => {
  const report = diagnose(run);
  expect(report.sources).toEqual([
    { id: 'weapon', damage: 18, pct: 17 },
    { id: 'skill', damage: 34, pct: 33 },
    { id: 'beast', damage: 52, pct: 50 },
  ]);
  expect(report.leaders).toEqual([report.sources[2]]);
  expect(report.weak).toEqual([report.sources[0]]);
  const equal = diagnose({ weaponDmg: 1, skillDmg: 1, beastDmg: 1 });
  expect(equal.sources.map((s) => s.pct)).toEqual([33, 34, 33]);
  expect(equal.leaders).toEqual(equal.sources);
  expect(equal.weak).toEqual([]);
  const close = diagnose({ weaponDmg: 1001, skillDmg: 1000, beastDmg: 0 });
  expect(close.sources.map((s) => s.pct)).toEqual([50, 50, 0]);
  expect(close.leaders.map((s) => s.id)).toEqual(['weapon']);
});

test('安全整数上界附近的两条占比分界线不提前进位', () => {
  const weaponDmg = 945755921747804;
  const throughSkill = 4638707616191610;
  const report = diagnose({
    weaponDmg,
    skillDmg: throughSkill - weaponDmg,
    beastDmg: Number.MAX_SAFE_INTEGER - throughSkill,
  });
  // 两个累计占比分别略低于 10.5% 和 51.5%。
  expect(report.sources.map((s) => s.pct)).toEqual([10, 41, 49]);
});

test('单一实际伤害来源和未命中的输出手段可同时存在', () => {
  for (const id of ['weapon', 'skill', 'beast']) {
    const report = diagnose({
      weaponDmg: 0,
      skillDmg: 0,
      beastDmg: 0,
      [id + 'Dmg']: 80,
    });
    expect(report.singleSource).toBe(true);
    expect(report.leaders).toEqual([{ id, damage: 80, pct: 100 }]);
    expect(report.weak.map((s) => s.id)).toEqual(
      ['weapon', 'skill'].filter((source) => source !== id),
    );
  }
  expect(diagnose(run).singleSource).toBe(false);
});

test('不将未出战的灵兽、护体法术或恰好达到一半的来源误报为短板', () => {
  const solo = { weaponDmg: 80, skillDmg: 0, beastDmg: 0 };
  expect(diagnose({ ...solo, skillKind: 'lotus_ward' })).toMatchObject({
    singleSource: true,
    weak: [],
  });
  expect(diagnose(solo).weak).toEqual([{ id: 'skill', damage: 0, pct: 0 }]);
  expect(diagnose({ ...solo, skillDmg: 40 }).weak).toEqual([]);
  expect(
    diagnose({ ...solo, skillDmg: 10, beastDmg: 10 }).weak.map((s) => s.id),
  ).toEqual(['skill', 'beast']);
});

test('溢出仅给上限，同时受每次致命一击和每次有效命中的约束', () => {
  expect(diagnose(run).overkillLimit).toBe(51);
  expect(diagnose({ ...run, kills: 2 }).overkillLimit).toBe(101);
  expect(diagnose({ ...run, kills: 0 }).overkillLimit).toBe(0);
  expect(
    diagnose({
      weaponDmg: 3,
      skillDmg: 0,
      beastDmg: 0,
      hits: 3,
      kills: 2,
      maxHit: 1,
    }).overkillLimit,
  ).toBe(0);
  const max = Number.MAX_SAFE_INTEGER;
  const large = diagnose({
    weaponDmg: max,
    skillDmg: 0,
    beastDmg: 0,
    hits: 2,
    kills: 2,
    maxHit: max - 1,
  });
  expect(large.overkillLimit).toBe(max - 2);
  expect(large.sources.map((s) => s.pct)).toEqual([100, 0, 0]);
  for (const fields of [
    { kills: NaN },
    { kills: -1 },
    { kills: 4 },
    { hits: undefined },
    { hits: 0 },
    { hits: 105 },
    { maxHit: Infinity },
    { maxHit: 53 },
    { maxHit: 40 },
    { maxHit: 30 },
  ]) {
    expect(diagnose({ ...run, ...fields }).overkillLimit).toBeNull();
  }
});

test('零总伤不派生占比，缺项、冲突、非安全整数及畸形快照不产生诊断', () => {
  expect(diagnose({ weaponDmg: 0, skillDmg: 0, beastDmg: 0 })).toEqual({
    status: 'empty',
  });
  const bad = {
    valueOf() {
      throw new Error('no coercion');
    },
  };
  for (const input of [
    null,
    undefined,
    [],
    {},
    'invalid',
    { weaponDmg: 9 },
    { ...run, dealt: 103 },
    { ...run, weaponDmg: Number.MAX_SAFE_INTEGER, dealt: undefined },
    ...[
      NaN,
      Infinity,
      -Infinity,
      -1,
      1.2,
      2 ** 53,
      '18',
      18n,
      null,
      bad,
      Symbol(),
    ].map((weaponDmg) => ({ ...run, weaponDmg, dealt: undefined })),
  ]) {
    expect(diagnose(input)).toEqual({ status: 'invalid' });
  }
  const revoked = Proxy.revocable(run, {});
  revoked.revoke();
  expect(diagnose(revoked.proxy)).toEqual({ status: 'invalid' });
});

test('只采信快照自有字段，忽略继承的统计、法术和重复来源', () => {
  expect(diagnose(Object.create(run))).toEqual({ status: 'invalid' });
  let reads = 0;
  const prototype = {
    hits: 1,
    kills: 1,
    maxHit: 80,
    get skillKind() {
      reads++;
      return 'lotus_ward';
    },
  };
  const solo = { weaponDmg: 80, skillDmg: 0, beastDmg: 0 };
  const snapshot = Object.assign(Object.create(prototype), solo, {
    sources: [
      { id: 'weapon', damage: 80 },
      { id: 'weapon', damage: 80 },
    ],
  });
  expect(diagnose(Object.freeze(snapshot))).toEqual(diagnose(solo));
  expect(reads).toBe(0);
  expect(diagnose(Object.assign(Object.create(null), run))).toEqual(
    diagnose(run),
  );
});

test('快照每个字段只读一次，异常 getter 不触发重试或部分建议', () => {
  const values = { ...run, skillKind: 'quake' };
  const reads = {};
  const snapshot = {};
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(snapshot, key, {
      get() {
        reads[key] = (reads[key] || 0) + 1;
        return reads[key] === 1 ? value : NaN;
      },
    });
  }
  expect(diagnose(snapshot)).toEqual(diagnose(values));
  expect(Object.values(reads)).toEqual(Object.keys(values).map(() => 1));
  let attempts = 0;
  const broken = {
    ...run,
    get kills() {
      attempts++;
      throw new Error('stale');
    },
  };
  expect(diagnose(broken)).toEqual({ status: 'invalid' });
  expect(attempts).toBe(1);
});

test('折叠不触碰快照，展开与更新时安全显示异常、空局和并列主力', () => {
  let reads = 0;
  const broken = {
    ...run,
    get beastDmg() {
      reads++;
      throw new Error('stale');
    },
  };
  const panel = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <DamageBreakdownAdvisorPanel snapshot={snapshot} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(panel(broken));
    });
    const button = tree.root.findByType('button');
    const report = tree.root.findByProps({ id: button.props['aria-controls'] });
    expect(button.props.type).toBe('button');
    expect(button.props['aria-expanded']).toBe(false);
    expect(report.props.hidden).toBe(true);
    expect(reads).toBe(0);
    act(() => button.props.onClick());
    expect(reads).toBe(1);
    expect(report.props.hidden).toBe(false);
    expect(JSON.stringify(tree.toJSON())).toContain('伤害记录不完整');
    act(() => tree.update(panel({ weaponDmg: 0, skillDmg: 0, beastDmg: 0 })));
    expect(JSON.stringify(tree.toJSON())).toContain('尚未造成伤害');
    act(() => tree.update(panel({ weaponDmg: 4, skillDmg: 4, beastDmg: 0 })));
    const output = JSON.stringify(tree.toJSON());
    expect(output).toContain('法宝 · 法术并列主力');
    expect(output).toContain('无法估算溢出');
    expect(output).not.toMatch(/NaN|Infinity|undefined|games\.wendao|{{/);
    act(() => button.props.onClick());
    act(() => tree.update(panel(broken)));
    expect(report.children).toHaveLength(0);
    expect(reads).toBe(1);
  } finally {
    act(() => tree?.unmount());
  }
});

test('试剑复盘使用实际结算字段，紧凑历史和 HUD 保留原图且不嵌套按钮', () => {
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <DoufaPractice />
        </I18nextProvider>,
      );
    });
    const click = (node) => act(() => node.props.onClick());
    click(tree.root.findByProps({ 'data-testid': 'doufa-encounter-swarm' }));
    click(tree.root.findByProps({ theme: 'solid', block: true }));
    const fight = tree.root.findByType(Fight).props;
    act(() => fight.onFinish({ ...run, tick: 1800, hp: 100, timedOut: true }));
    const recap = tree.root.findByProps({
      'data-testid': 'doufa-damage-recap',
    });
    const toggle = recap.findByProps({
      'data-testid': 'damage-breakdown-advisor-toggle',
    });
    click(toggle);
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('主力为灵兽，占总伤害的 50%');
    expect(text).toContain('法宝占 17%');
    expect(text).toContain('溢出伤害最多 51 点');
    expect(
      tree.root.findAllByProps({
        'data-testid': 'damage-breakdown-advisor-toggle',
      }),
    ).toHaveLength(1);
    expect(
      tree.root
        .findByProps({ 'data-testid': 'doufa-practice-history' })
        .findAllByProps({ role: 'img' }),
    ).toHaveLength(1);
    act(() =>
      tree.update(
        <I18nextProvider i18n={i18n}>
          <DamageBreakdown compact {...run} />
        </I18nextProvider>,
      ),
    );
    expect(tree.root.findAllByType('button')).toHaveLength(0);
    expect(
      tree.root.findByProps({ role: 'img' }).props['aria-label'],
    ).toContain('法宝 17%');
  } finally {
    act(() => tree?.unmount());
  }
});

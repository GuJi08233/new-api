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
import zh from '../../../i18n/locales/zh-CN.json';
import RoadAdvisorPanel from './RoadAdvisorPanel';
import * as advisor from './road_advisor';
import { deriveRoadAdvisor, roadAdvisorView } from './road_advisor';

const i18n = i18next.createInstance();
let tree;

const tiers = Array.from({ length: 10 }, (_, tier) => ({
  tier,
  points: (tier + 1) * 100,
  unlocked: tier < 4,
  claimed: tier < 2,
  gear_drop: tier === 9,
}));
const info = { journey: { road: { max_points: 1000, tiers } } };
const hero = {
  road: {
    points: 430,
    max_points: 1000,
    claimed: 3,
    tiers,
  },
};

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh } });
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

const text = (node) =>
  typeof node === 'string' ? node : node.children.map(text).join('');

function page(view) {
  return (
    <I18nextProvider i18n={i18n}>
      <RoadAdvisorPanel {...view} />
    </I18nextProvider>
  );
}

test('对齐 RoadView 统计已领、待领、未解锁并给出下一里程碑差距', () => {
  const report = deriveRoadAdvisor({ info, hero });
  expect(report.status).toBe('ready');
  expect(report.claimed).toBe(2);
  expect(report.pending).toBe(2);
  expect(report.locked).toBe(6);
  expect(report.nextMilestone).toMatchObject({ tier: 9, points: 1000 });
  expect(report.distanceToNext).toBe(570);
  expect(report.order.map((node) => node.tier)).toEqual([
    2, 3, 4, 5, 6, 7, 8, 9,
  ]);
});

test('空档位回退到静态规则，只按当月道行和领取位图计算，按门槛排序', () => {
  const rules = Object.freeze({
    tiers: Object.freeze(
      [...tiers].reverse().map((row) => Object.freeze({ ...row })),
    ),
  });
  const road = Object.freeze({
    points: 399,
    claimed: 0b010,
    best_tier: 10,
    tiers: Object.freeze([]),
  });
  for (const rows of [null, road.tiers]) {
    const report = deriveRoadAdvisor({
      road: Object.freeze({ ...road, tiers: rows }),
      rules,
    });
    expect(report.counts).toEqual({
      claimed: 1,
      pending: 2,
      claimable: 2,
      locked: 7,
      unlocked: 3,
    });
    expect(report.order.map((node) => node.number)).toEqual([
      1, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
    expect(report.distanceToNext).toBe(601);
  }
});

test('达到终赏后允许先领第十档，只有十档全部领取时才提示完成', () => {
  const renderRoad = (claimed) =>
    page({
      road: {
        points: 1120,
        claimed,
        tiers: tiers.map((row) => ({
          ...row,
          unlocked: true,
          claimed: Boolean(claimed & (1 << row.tier)),
        })),
      },
    });
  act(() => {
    tree = create(renderRoad(0));
  });
  const toggle = tree.root.findByType('button');
  act(() => toggle.props.onClick());
  expect(text(tree.root)).toContain('第 10 档已达成待领取');
  expect(tree.root.findByType('progress').props.value).toBe(1000);
  act(() => tree.update(renderRoad(1 << 9)));
  expect(text(tree.root)).toContain('已领 1 · 待领 9 · 未解锁 0');
  expect(tree.root.findAllByType('li')).toHaveLength(9);
  expect(text(tree.root)).not.toContain('本月节点已全部领取');
  act(() => tree.update(renderRoad(1023)));
  expect(text(tree.root)).toContain('本月节点已全部领取');
  expect(text(tree.root)).not.toContain('推荐推进顺序');
  act(() => toggle.props.onClick());
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(
    tree.root.findByProps({ id: toggle.props['aria-controls'] }).props.hidden,
  ).toBe(true);
});

test('规则快照可回退，重复节点 ID、原型字段和坏数值不会污染建议', () => {
  const inherited = Object.create({ tier: 0, points: 1, unlocked: true });
  const malformed = [
    { tier: 0, points: 100, unlocked: true, claimed: false },
    { tier: 0, points: 100, unlocked: true, claimed: true },
    inherited,
    { tier: 1, points: -2 },
    { tier: 2, points: Infinity },
    { tier: 3, points: Number.MAX_SAFE_INTEGER + 1 },
    { tier: 3, points: 0 },
    { tier: 10, points: 100 },
    { tier: 4, points: 500, unlocked: false, claimed: false },
  ];
  const report = deriveRoadAdvisor({
    info: { journey: { road: { max_points: 500, tiers: malformed } } },
    hero: { road: { points: 200 } },
  });
  expect(report.status).toBe('ready');
  expect(report.nodes.map((node) => node.tier)).toEqual([0, 4]);
  expect(report.nodes.map((node) => node.points)).toEqual([100, 500]);
  expect(report.pending).toBe(1);
  expect(report.locked).toBe(1);
});

test('缺失或畸形进度不可用，不得把无效位图当作全部未领', () => {
  const rules = { tiers: [{ tier: 0, points: 100 }] };
  for (const value of [NaN, Infinity, -1, 1.5, 2 ** 53, '0', null]) {
    for (const field of ['points', 'max_points', 'claimed']) {
      const road = { points: 120, [field]: value };
      expect(deriveRoadAdvisor({ road, rules }).status).toBe('unavailable');
    }
  }
  for (const road of [
    null,
    'bad',
    {},
    Object.create({ points: 120 }),
    { points: 120, claimed: 1024 },
  ]) {
    expect(deriveRoadAdvisor({ road, rules }).status).toBe('unavailable');
  }
});

test('忽略原型上的数组元素和领取状态，同一档位的异常 getter 只读取一次', () => {
  let reads = 0;
  const bad = Object.freeze({
    tier: 0,
    points: 100,
    get claimed() {
      reads++;
      throw new Error('bad claim');
    },
  });
  const row = Object.assign(Object.create({ claimed: true, unlocked: false }), {
    tier: 1,
    points: 200,
  });
  const rows = [bad, bad, Object.freeze(row)];
  rows.length = 4;
  Object.setPrototypeOf(rows, { 3: { tier: 2, points: 300 } });
  const report = deriveRoadAdvisor({
    road: Object.freeze({ points: 250, tiers: Object.freeze(rows) }),
  });
  expect(reads).toBe(1);
  expect(report.nodes.map((node) => node.tier)).toEqual([1]);
  expect(report.pending).toBe(1);
});

test('throwing getter is read once and malformed array length fails closed', () => {
  let maskReads = 0;
  const road = {
    points: 430,
    get claimed() {
      maskReads++;
      throw new Error('missing mask');
    },
  };
  expect(deriveRoadAdvisor({ hero: { road }, info }).status).toBe(
    'unavailable',
  );
  expect(maskReads).toBe(1);

  let reads = 0;
  const row = {};
  Object.defineProperty(row, 'tier', {
    enumerable: true,
    get() {
      reads += 1;
      throw new Error('untrusted');
    },
  });
  const result = deriveRoadAdvisor({
    info: {
      journey: {
        road: { max_points: 100, tiers: [row] },
      },
    },
    hero: { road: { points: 0 } },
  });
  expect(result.status).toBe('unavailable');
  expect(reads).toBe(1);

  const huge = new Proxy([], {
    get(target, key, receiver) {
      if (key === 'length') return Number.MAX_SAFE_INTEGER;
      return Reflect.get(target, key, receiver);
    },
  });
  expect(
    deriveRoadAdvisor({
      info: { journey: { road: { max_points: 100, tiers: huge } } },
      hero: { road: { points: 0 } },
    }).status,
  ).toBe('unavailable');
});

test('折叠不派生，展开后普通更新不重绘顾问报告', () => {
  const derive = spyOn(advisor, 'deriveRoadAdvisor');
  try {
    const view = roadAdvisorView({ info, hero });
    act(() => {
      tree = create(page(view));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'road-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'road-advisor-report',
    });
    const before = report.props;
    act(() => tree.update(page(view)));
    expect(derive).toHaveBeenCalledTimes(1);
    expect(
      tree.root.findByProps({ 'data-testid': 'road-advisor-report' }).props,
    ).toBe(before);
    expect(text(tree.root)).toContain('已领 2 · 待领 2 · 未解锁 6');
    expect(text(tree.root)).toContain('还差 570 道行');
  } finally {
    derive.mockRestore();
  }
});

test('路引档位与门槛、位图矛盾时，卡片和顾问都不能推断可领', () => {
  const tier = { tier: 0, points: 100, unlocked: true, claimed: false };
  for (const changes of [
    { points: 99 },
    { claimed: 1 },
    { tiers: [{ ...tier, unlocked: false, claimed: true }] },
  ]) {
    const road = { points: 100, claimable: 1, tiers: [tier], ...changes };
    const snapshot = advisor.roadPanelSnapshot(road);
    expect(snapshot.tiers).toHaveLength(0);
    expect(snapshot.claimable).toBe(0);
    expect(deriveRoadAdvisor({ road }).status).toBe('unavailable');
  }
  const claimed = { ...tier, claimed: true };
  expect(
    advisor.roadPanelSnapshot({
      points: 100,
      claimable: 1,
      tiers: [claimed],
    }).claimable,
  ).toBe(0);
});

test('同一档位的实时领取状态冲突时，换序或重复副本均不能恢复领取', () => {
  const ready = { tier: 0, points: 100, unlocked: true, claimed: false };
  const received = { ...ready, claimed: true };
  const other = { ...ready, tier: 1, points: 200 };
  for (const pair of [
    [ready, received],
    [received, ready],
  ]) {
    const road = {
      points: 200,
      claimable: 2,
      tiers: [...pair, other, { ...ready }],
    };
    const snapshot = advisor.roadPanelSnapshot(road);
    expect(snapshot.tiers.map((row) => row.tier)).toEqual([1]);
    expect(snapshot.claimable).toBe(0);
    expect(
      deriveRoadAdvisor({ road }).pendingNodes.map((row) => row.tier),
    ).toEqual([1]);
  }
});

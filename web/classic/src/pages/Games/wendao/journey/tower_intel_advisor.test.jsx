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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../../i18n/locales/zh-CN.json';
import en from '../../../../i18n/locales/en.json';
import TowerIntelPanel from './TowerIntelPanel';
import { deriveTowerIntelAdvisor as derive } from './tower_intel_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh, en },
    interpolation: { escapeValue: false },
  });
});

const affixes = Object.freeze(['swift_tide', 'ember_storm']);
const previous = Object.freeze({
  floor: 4,
  kind: 'combat',
  enemies: ['hungry_ghost', 'crystal_golem'],
  hp: 212,
  dmg: 226,
  affixes,
});
const next = Object.freeze({
  floor: 5,
  boss: true,
  kind: 'boss',
  enemies: ['flame_lord'],
  hp: 230,
  dmg: 243,
  affixes,
});
const intel = Object.freeze({
  floor: 5,
  tags: ['boss', 'charge'],
  tip: 'burst',
});
const tower = Object.freeze({
  unlocked: true,
  week: '2026-W45',
  floor: 4,
  best_floor: 25,
  intel,
  affixes,
  next_floor: next,
  ladder: Object.freeze([next, previous]),
});

let tree;
afterEach(() => {
  act(() => tree?.unmount());
  tree = undefined;
});

function mount(data, send) {
  const panel = (
    <I18nextProvider i18n={i18n}>
      <TowerIntelPanel tower={data} act={send} />
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(panel);
    else tree = create(panel);
  });
  return tree.root;
}

const find = (id) =>
  tree.root.findByProps({ 'data-testid': 'tower-intel-advisor-' + id });
function text(node) {
  return typeof node === 'string' ? node : node.children.map(text).join('');
}

test('对照本周紧邻已过层的倍率，区分威胁切换和输出、闪避优先级，不重复叠加周词缀', () => {
  expect(derive(tower)).toEqual({
    floor: 5,
    tip: 'burst',
    tags: ['boss', 'charge'],
    hp: 230,
    dmg: 243,
    gap: { hp: 8.5, dmg: 7.5, previousTags: ['waves', 'barrage'] },
    priority: 'sustain',
    affixes: ['ember_storm', 'swift_tide'],
  });
  const plateau = derive({
    ...tower,
    floor: 44,
    intel: { ...intel, floor: 45 },
    next_floor: {
      ...next,
      floor: 45,
      hp: 1000,
      dmg: 891,
      enemies: ['fox_emperor'],
    },
    ladder: [{ floor: 44, hp: 1000, dmg: 874 }],
  });
  expect(plateau).toMatchObject({
    gap: { hp: 0, dmg: 1.9 },
    priority: 'avoid',
    affixes,
  });
  const saturated = derive({
    ...tower,
    next_floor: { ...next, hp: 1000, dmg: 1000 },
    ladder: [{ floor: 4, hp: 1000, dmg: 1000 }],
  });
  expect(saturated).toMatchObject({
    gap: { hp: 0, dmg: 0 },
    priority: 'mechanic',
  });
});

test.each([
  [
    1,
    ['waves', 'barrage'],
    'weave',
    ['soul_eater', 'crystal_golem'],
    '换波前远离墙角',
    'swift_tide',
  ],
  [
    2,
    ['waves', 'charge'],
    'dodge',
    ['treant', 'fox_guard'],
    '侧闪空间',
    'swift_tide',
  ],
  [
    3,
    ['waves', 'ranged'],
    'focus',
    ['void_walker', 'viper'],
    '绕开前排',
    'ember_storm',
  ],
  [
    5,
    ['boss', 'charge'],
    'burst',
    ['flame_lord'],
    '绕到侧面追击',
    'ember_storm',
  ],
  [
    25,
    ['boss', 'shield'],
    'breakShield',
    ['array_warden'],
    '阵眼一出就转火',
    'ember_storm',
  ],
])(
  '第 %i 层按 Go 锦囊选择应对，缺少对照层时按威胁排序',
  (floor, tags, tip, enemies, tactic, first) => {
    const data = {
      ...tower,
      floor: floor - 1,
      intel: { floor, tags, tip },
      ladder: [],
      next_floor: {
        floor,
        enemies,
        hp: 300,
        dmg: 250,
        kind: floor % 5 ? 'combat' : 'boss',
      },
    };
    expect(derive(data)).toMatchObject({
      floor,
      tip,
      gap: null,
      priority: 'mechanic',
    });
    expect(derive(data).affixes[0]).toBe(first);
    mount(data);
    act(() => find('toggle').props.onClick());
    const report = text(find('report'));
    expect(report).toContain(tactic);
    expect(report).not.toContain('倍率较第');
    expect(report).not.toMatch(/NaN|Infinity|undefined|\{\{|wendao\./);
  },
);

test('拒绝未解锁、已登顶、错周、错层、错配标签与敌人相矛盾的情报', () => {
  for (const input of [undefined, null, 'tower', [], Object.create(tower)]) {
    expect(derive(input)).toBeNull();
  }
  for (const patch of [
    { unlocked: false },
    { completed: true },
    { completed: 0 },
    { week: '2026-W54' },
    { week: null },
    { ends: -1 },
    { intel: null },
    { intel: { ...intel, floor: 6 } },
    { intel: { ...intel, tip: 'dodge' } },
    { intel: { ...intel, tags: ['waves', 'charge'] } },
    { intel: { ...intel, tags: ['boss', 'boss'] } },
    { intel: { ...intel, tip: 'constructor' } },
    { next_floor: null },
    { next_floor: { ...next, floor: 6 } },
    { next_floor: { ...next, boss: false } },
    { next_floor: { ...next, kind: 'combat' } },
    { next_floor: { ...next, enemies: ['array_warden'] } },
    { next_floor: { ...next, enemies: ['__proto__'] } },
    { next_floor: { ...next, enemies: ['flame_lord', 'flame_lord'] } },
  ])
    expect(derive({ ...tower, ...patch })).toBeNull();
});

test('数值严格使用安全整数和塔层倍率界限，拒绝隐式转换与溢出', () => {
  for (const value of [
    NaN,
    Infinity,
    -Infinity,
    -1,
    2.5,
    '230',
    2 ** 53,
    null,
    {
      valueOf() {
        throw Error();
      },
    },
  ]) {
    expect(derive({ ...tower, floor: value })).toBeNull();
    expect(derive({ ...tower, ends: value })).toBeNull();
    for (const key of ['hp', 'dmg', 'floor']) {
      expect(
        derive({ ...tower, next_floor: { ...next, [key]: value } }),
      ).toBeNull();
    }
  }
  for (const hp of [0, 49, 1001]) {
    expect(derive({ ...tower, next_floor: { ...next, hp } })).toBeNull();
  }
  expect(
    derive({
      ...tower,
      floor: Number.MAX_SAFE_INTEGER,
      intel: { ...intel, floor: 2 ** 53 },
      next_floor: { ...next, floor: 2 ** 53 },
    }),
  ).toBeNull();
});

test('只比较唯一可信的相邻层，不用历史最高、重复行或非法倍率补差距', () => {
  for (const ladder of [
    null,
    [next],
    [previous, previous],
    [{ ...previous, floor: 3 }],
    [{ ...previous, hp: -1 }],
    [{ ...previous, dmg: NaN }],
    [{ ...previous, hp: 999 }],
    [{ ...previous, dmg: 2 ** 53 }],
    Object.assign(new Array(11), { 0: previous }),
  ])
    expect(derive({ ...tower, ladder }).gap).toBeNull();
});

test('只按下一层自己的已知词缀排序，去重标签与词缀，不渲染未知标识', () => {
  const data = {
    ...tower,
    intel: { ...intel, tags: ['charge', 'boss', 'charge'] },
    next_floor: {
      ...next,
      affixes: [
        '__proto__',
        'mirror_echo',
        'star_grace',
        'star_grace',
        'toString',
      ],
    },
  };
  expect(derive(data)).toMatchObject({
    tags: intel.tags,
    affixes: ['star_grace', 'mirror_echo'],
  });
  mount(data);
  act(() => find('toggle').props.onClick());
  const report = text(find('report'));
  expect(report).toContain('星辰庇佑');
  expect(report).toContain('镜影叠生');
  expect(report).not.toMatch(/__proto__|toString|疾风魔潮/);
  expect(
    derive({ ...tower, next_floor: { ...next, affixes: ['iron_bastion'] } })
      .affixes,
  ).toEqual(['iron_bastion']);
  expect(
    derive({
      ...tower,
      next_floor: { ...next, affixes: [...affixes, 'mirror_echo'] },
    }).affixes,
  ).toEqual([]);
});

test('原型上的字段和稀疏数组继承值均不可用，异常代理不抛出也不读取无关字段', () => {
  const inherited = mock(() => {
    throw Error('inherited');
  });
  const polluted = Object.create({
    get floor() {
      return inherited();
    },
  });
  Object.assign(polluted, { hp: next.hp, dmg: next.dmg });
  const tags = ['boss'];
  tags.length = 2;
  const prototype = Object.create(Array.prototype);
  Object.defineProperty(prototype, '1', { get: inherited });
  Object.setPrototypeOf(tags, prototype);
  expect(derive({ ...tower, next_floor: polluted })).toBeNull();
  expect(derive({ ...tower, intel: { ...intel, tags } })).toBeNull();
  expect(derive({ ...tower, intel: Object.create(intel) })).toBeNull();
  expect(
    derive({ ...tower, ladder: [Object.create(previous)] }).gap,
  ).toBeNull();
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  expect(derive(proxy)).toBeNull();
  expect(derive({ ...tower, next_floor: proxy })).toBeNull();
  expect(derive({ ...tower, ladder: proxy }).gap).toBeNull();
  expect(
    derive({
      ...tower,
      get milestones() {
        return inherited();
      },
    }),
  ).toEqual(derive(tower));
  expect(inherited).not.toHaveBeenCalled();
});

test('同一响应的锦囊、预览、重复对象及异常 getter 都只取一次，重新展开和切换语言不重新读', async () => {
  const reads = new Map();
  const once = (key, value) => () => {
    reads.set(key, (reads.get(key) ?? 0) + 1);
    if (value === undefined || reads.get(key) !== 1) throw Error(key);
    return value;
  };
  const guarded = (object, key, name, value = object[key]) =>
    Object.defineProperty({ ...object }, key, { get: once(name, value) });
  const tags = [...intel.tags];
  Object.defineProperty(tags, 1, { get: once('tag', 'charge') });
  const guide = guarded({ ...intel, tags }, 'tip', 'tip');
  const row = guarded(next, 'floor', 'target');
  Object.defineProperty(row, 'affixes', { get: once('affixes') });
  const data = guarded(tower, 'floor', 'floor');
  Object.defineProperties(data, {
    intel: { get: once('intel', guide) },
    next_floor: { get: once('next', row) },
    ladder: { get: once('ladder', [row, row, previous]) },
    milestones: { get: once('milestones') },
  });
  try {
    mount(data);
    expect(reads.has('next')).toBe(false);
    act(() => find('toggle').props.onClick());
    expect(text(find('report'))).toContain('生命 +8.5%');
    expect(text(find('report'))).not.toContain('本层词缀应对顺序');
    act(() => find('toggle').props.onClick());
    mount(data, mock());
    act(() => find('toggle').props.onClick());
    await act(async () => {
      await i18n.changeLanguage('en');
    });
    expect(text(find('report'))).toContain('Opening plan for floor 5');
    expect(Object.fromEntries(reads)).toEqual({
      floor: 1,
      intel: 1,
      tag: 1,
      tip: 1,
      next: 1,
      target: 1,
      affixes: 1,
      ladder: 1,
      milestones: 1,
    });
  } finally {
    await act(async () => {
      await i18n.changeLanguage('zh-CN');
    });
  }
});

test('只读开关关联报告，保留原礼箱动作，换周收起，旧快照不增加入口', () => {
  const send = mock();
  const milestones = [{ tier: 1, floor: 1, claimable: true, claimed: false }];
  const root = mount({ ...tower, milestones }, send);
  const button = find('toggle');
  expect(button.props.type).toBe('button');
  expect(button.props['aria-expanded']).toBe(false);
  const panel = root.findByProps({ id: button.props['aria-controls'] });
  expect(panel.props.hidden).toBe(true);
  expect(panel.children).toHaveLength(0);
  act(() => button.props.onClick());
  expect(button.props['aria-expanded']).toBe(true);
  expect(panel.props.hidden).toBe(false);
  expect(text(panel)).toContain('两波守卫 · 环形弹幕 → 首领镇守 · 蓄力冲锋');
  expect(text(panel)).toContain('生命倍率涨得更快');
  expect(text(panel).indexOf('炽焰狂澜')).toBeLessThan(
    text(panel).indexOf('疾风魔潮'),
  );
  expect(find('panel').findAllByType('button')).toHaveLength(1);
  expect(send).not.toHaveBeenCalled();
  act(() =>
    root.findByProps({ 'data-testid': 'tower-milestone-1' }).props.onClick(),
  );
  expect(send.mock.calls).toEqual([
    ['tower_milestone_claim', { tier: 1, expected_week: tower.week }],
  ]);
  mount({ ...tower, week: '2026-W46' }, send);
  expect(find('toggle').props['aria-expanded']).toBe(false);
  const legacy = { ...tower };
  delete legacy.next_floor;
  mount(legacy, send);
  expect(text(root)).toContain('第 5 层锦囊');
  expect(root.findAllByType('button')).toHaveLength(0);
});

test('预览读取失败也能查看锦囊，无法核实时不显示旧建议或发起动作', () => {
  const send = mock();
  const fail = mock(() => {
    throw Error('bad snapshot');
  });
  mount(tower, send);
  act(() => find('toggle').props.onClick());
  mount(
    {
      ...tower,
      get next_floor() {
        return fail();
      },
    },
    send,
  );
  expect(text(find('report'))).toBe('下一层情报不完整，暂时无法判断。');
  act(() => find('toggle').props.onClick());
  act(() => find('toggle').props.onClick());
  expect(fail).toHaveBeenCalledTimes(1);
  mount(
    {
      ...tower,
      get intel() {
        return fail();
      },
    },
    send,
  );
  expect(tree.toJSON()).toBeNull();
  expect(send).not.toHaveBeenCalled();
});

test('里程碑缺少已领取标记时保持禁用，避免畸形快照触发领取动作', () => {
  const send = mock();
  const root = mount(
    {
      ...tower,
      next_floor: undefined,
      milestones: [{ tier: 1, floor: 1, claimable: true }],
    },
    send,
  );
  const button = root.findByProps({ 'data-testid': 'tower-milestone-1' });
  expect(button.props.disabled).toBe(true);
  act(() => button.props.onClick());
  expect(send).not.toHaveBeenCalled();
});

test('冲突的同档记录不能触发领取，独立档位保留', () => {
  const send = mock();
  const available = { tier: 1, floor: 1, claimed: false, claimable: true };
  const claimed = { ...available, claimed: true, claimable: false };
  const other = { ...available, tier: 2, floor: 3, exp: 2 ** 53 };
  for (const pair of [
    [available, claimed],
    [claimed, available],
  ]) {
    const root = mount({ ...tower, milestones: [...pair, other] }, send);
    const first = root.findAllByProps({ 'data-testid': 'tower-milestone-1' });
    for (const button of first) {
      expect(button.props.disabled).toBe(true);
      act(() => button.props.onClick());
    }
    const second = root.findByProps({ 'data-testid': 'tower-milestone-2' });
    expect(second.props.disabled).toBe(false);
    expect(text(second)).not.toMatch(/9,?007,?199/);
  }
  expect(send).not.toHaveBeenCalled();
});

test('不存在的 ISO 第 53 周不能提供锦囊或领取，跨年有效周保留', () => {
  const send = mock();
  const milestones = [{ tier: 1, floor: 1, claimed: false, claimable: true }];
  for (const week of ['2025-W53', '0000-W01']) {
    mount({ ...tower, week, milestones }, send);
    expect(tree.toJSON()).toBeNull();
  }
  expect(derive({ ...tower, week: '2026-W53' })).not.toBeNull();
});

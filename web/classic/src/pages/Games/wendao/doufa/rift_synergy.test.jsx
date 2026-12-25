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
import zhCN from '../../../../i18n/locales/zh-CN.json';
import {
  RiftBlessingBadge,
  RiftBuildReport,
  RiftSynergyBar,
} from './RiftSynergyBar';

const i18n = i18next.createInstance();
const originalNavigator = Object.getOwnPropertyDescriptor(
  globalThis,
  'navigator',
);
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
  if (originalNavigator)
    Object.defineProperty(globalThis, 'navigator', originalNavigator);
  else delete globalThis.navigator;
});

function mount(element) {
  act(() => {
    renderer = create(<I18nextProvider i18n={i18n}>{element}</I18nextProvider>);
  });
  return renderer.root;
}

function textOf(node) {
  return typeof node === 'string' ? node : node.children.map(textOf).join('');
}

const synergies = [
  {
    tag: 'sword',
    count: 2,
    tier: 1,
    next_need: 1,
    active_effects: { damage: 12 },
  },
  { tag: 'thunder', count: 0, tier: 0, next_need: 2 },
  {
    tag: 'vital',
    count: 3,
    tier: 2,
    next_need: 0,
    active_effects: { ward: 2, room_heal_pct: 15 },
  },
  { tag: 'wind', count: 1, tier: 0, next_need: 1 },
];

test('羁绊条只展示已收集的流派，点按查看两档效果并切换说明', () => {
  const root = mount(<RiftSynergyBar synergies={synergies} />);
  const buttons = root.findAllByType('button');
  expect(buttons.map(textOf)).toEqual(['剑意 2/3', '丹体 3/3', '身法 1/2']);
  act(() => buttons[0].props.onClick());
  expect(buttons[0].props['aria-expanded']).toBe(true);
  const sword = textOf(buttons[0].parent);
  expect(sword).toContain('2 件 · 初成羁绊 · 伤害 +12%');
  expect(sword).toContain('3 件 · 大成共鸣 · 伤害 +25% · 近战范围 +20%');
  act(() => buttons[1].props.onClick());
  expect(buttons[0].props['aria-expanded']).toBe(false);
  expect(buttons[1].props['aria-expanded']).toBe(true);
  expect(textOf(buttons[1].parent)).toContain(
    '护心 ×2 · 每战胜一房回复 15% 最大生命',
  );
  act(() => buttons[1].props.onClick());
  expect(buttons[1].props['aria-expanded']).toBe(false);
});

test('选卡徽章区分初成、大成、尚未收集与已经大成', () => {
  const root = mount(
    <div>
      {['dash', 'star_pierce', 'void_focus', 'jade_barrier'].map((boon) => (
        <button type='button' key={boon}>
          <RiftBlessingBadge boon={boon} synergies={synergies} />
        </button>
      ))}
    </div>,
  );
  expect(root.findAllByType('button').map(textOf)).toEqual([
    '身法选此可激活 2 件羁绊！',
    '剑意选此可激活 3 件共鸣！',
    '雷法',
    '丹体',
  ]);
});

test('旧局缺少羁绊时不显示虚假进度或选卡提示', () => {
  mount(
    <>
      <RiftSynergyBar />
      <RiftBlessingBadge boon='edge' synergies={[]} />
    </>,
  );
  expect(renderer.toJSON()).toBeNull();
});

const finished = {
  floors: 2,
  tribulation: 2,
  crystals: 99,
  run: { blessings: ['edge', 'reach', 'vigor', 'aegis', 'spring', 'swift'] },
  synergies,
  result: { detail: { tribulation: 2, crystals: 51 } },
};

test('通关战报与复制的构筑一致，只列已激活流派并使用实际结算道韵', async () => {
  const writeText = mock(async () => {});
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { clipboard: { writeText } },
  });
  const root = mount(<RiftBuildReport finished={finished} />);
  const report = textOf(root);
  expect(report).toContain('九幽秘境 · 构筑战报');
  expect(report).toContain('通关 · 打通 2 重 · 劫数 2 · 道韵 +51');
  expect(report).toContain('剑意 2 件 · 初成羁绊');
  expect(report).toContain('丹体 3 件 · 大成共鸣');
  expect(report).not.toContain('身法');
  expect(report).toContain('锋锐长锋铁骨玄盾回元迅捷');
  const copy = root.findByType('button');
  expect(textOf(copy)).toBe('复制构筑战报');
  await act(async () => copy.props.onClick());
  expect(writeText).toHaveBeenCalledTimes(1);
  expect(writeText.mock.calls[0][0]).toBe(
    [
      '九幽秘境 · 构筑战报',
      '通关 · 打通 2 重 · 劫数 2 · 道韵 +51',
      '激活羁绊 · 剑意 2 件 · 初成羁绊 / 丹体 3 件 · 大成共鸣',
      '核心祝福 · 锋锐 / 长锋 / 铁骨 / 玄盾 / 回元 / 迅捷',
    ].join('\n'),
  );
  expect(textOf(root.findByProps({ role: 'status' }))).toBe('战报已复制');
});

test.each([
  undefined,
  {
    writeText: async () => {
      throw new Error('denied');
    },
  },
])(
  '无剪贴板或被拒绝时，止步战报提供可选文本且不误报成功',
  async (clipboard) => {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { clipboard },
    });
    const root = mount(
      <RiftBuildReport
        finished={{ floors: 0, run: {}, result: { detail: { crystals: 0 } } }}
      />,
    );
    await act(async () => root.findByType('button').props.onClick());
    const field = root.findByType('textarea');
    expect(field.props.readOnly).toBe(true);
    expect(field.props.value).toContain('止步 · 打通 0 重 · 劫数 0 · 道韵 +0');
    expect(field.props.value).toContain('激活羁绊 · —\n核心祝福 · —');
    expect(textOf(root.findByProps({ role: 'status' }))).toContain('手动复制');
  },
);

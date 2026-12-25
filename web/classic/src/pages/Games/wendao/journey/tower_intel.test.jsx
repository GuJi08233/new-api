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
import TowerIntelPanel from './TowerIntelPanel';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh },
    interpolation: { escapeValue: false },
  });
});

const tower = {
  unlocked: true,
  week: '2026-W45',
  floor: 4,
  best_floor: 25,
  intel: { floor: 5, tags: ['boss', 'charge'], tip: 'burst' },
  milestones: [
    { tier: 1, floor: 1, claimed: true, claimable: false },
    {
      tier: 2,
      floor: 3,
      claimed: false,
      claimable: true,
      reward: { stone: 80, herb: 20 },
      exp: 50,
    },
    {
      tier: 3,
      floor: 5,
      claimed: false,
      claimable: false,
      reward: { stone: 120, herb: 30 },
      exp: 75,
    },
  ],
};

let rendered;
afterEach(() => {
  act(() => rendered?.unmount());
  rendered = null;
});

function renderPanel(props) {
  const panel = (
    <I18nextProvider i18n={i18n}>
      <TowerIntelPanel tower={tower} {...props} />
    </I18nextProvider>
  );
  act(() => {
    if (rendered) rendered.update(panel);
    else rendered = create(panel);
  });
  return rendered.root;
}

function text(node) {
  return typeof node === 'string' ? node : node.children.map(text).join('');
}

test('锦囊和冲层箱按本周层数展示，只有可领档提交预览周号和 1 起始档位', () => {
  const send = mock();
  const root = renderPanel({ act: send });
  expect(text(root)).toContain('第 5 层锦囊');
  expect(text(root)).toContain('首领镇守');
  expect(text(root)).toContain('蓄力冲锋');
  expect(text(root)).toContain('留好爆发招式');
  expect(text(root)).toContain('每周冲层里程碑箱');
  const buttons = root.findAllByType('button');
  expect(buttons.map((b) => b.props.disabled)).toEqual([true, false, true]);
  expect(text(buttons[0])).toContain('第 1 层已领取');
  expect(text(buttons[1])).toContain('第 3 层');
  expect(text(buttons[1])).toContain('灵石 +80 · 灵草 +20 · 闭关灵气 +50');
  expect(text(buttons[2])).toContain('已过 4 / 5 层');
  act(() => buttons[1].props.onClick());
  expect(send.mock.calls).toEqual([
    ['tower_milestone_claim', { tier: 2, expected_week: '2026-W45' }],
  ]);
  renderPanel({ act: send, busy: true });
  expect(root.findAllByType('button').every((b) => b.props.disabled)).toBe(
    true,
  );
  act(() => root.findAllByType('button')[1].props.onClick());
  expect(send).toHaveBeenCalledTimes(1);
});

test('不显示错层锦囊，不提交未达标、已领取或档位缺失的冲层箱', () => {
  const send = mock();
  const root = renderPanel({
    act: send,
    tower: {
      ...tower,
      floor: 1,
      milestones: [
        null,
        { ...tower.milestones[0], claimable: true },
        tower.milestones[1],
        { ...tower.milestones[2], tier: 0 },
        { ...tower.milestones[2], tier: 4 },
      ],
    },
  });
  expect(text(root)).not.toContain('第 5 层锦囊');
  const buttons = root.findAllByType('button');
  expect(buttons).toHaveLength(2);
  for (const button of buttons) {
    expect(button.props.disabled).toBe(true);
    act(() => button.props.onClick());
  }
  expect(send).not.toHaveBeenCalled();
});

test('换周替换锦囊和进度，库存封顶时按服务端实际可得数预览', () => {
  const send = mock();
  const root = renderPanel({
    act: send,
    tower: {
      ...tower,
      floor: 24,
      intel: { floor: 25, tags: ['boss', 'shield'], tip: 'breakShield' },
      milestones: [{ ...tower.milestones[1], reward: { herb: 1 }, exp: 0 }],
    },
  });
  expect(text(root)).toContain('阵眼护盾');
  expect(text(root)).toContain('击碎阵眼破盾');
  expect(text(root)).toContain('灵石 +0 · 灵草 +1 · 闭关灵气 +0');
  renderPanel({
    act: send,
    tower: {
      ...tower,
      week: '2026-W46',
      floor: 0,
      intel: { floor: 1, tags: ['waves', 'charge'], tip: 'dodge' },
      milestones: [{ ...tower.milestones[1], claimable: false }],
    },
  });
  expect(text(root)).toContain('第 1 层锦囊');
  expect(text(root)).toContain('侧身闪避');
  expect(text(root)).not.toContain('阵眼护盾');
  expect(text(root)).toContain('已过 0 / 3 层');
  expect(root.findByType('button').props.disabled).toBe(true);
  expect(send).not.toHaveBeenCalled();
});

test('未开放、缺少周号或旧响应没有锦囊和礼箱时不提供领取入口', () => {
  for (const data of [
    undefined,
    { ...tower, unlocked: false },
    { ...tower, week: '' },
    { ...tower, floor: -1 },
    { ...tower, intel: { floor: 5 }, milestones: null },
    { unlocked: true, week: tower.week, floor: 7 },
  ]) {
    renderPanel({ tower: data });
    expect(rendered.toJSON()).toBeNull();
  }
});

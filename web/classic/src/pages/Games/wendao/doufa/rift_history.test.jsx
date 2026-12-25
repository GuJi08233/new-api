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
import { afterEach, beforeAll, expect, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import RiftHistoryPanel from './RiftHistoryPanel';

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

function mount(history) {
  act(() => {
    renderer = create(
      <I18nextProvider i18n={i18n}>
        <RiftHistoryPanel history={history} />
      </I18nextProvider>,
    );
  });
  return renderer.root;
}

function textOf(node) {
  return typeof node === 'string' ? node : node.children.map(textOf).join('');
}

test('旧档可展开速查表，收起时不渲染战报和流派卡', () => {
  const root = mount();
  const toggle = root.findByType('button');
  expect(textOf(toggle)).toContain('九幽战记');
  expect(textOf(toggle)).toContain('近 5 局');
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(root.findAllByType('article')).toHaveLength(0);
  act(() => toggle.props.onClick());
  expect(toggle.props['aria-expanded']).toBe(true);
  expect(
    root.findByProps({ id: toggle.props['aria-controls'] }).props.hidden,
  ).toBe(false);
  expect(textOf(root)).toContain('暂无战报');
  expect(root.findAllByType('article')).toHaveLength(4);
  act(() => toggle.props.onClick());
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(textOf(root)).not.toContain('暂无战报');
  expect(root.findAllByType('article')).toHaveLength(0);
});

test('只列最新五局，区分到达重数、打通房间、职业、实际道韵和三种结局', () => {
  const run = {
    at: 1800000000,
    floor: 3,
    cleared: 9,
    class: 'ranger',
    crystals: 42,
    won: true,
  };
  const root = mount([
    { ...run, synergies: ['sword', 'vital', 'unknown'] },
    {
      ...run,
      class: 'mage',
      abandoned: true,
      won: false,
      synergies: ['wind', 'thunder'],
    },
    { ...run, class: 'warrior', floor: 1, won: false, cleared: 0, crystals: 0 },
    run,
    run,
    { ...run, floor: 99 },
  ]);
  act(() => root.findByType('button').props.onClick());
  const rows = root.findAllByType('li').map(textOf);
  expect(rows).toHaveLength(5);
  for (const part of [
    '第 3 重',
    '打通 9 间',
    '剑修',
    '通关',
    '道韵 +42',
    '剑意',
    '丹体',
  ]) {
    expect(rows[0]).toContain(part);
  }
  expect(rows[0]).not.toMatch(/unknown|身法|雷法/);
  for (const part of ['法修', '撤退', '身法', '雷法']) {
    expect(rows[1]).toContain(part);
  }
  for (const part of ['体修', '止步', '道韵 +0', '未激活羁绊']) {
    expect(rows[2]).toContain(part);
  }
  expect(rows.join('')).not.toContain('第 99 重');
});

test('四系凑套指南列出同系祝福及两档总效果，包含过房回血', () => {
  const root = mount([]);
  act(() => root.findByType('button').props.onClick());
  expect(textOf(root)).toContain('大成效果替换 2 件效果');
  const cards = root.findAllByType('article');
  expect(cards.map((card) => textOf(card.findByType('p')))).toEqual([
    '锋锐 · 长锋 · 狂澜 · 破军 · 星矢穿云',
    '连珠 · 穿云 · 凝神 · 灵莲 · 太虚凝神',
    '回元 · 铁骨 · 玄盾 · 太和 · 玄玉护体',
    '迅捷 · 疾风 · 护心 · 御风 · 御风逐影',
  ]);
  for (const card of cards) {
    expect(card.findAllByType('dt').map(textOf)).toEqual([
      '2 件 · 初成羁绊',
      '3 件 · 大成共鸣',
    ]);
  }
  expect(cards.map((card) => card.findAllByType('dd').map(textOf))).toEqual([
    ['伤害 +12%', '伤害 +25% · 近战范围 +20%'],
    ['穿透 +1 · 法术冷却 -10%', '穿透 +2 · 回灵 +30% · 法术冷却 -20%'],
    [
      '护心 ×1 · 每战胜一房回复 8% 最大生命',
      '护心 ×2 · 每战胜一房回复 15% 最大生命',
    ],
    ['移速 +10% · 身法冷却 -12%', '移速 +20% · 法宝冷却 -10% · 身法冷却 -20%'],
  ]);
});

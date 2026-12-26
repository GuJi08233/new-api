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
import { beforeAll, expect, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../../i18n/locales/zh-CN.json';
import StatSheet from './StatSheet';

const i18n = i18next.createInstance();
beforeAll(() => i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh } }));

const page = (props) => (
  <I18nextProvider i18n={i18n}>
    <StatSheet {...props} />
  </I18nextProvider>
);

test('属性表只显示永久战斗羁绊，精简快照沿用旧属性和灵兽加成', () => {
  let tree;
  try {
    act(() => {
      tree = create(
        page({
          hp: 150,
          mods: { damage: 4, vigor: 10, ward: 4, focus: 6 },
          beastMods: { ward: 2 },
          beastBondSummary: {
            active_ids: ['element_trio', 'fox_aura', 'element_trio'],
            current_active_ids: ['heart_companions'],
            bonds: Array.from({ length: 6 }, () => ({})),
            mods: { focus: 6 },
          },
        }),
      );
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'stat-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(JSON.stringify(tree.toJSON())).toContain('已激活 2 / 4 项');
    act(() => toggle.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'stat-advisor-report',
    });
    expect(report.findByType('b').children).toEqual(['170']);
    expect(JSON.stringify(tree.toJSON())).toContain('出战灵兽另加 30 分');
    expect(report.findAllByProps({ 'data-source': 'bond' })).toHaveLength(1);
    expect(report.findAllByProps({ 'data-source': 'seals' })).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
  }
});

test('修行来源只将永久加成超限部分标为无效，临时药力独立显示', () => {
  let tree;
  try {
    act(() => {
      tree = create(
        page({
          sheet: {
            strength: [
              { key: 'realm', n: 6 },
              { key: 'golden', n: 5 },
              { key: 'longhu', n: 1, left: 3 },
            ],
            block: [
              { key: 'refine', n: 99 },
              { key: 'jingang', n: 8 },
            ],
          },
        }),
      );
    });
    const warnings = tree.root.findAllByProps({ className: 'jn-sheet-cap' });
    expect(warnings).toHaveLength(1);
    expect(warnings[0].children).toEqual(['上限 10，多出的 1 不生效']);
    const pills = tree.root.findAllByProps({ title: '临时药力' });
    expect(pills.map((node) => node.children.join(''))).toEqual([' +1', ' +8']);
    act(() => tree.root.findByType('button').props.onClick());
    expect(
      tree.root
        .findByProps({ 'data-stat': 'damage' })
        .findByType('span')
        .children.join(''),
    ).toBe('55% / 300%');
  } finally {
    act(() => tree?.unmount());
  }
});

test('畸形属性不破坏角色抽屉，切换空快照时移除上一份报告', () => {
  const hero = {
    class: 'warrior',
    realm: 1,
    rate: Infinity,
    fight_max_hp: Number.MAX_SAFE_INTEGER,
    fight_mods: { damage: Infinity, ward: -5, vigor: 20 },
    beast_out: 2,
    beasts: [],
    beast_mods: { vigor: 20 },
    sheet: {
      hp: [{ key: '__proto__', n: 5 }, { key: 'class', n: 84 }, null],
      strength: [
        { key: 'longhu', n: 1, left: Infinity },
        { key: 'realm', n: NaN },
      ],
      block: 'invalid',
      rate: { base: 10 },
      meditation_pct: Infinity,
      equip: { sets: [null, { element: 'constructor' }], score: Infinity },
    },
    tribulation: {
      seal_hp: Infinity,
      seal_damage: NaN,
      trials: [{ seal: {} }, { seal: {} }],
    },
    relic_bonuses: [
      null,
      { id: {}, hp: 1 },
      { id: 'heart_jade', level: Infinity, mods: { speed: Infinity } },
    ],
    meridian_summary: {
      total_levels: Number.MAX_SAFE_INTEGER,
      beast_pct: Infinity,
      mods: { focus: NaN },
    },
  };
  let tree;
  try {
    act(() => {
      tree = create(page({ hero }));
    });
    const byId = (id) =>
      tree.root.findAllByProps({ 'data-testid': 'stat-advisor-' + id });
    const header = JSON.stringify(tree.toJSON());
    expect(header).toContain('生命 160 · 伤害 +0% · 护心 0 次');
    expect(header).toContain('已贯通 24 / 24 重');
    expect(header).not.toMatch(/NaN|Infinity|undefined|出战灵兽|__proto__/);
    act(() => byId('toggle')[0].props.onClick());
    expect(byId('report')).toHaveLength(1);
    const report = JSON.stringify(tree.toJSON());
    expect(report).toContain('160');
    expect(report).toContain('640');
    expect(report).not.toMatch(/NaN|Infinity|undefined|出战灵兽另加|−0%/);
    act(() => tree.update(page({ hero: null })));
    expect(byId('report')).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).toContain('暂无角色属性');
  } finally {
    act(() => tree?.unmount());
  }
});

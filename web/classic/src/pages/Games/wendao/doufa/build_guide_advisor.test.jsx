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
import { beforeAll, describe, expect, test } from 'bun:test';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import BuildGuideAdvisorPanel from './BuildGuideAdvisorPanel';
import { deriveBuildGuideAdvisor } from './build_guide_advisor';

let i18n;

const gear = (slot, element, quality = 4) => ({
  id: `${slot}-${element}`,
  slot,
  element,
  quality,
  base: {},
  affixes: [],
});

const hero = (overrides = {}) => ({
  equip_summary: {
    equipped: {
      weapon_charm: gear('weapon_charm', 3),
      robe: gear('robe', 3),
      pendant: gear('pendant', 3),
      boots: gear('boots', 3),
    },
    total_mods: { haste: 8, speed: 8 },
    sets: [{ element: 3, count: 4, pieces: 4 }],
  },
  arms: { loadout: { weapons: ['sword'], skill: 'shadow_step' } },
  meridians: { chong: 2, dai: 2 },
  cards: [],
  beasts: [],
  beast_out: 0,
  ...overrides,
});

beforeAll(async () => {
  i18n = i18next.createInstance();
  await i18n.init({
    lng: 'zh-CN',
    fallbackLng: false,
    keySeparator: false,
    resources: { 'zh-CN': zhCN },
  });
});

describe('R34-GJ build guide advisor', () => {
  test('returns five immutable paths with weighted shortfalls and met checks', () => {
    const input = hero();
    const report = deriveBuildGuideAdvisor(input);
    expect(report).not.toBeNull();
    expect(report.recommended).toBe('qinglian');
    expect(report.archetypes).toHaveLength(5);
    expect(report.archetypes[0].percent).toBe(100);
    expect(report.archetypes[0].gaps).toEqual([]);
    expect(report.archetypes[0].completed.length).toBeGreaterThan(0);
    expect(report.archetypes[1].gaps.length).toBeLessThanOrEqual(3);
    expect(report.archetypes[1].gaps[0].priority).toBe(1);
    expect(Object.isFrozen(report)).toBe(true);
    expect(Object.isFrozen(report.archetypes[1].gaps[0])).toBe(true);
    expect(input.equip_summary.sets[0].count).toBe(4);
  });

  test('fails closed for inherited, sparse, unsafe, and throwing snapshot fields', () => {
    const input = hero();
    expect(deriveBuildGuideAdvisor(Object.create(input))).toBeNull();
    expect(
      deriveBuildGuideAdvisor({
        ...input,
        cards: [, { up: true }],
      }),
    ).toBeNull();
    expect(
      deriveBuildGuideAdvisor({
        ...input,
        equip_summary: {
          ...input.equip_summary,
          total_mods: { haste: 2 ** 53 },
        },
      }),
    ).toBeNull();
    const broken = {};
    Object.defineProperty(broken, 'hero', {
      get() {
        throw new Error('read once');
      },
    });
    expect(deriveBuildGuideAdvisor(broken)).toBeNull();
  });

  test('panel renders a read-only report after expansion', () => {
    let tree;
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <BuildGuideAdvisorPanel hero={hero()} />
        </I18nextProvider>,
      );
    });
    expect(
      tree.root.findAllByProps({ 'data-testid': 'build-guide-advisor-report' }),
    ).toHaveLength(0);
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'build-guide-advisor-toggle' })
        .props.onClick(),
    );
    expect(
      tree.root.findByProps({ 'data-testid': 'build-guide-advisor-report' }),
    ).toBeDefined();
  });
});

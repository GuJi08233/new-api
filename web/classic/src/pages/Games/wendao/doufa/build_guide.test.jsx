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
import BuildGuidePanel from './BuildGuidePanel';
import { BUILD_GUIDE_RULES, evaluateBuildArchetypes } from './build_guide';

let i18n;
beforeAll(async () => {
  i18n = i18next.createInstance();
  await i18n.init({
    lng: 'zh-CN',
    fallbackLng: false,
    keySeparator: false,
    resources: { 'zh-CN': { translation: {} } },
  });
});

const gear = (slot, element, quality = 4) => ({
  id: `${slot}-${element}`,
  slot,
  element,
  quality,
  base: {},
  affixes: [],
});

const heroWith = ({
  element = 3,
  mods = {},
  beast = null,
  skill = 'shadow_step',
  weapons = ['sword'],
  meridians = {},
  cards = [],
} = {}) => ({
  equip_summary: {
    equipped: {
      weapon_charm: gear('weapon_charm', element),
      robe: gear('robe', element),
      pendant: gear('pendant', element),
      boots: gear('boots', element),
    },
    total_mods: mods,
    sets: element === 3 ? [{ element, count: 4, pieces: 4 }] : [],
  },
  arms: { loadout: { weapons, skill } },
  meridians,
  cards,
  beasts: beast ? [beast] : [],
  beast_out: beast?.id || 0,
});

const evaluationFor = (id, hero) =>
  evaluateBuildArchetypes(hero).find((item) => item.id === id);

describe('Combat Build Guide engine', () => {
  test('scores each complete archetype at 100%', () => {
    const complete = [
      [
        'qinglian',
        heroWith({
          mods: { haste: 8, speed: 8 },
          meridians: { chong: 2, dai: 2 },
        }),
      ],
      [
        'jiuxiao',
        heroWith({
          element: 0,
          mods: { damage: 18, focus: 8 },
          skill: 'thunder_seal',
          weapons: ['thunder'],
          meridians: { du: 2 },
        }),
      ],
      [
        'xuanwu',
        heroWith({
          element: 2,
          mods: { vigor: 40, ward: 1 },
          skill: 'lotus_ward',
          weapons: ['bell'],
          meridians: { ren: 2 },
          beast: { id: 1, kind: 'gui', stage: 1, bond: 40 },
        }),
      ],
      [
        'lihuo',
        heroWith({
          mods: { damage: 25 },
          skill: 'nova',
          weapons: ['fan'],
          meridians: { du: 2 },
          cards: [
            { id: 'm_bolt', up: true },
            { id: 'm_ward', up: true },
            { id: 'm_ignite', up: true },
          ],
        }),
      ],
      [
        'taichu',
        heroWith({
          skill: 'lotus_ward',
          meridians: { yangwei: 2 },
          cards: [
            { id: 'm_bolt', up: true },
            { id: 'm_ward', up: true },
            { id: 'm_ignite', up: true },
            { id: 'm_meditate', up: true },
          ],
          beast: { id: 2, kind: 'hu', stage: 2, awaken: 1, bond: 60 },
        }),
      ],
    ];
    for (const [id, hero] of complete) {
      const result = evaluationFor(id, hero);
      expect(result.percent).toBe(100);
      expect(result.completed).toHaveLength(
        BUILD_GUIDE_RULES.find((rule) => rule.id === id).checks.length,
      );
      expect(result.gaps).toEqual([]);
    }
  });

  test('chooses the fast fire setup over a partial defensive setup', () => {
    const result = evaluateBuildArchetypes(
      heroWith({
        mods: { haste: 8, speed: 8 },
        meridians: { chong: 2, dai: 2 },
      }),
    );
    expect(result.find((item) => item.recommended).id).toBe('qinglian');
    expect(
      result.find((item) => item.id === 'qinglian').percent,
    ).toBeGreaterThan(result.find((item) => item.id === 'xuanwu').percent);
  });

  test('keeps an empty or new hero finite and at zero', () => {
    const result = evaluateBuildArchetypes(null);
    expect(result).toHaveLength(5);
    expect(
      result.every(
        (item) => Number.isFinite(item.percent) && item.percent === 0,
      ),
    ).toBe(true);
    expect(result.find((item) => item.recommended).id).toBe('qinglian');
  });

  test('panel actions call the cave and practice callbacks', () => {
    let caveCalls = 0;
    let practiceCalls = 0;
    let renderer;
    act(() => {
      renderer = create(
        <I18nextProvider i18n={i18n}>
          <BuildGuidePanel
            hero={heroWith()}
            onGoCave={() => {
              caveCalls += 1;
            }}
            onGoPractice={() => {
              practiceCalls += 1;
            }}
          />
        </I18nextProvider>,
      );
    });
    act(() =>
      renderer.root
        .findByProps({ 'data-testid': 'build-guide-go-cave' })
        .props.onClick(),
    );
    act(() =>
      renderer.root
        .findByProps({ 'data-testid': 'build-guide-go-practice' })
        .props.onClick(),
    );
    expect(caveCalls).toBe(1);
    expect(practiceCalls).toBe(1);
  });
});

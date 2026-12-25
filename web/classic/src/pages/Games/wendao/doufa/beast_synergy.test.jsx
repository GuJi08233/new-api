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
import { afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import en from '../../../../i18n/locales/en.json';
import BeastSynergyGuide from './BeastSynergyGuide';
import { evaluateBeastSynergy } from './beast_synergy';
import Fight from './Fight';
import DoufaPractice from './index';

const hero = {
  class: 'mage',
  realm: 3,
  tower: { unlocked: true, floor: 6 },
  beasts: [
    {
      id: 1,
      kind: 'lu',
      name: '小青',
      stage: 1,
      level: 12,
      aptitude: 3,
      bond: 60,
    },
    { id: 2, kind: 'yuan', stage: 1, level: 12, aptitude: 3, bond: 60 },
    { id: 3, kind: 'baihu', stage: 1, level: 12, aptitude: 3, bond: 60 },
  ],
  beast_out: 1,
  beast_bonds: {
    active_ids: ['element_trio'],
    current_active_ids: [],
    bonds: [
      {
        id: 'element_trio',
        required_kinds: ['baihu', 'lu', 'gui'],
        progress: 2,
        target: 3,
        unlocked: false,
      },
      {
        id: 'fox_aura',
        required_kinds: ['hu'],
        progress: 0,
        target: 1,
        unlocked: false,
      },
    ],
  },
};

describe('beast synergy', () => {
  test('ranks each individual for the scene, compares to the deployed beast and leaves the view intact', () => {
    const copy = structuredClone(hero);
    const tower = evaluateBeastSynergy(hero);
    expect(tower.ranked.map(({ id }) => id)).toEqual([2, 1, 3]);
    expect(tower.top.score).toBe(57);
    expect(tower.current.score).toBe(47);
    expect(tower.gap).toBe(10);
    expect(evaluateBeastSynergy(hero, 'burst').top.kind).toBe('baihu');
    expect(evaluateBeastSynergy(hero, 'sustain')).toMatchObject({
      top: { kind: 'lu' },
      gap: 0,
      isBest: true,
    });
    expect(hero).toEqual(copy);
  });

  test('uses the next boss preview and values protection more when climbing beyond the realm', () => {
    const view = {
      beasts: [
        { id: 1, kind: 'gui' },
        { id: 2, kind: 'baihu' },
      ],
      tower: { floor: 6, next_floor: { floor: 20, boss: true } },
    };
    expect(evaluateBeastSynergy({ ...view, realm: 5 })).toMatchObject({
      boss: true,
      floor: 20,
      top: { kind: 'baihu' },
    });
    expect(evaluateBeastSynergy({ ...view, realm: 1 }).top.kind).toBe('gui');
    expect(
      evaluateBeastSynergy({ ...hero, tower: { floor: 4 } }).top.kind,
    ).toBe('baihu');
  });

  test('matches two-piece sets, lets the fox resonate with any set and respects explicit view values', () => {
    const view = {
      beasts: [
        { id: 1, kind: 'gui' },
        { id: 2, kind: 'hu' },
        { id: 3, kind: 'que' },
        { id: 4, kind: 'gui', resonance: false },
      ],
      equip_summary: {
        sets: [
          { element: 2, pieces: 2 },
          { element: 3, count: 1 },
        ],
      },
    };
    const water = evaluateBeastSynergy(view).ranked;
    expect(
      water
        .filter((b) => b.resonance)
        .map((b) => b.id)
        .sort(),
    ).toEqual([1, 2]);
    const fire = evaluateBeastSynergy({
      ...view,
      equip_summary: {
        equipped: { robe: { id: 1, element: 3 }, boots: { id: 2, element: 3 } },
      },
    }).ranked;
    expect(
      fire
        .filter((b) => b.resonance)
        .map((b) => b.id)
        .sort(),
    ).toEqual([2, 3]);
  });

  test('uses only equipped gear, preserves element zero and honors a deployed false flag', () => {
    const view = {
      beasts: [
        { id: 1, kind: 'baihu' },
        { id: 2, kind: 'hu' },
        { id: 3, kind: 'que' },
      ],
      beast_out: 1,
      equip: { robe: 7, boots: 9 },
      gear_bag: [
        null,
        { id: 7, slot: 'robe', element: 0 },
        { id: 9, slot: 'boots', element: 0 },
        { id: 10, slot: 'robe', element: 3 },
        { id: 11, slot: 'boots', element: 3 },
      ],
    };
    const result = evaluateBeastSynergy(view, 'burst');
    expect(result.current).toMatchObject({ resonance: true, matchingSet: 0 });
    expect(result.ranked.filter((b) => b.resonance).map((b) => b.id)).toEqual([
      1, 2,
    ]);
    expect(
      evaluateBeastSynergy({ ...view, beast_resonance: false }).current
        .resonance,
    ).toBe(false);
    expect(
      evaluateBeastSynergy({ ...view, equip: { robe: 7, boots: 7 } }).current
        .resonance,
    ).toBe(false);
  });

  test('invalid entries cannot unlock bonds, trigger metal resonance or duplicate a pet', () => {
    const result = evaluateBeastSynergy({
      beasts: [
        null,
        { id: 0, kind: 'hu' },
        { id: 8, kind: 'baihu', stage: 99, awaken: 3 },
        { id: 8, kind: 'hu' },
        { id: 9, kind: 'lu', hatch: 'bad' },
      ],
      beast_out: 8,
      beast_patrols: [null, {}],
      beast_dex: { lu: 'bad', gui: {}, que: Infinity, yuan: [], hu: true },
      beast_bonds: {
        active_ids: 'fox_aura',
        bonds: [
          null,
          {},
          { id: 'fox_aura', unlocked: 'false', required_kinds: [], target: 1 },
        ],
      },
      equip_summary: {
        sets: [null, { pieces: 2 }, { element: null, count: 3 }],
        equipped: { robe: { id: 1 }, boots: { id: 2, element: null } },
      },
    });
    expect(result.ranked).toHaveLength(1);
    expect(result.current).toMatchObject({
      id: 8,
      resonance: false,
      stage: 0,
      awaken: 0,
    });
    expect(result).toMatchObject({
      hasEggs: false,
      isBest: true,
      gap: 0,
      combat: { active: 0 },
      cultivation: { total: 0 },
    });
  });

  test('locked and invalid towers never apply a stale boss or realm penalty', () => {
    for (const tower of [
      { unlocked: false, floor: 9, next_floor: { floor: 10, boss: true } },
      { floor: -1, next_floor: { floor: NaN, boss: 'false' } },
      [],
      null,
    ]) {
      expect(evaluateBeastSynergy({ ...hero, tower, realm: 0 })).toMatchObject({
        boss: false,
        pressure: 0,
        top: { kind: 'yuan' },
      });
    }
    expect(
      evaluateBeastSynergy({ ...hero, realm: undefined, tower: { floor: 18 } })
        .pressure,
    ).toBe(0);
  });

  test('separates permanent dex records from the kinds currently needed for cultivation', () => {
    const { combat, cultivation } = evaluateBeastSynergy({
      ...hero,
      beast_dex: { baihu: 3, lu: 2, gui: 2, yuan: 2, hu: 1 },
    });
    expect(combat).toMatchObject({
      active: 2,
      total: 4,
      next: { id: 'element_full', missing: 1, candidates: ['que'] },
    });
    expect(cultivation).toMatchObject({
      active: 0,
      next: { id: 'element_trio', missing: 1, candidates: ['gui'] },
    });
  });

  test('counts sacred species once and uses progress for training goals, even with repeated kinds', () => {
    const view = {
      beasts: [
        { id: 1, kind: 'que', stage: 2 },
        { id: 2, kind: 'que', stage: 2 },
      ],
      beast_dex: { baihu: 1, lu: 1, gui: 1, yuan: 1, hu: 1 },
      beast_bonds: {
        bonds: [
          { id: 'sacred_chorus', progress: 2, target: 2, unlocked: true },
          {
            id: 'heart_companions',
            required_kinds: ['baihu', 'lu'],
            progress: 1,
            target: 3,
            unlocked: false,
          },
        ],
      },
    };
    const { combat, cultivation } = evaluateBeastSynergy(view);
    expect(combat.next).toMatchObject({ id: 'sage_chorus', missing: 1 });
    expect(combat.next.candidates).not.toContain('que');
    expect(cultivation).toMatchObject({
      active: 1,
      next: { goal: 'heart_companions', missing: 2, candidates: [] },
    });
  });

  test('excludes eggs, keeps patrolling beasts in the scores and keeps the active beast on ties', () => {
    const result = evaluateBeastSynergy(
      {
        beasts: [
          { id: 5, kind: 'hu', hatch: 123 },
          { id: 4, kind: 'lu' },
          { id: 1, kind: 'lu' },
          { id: 3, kind: 'baihu' },
        ],
        beast_patrols: [{ beast_id: 3 }],
        beast_out: 4,
      },
      'burst',
    );
    expect(result.ranked.map((item) => item.id)).toEqual([3, 4, 1]);
    expect(result.top.id).toBe(4);
    expect(result.isBest).toBe(true);
    expect(result.combat.active).toBe(0);
  });

  test('caps fully trained scores at 100 and tolerates empty or partial views', () => {
    const result = evaluateBeastSynergy(
      {
        class: 'ranger',
        beasts: [
          {
            id: 2,
            kind: 'baihu',
            level: 30,
            stage: 2,
            aptitude: 5,
            bond: 100,
            awaken: 3,
            resonance: true,
          },
          { id: 1, kind: 'baihu', aptitude: Infinity, level: NaN, bond: -5 },
          null,
          { id: 3, kind: 'unknown' },
        ],
        beast_dex: { gui: 3, lu: 2, que: 1, yuan: 1, hu: 1 },
        beast_out: 99,
      },
      'burst',
    );
    expect(result.top).toMatchObject({ score: 100, stars: 3 });
    expect(result.ranked).toHaveLength(2);
    expect(result.ranked[1].score).toBeLessThan(100);
    expect(result.ranked[1].score).toBeGreaterThanOrEqual(0);
    expect(result.current).toBeNull();
    expect(result.combat.next).toBeNull();
    expect(evaluateBeastSynergy(null)).toMatchObject({
      ranked: [],
      top: null,
      gap: null,
    });
  });
});

describe('BeastSynergyGuide', () => {
  const i18n = createInstance();
  let tree;
  beforeAll(async () => {
    await i18n.init({
      lng: 'zh-CN',
      keySeparator: false,
      fallbackLng: false,
      interpolation: { escapeValue: false },
      resources: { 'zh-CN': zhCN, en },
    });
  });

  afterEach(async () => {
    act(() => tree?.unmount());
    tree = null;
    await i18n.changeLanguage('zh-CN');
  });

  function render(element) {
    const page = <I18nextProvider i18n={i18n}>{element}</I18nextProvider>;
    act(() => {
      if (tree) tree.update(page);
      else tree = create(page);
    });
  }

  const byId = (id) =>
    tree.root.findByProps({ 'data-testid': `beast-synergy-${id}` });
  const toggle = () =>
    act(() =>
      byId('guide')
        .findByProps({ className: 'df-synergy-toggle' })
        .props.onClick(),
    );
  const click = (id) => act(() => byId(id).props.onClick());
  const text = () => JSON.stringify(tree.toJSON());

  test('practice mounts a collapsed guide only after character creation and never dispatches actions', () => {
    const send = mock();
    render(<DoufaPractice hero={hero} act={send} trialMode />);
    expect(
      tree.root.findAllByProps({ 'data-testid': 'beast-synergy-guide' }),
    ).toHaveLength(0);
    render(<DoufaPractice key='pick' hero={hero} act={send} />);
    expect(byId('guide').findAllByType('button')).toHaveLength(1);
    toggle();
    expect(byId('tower').props['aria-pressed']).toBe(true);
    expect(text()).toContain('首选 石猿');
    expect(text()).toContain('首选高 10 分');
    expect(text()).toContain('下一项「五行聚灵」· 还缺玄龟。');
    click('burst');
    expect(text()).toContain('首选 白虎');
    expect(text()).toContain('金刃疾袭');
    click('row-1');
    expect(text()).toContain('生息甘露');
    expect(text()).toContain('达到 20 级可进化升星');
    expect(text()).toContain('洗髓还可提升 2 点资质');
    click('sustain');
    expect(text()).toContain('当前出战已是本场景最佳搭配');
    toggle();
    expect(byId('guide').findAllByType('button')).toHaveLength(1);
    expect(send).not.toHaveBeenCalled();
  });

  test('empty, egg, patrol and idle guidance follows hero updates without a DOM', () => {
    render(<BeastSynergyGuide hero={null} />);
    toggle();
    expect(text()).toContain('尚未拥有灵兽');
    render(
      <BeastSynergyGuide
        hero={{ beasts: [{ id: 8, kind: 'lu', hatch: 1 }] }}
      />,
    );
    expect(text()).toContain('灵兽蛋正在孵化');
    const beasts = [{ id: 8, kind: 'lu', resonance: true, skill_cd: 240 }];
    render(
      <BeastSynergyGuide hero={{ beasts, beast_patrols: [{ beast_id: 8 }] }} />,
    );
    expect(text()).toContain('灵兽都在外派');
    render(<BeastSynergyGuide hero={{ beasts }} />);
    expect(text()).toContain('尚未派出灵兽');
    expect(text()).toContain('共鸣冷却 4.0 秒');
  });

  test('identical beasts remain distinguishable and the current one wins a tie', () => {
    render(
      <BeastSynergyGuide
        hero={{
          beasts: [
            { id: 5, kind: 'lu' },
            { id: 6, kind: 'lu' },
          ],
          beast_out: 6,
        }}
      />,
    );
    toggle();
    expect(text()).toContain('首选 青鹿 #6');
    expect(text()).toContain('青鹿 #5');
    expect(text()).not.toContain('首选高 0 分');
    expect(byId('row-6').props['aria-pressed']).toBe(true);
    click('row-5');
    expect(byId('row-5').props['aria-pressed']).toBe(true);
    expect(text()).toContain('首选 青鹿 #6');
  });

  test('practice tolerates missing rules, malformed collections and an invalid cooldown', () => {
    const partial = {
      beasts: {},
      arms: { loadout: { weapons: {} } },
      beast_bonds: { bonds: {} },
      beast_patrols: {},
      equip_summary: { sets: {} },
    };
    render(<DoufaPractice hero={partial} />);
    toggle();
    expect(text()).toContain('尚未拥有灵兽');
    render(
      <DoufaPractice
        hero={{
          ...partial,
          beast_out: 7,
          beasts: [
            {
              id: 7,
              kind: 'lu',
              stage: 2,
              skill_cd: Infinity,
              resonance: true,
            },
          ],
        }}
      />,
    );
    expect(text()).toContain('共鸣冷却 3.5 秒');
    expect(text()).toContain('当前出战已是本场景最佳搭配');
    expect(text()).not.toMatch(/NaN|Infinity|undefined|炼气/);
  });

  test('practice heartbeats leave the guide untouched while changes to the build refresh it', () => {
    render(<DoufaPractice hero={hero} />);
    toggle();
    const panel = byId('guide').props;
    render(
      <DoufaPractice busy hero={{ ...hero, now: 200, exp: 123, travel: {} }} />,
    );
    expect(byId('guide').props).toBe(panel);
    render(
      <DoufaPractice
        hero={{
          ...hero,
          equip_summary: { sets: [{ element: 1, count: 2, pieces: 2 }] },
        }}
      />,
    );
    expect(text()).toContain('青木长生');
    expect(text()).toContain('首选 小青');
    render(<DoufaPractice hero={{ ...hero, beast_out: 2 }} />);
    expect(text()).toContain('当前出战已是本场景最佳搭配');
    render(
      <DoufaPractice hero={{ ...hero, tower: { unlocked: true, floor: 4 } }} />,
    );
    expect(text()).toContain('第 5 层是首领层');
    expect(text()).toContain('首选 白虎');
  });

  test('inspecting another beast leaves the deployed beast and its additive bonuses intact in practice', () => {
    // Hero.View gives power 23 after 25% awakening on base 18. The
    // permanent 20% bond applies to the same base in ActiveBeastSetup.
    const view = {
      class: 'mage',
      beast_out: 11,
      beasts: [
        {
          id: 11,
          kind: 'lu',
          stage: 2,
          awaken: 2,
          power: 23,
          level: 21,
          aptitude: 4,
          bond: 89,
          resonance: false,
          skill_cd: 240,
        },
        {
          id: 12,
          kind: 'baihu',
          stage: 1,
          level: 12,
          resonance: true,
          skill_cd: 240,
        },
        { id: 13, kind: 'hu', resonance: true, skill_cd: 270 },
      ],
      beast_patrols: [{ beast_id: 13, ready: true }],
      beast_bonds: { active_ids: ['element_trio', 'fox_aura'], power_pct: 20 },
      beast_dex: { lu: 3, baihu: 2, hu: 1, gui: 1 },
      equip_summary: { sets: [{ element: 0, pieces: 2, count: 2 }] },
    };
    render(<DoufaPractice hero={view} />);
    toggle();
    click('row-13');
    expect(text()).toContain('庚金剑意');
    expect(text()).not.toContain('洗髓还可提升');
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'doufa-hero-build-toggle' })
        .props.onClick(),
    );
    act(() =>
      tree.root.findByProps({ theme: 'solid', block: true }).props.onClick(),
    );
    expect(tree.root.findByType(Fight).props.setup.beast).toEqual({
      kind: 'lu',
      power: 26,
      stage: 2,
      resonance: false,
    });
    expect(
      tree.root.findAllByProps({ 'data-testid': 'beast-synergy-guide' }),
    ).toHaveLength(0);
  });

  test('switching language preserves the scene and translates growth targets and skills', async () => {
    const view = {
      ...hero,
      beast_bonds: {
        bonds: [
          { id: 'heart_companions', target: 3, progress: 1, unlocked: false },
        ],
      },
    };
    render(<BeastSynergyGuide hero={view} />);
    toggle();
    click('burst');
    expect(text()).toContain('还需 2 只灵兽的亲密达到 80');
    await act(async () => {
      await i18n.changeLanguage('en');
    });
    expect(byId('burst').props['aria-pressed']).toBe(true);
    expect(text()).toContain('Golden Blade Rush');
    expect(text()).toContain('80 trust');
    expect(text()).not.toContain('wendao.beastSynergy.');
    expect(text()).not.toContain('{{');
  });
});

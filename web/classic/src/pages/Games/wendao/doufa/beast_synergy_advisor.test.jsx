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
import BeastSynergyAdvisorPanel from './BeastSynergyAdvisorPanel';
import { beastSynergySnapshot } from './beast_synergy';
import { deriveBeastSynergyAdvisor } from './beast_synergy_advisor';
import DoufaPractice from './index';

const trio = [
  { id: 1, kind: 'baihu' },
  { id: 2, kind: 'lu' },
  { id: 3, kind: 'gui' },
];
const pair = trio.slice(0, 2);
const dex = { baihu: 3, lu: 1, gui: 3, que: 1, yuan: 1, hu: 1 };

describe('R33-FQ beast combinations', () => {
  test('permanent records survive release and never confer live bonuses', () => {
    const result = deriveBeastSynergyAdvisor({
      beasts: [],
      beast_dex: dex,
      beast_bonds: { active_ids: ['element_trio', 'fox_aura'] },
    });
    expect(result.combat.rows.every((row) => row.missing === 0)).toBe(true);
    expect(result.combat).toMatchObject({
      active: 4,
      total: { power_pct: 55, vigor: 45, damage: 18, regen: 10, focus: 6 },
      gain: {},
    });
    expect(result.cultivation).toMatchObject({
      active: 0,
      total: {},
      gain: { travel_pct: 2 },
    });
    expect(result.plan.kinds).toEqual(['hu']);
  });

  test('any three elemental species count in the codex, the garden needs the specific trio', () => {
    const hero = {
      beasts: [...pair, { id: 3, kind: 'que' }, { id: 4, kind: 'yuan' }],
      beast_slots: 4,
      beast_dex: { hu: 1 },
    };
    const before = structuredClone(hero);
    const { plan, combat, cultivation } = deriveBeastSynergyAdvisor(hero);
    expect(hero).toEqual(before);
    expect(combat.total).toEqual({ vigor: 15, focus: 6, power_pct: 20 });
    expect(cultivation.total).toEqual({});
    expect(plan.kinds).toEqual(['gui']);
    expect(plan.extraSlots).toBe(1);
    expect(plan.slotLimit).toBe(4);
    expect(plan.unlocks).toHaveLength(3);
    expect(combat.gain).toEqual({ damage: 8, regen: 10, power_pct: 20 });
    expect(cultivation.gain).toEqual({ cultivate_pct: 7 });
  });

  test('uses available eggs before new slots and counts neither egg nor duplicate id as hatched', () => {
    const egg = { id: 3, kind: 'gui', hatch: 200 };
    const result = deriveBeastSynergyAdvisor({
      beasts: [...pair, egg, { id: 3, kind: 'hu' }],
      beast_slots: 3,
      beast_out: 1,
      beast_patrols: [{ beast_id: 2 }],
    });
    expect(result.plan).toMatchObject({
      kinds: ['gui'],
      hatching: ['gui'],
      extraSlots: 0,
    });
    expect(result.combat).toMatchObject({
      active: 0,
      gain: { vigor: 15, power_pct: 10 },
    });
    expect(result.cultivation).toMatchObject({
      active: 0,
      gain: { cultivate_pct: 2 },
    });
  });

  test('finds a two-species combination shared by both groups', () => {
    const result = deriveBeastSynergyAdvisor({
      beasts: [trio[0], { id: 4, kind: 'hu' }],
      beast_slots: 4,
    });
    expect(result.plan.kinds).toEqual(['lu', 'gui']);
    expect(result.plan.unlocks).toHaveLength(2);
    expect(result.combat.gain).toEqual({ vigor: 15, power_pct: 10 });
    expect(result.cultivation.gain).toEqual({ cultivate_pct: 2 });
    expect(result.cultivation.total).toEqual({ travel_pct: 2 });
  });

  test('counts an unidentified egg once and includes existing shortages when keeping the roster', () => {
    const egg = Object.freeze({ id: 3, hatch: 123 });
    const beasts = Object.freeze([...pair, egg, egg]);
    for (const [beast_slots, extraSlots] of [
      [4, 0],
      [3, 1],
      [2, 2],
      [0, 4],
    ]) {
      const hero = Object.freeze({ beasts, beast_slots });
      const result = deriveBeastSynergyAdvisor(hero);
      expect(result.plan).toMatchObject({
        kinds: ['gui'],
        hatching: [],
        extraSlots,
        slotLimit: 0,
      });
      expect(result.combat.active + result.cultivation.active).toBe(0);
    }
  });

  test('prefers a feasible trio over a five-species preview when slot data is missing', () => {
    const { plan, cultivation } = deriveBeastSynergyAdvisor({
      beasts: [{ id: 1, kind: 'hu' }],
    });
    expect(plan.kinds).toEqual(['baihu', 'lu', 'gui']);
    expect(cultivation.gain).toEqual({ cultivate_pct: 2 });
  });

  test('individuals count for maturity, awakening and trust, but sacred stages require distinct species', () => {
    const { combat, cultivation, plan } = deriveBeastSynergyAdvisor({
      beasts: [
        { id: 1, kind: 'lu', stage: 2, awaken: 1, bond: 80 },
        { id: 2, kind: 'lu', stage: 2, bond: 100 },
        { id: 3, kind: 'hu', bond: 79 },
      ],
    });
    expect(combat.rows.find((row) => row.id === 'sage_chorus')).toMatchObject({
      missing: 1,
      active: false,
    });
    expect(cultivation.total).toEqual({ travel_pct: 6, cultivate_pct: 3 });
    expect(
      cultivation.rows.find((row) => row.id === 'heart_companions').missing,
    ).toBe(1);
    expect(plan.unlocks.every((row) => row.goal === 'collect')).toBe(true);
  });

  test('honors valid live rows and ignores legacy battle rows and invalid duplicates', () => {
    const result = deriveBeastSynergyAdvisor({
      beasts: [],
      beast_bonds: {
        active_ids: ['fox_aura'],
        current_active_ids: ['awakened_echo'],
        bonds: [
          null,
          { id: 'fox_aura', active: true, progress: 1, target: 1 },
          { id: 'element_trio', progress: 4, target: 3, unlocked: false },
          {
            id: 'heart_companions',
            progress: 3,
            target: 3,
            unlocked: true,
            bonus: { feed_exp_pct: 12 },
          },
          { id: 'heart_companions', progress: 3, target: 3, unlocked: true },
        ],
      },
    });
    expect(result.combat.total).toEqual({ focus: 6, power_pct: 10 });
    expect(result.cultivation.total).toEqual({
      cultivate_pct: 3,
      feed_exp_pct: 12,
    });
    expect(result.cultivation.active).toBe(2);
    expect(result.plan.kinds).toEqual(['hu']);
  });

  test('completed collections have no hypothetical gains or proposed duplicates', () => {
    const beasts = Object.keys(dex).map((kind, index) => ({
      kind,
      id: index + 1,
      bond: 80,
      stage: 2,
      awaken: 1,
    }));
    const result = deriveBeastSynergyAdvisor({ beasts });
    expect(result.plan).toBeNull();
    expect(result.combat.active).toBe(4);
    expect(result.cultivation).toMatchObject({
      active: 6,
      total: { cultivate_pct: 10, travel_pct: 6, feed_exp_pct: 10 },
      gain: {},
    });
  });

  test('rejects invalid ids, kinds, hatch times, dex tiers and growth values', () => {
    expect(deriveBeastSynergyAdvisor(null)).toBeNull();
    const { combat, cultivation } = deriveBeastSynergyAdvisor({
      beasts: [
        null,
        { id: 1, kind: '__proto__' },
        { id: -1, kind: 'hu' },
        { id: 2, kind: 'hu', hatch: -1 },
        { id: 3, kind: 'gui', stage: 99, awaken: 1, bond: Infinity },
        { id: 4, kind: 'lu', stage: 2, awaken: '1', bond: '80' },
      ],
      beast_dex: { baihu: 4, hu: true, que: NaN },
      beast_bonds: {
        bonds: {},
        active_ids: 'fox_aura',
        summary: { cultivate_pct: -9 },
      },
    });
    expect(combat.active).toBe(0);
    expect(cultivation.active).toBe(0);
    expect(combat.rows.find((row) => row.id === 'sage_chorus').missing).toBe(1);
  });

  test('ignores inherited fields, array holes and malformed snapshot containers', () => {
    const inherited = mock(() => 3);
    const history = Object.create({
      get hu() {
        return inherited();
      },
    });
    const ids = Object.setPrototypeOf(new Array(1), { 0: 'fox_aura' });
    const beasts = Object.setPrototypeOf(
      [Object.create({ id: 1, kind: 'hu' }), ,],
      {
        1: { id: 2, kind: 'hu' },
      },
    );
    const { combat, cultivation } = deriveBeastSynergyAdvisor({
      beasts,
      beast_dex: history,
      beast_bonds: {
        active_ids: ids,
        current_active_ids: ids,
        bonds: [
          Object.create({
            id: 'fox_aura',
            progress: 1,
            target: 1,
            unlocked: true,
          }),
          {
            id: 'heart_companions',
            progress: 3,
            target: 3,
            unlocked: true,
            bonus: Object.create({ feed_exp_pct: 99 }),
          },
        ],
      },
    });
    expect(inherited).not.toHaveBeenCalled();
    expect(combat.active).toBe(0);
    expect(cultivation.total).toEqual({ feed_exp_pct: 10 });
    expect(
      deriveBeastSynergyAdvisor(Object.create({ beasts: trio })),
    ).toBeNull();
    expect(
      deriveBeastSynergyAdvisor({ beast_bonds: 'bad', beast_dex: [] }),
    ).toBeNull();
    const { proxy, revoke } = Proxy.revocable([], {});
    revoke();
    expect(deriveBeastSynergyAdvisor({ beasts: proxy })).toBeNull();
  });

  test('invalid hatch values never award ownership or corrupt gains', () => {
    const unsafe = Number.MAX_SAFE_INTEGER + 1;
    const { combat, cultivation, plan } = deriveBeastSynergyAdvisor({
      beasts: [
        ...pair,
        ...[null, NaN, -1, Infinity, unsafe].map((hatch, index) => ({
          id: 3 + index,
          kind: 'gui',
          hatch,
        })),
        { id: unsafe, kind: 'gui' },
      ],
      beast_slots: 3,
      beast_dex: { gui: unsafe, hu: -1 },
      beast_bonds: {
        bonds: [
          {
            id: 'element_trio',
            target: 3,
            progress: 2,
            unlocked: false,
            bonus: { cultivate_pct: unsafe },
          },
        ],
      },
    });
    expect(plan).toMatchObject({ kinds: ['gui'], hatching: [], extraSlots: 0 });
    expect(combat.total).toEqual({});
    expect(cultivation.total).toEqual({});
    expect(cultivation.gain).toEqual({ cultivate_pct: 2 });
  });
});

describe('BeastSynergyAdvisorPanel', () => {
  const i18n = createInstance();
  let tree;
  beforeAll(async () => {
    await i18n.init({
      lng: 'zh-CN',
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
    tree.root.findByProps({ 'data-testid': 'beast-synergy-advisor' + id });
  const toggle = () => act(() => byId('-toggle').props.onClick());
  const text = () => JSON.stringify(tree.toJSON());

  test('a foreign or forged snapshot cannot replace this hero or supply callbacks', () => {
    const hero = { beasts: pair };
    const injected = mock(() => {
      throw Error('foreign callback');
    });
    for (const snapshot of [
      beastSynergySnapshot({ beasts: trio }),
      {
        get available() {
          return injected();
        },
      },
      { available: true, combat: { map: injected } },
      null,
    ]) {
      render(<BeastSynergyAdvisorPanel hero={hero} snapshot={snapshot} />);
      if (!byId('-toggle').props['aria-expanded']) toggle();
      expect(text()).toContain('白虎、青鹿、玄龟');
    }
    expect(injected).not.toHaveBeenCalled();
  });

  test('practice, guide and disclosure share own reads across aliased entries and throwing getters', () => {
    const fail = mock(() => {
      throw new Error('unreadable');
    });
    const bad = Object.freeze({
      id: 3,
      kind: 'gui',
      get hatch() {
        return fail();
      },
    });
    const stage = mock(() => 2);
    const beasts = mock(() =>
      Object.freeze([
        {
          ...pair[0],
          get stage() {
            return stage();
          },
        },
        pair[1],
        bad,
        bad,
      ]),
    );
    const progress = mock(() => 2);
    const bond = Object.freeze({
      id: 'element_trio',
      target: 3,
      unlocked: false,
      get progress() {
        return progress();
      },
      bonus: { cultivate_pct: 4 },
    });
    const bonds = mock(() => ({ bonds: [bond, bond] }));
    const slots = mock(() => 2);
    const hero = Object.freeze({
      beast_out: 1,
      get beasts() {
        return beasts();
      },
      get beast_slots() {
        return slots();
      },
      get beast_bonds() {
        return bonds();
      },
    });
    render(<DoufaPractice hero={hero} />);
    expect(fail).not.toHaveBeenCalled();
    act(() =>
      tree.root.findByProps({ className: 'df-synergy-toggle' }).props.onClick(),
    );
    toggle();
    expect(text()).toContain('搭配新增 · 闭关修为 +4%');
    expect(text()).toContain('还需 1 个兽苑空位');
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'beast-synergy-burst' })
        .props.onClick(),
    );
    toggle();
    toggle();
    for (const getter of [beasts, slots, bonds, stage, progress, fail])
      expect(getter).toHaveBeenCalledTimes(1);
  });

  test('slot changes update the forecast and combinations above the garden cap are labeled', () => {
    const hero = { beasts: pair, beast_slots: 2 };
    render(<DoufaPractice hero={hero} />);
    act(() =>
      tree.root.findByProps({ className: 'df-synergy-toggle' }).props.onClick(),
    );
    toggle();
    expect(text()).toContain('还需 1 个兽苑空位');
    render(<DoufaPractice hero={{ ...hero, beast_slots: 3 }} />);
    expect(text()).not.toContain('兽苑空位');
    render(
      <DoufaPractice
        hero={{ beasts: [...trio, { id: 4, kind: 'que' }], beast_slots: 4 }}
      />,
    );
    expect(text()).toContain('超出兽苑 4 个位置的上限');
    expect(text()).toContain('仅作理论预览');
  });

  test('stays read-only inside practice across heartbeats and scenario changes, then updates on hatching', () => {
    const send = mock();
    const hero = {
      class: 'mage',
      realm: 3,
      beast_slots: 3,
      beasts: [...pair, { ...trio[2], hatch: 300 }],
    };
    render(<DoufaPractice hero={hero} act={send} />);
    act(() =>
      tree.root.findByProps({ className: 'df-synergy-toggle' }).props.onClick(),
    );
    expect(byId('-toggle').props['aria-expanded']).toBe(false);
    toggle();
    const report = byId('-report').props;
    expect(text()).toContain('补齐 玄龟，可激活 2 项羁绊');
    expect(text()).toContain('玄龟 已在孵化');
    expect(text()).toContain('搭配新增 · 生命 +15 · 出战灵技威力 +10%');
    render(<DoufaPractice hero={{ ...hero, now: 101 }} act={send} />);
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'beast-synergy-burst' })
        .props.onClick(),
    );
    expect(byId('-report').props).toBe(report);
    render(<DoufaPractice hero={{ ...hero, beasts: trio }} act={send} />);
    expect(byId('-report').props).not.toBe(report);
    expect(text()).toContain('当前合计 · 闭关修为 +2%');
    expect(text()).toContain('还需 1 个兽苑空位');
    expect(text()).not.toContain('已在孵化');
    expect(send).not.toHaveBeenCalled();
  });

  test('does not read the roster while closed, exposes only a disclosure and updates language in place', async () => {
    const read = mock(() => pair);
    const hero = {
      get beasts() {
        return read();
      },
    };
    render(<BeastSynergyAdvisorPanel hero={hero} />);
    expect(read).not.toHaveBeenCalled();
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    toggle();
    expect(read).toHaveBeenCalledTimes(1);
    expect(byId('-toggle').props['aria-expanded']).toBe(true);
    expect(text()).toContain('白虎、青鹿、玄龟');
    await act(async () => {
      await i18n.changeLanguage('en');
    });
    expect(text()).toContain('Any three distinct elemental species');
    expect(text()).not.toMatch(/wendao\.|{{|NaN|undefined|Infinity/);
    expect(read).toHaveBeenCalledTimes(1);
    toggle();
    render(
      <BeastSynergyAdvisorPanel
        hero={{
          get beasts() {
            return read();
          },
        }}
      />,
    );
    expect(read).toHaveBeenCalledTimes(1);
    expect(
      tree.root.findAllByProps({
        'data-testid': 'beast-synergy-advisor-report',
      }),
    ).toHaveLength(0);
  });
});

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
import { beforeAll, expect, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../../i18n/locales/zh-CN.json';
import * as advisor from './stat_advisor';
import StatAdvisorPanel from './StatAdvisorPanel';

const i18n = i18next.createInstance();
beforeAll(() => i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh } }));

const { deriveStatAdvisor } = advisor;
const part = (key, n) => ({ key, n });
const points = (report) =>
  Object.fromEntries(report.breakdown.map(({ key, points }) => [key, points]));

// hero.go Hero.sheet and journeySetup. ClassHP in the cultivation sheet
// is 84, but doufa starts a warrior at 140 before adding Vigor.
const hero = {
  class: 'warrior',
  realm: 2,
  layer: 3,
  sheet: {
    hp: [
      part('class', 84),
      part('layer', 10),
      part('realm', 60),
      part('spring', 6),
      part('refine', 9),
      part('temper', 7),
      part('sect', 15),
    ],
    hp_cap: 999,
    strength: [
      part('realm', 2),
      part('refine', 1),
      part('golden', 1),
      part('longhu', 1),
    ],
    strength_cap: 10,
    block: [part('refine', 10), part('jingang', 8)],
    block_cap: 99,
    rate: [part('meridian_resonance', 10)],
    equip: {
      total_mods: {
        damage: 10,
        vigor: 20,
        speed: 4,
        haste: 5,
        pierce: 1,
        ward: 1,
      },
    },
    meridian: {
      mods: { vigor: 12, regen: 8, damage: 6, speed: 5, dodge: 6, reach: 6 },
    },
    beast_bond: { mods: { vigor: 15, focus: 6 }, power_pct: 20 },
  },
  buffs: { longhu: { power: 1 }, jingang: { power: 8 } },
  cards: [{ up: true }, {}, { up: true }],
  relic_bonuses: [
    { hp: 9, mods: { regen: 10 } },
    { block: 10, mods: { dodge: 6 } },
    { strength: 1, mods: { reach: 8 } },
  ],
  tribulation: {
    trials: [{ seal: {} }, {}, { seal: {} }],
    seal_hp: 15,
    seal_damage: 2,
  },
  beast_mods: { vigor: 25, ward: 2 },
  fight_max_hp: 327,
  fight_mods: {
    vigor: 187,
    damage: 45,
    ward: 2,
    speed: 9,
    haste: 5,
    pierce: 1,
    regen: 18,
    dodge: 12,
    focus: 6,
    reach: 14,
  },
};

test('rebuilds HeroView from parts without counting summaries, pills or refinement twice', () => {
  const report = deriveStatAdvisor({
    ...hero,
    fight_mods: undefined,
    fight_max_hp: undefined,
  });
  expect(report.hp).toBe(327);
  expect(report.hpCap).toBe(640);
  expect(report.training).toEqual([
    { key: 'hp', value: 191, cap: 999, room: 808, overflow: 0 },
    { key: 'strength', value: 4, cap: 10, room: 6, overflow: 0 },
    { key: 'block', value: 10, cap: 99, room: 89, overflow: 0 },
    { key: 'temper', value: 7, cap: 30, room: 23, overflow: 0 },
  ]);
  // forge.go clampMods / equip.go modsScore
  const caps = {
    damage: 300,
    vigor: 500,
    speed: 300,
    haste: 80,
    regen: 300,
    dodge: 80,
    focus: 80,
    reach: 300,
    pierce: 5,
    ward: 5,
  };
  const weights = {
    damage: 4,
    vigor: 1,
    speed: 3,
    haste: 4,
    regen: 2,
    dodge: 3,
    focus: 4,
    reach: 2,
    pierce: 25,
    ward: 30,
  };
  for (const [key, value] of Object.entries(hero.fight_mods)) {
    expect(report.stats[key], key).toEqual({
      value,
      cap: caps[key],
      weight: weights[key],
      room: caps[key] - value,
      overflow: 0,
    });
  }
  expect(report.score).toBe(623);
  expect(report.beastGain).toBe(85);
  expect(points(report)).toEqual({
    base: 110,
    spring: 6,
    temper: 7,
    sect: 15,
    golden: 20,
    relic: 93,
    buff: 58,
    cards: 8,
    gear: 147,
    meridian: 97,
    bond: 39,
    seals: 23,
  });
  const both = deriveStatAdvisor({
    ...hero,
    equip_summary: hero.sheet.equip,
    meridian_summary: hero.sheet.meridian,
    beast_bonds: hero.sheet.beast_bond,
  });
  expect(both.partial).toBe(false);
  expect(both.breakdown).toEqual(report.breakdown);
  expect(both.breakdown.reduce((n, row) => n + row.share, 0)).toBeCloseTo(100);
});

test('permanent caps precede pill effects and wards use the combined integer block', () => {
  const report = deriveStatAdvisor({
    sheet: {
      hp: [part('class', 84), part('refine', 920)],
      strength: [part('realm', 6), part('golden', 5), part('longhu', 3)],
      block: [part('refine', 110), part('jingang', 9)],
    },
  });
  expect(report.training.map((row) => row.overflow)).toEqual([5, 1, 11]);
  expect(report.stats.damage.value).toBe(65);
  expect(report.stats.vigor).toMatchObject({
    value: 500,
    room: 0,
    overflow: 523,
  });
  expect(report.stats.ward).toMatchObject({ value: 5, room: 0, overflow: 4 });
});

test('shares are computed per effective stat and capped points are conserved', () => {
  const report = deriveStatAdvisor({
    fight_mods: { ward: 5, damage: 10 },
    equip_summary: { total_mods: { ward: 4, damage: 10 }, score: 999 },
    meridian_summary: { mods: { ward: 2 } },
    beast_mods: { ward: 1 },
  });
  expect(report.score).toBe(190);
  expect(report.beastGain).toBe(0);
  expect(report.breakdown).toEqual([
    { key: 'gear', points: 140, share: 73.7 },
    { key: 'meridian', points: 50, share: 26.3 },
  ]);
  expect(report.advice[0]).toEqual({ key: 'cap', stats: ['ward'] });
});

test('separates set overflow inside EquipSummary from the final journey clamp', () => {
  const result = deriveStatAdvisor({
    fight_mods: { ward: 5 },
    equip_summary: {
      gear_mods: { ward: 5 },
      set_mods: { ward: 1 },
      total_mods: { ward: 5 },
    },
    meridian_summary: { mods: { ward: 1 } },
  });
  expect(result.stats.ward.overflow).toBe(2);
  expect(points(result)).toEqual({ gear: 125, meridian: 25 });
  const repeated = deriveStatAdvisor({
    fight_mods: { ward: 6 },
    equip_summary: { total_mods: { ward: 6 } },
  });
  expect(repeated.stats.ward.overflow).toBe(1);
});

test('keeps fractional source weights through both caps before rounding final points', () => {
  const sheet = { strength: [part('realm', 6), part('golden', 5)] };
  const capped = deriveStatAdvisor({ sheet });
  expect(capped.stats.damage.value).toBe(50);
  expect(capped.breakdown).toEqual([
    { key: 'base', points: 109, share: 54.5 },
    { key: 'golden', points: 91, share: 45.5 },
  ]);
  const both = deriveStatAdvisor({
    sheet,
    equip_summary: { total_mods: { damage: 280 } },
  });
  expect(both.stats.damage.overflow).toBe(30);
  expect(points(both)).toEqual({ gear: 1018, base: 99, golden: 83 });
  expect(both.breakdown.map((row) => row.share)).toEqual([84.8, 8.3, 6.9]);
});

test('a zero build has no shares and extreme sources conserve every effective point and tenth', () => {
  const zero = deriveStatAdvisor({ fight_mods: {}, sheet: {} });
  expect(zero.score).toBe(0);
  expect(zero.breakdown).toEqual([]);
  expect(zero.beastGain).toBe(0);
  for (const row of Object.values(zero.stats)) {
    expect(row).toMatchObject({ value: 0, room: row.cap, overflow: 0 });
  }
  const max = Number.MAX_SAFE_INTEGER;
  const attack = { vigor: max, damage: max, ward: max };
  const report = deriveStatAdvisor({
    class: 'mage',
    realm: 1,
    tempered: max,
    temper_cap: max,
    sheet: {
      hp: [part('class', 70), part('realm', max), part('layer', max)],
      strength: [part('realm', max), part('golden', max)],
      block: [part('refine', max), part('jingang', max)],
    },
    fight_max_hp: max,
    meridian_summary: { mods: attack },
    equip_summary: { gear_mods: attack, set_mods: attack },
    relic_bonuses: [{ mods: attack }, { mods: attack }],
    beast_bonds: { mods: attack },
  });
  expect(report.hp).toBe(605);
  expect(report.hpCap).toBe(605);
  expect(report.training.at(-1)).toMatchObject({ value: 20, cap: 20, room: 0 });
  expect(report.score).toBe(1850);
  expect(report.breakdown.reduce((sum, row) => sum + row.points, 0)).toBe(1850);
  expect(
    report.breakdown.reduce((sum, row) => sum + Math.round(row.share * 10), 0),
  ).toBe(1000);
  for (const { share, points } of report.breakdown) {
    expect(share).toBeGreaterThanOrEqual(0);
    expect(share).toBeLessThanOrEqual(100);
    expect(points).toBeGreaterThan(0);
  }
  for (const row of [...report.training, ...Object.values(report.stats)]) {
    expect(row.value + row.room).toBe(row.cap);
    expect(row.overflow).toBeGreaterThanOrEqual(0);
    expect(
      Object.values(row)
        .filter((n) => typeof n === 'number')
        .every(Number.isSafeInteger),
    ).toBe(true);
  }
});

test('Go omitempty zeros override stale sources, while a missing preview rebuilds them', () => {
  const sheet = {
    hp: [part('layer', 5)],
    strength: [part('realm', 1)],
  };
  expect(deriveStatAdvisor({ sheet }).score).toBe(25);
  const empty = deriveStatAdvisor({ sheet, fight_mods: {} });
  expect(empty.partial).toBe(true);
  expect(empty.score).toBe(0);
  expect(empty.breakdown).toEqual([]);
});

test('only unlocked next ranks compete by effective gain per stone, respecting cumulative mods', () => {
  const snapshot = {
    realm: 1,
    fight_mods: { vigor: 499, damage: 6, reach: 6 },
    meridian_summary: {
      levels: { du: 1, dai: 3 },
      mods: { damage: 6, reach: 6 },
    },
    meridianSpecs: [
      {
        id: 'ren',
        min_realm: 0,
        costs: [{ stone: 120, essence: 15 }],
        level_mods: [{ vigor: 12, regen: 8 }],
      },
      {
        id: 'du',
        min_realm: 0,
        costs: [null, { stone: 260, essence: 35 }],
        level_mods: [
          { damage: 6, reach: 6 },
          { damage: 12, reach: 12 },
        ],
      },
      {
        id: 'yangqiao',
        min_realm: 2,
        costs: [{ stone: 320, essence: 40 }],
        level_mods: [{ damage: 5, haste: 6 }],
      },
    ],
  };
  const first = deriveStatAdvisor(snapshot);
  expect(first.weak).toEqual(['meridian']);
  expect(first.advice[0]).toEqual({
    key: 'meridian',
    id: 'ren',
    level: 1,
    stone: 120,
    essence: 15,
    gain: 17,
  });
  const next = deriveStatAdvisor({
    ...snapshot,
    fight_mods: { ...snapshot.fight_mods, regen: 300 },
  });
  expect(next.advice).toContainEqual({
    key: 'meridian',
    id: 'du',
    level: 2,
    stone: 260,
    essence: 35,
    gain: 36,
  });
  const locked = deriveStatAdvisor({
    ...snapshot,
    meridianSpecs: snapshot.meridianSpecs.slice(2),
  });
  expect(locked.weak).toEqual([]);
  const unknownPrice = deriveStatAdvisor({
    ...snapshot,
    meridianSpecs: [
      {
        ...snapshot.meridianSpecs[0],
        costs: [{ stone: 120, essence: 15, ore: 1 }],
      },
    ],
  });
  expect(unknownPrice.advice).toEqual([{ key: 'practice' }]);
});

test('five elements use equipped slots and the active hatched beast, with any set for a fox', () => {
  const view = {
    class: 'mage',
    beast_out: 1,
    beasts: [
      { id: 1, kind: 'gui' },
      { id: 2, kind: 'hu' },
    ],
    equip_summary: {
      equipped: {
        robe: { element: 2 },
        pendant: { element: 0 },
        boots: { element: 0 },
      },
      sets: [{ element: 0, pieces: 2, count: 2 }],
      total_mods: { pierce: 1, damage: 8 },
    },
  };
  const report = deriveStatAdvisor(view);
  expect(report.affinity).toEqual({
    counts: [2, 0, 1, 0, 0],
    empty: 1,
    resonance: { element: 2, gap: 1 },
    focus: { stat: 'focus', element: 2 },
  });
  expect(report.advice).toEqual([{ key: 'gear', n: 1 }]);
  expect(
    deriveStatAdvisor({ ...view, beast_out: 2 }).affinity.resonance.gap,
  ).toBe(0);
  expect(
    deriveStatAdvisor({ ...view, beasts: [{ id: 1, kind: 'gui', hatch: 5 }] })
      .affinity.resonance,
  ).toBeNull();
  expect(
    deriveStatAdvisor({ ...view, class: 'ranger' }).affinity.focus,
  ).toEqual({ stat: 'haste', element: 3 });
});

test('key, realm and unclaimed seal gate advice, including max realm at all caps', () => {
  const ready = {
    ...hero,
    layer: 9,
    bottleneck: true,
    break_key: 'nascent_lotus',
    keys: {},
  };
  expect(deriveStatAdvisor(ready).advice[0].key).toBe('key');
  const report = deriveStatAdvisor({ ...ready, keys: { nascent_lotus: 1 } });
  expect(report.advice).toEqual([
    { key: 'break' },
    { key: 'seals', gain: 23 },
    { key: 'temper', n: 23 },
  ]);
  expect(report.weak).toEqual(['temper', 'seals']);
  const maxed = deriveStatAdvisor({
    ...ready,
    realm: 6,
    tempered: 70,
    fight_max_hp: 640,
    fight_mods: {
      damage: 300,
      vigor: 500,
      speed: 300,
      haste: 80,
      regen: 300,
      dodge: 80,
      focus: 80,
      reach: 300,
      pierce: 5,
      ward: 5,
    },
  });
  expect(maxed.weak).toEqual([]);
  expect(maxed.advice).toEqual([{ key: 'full' }]);
  expect(maxed.score).toBe(4955);
});

test('only an available beast adds its passive after caps, independently of resonance', () => {
  const beast = { id: 1, kind: 'gui', mods: { ward: 2, vigor: 25 } };
  const view = {
    fight_mods: { ward: 4, vigor: 498, focus: 8, regen: 25 },
    beast_out: 1,
    beasts: [beast],
    equip_summary: {
      equipped: { robe: { element: 2 }, boots: { element: 2 } },
    },
  };
  const active = deriveStatAdvisor(view);
  expect(active.affinity.resonance).toEqual({ element: 2, gap: 0 });
  // Water two-piece grants 8 focus and 25 regen independently of the beast.
  expect(active.score).toBe(700);
  expect(active.beastGain).toBe(32);
  for (const change of [
    { beast_out: 0 },
    { beast_out: null },
    { beast_out: 2 },
    { beasts: null },
    { beasts: [] },
    { beasts: [null, { ...beast, hatch: 1 }] },
    { beasts: [{ ...beast, hatch: NaN }] },
    { beasts: [{ ...beast, kind: 'constructor' }] },
    { beast_patrols: [{ beast_id: 1, ready: true }] },
  ]) {
    const report = deriveStatAdvisor({
      hero: {
        ...view,
        ...change,
        beast_mods: beast.mods,
        beast_resonance: true,
      },
    });
    expect(report.beastGain).toBe(0);
    expect(report.affinity.resonance).toBeNull();
    expect(report.breakdown).toEqual(active.breakdown);
  }
});

test('four-piece preview reconstructs both tiers and retains pre-clamp equipment overflow', () => {
  const equipped = {
    weapon_charm: { element: 4, base: { stat: 'ward', val: 2 } },
    robe: { element: 4, base: { stat: 'ward', val: 2 } },
    pendant: { element: 4, base: { stat: 'ward', val: 1 } },
    boots: { element: 4, base: { stat: 'ward', val: 1 } },
  };
  const total = { ward: 5, vigor: 90, dodge: 10 };
  const compact = deriveStatAdvisor({ equip_summary: { equipped } });
  const complete = deriveStatAdvisor({
    equip_summary: {
      equipped,
      gear_mods: { ward: 5 },
      set_mods: { ward: 2, vigor: 90, dodge: 10 },
      total_mods: total,
    },
    fight_mods: total,
  });
  expect(compact.stats.ward).toMatchObject({ value: 5, overflow: 3 });
  expect(points(compact)).toEqual({ gear: 270 });
  expect(compact.stats).toEqual(complete.stats);
  expect(compact.breakdown).toEqual(complete.breakdown);
});

test('counts distinct equipped pieces and allows at most four pieces across partial set rows', () => {
  const report = deriveStatAdvisor({
    class: 'warrior',
    beast_out: 1,
    beasts: [{ id: 1, kind: 'hu', resonance: true }],
    equip_summary: {
      equipped: {
        robe: { element: 4, id: 1 },
        boots: { element: 4, id: 1 },
        pendant: { slot: 'boots', element: 4, id: 2 },
        weapon_charm: { element: Infinity },
      },
      sets: [{ element: 4, count: 4, pieces: 2 }],
      total_mods: { ward: 1 },
    },
  });
  expect(report.affinity).toEqual({
    counts: [0, 0, 0, 0, 1],
    empty: 3,
    resonance: { element: -1, gap: 1 },
    focus: { stat: 'reach', element: -1 },
  });
  const sets = deriveStatAdvisor({
    equip_summary: {
      sets: [
        { element: 2, count: 4, pieces: 2 },
        { element: 2, count: 4, pieces: 4 },
        { element: 4, count: 2, pieces: 2 },
      ],
    },
  });
  expect(sets.affinity.counts).toEqual([0, 0, 4, 0, 0]);
});

test('legacy totals survive pill-only rows and known class HP constrains the preview', () => {
  const report = deriveStatAdvisor({
    class: 'ranger',
    strength: 3,
    block: 10,
    sheet: {
      strength: [part('longhu', 1)],
      block: [part('jingang', 8)],
    },
    fight_max_hp: Number.MAX_SAFE_INTEGER,
  });
  expect(report.stats.damage.value).toBe(20);
  expect(report.stats.ward.value).toBe(1);
  expect(report.hp).toBe(128);
  expect(report.hpCap).toBe(610);
  const hpOnly = deriveStatAdvisor({ class: 'mage', fight_max_hp: 130 });
  expect(hpOnly.stats.vigor.value).toBe(25);
  expect(hpOnly.hpCap).toBe(605);
  expect(hpOnly.score).toBe(25);
});

test('empty, legacy and malformed snapshots remain bounded, finite and read-only', () => {
  for (const view of [null, undefined, {}, { hero: null }])
    expect(deriveStatAdvisor(view)).toBeNull();
  const minimal = deriveStatAdvisor({
    fight_mods: { damage: 5 },
    fight_max_hp: 100,
  });
  expect(minimal.breakdown).toEqual([{ key: 'other', points: 20, share: 100 }]);
  expect(minimal.partial).toBe(true);
  const cards = new Array(1000000);
  cards[79] = { up: true };
  Object.defineProperty(cards, 80, {
    get() {
      throw Error('past MaxCards');
    },
  });
  const snapshot = Object.freeze({
    sheet: Object.freeze({
      hp: [null, part('class', -1)],
      block: false,
      strength: {},
    }),
    fight_mods: { damage: NaN, vigor: -0, speed: Infinity, ward: -3 },
    equip_summary: { sets: {}, total_mods: { damage: -7 } },
    cards,
    realm: -Infinity,
    relic_bonuses: 'invalid',
    tribulation: { trials: [null] },
  });
  const report = deriveStatAdvisor(snapshot);
  expect(report.score).toBe(4);
  expect(report).toEqual(deriveStatAdvisor(snapshot));
  JSON.stringify(report, (_, value) => {
    if (typeof value === 'number') {
      expect(Number.isFinite(value)).toBe(true);
      expect(Object.is(value, -0)).toBe(false);
    }
    return value;
  });
});

test('legacy totals subtract dungeon HP and keep a per-realm growth limit without parts', () => {
  const view = {
    class: 'mage',
    max_hp: 85,
    realm: 1,
    layer: 8,
    strength: 2,
    block: 12,
  };
  const report = deriveStatAdvisor(view);
  expect(report.hp).toBe(132);
  expect(report.hpCap).toBe(605);
  expect(report.stats.damage.value).toBe(10);
  expect(report.stats.ward.value).toBe(1);
  expect(report.advice).toEqual([{ key: 'layer', n: 5 }]);
  expect(report.partial).toBe(true);
});

test('toggle mounts a single report, announces overflow and stops derivation while closed', () => {
  const derive = spyOn(advisor, 'deriveStatAdvisor');
  const page = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <StatAdvisorPanel {...snapshot} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(
        page({ ...hero, fight_mods: { ...hero.fight_mods, ward: 6 } }),
      );
    });
    const button = tree.root.findByType('button');
    expect(button.props['aria-expanded']).toBe(false);
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => button.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(button.props['aria-expanded']).toBe(true);
    expect(
      tree.root.findByProps({ id: button.props['aria-controls'] }).props.hidden,
    ).toBe(false);
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('溢出 1');
    expect(text).toContain('护心 已达上限');
    expect(text).not.toMatch(/games\.wendao|NaN|Infinity|undefined/);
    act(() => button.props.onClick());
    act(() => tree.update(page({ fight_mods: {} })));
    expect(derive).toHaveBeenCalledTimes(1);
    expect(
      tree.root.findAllByProps({ 'data-testid': 'stat-advisor-report' }),
    ).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
  }
});

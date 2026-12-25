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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../../i18n/locales/en.json';
import { WendaoClockContext, useWendaoNow } from '../context';
import ForgeCodexPanel from './ForgeCodexPanel';
import { deriveForgeCodex, forgeQualityOdds, forgeView } from './forge_codex';

const rules = {
  max_bag: 40,
  forge_costs: [
    { stone: 120, ore: 60 },
    { stone: 220, ore: 110 },
  ],
  catalysts: [
    { key: '' },
    { key: 'zhuguo' },
    { key: 'lingzhi' },
    { key: 'lotus' },
  ],
  sets: [
    {
      element: 0,
      two: { damage: 8, pierce: 1 },
      four: { damage: 16, pierce: 1, reach: 15 },
    },
    {
      element: 1,
      two: { vigor: 25, regen: 20 },
      four: { vigor: 50, regen: 40, ward: 1 },
    },
    {
      element: 2,
      two: { focus: 8, regen: 25 },
      four: { focus: 14, regen: 45, dodge: 8 },
    },
    {
      element: 3,
      two: { damage: 10, haste: 8 },
      four: { damage: 18, haste: 14, speed: 8 },
    },
    {
      element: 4,
      two: { vigor: 30, ward: 1 },
      four: { vigor: 60, ward: 1, dodge: 10 },
    },
  ],
};
const bag = ['weapon_charm', 'robe', 'pendant', 'boots'].map((slot, i) => ({
  slot,
  id: i + 1,
  quality: i === 3 ? 4 : 3,
  enhance: i === 2 ? 4 : 5,
  element: 0,
}));
const hero = {
  cave: { forge: 3 },
  realm: 1,
  forge_pity: { points: 4, max: 5 },
  gear_bag: bag,
  equip: { weapon_charm: 1, robe: 2 },
  essence: 550,
};
const res = { stone: 3800, ore: 1890 };
const rare = { zhuguo: 0, lingzhi: 4, lotus: 3 };
const view = forgeView({ hero, rules, res, rare });

test.each([
  [1, [55, 33, 10, 2, 0]],
  [2, [55, 33, 10, 2, 0]],
  [3, [35, 38, 20, 6, 1]],
  [5, [20, 34, 28, 14, 4]],
  [7, [10, 24, 34, 23, 9]],
  [9, [4, 16, 32, 32, 16]],
  [14, [4, 16, 32, 32, 16]],
])(
  'forge level %i uses the correct five quality weights',
  (level, expected) => {
    expect(forgeQualityOdds({ ...view, level })).toEqual(expected);
  },
);

test('catalysts move only available weights and preserve the forge total', () => {
  const { plans } = deriveForgeCodex({ ...view, level: 1 });
  expect(plans.map(({ odds }) => odds)).toEqual([
    [55, 33, 10, 2, 0],
    [40, 38, 16, 6, 0],
    [35, 19, 24, 16, 6],
    [30, 13, 0, 41, 16],
  ]);
  expect(forgeQualityOdds(view, 'zhu_guo')).toEqual([20, 43, 26, 10, 1]);
  expect(forgeQualityOdds(view, 'lingzhi')).toEqual([15, 24, 34, 20, 7]);
  expect(forgeQualityOdds(view, 'lotus')).toEqual([10, 18, 6, 45, 21]);
});

test('one miss fills a 4/5 meter, only the following forge is guaranteed', () => {
  const almost = deriveForgeCodex(view);
  expect(almost.toFill).toBe(1);
  expect(almost.guaranteedWithin).toBe(2);
  expect(almost.selected.odds).toEqual([35, 38, 20, 6, 1]);
  const full = deriveForgeCodex({ ...view, level: 1, points: 5 });
  expect(full.toFill).toBe(0);
  expect(full.guaranteedWithin).toBe(1);
  expect(full.selected.odds).toEqual([0, 0, 0, 100, 0]);
  expect(deriveForgeCodex({ ...view, points: 0 }).guaranteedWithin).toBe(6);
});

test('applies Yinwei before resonance and moves a quarter of the original Spirit Treasure weight', () => {
  // Same level, meridian and lottery as TestForgePityNaturalHitAndBoostedOdds.
  const input = forgeView({
    hero: {
      cave: { forge: 9 },
      meridian_summary: { forge_luck_pct: 12 },
      forge_pity: { points: 5, max: 5 },
    },
  });
  expect(forgeQualityOdds(input)).toEqual([0, 0, 0, 68, 32]);
  expect(forgeQualityOdds(input, 'lotus')).toEqual([0, 0, 0, 47, 53]);
  expect(forgeQualityOdds({ ...input, points: 0 }, 'lotus')).toEqual([
    0, 0, 12, 46, 42,
  ]);
});

test('authoritative hero quotes override tide and static rows, without reapplying bonuses or mutating inputs', () => {
  const input = {
    rules: {
      ...rules,
      odds: {
        lotus: [
          [30, 13, 0, 41, 16],
          [10, 18, 6, 45, 21],
        ],
      },
    },
    hero: {
      ...hero,
      tide: { tide: { key: 'iron_vein', bonus_pct: 15 } },
      forge_cost: { stone: 187, ore: 94 },
      forge_odds: { '': [0, 0, 0, 92, 8], lotus: [0, 0, 0, 61, 39] },
      forge_pity: { points: 5, max: 5 },
      meridian_summary: { forge_luck_pct: 8 },
    },
    res: { stone: 374, ore: 188 },
    rare,
  };
  const before = structuredClone(input);
  const codex = deriveForgeCodex(forgeView(input), 'lotus');
  expect(codex.plans[0].odds).toEqual([0, 0, 0, 92, 8]);
  expect(codex.selected.odds).toEqual([0, 0, 0, 61, 39]);
  expect(codex.selected.items.map((item) => item.need)).toEqual([187, 94, 1]);
  expect(codex.selected.availableNow).toBe(2);
  const legacy = forgeView({
    ...input,
    hero: { ...input.hero, forge_odds: undefined, forge_cost: undefined },
  });
  expect(legacy.oreCost).toBe(94);
  expect(forgeQualityOdds(legacy, 'lotus')).toEqual([0, 0, 0, 63, 37]);
  expect(input).toEqual(before);
});

test('malformed snapshots fall back to finite five-part odds and empty collections', () => {
  const malformed = forgeView({
    hero: {
      realm: Infinity,
      cave: { forge: NaN },
      forge_pity: { points: 999, max: NaN },
      forge_cost: { stone: NaN, ore: -1 },
      forge_odds: { '': [NaN, -4] },
      gear_bag: {},
      equip: null,
      equip_summary: { equipped: [] },
      meridian_summary: { forge_luck_pct: Infinity },
      essence: -1,
    },
    rules: {
      max_bag: NaN,
      catalysts: {},
      odds: { '': [null] },
      sets: {},
      enhance_costs: {},
      ascend_essence: NaN,
      ascend_stone: -1,
      ascend_rare_count: Infinity,
    },
    res: { stone: -1, ore: NaN },
    rare: null,
  });
  const codex = deriveForgeCodex(malformed, 'lotus', 99);
  expect(codex.plans).toHaveLength(4);
  for (const plan of codex.plans) {
    expect(plan.odds).toHaveLength(5);
    expect(plan.odds.every((value) => Number.isFinite(value))).toBe(true);
    expect(plan.odds.reduce((sum, value) => sum + value, 0)).toBe(100);
  }
  expect(codex.selected.key).toBe('lotus');
  expect(codex.free).toBe(40);
  expect(codex.slots.every(({ val }) => Number.isFinite(val))).toBe(true);
  expect(JSON.stringify(codex)).not.toContain('NaN');
});

test('room unlock, bag capacity and each material independently constrain forging', () => {
  const limited = { ...view, rules: { ...rules, max_bag: 5 } };
  const codex = deriveForgeCodex(limited, 'lingzhi');
  expect(codex.plans.map((plan) => plan.limit)).toEqual([17, 0, 4, 3]);
  expect(codex.selected.availableNow).toBe(1);
  expect(deriveForgeCodex({ ...limited, level: 0 }).selected.availableNow).toBe(
    0,
  );
  expect(
    deriveForgeCodex({ ...limited, gearBag: [...bag, bag[0]] }).selected
      .availableNow,
  ).toBe(0);
  const poor = deriveForgeCodex({ ...view, stone: 219, ore: 108 }, 'zhuguo');
  expect(poor.selected.limit).toBe(0);
  expect(poor.selected.items.map(({ missing }) => missing)).toEqual([1, 2, 1]);
});

test('preview uses the current realm, and only valid worn slots contribute to both set thresholds', () => {
  const { slots, sets } = deriveForgeCodex(view);
  expect(slots.map(({ stat, val }) => [stat, val])).toEqual([
    ['damage', 19],
    ['vigor', 48],
    ['regen', 34],
    ['speed', 15],
  ]);
  expect(sets[0]).toMatchObject({
    count: 2,
    activeTwo: true,
    activeFour: false,
  });
  const invalid = deriveForgeCodex({ ...view, equip: { robe: 1, boots: 4 } });
  expect(invalid.sets[0].count).toBe(1);
  const equipped = Object.fromEntries(bag.map((gear) => [gear.slot, gear]));
  const combined = deriveForgeCodex(
    forgeView({
      rules,
      hero: { ...hero, equip_summary: { equipped } },
    }),
  );
  expect(combined.sets[0]).toMatchObject({
    count: 4,
    activeTwo: true,
    activeFour: true,
  });
  expect(combined.sets.slice(1).every(({ count }) => count === 0)).toBe(true);
});

test('infusion totals sum individually rounded steps, ascension needs an actual +5 Spirit Treasure', () => {
  const { steps, total, ascend, toImmortal } = deriveForgeCodex(view);
  expect(steps.map(({ items }) => items.map((item) => item.need))).toEqual([
    [55, 380, 190],
    [77, 532, 266],
    [105, 722, 361],
    [138, 950, 475],
    [176, 1216, 608],
  ]);
  expect(total.items.map(({ need, missing }) => [need, missing])).toEqual([
    [551, 1],
    [3800, 0],
    [1900, 10],
  ]);
  expect(ascend.items.map(({ key, need }) => [key, need])).toEqual([
    ['essence', 180],
    ['stone', 1200],
    ['lotus', 2],
  ]);
  expect(ascend.eligible).toBe(2);
  expect(ascend.availableNow).toBe(1);
  expect(
    toImmortal.items.map(({ key, need, missing }) => [key, need, missing]),
  ).toEqual([
    ['essence', 731, 181],
    ['stone', 5000, 1200],
    ['ore', 1900, 10],
    ['lotus', 2, 0],
  ]);
  expect(deriveForgeCodex({ ...view, level: 0 }).ascend.availableNow).toBe(0);
  expect(
    deriveForgeCodex({ ...view, gearBag: bag.slice(2) }).ascend.availableNow,
  ).toBe(0);
  const short = deriveForgeCodex({
    ...view,
    essence: 179,
    stone: 1190,
    lotus: 1,
  });
  expect(short.ascend.items.map((item) => item.missing)).toEqual([1, 10, 1]);
  expect(short.ascend.availableNow).toBe(0);
});

test('rule-provided infusion and ascension costs take precedence', () => {
  const custom = {
    ...rules,
    enhance_costs: [[{ essence: 20, cost: { stone: 105, ore: 40 } }]],
    ascend_essence: 250,
    ascend_stone: 1500,
    ascend_rare: 'lingzhi',
    ascend_rare_count: 3,
  };
  const codex = deriveForgeCodex({ ...view, rules: custom }, '', 0);
  expect(codex.toImmortal).toBeNull();
  expect(codex.steps[0].items.map((item) => item.need)).toEqual([20, 105, 40]);
  expect(codex.ascend.items.map(({ key, need }) => [key, need])).toEqual([
    ['essence', 250],
    ['stone', 1500],
    ['lingzhi', 3],
  ]);
});

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en },
    interpolation: { escapeValue: false },
  });
});

let tree;
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});
const byId = (id) =>
  tree.root.findByProps({ 'data-testid': 'forge-codex-' + id });
const click = (id) => act(() => byId(id).props.onClick());
const body = () => JSON.stringify(tree.toJSON());

test('starts collapsed, selects a catalyst without forging and shows equipped tiers, upgrades and shortages', () => {
  const onSelect = mock(() => {});
  const panel = (catalyst) => (
    <I18nextProvider i18n={i18n}>
      <ForgeCodexPanel {...view} catalyst={catalyst} onSelect={onSelect} />
    </I18nextProvider>
  );
  act(() => {
    tree = create(panel(''));
  });
  expect(byId('toggle').props['aria-expanded']).toBe(false);
  expect(body()).not.toContain('No catalyst');
  click('toggle');
  expect(body()).toContain('within 2 more attempts');
  expect(byId('catalyst-none').props['aria-pressed']).toBe(true);
  click('catalyst-zhuguo');
  expect(onSelect).toHaveBeenCalledTimes(1);
  expect(onSelect).toHaveBeenCalledWith('zhuguo');
  act(() => tree.update(panel('zhuguo')));
  expect(byId('catalyst-zhuguo').props['aria-pressed']).toBe(true);
  expect(body()).toContain('Short by 1');
  expect(body()).not.toMatch(/wendao\.|\{\{|\p{Script=Han}/u);
  click('sets');
  expect(
    byId('set-0')
      .findAllByType('svg')
      .map((icon) => icon.props['aria-label']),
  ).toEqual(['Active']);
  expect(body()).toContain('Damage +19%');
  expect(body()).toContain('Melee reach +15%');
  expect(body()).toContain('Heart Guard ×1');
  expect(body()).not.toMatch(/wendao\.|\{\{|\p{Script=Han}/u);
  click('quality-4');
  expect(body()).toContain('Damage +23%');
  click('upgrade');
  expect(body()).toContain('Immortal Artifact · Infusion');
  expect(body()).toContain('+5 Spirit Treasures 2 · Can ascend now 1');
  click('quality-3');
  expect(body()).toContain('Short by 10');
  expect(body()).not.toMatch(/wendao\.|\{\{|\p{Script=Han}/u);
  click('toggle');
  expect(body()).not.toContain('Infusion');
});

test('a ticking parent does not redraw the collapsed or open codex, but a new balance updates it', () => {
  let now = 100;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  function Parent({ stone }) {
    const time = useWendaoNow();
    const data = forgeView({
      rules,
      hero: { ...hero, now: time },
      rare: { ...rare },
      res: { ...res, stone },
    });
    return (
      <>
        <time>{time}</time>
        <ForgeCodexPanel {...data} />
      </>
    );
  }
  const page = (stone) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent stone={stone} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    tree = create(page(3800));
  });
  for (const expanded of [false, true]) {
    if (expanded) click('toggle');
    const before = byId('panel').props;
    act(() => {
      now += 1;
      for (const listener of listeners) listener();
    });
    expect(tree.root.findByType('time').children).toEqual([String(now)]);
    expect(byId('panel').props).toBe(before);
    expect(listeners.size).toBe(1);
  }
  expect(body()).toContain('Can forge now 17');
  act(() => tree.update(page(0)));
  expect(body()).toContain('Can forge now 0');
});

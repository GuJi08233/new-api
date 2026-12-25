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
import { afterEach, beforeAll, expect, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import vectors from '../../../../../../../pkg/wendao/testdata/artifact_compare.json';
import en from '../../../../i18n/locales/en.json';
import { WendaoClockContext, useWendaoNow } from '../context';
import GearSetCodexPanel from './GearSetCodexPanel';
import { computeGearScore, gearModsMap } from './text';
import { deriveGearSetCodex, gearSetView } from './gear_set_codex';

const weapon = {
  id: 1,
  slot: 'weapon_charm',
  element: 0,
  quality: 2,
  realm: 0,
  enhance: 4,
  enchant: 'edge',
  score: 304,
  base: { stat: 'damage', val: 12 },
  affixes: [
    { stat: 'ward', val: 1 },
    { stat: 'haste', val: 4 },
  ],
};
const robe = {
  id: 2,
  slot: 'robe',
  element: 1,
  quality: 1,
  realm: 0,
  base: { stat: 'vigor', val: 20 },
  affixes: [
    { stat: 'speed', val: 3 },
    { stat: 'damage', val: 4 },
  ],
};
const pendant = {
  id: 3,
  slot: 'pendant',
  element: 1,
  quality: 3,
  realm: 0,
  enhance: 5,
  base: { stat: 'regen', val: 29 },
  affixes: [
    { stat: 'regen', val: 26 },
    { stat: 'damage', val: 11 },
    { stat: 'focus', val: 5 },
  ],
};
const boots = {
  id: 4,
  slot: 'boots',
  element: 1,
  quality: 0,
  realm: 0,
  base: { stat: 'speed', val: 4 },
  affixes: [{ stat: 'haste', val: 2 }],
};
const hero = {
  cave: { forge: 1 },
  realm: 6,
  gear_bag: [
    weapon,
    robe,
    pendant,
    boots,
    { ...robe, element: 0, id: 5 },
    { ...robe, element: 0, id: 6 },
    { ...weapon, id: 7 },
    { ...weapon, element: 1, id: 8 },
  ],
  equip: { weapon_charm: 1, robe: 2, pendant: 3, boots: 4 },
  essence: 115,
};
const res = { stone: 768, ore: 384 };
const rules = {
  reforge_essence: [10, 20, 35, 60, 100],
  reforge_stone: [60, 120, 220, 380, 600],
  reforge_lock_ess_pct: 60,
  reforge_lock_stone_pct: 50,
};
const view = gearSetView({ hero, rules, res });

test('all five elements match the active two- and four-piece bonuses in the Go try-on vectors', () => {
  for (const { hero, candidate_id, current, preview } of vectors) {
    const replacement = hero.gear_bag.find((g) => g.id === candidate_id);
    const changed = { ...hero.equip, [replacement.slot]: candidate_id };
    for (const [equip, expected] of [
      [hero.equip, current],
      [changed, preview],
    ]) {
      const { sets } = deriveGearSetCodex({ hero: { ...hero, equip } });
      expect(sets).toHaveLength(5);
      const active = [];
      for (const { element, count, two, four, activeTwo, activeFour } of sets) {
        if (activeTwo) active.push({ element, count, pieces: 2, mods: two });
        if (activeFour) active.push({ element, count, pieces: 4, mods: four });
      }
      expect(active).toEqual(expected.sets);
    }
  }
});

test('one piece away from two and four distinguishes spare count from fillable slots', () => {
  const before = structuredClone(view);
  const { sets } = deriveGearSetCodex(view);
  expect(sets[0]).toMatchObject({
    count: 1,
    spares: 3,
    target: 2,
    gap: 1,
    availableSlots: ['robe'],
    missingSlots: ['pendant', 'boots'],
  });
  expect(sets[1]).toMatchObject({
    count: 3,
    spares: 1,
    target: 4,
    gap: 1,
    availableSlots: ['weapon_charm'],
    missingSlots: [],
  });
  expect(sets[2]).toMatchObject({ count: 0, spares: 0, gap: 2 });
  const full = deriveGearSetCodex({
    ...view,
    equip: { ...hero.equip, weapon_charm: 8 },
  });
  expect(full.sets[1]).toMatchObject({
    count: 4,
    spares: 0,
    activeTwo: true,
    activeFour: true,
    gap: 0,
  });
  expect(view).toEqual(before);
});

test('only positive, first-match IDs in the right slot are equipped, even with stale references', () => {
  const { sets, slots } = deriveGearSetCodex({
    ...view,
    gearBag: [
      null,
      weapon,
      { ...robe, id: 1 },
      { ...robe, id: 0 },
      { ...boots, id: '4' },
      { ...boots, id: 9, slot: 'ring' },
      { ...pendant, element: -1 },
    ],
    equip: { weapon_charm: 42, robe: 1, boots: 4, ring: 9, pendant: 3 },
  });
  expect(sets.map((s) => s.count)).toEqual([0, 0, 0, 0, 0]);
  expect(sets.map((s) => s.spares)).toEqual([1, 0, 0, 0, 0]);
  expect(slots.map((s) => s.id ?? 0)).toEqual([0, 0, 3, 0]);
});

test('infusion ranks the affordable Gear.Score gain after per-affix rounding and ignores fixed enchant score', () => {
  const { best, slots } = deriveGearSetCodex(view);
  // +4 → +5 adds 25, damage 18 → 19, ward 1 → 2 and haste 6 → 6.
  expect(best.slot).toBe('weapon_charm');
  expect(best.next).toEqual({
    gain: 59,
    ready: true,
    deltas: { damage: 1, ward: 1 },
    items: [
      { key: 'essence', have: 115, need: 115, missing: 0 },
      { key: 'stone', have: 768, need: 768, missing: 0 },
      { key: 'ore', have: 384, need: 384, missing: 0 },
    ],
  });
  expect(slots.map((s) => s.next?.gain)).toEqual([59, 22, undefined, 15]);
  expect(slots[1].enhance).toBe(0);
  expect(slots[2].next).toBeNull();
  for (const key of ['essence', 'stone', 'ore']) {
    const short = deriveGearSetCodex({ ...view, [key]: view[key] - 1 });
    expect(short.best.slot).toBe('robe');
    expect(
      short.slots[0].next.items.find((item) => item.key === key).missing,
    ).toBe(1);
  }
  const poor = deriveGearSetCodex({ ...view, essence: 4, stone: 1, ore: 0 });
  expect(poor.best).toBeNull();
  expect(poor.slots[0].next.items.map((i) => i.missing)).toEqual([
    111, 767, 384,
  ]);
});

test('every infusion step and quality uses the current level and rounds each material independently', () => {
  // EquipRulesOf().EnhanceCosts[quality][currentEnhance], in essence/stone/ore order.
  const costs = [
    [
      [12, 80, 40],
      [17, 112, 56],
      [23, 152, 76],
      [30, 200, 100],
      [38, 256, 128],
    ],
    [
      [22, 140, 70],
      [31, 196, 98],
      [42, 266, 133],
      [55, 350, 175],
      [70, 448, 224],
    ],
    [
      [36, 240, 120],
      [50, 336, 168],
      [68, 456, 228],
      [90, 600, 300],
      [115, 768, 384],
    ],
    [
      [55, 380, 190],
      [77, 532, 266],
      [105, 722, 361],
      [138, 950, 475],
      [176, 1216, 608],
    ],
    [
      [85, 560, 280],
      [119, 784, 392],
      [162, 1064, 532],
      [213, 1400, 700],
      [272, 1792, 896],
    ],
  ];
  for (const [quality, steps] of costs.entries()) {
    for (const [enhance, needs] of steps.entries()) {
      const { slots } = deriveGearSetCodex({
        ...view,
        gearBag: [{ ...weapon, quality, enhance }],
      });
      expect(slots[0].next.items.map((item) => item.need)).toEqual(needs);
    }
  }
});

test('caps combat gains after applying worn gear, both set tiers and permanent bonuses without capping score', () => {
  const gear = {
    ...weapon,
    element: 4,
    affixes: [
      { stat: 'ward', val: 1 },
      { stat: 'damage', val: 12 },
    ],
  };
  const gear_bag = [
    gear,
    { ...robe, element: 4, enhance: 5, affixes: [{ stat: 'ward', val: 1 }] },
    { ...pendant, element: 4 },
    { ...boots, element: 4 },
  ];
  // Damage 12 twice rounds to 18 twice, plus the fixed edge enchant.
  // Ward 1 + 2 + the two earth bonuses already reaches the cap of 5.
  expect(gearModsMap(gear)).toEqual({ damage: 42, ward: 1 });
  const start = computeGearScore({ ...gear, score: undefined });
  expect(start).toBe(352);
  expect(computeGearScore({ ...gear, score: undefined, enhance: 5 })).toBe(415);
  const { slots } = deriveGearSetCodex({ hero: { ...hero, gear_bag }, res });
  expect(slots[0].next).toMatchObject({ gain: 63, deltas: { damage: 2 } });
  for (const [damage, deltas] of [
    [299, { damage: 1 }],
    [300, {}],
  ]) {
    const capped = deriveGearSetCodex({
      hero: { ...hero, gear_bag, fight_mods: { damage, ward: 5 } },
      res,
    });
    expect(capped.slots[0].next.gain).toBe(63);
    expect(capped.slots[0].next.deltas).toEqual(deltas);
  }
});

test('spares replace only their own slot and multiple copies cannot finish a set', () => {
  const gearBag = [
    weapon,
    robe,
    boots,
    { ...weapon, id: 7 },
    { ...robe, id: 8, element: 0 },
    { ...robe, id: 9, element: 0 },
    { ...boots, id: 9, element: 0 },
    { ...pendant, id: 1, element: 0 },
  ];
  const before = deriveGearSetCodex({ ...view, gearBag });
  expect(before.sets[0]).toMatchObject({
    count: 1,
    spares: 3,
    availableSlots: ['robe'],
    missingSlots: ['pendant', 'boots'],
  });
  expect(before.sets[1].activeTwo).toBe(true);
  const replaced = deriveGearSetCodex({
    ...view,
    gearBag,
    equip: { ...view.equip, robe: 8 },
  });
  expect(replaced.sets[0]).toMatchObject({
    count: 2,
    spares: 2,
    activeTwo: true,
    activeFour: false,
    availableSlots: [],
  });
  expect(replaced.sets[1]).toMatchObject({
    count: 1,
    spares: 1,
    activeTwo: false,
    availableSlots: ['robe'],
  });
});

test('server set IDs, nested cost quotes and lock percentages take precedence over defaults', () => {
  const { sets, slots } = deriveGearSetCodex({
    ...view,
    rules: {
      sets: [{ element: 4, two: { ward: 3 }, four: { vigor: 61 } }],
      enhance_costs: [[], [{ essence: 13, cost: { stone: 99, ore: 43 } }]],
      reforge_essence: [10, 21],
      reforge_stone: [60, 121],
      reforge_lock_ess_pct: 50,
      reforge_lock_stone_pct: 20,
    },
  });
  expect(sets[4].two).toEqual({ ward: 3 });
  expect(sets[4].four).toEqual({ vigor: 61 });
  expect(sets[0].two).toEqual({ damage: 8, pierce: 1 });
  expect(slots[1].next.items.map((i) => i.need)).toEqual([13, 99, 43]);
  expect(slots[1].reforges[1].items.map((i) => i.need)).toEqual([32, 145]);
});

test('reforge score bounds use distinct stats, item realm and enhancement, never ore', () => {
  const { slots } = deriveGearSetCodex({
    ...view,
    ore: 0,
    essence: 55,
    stone: 329,
  });
  const [full, keepWard, keepHaste] = slots[0].reforges;
  // Replacing 54 points. Minimum = speed 18 + dodge 18, maximum = regen 66 + damage 60.
  expect(full).toMatchObject({
    minGain: -18,
    maxGain: 72,
    ready: true,
    lock: null,
  });
  expect(full.items.map((i) => i.need)).toEqual([35, 220]);
  expect(keepWard).toMatchObject({
    minGain: -6,
    maxGain: 42,
    ready: false,
    lock: weapon.affixes[0],
  });
  expect(keepWard.items).toEqual([
    { key: 'essence', have: 55, need: 56, missing: 1 },
    { key: 'stone', have: 329, need: 330, missing: 1 },
  ]);
  expect(keepHaste).toMatchObject({ minGain: -12, maxGain: 36 });
  expect(slots[3].reforges).toHaveLength(1);
  expect(slots[3].reforges[0]).toMatchObject({ minGain: -2, maxGain: 12 });
  expect(slots[2].reforges).toHaveLength(4);
  // An enhanced +5 item can still reforge. Locking regen excludes it from the roll.
  expect(slots[2].reforges[1].maxGain).toBe(84 + 74 - 72 - 32);
});

test('realm six immortal rolls, including the third lock, use Gear.Score bounds and charge only essence and stone', () => {
  const gear = {
    ...weapon,
    realm: 6,
    quality: 4,
    enchant: 'haste',
    base: { stat: 'damage', val: 38 },
    affixes: [
      { stat: 'regen', val: 51 },
      { stat: 'dodge', val: 13 },
      { stat: 'focus', val: 13 },
    ],
    score: 765,
  };
  const { slots } = deriveGearSetCodex({ ...view, rules: {}, gearBag: [gear] });
  expect(slots[0].next.gain).toBe(83);
  expect(
    slots[0].reforges.map(({ minGain, maxGain, items }) => [
      minGain,
      maxGain,
      ...items.map((i) => i.need),
    ]),
  ).toEqual([
    [-189, 225, 100, 600],
    [-78, 185, 160, 900],
    [-171, 128, 160, 900],
    [-152, 147, 160, 900],
  ]);
});

test('reforging a legacy item restores the quality count and preserves extra rolls only when locked', () => {
  const extra = { stat: 'speed', val: 3 };
  const { slots } = deriveGearSetCodex({
    ...view,
    gearBag: [
      { ...weapon, quality: 3, enhance: 0, affixes: [extra, extra] },
      { ...robe, quality: 0 },
      { ...pendant, realm: undefined },
      { ...boots, affixes: null },
    ],
  });
  // Lock by index. Even when two entries alias, the other speed roll is removed.
  // The two lowest distinct non-speed rolls for q3 are dodge (15) and haste (20).
  expect(slots[0].reforges[1].minGain).toBe(15 + 20 - 9);
  expect(slots[1].reforges[0]).toMatchObject({
    minGain: 6 - 25,
    maxGain: 20 - 25,
  });
  expect(slots[1].reforges[1]).toMatchObject({
    minGain: 6 - 16,
    maxGain: 20 - 16,
  });
  expect(slots[2].reforges).toEqual([]);
  expect(slots[3].reforges).toHaveLength(1);
  expect(slots[3].reforges[0]).toMatchObject({ minGain: 6, maxGain: 20 });
});

test('closed forge, combat, empty bag, unworn bag and maxed items never recommend an infusion', () => {
  for (const override of [{ level: 0 }, { inBattle: true }]) {
    const codex = deriveGearSetCodex({ ...view, ...override });
    expect(codex.best).toBeNull();
    expect(codex.slots[0].next.ready).toBe(false);
    expect(codex.slots[0].reforges[0].ready).toBe(false);
    expect(codex.sets[1].activeTwo).toBe(true);
  }
  for (const input of [
    null,
    {},
    { ...view, gearBag: [] },
    { ...view, equip: {} },
  ]) {
    expect(deriveGearSetCodex(input)).toMatchObject({
      empty: true,
      maxed: false,
      best: null,
    });
  }
  expect(deriveGearSetCodex({ ...view, equip: {} }).sets[0].spares).toBe(4);
  const maxed = deriveGearSetCodex({
    ...view,
    gearBag: view.gearBag.map((g) => ({ ...g, enhance: 5 })),
  });
  expect(maxed).toMatchObject({ empty: false, maxed: true, best: null });
  expect(maxed.slots.every((s) => s.next === null)).toBe(true);
});

test('invalid numbers, broken quotes and unknown fields cannot award a free upgrade', () => {
  const invalid = deriveGearSetCodex({
    hero: {
      ...hero,
      essence: '9999',
      equip: { ...hero.equip, boots: '4' },
      gear_bag: [
        { ...weapon, enhance: -1 },
        { ...pendant, quality: '3' },
        boots,
        { ...robe, element: '0' },
      ],
    },
    res: { stone: -500, ore: NaN, essence: 3000 },
    rules: {
      sets: [null, { element: 0, two: { damage: '9999' }, four: { foo: -1 } }],
      enhance_costs: [[], [{ essence: -1, cost: { ore: '1' } }]],
      reforge_essence: [10, -3],
      reforge_stone: [60, '99'],
    },
  });
  expect(invalid.best).toBeNull();
  expect(invalid.sets[0].two).toEqual({ damage: 8, pierce: 1 });
  expect(invalid.slots[1].next.items.map((i) => i.missing)).toEqual([
    22, 140, 70,
  ]);
  expect(invalid.slots[1].reforges[0].items.map((i) => i.missing)).toEqual([
    20, 120,
  ]);
  expect(invalid.slots[0].invalid).toBe(true);
  expect(invalid.slots[2].invalid).toBe(true);
  expect(invalid.slots[3].empty).toBe(true);
  for (const bad of [
    { base: { stat: 'damage', val: Infinity } },
    { base: { stat: 'ward', val: Number.MAX_SAFE_INTEGER } },
    { base: { stat: 'damage', val: '5' } },
    { quality: 1.5 },
    { enhance: 5.1 },
    { affixes: new Array(2) },
    { affixes: {} },
    { affixes: 'x' },
    { affixes: [null] },
    { affixes: [{ stat: '__proto__', val: 3 }] },
  ]) {
    const result = deriveGearSetCodex({
      ...view,
      gearBag: [{ ...weapon, ...bad }],
    });
    expect(result.best).toBeNull();
    expect(result.slots[0].invalid).toBe(true);
  }
  expect(
    deriveGearSetCodex({ gearBag: 'bad', equip: [1], rules: { sets: {} } })
      .empty,
  ).toBe(true);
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
  tree.root.findByProps({ 'data-testid': 'gear-set-codex-' + id });
const click = (id) => act(() => byId(id).props.onClick());
const body = () => JSON.stringify(tree.toJSON());
const panel = (props) => (
  <I18nextProvider i18n={i18n}>
    <GearSetCodexPanel {...props} />
  </I18nextProvider>
);

test('the read-only guide opens on set gaps and switches between infusion and affix locks', () => {
  const before = structuredClone(view);
  act(() => {
    tree = create(panel(view));
  });
  expect(byId('toggle').props['aria-expanded']).toBe(false);
  expect(body()).not.toContain('Metal Sword Intent');
  click('toggle');
  expect(byId('toggle').props['aria-controls']).toBe(
    tree.root.findByProps({ className: 'wd-gsc-body' }).props.id,
  );
  expect(body()).toContain('Infuse War Seal first · Score +59');
  expect(body()).toContain('1 more for the 2-piece bonus');
  expect(body()).toContain('1 more for the 4-piece bonus');
  expect(body()).toContain('Spares 3');
  expect(body()).toContain('Available in your bag · Daoist Robe');
  expect(body()).toContain('Melee reach +15%');
  expect(body()).toContain('Spell cooldown -14%');
  expect(body()).not.toMatch(/wendao\.|\{\{|NaN|Infinity|\p{Script=Han}/u);
  click('plan');
  expect(byId('slot-weapon_charm').props['aria-pressed']).toBe(true);
  expect(body()).toContain('Infuse to +5');
  expect(body()).toContain('Heart Guard ×1');
  expect(body()).toContain('Heart Guard +1');
  expect(body()).toContain('Score change from -18 to +72');
  click('reforge-1');
  expect(body()).toContain('Score change from -6 to +42');
  // Keeping the same ID after a real reforge must not lock a different stat.
  act(() =>
    tree.update(
      panel({
        ...view,
        gearBag: [{ ...weapon, affixes: robe.affixes }, robe, pendant, boots],
      }),
    ),
  );
  expect(byId('reforge-0').props['aria-pressed']).toBe(true);
  click('reforge-1');
  click('slot-pendant');
  expect(byId('reforge-0').props['aria-pressed']).toBe(true);
  expect(body()).not.toContain('Infuse to +5');
  click('slot-boots');
  expect(body()).not.toContain('Reroll all');
  expect(body()).not.toMatch(/wendao\.|\{\{|NaN|Infinity|\p{Script=Han}/u);
  click('toggle');
  expect(body()).not.toContain('Reforge preview');
  expect(view).toEqual(before);
});

test('locked, empty, full and malformed views show no false availability', () => {
  act(() => {
    tree = create(panel({ ...view, level: 0 }));
  });
  click('toggle');
  click('plan');
  expect(body()).toContain('Build the forge');
  expect(body()).not.toContain('Ready to infuse');
  act(() => tree.update(panel({ ...view, gearBag: [] })));
  expect(body()).toContain('No Natal Artifacts in your bag');
  act(() => tree.update(panel({ ...view, equip: {} })));
  expect(body()).toContain('Equip artifacts');
  expect(byId('slot-robe').props.disabled).toBe(true);
  act(() => tree.update(panel({ ...view, gearBag: [pendant] })));
  expect(body()).toContain('All equipped artifacts are infused to +5');
  expect(body()).toContain('Reforge preview');
  act(() =>
    tree.update(
      panel({
        ...view,
        gearBag: [
          { ...weapon, enhance: '3' },
          { ...robe, element: {}, affixes: [null, { stat: '__proto__' }] },
        ],
        stone: NaN,
        ore: '999',
        essence: Infinity,
      }),
    ),
  );
  expect(body()).not.toMatch(
    /Ready to infuse|NaN|Infinity|undefined|\[object|__proto__/,
  );
});

test.each(['zh-CN', 'zh-TW', 'ja', 'en', 'fr', 'ru', 'vi'])(
  '%s renders the set, material, lock and empty-bag text without fallback',
  async (lang) => {
    const locale = await import(`../../../../i18n/locales/${lang}.json`);
    const instance = i18next.createInstance();
    const missing = [];
    await instance.init({
      lng: lang,
      fallbackLng: false,
      resources: { [lang]: locale.default },
      interpolation: { escapeValue: false },
      saveMissing: true,
      missingKeyHandler: (_, __, key) => missing.push(key),
    });
    const page = (props) => (
      <I18nextProvider i18n={instance}>
        <GearSetCodexPanel {...props} />
      </I18nextProvider>
    );
    act(() => {
      tree = create(page(view));
    });
    click('toggle');
    const sets = body();
    click('plan');
    click('reforge-2');
    const simulation = body();
    act(() => tree.update(page({ ...view, gearBag: [] })));
    const content = [sets, simulation, body()].join('');
    expect(missing).toEqual([]);
    expect(content).not.toMatch(/wendao\.|\{\{|NaN|Infinity|undefined/);
    if (lang === 'ja') {
      expect(sets).toContain('五行装備のセット図鑑');
      expect(simulation).toContain('スコアの変動幅');
      expect(content).not.toMatch(/[灵练图鉴锁伤铁战术范围]/);
    } else if (lang === 'zh-TW') {
      expect(content).not.toMatch(/[灵练图鉴锁伤铁战术宝范围装进评备词档级]/);
    } else if (lang !== 'zh-CN') {
      expect(content).not.toMatch(/\p{Script=Han}/u);
    }
  },
);

test('folded panels skip analysis, a one-second parent heartbeat skips both states and a real balance change updates the plan', () => {
  let now = 100;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  let scans = 0;
  const gear_bag = new Proxy(hero.gear_bag, {
    get(target, key, receiver) {
      if (key === '0') scans++;
      return Reflect.get(target, key, receiver);
    },
  });
  function Parent({ ore }) {
    const time = useWendaoNow();
    const props = gearSetView({
      hero: { ...hero, gear_bag, now: time },
      rules,
      res: { ...res, ore },
    });
    return (
      <>
        <time>{time}</time>
        <GearSetCodexPanel {...props} />
      </>
    );
  }
  const page = (ore) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent ore={ore} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    tree = create(page(384));
  });
  expect(scans).toBe(0);
  for (const open of [false, true]) {
    if (open) {
      click('toggle');
      click('plan');
      expect(scans).toBeGreaterThan(0);
    }
    const before = byId('panel').props;
    const beforeScans = scans;
    act(() => {
      now += 1;
      for (const listener of listeners) listener();
    });
    expect(tree.root.findByType('time').children).toEqual([String(now)]);
    expect(byId('panel').props).toBe(before);
    expect(scans).toBe(beforeScans);
    expect(listeners.size).toBe(1);
  }
  expect(body()).toContain('Infuse War Seal first');
  act(() => tree.update(page(383)));
  expect(body()).toContain('Infuse Daoist Robe first');
  click('slot-weapon_charm');
  expect(body()).toContain('Short by 1');
  click('toggle');
  const closedScans = scans;
  act(() => tree.update(page(0)));
  expect(scans).toBe(closedScans);
});

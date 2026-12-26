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
import { afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../../pkg/wendao/testdata/talisman_codex.json';
import en from '../../../../i18n/locales/en.json';
import TreasurePavilion from './TreasurePavilion';
import TreasurePavilionAdvisorPanel from './TreasurePavilionAdvisorPanel';
import * as advisor from './treasure_pavilion_advisor';

const i18n = i18next.createInstance();
let rendered;

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en } });
});

afterEach(() => {
  act(() => rendered?.unmount());
  rendered = null;
});

const shop = {
  day: '2026-12-25',
  version: 1,
  refreshes: 0,
  refresh_limit: 3,
  refresh_stone: 80,
  full: [false, false, false, false],
  offers: [
    ['herb', 200, 100, 50],
    ['ore', 150, 120, 60],
    ['essence', 20, 160, 70],
    ['break_chest', 1, 320, 80],
  ].map(([item, count, base_stone, discount_pct]) => ({
    item,
    count,
    base_stone,
    discount_pct,
    price_stone: (base_stone * discount_pct) / 100,
    bought: false,
  })),
};

function snapshot(overrides = {}) {
  return {
    hero: { ...golden.hero, treasure_shop: shop, ...overrides },
    info: { journey: golden.rules },
    res: { stone: 122 },
  };
}

function assertFinite(value) {
  if (typeof value === 'number') {
    expect(Number.isSafeInteger(value)).toBe(true);
    expect(Object.is(value, -0)).toBe(false);
  } else if (value && typeof value === 'object') {
    Object.values(value).forEach(assertFinite);
  }
}

test('Go talisman fixture counts the class relic and first-clear rewards, and only worn effects', () => {
  const report = advisor.deriveTreasurePavilionAdvisor(golden);
  expect(report).toMatchObject({
    collected: 4,
    totalCount: 16,
    nextMilestone: { current: 4, target: 6, missing: 2 },
    activeMods: { reach: 8, dodge: 6, haste: 6 },
    activePassiveScore: 58,
    refineBonus: { block: 10, hp: 0, strength: 0 },
  });
  expect(report.activeMods).not.toHaveProperty('regen');
  expect(report.sourceRanked.map((item) => item.id)).toEqual(
    golden.rules.nodes.slice(3).map((node) => node.relic),
  );
  expect(report.sets).toEqual([]);
  expect(report.exchange).toBeNull();
  const relics = [
    'warrior_heart',
    ...golden.rules.nodes.map((row) => row.relic),
  ];
  const complete = advisor.deriveTreasurePavilionAdvisor(snapshot({ relics }));
  expect(complete.complete).toBe(true);
  expect(complete.ranked).toEqual([]);
  const compact = advisor.deriveTreasurePavilionAdvisor({
    hero: golden.hero,
    rules: { nodes: golden.rules.nodes.slice(0, 3) },
  });
  expect(compact).toMatchObject({ partial: true, complete: false });
  const flat = advisor.treasureAdvisorView(snapshot());
  expect(advisor.deriveTreasurePavilionAdvisor(flat)).toEqual(
    advisor.deriveTreasurePavilionAdvisor(snapshot()),
  );
});

test('all 20 known relics retain their passive scores and only the eight worn at max realm contribute', () => {
  // dungeon/content.go tiers, wendao/forge.go passives and equip.go modsScore.
  const scores = {
    warrior_heart: 16,
    ember_staff: 24,
    quiver: 18,
    iron_plate: 18,
    whetstone: 24,
    lucky_coin: 27,
    herb_pouch: 20,
    spiked_mail: 20,
    potion_belt: 0,
    jade: 36,
    scroll: 32,
    crystal: 36,
    hawk_eye: 25,
    metronome: 32,
    vampire_fang: 40,
    eternal_flame: 40,
    guard_rune: 30,
    phoenix: 54,
    sage_tome: 80,
    crown: 72,
  };
  const relics = Object.keys(scores);
  const report = advisor.deriveTreasurePavilionAdvisor({
    rules: golden.rules,
    hero: {
      realm: 6,
      relics,
      worn: [
        'warrior_heart',
        'whetstone',
        'iron_plate',
        'guard_rune',
        'crystal',
        'jade',
        'phoenix',
        'potion_belt',
      ],
      refine: Object.fromEntries(relics.map((id) => [id, 10])),
    },
  });
  expect(report).toMatchObject({
    collected: 20,
    totalCount: 20,
    complete: true,
    recommendation: null,
    tiers: [
      { id: 'exclusive', owned: 3, total: 3 },
      { id: 'common', owned: 8, total: 8 },
      { id: 'uncommon', owned: 6, total: 6 },
      { id: 'rare', owned: 3, total: 3 },
    ],
    activeMods: { reach: 8, haste: 6, dodge: 28, regen: 30, speed: 10 },
    activePassiveScore: 214,
    refineBonus: { hp: 90, block: 60, strength: 3 },
  });
  expect(
    Object.fromEntries(report.items.map(({ id, score }) => [id, score])),
  ).toEqual(scores);
});

test('refinement uses each equipped relic once and caps total edge strength at three', () => {
  const relics = [
    'warrior_heart',
    'crown',
    'jade',
    'iron_plate',
    'potion_belt',
    'whetstone',
  ];
  const report = advisor.deriveTreasurePavilionAdvisor({
    hero: {
      relics,
      worn: ['warrior_heart', 'crown', 'jade', 'iron_plate', 'jade', 'quiver'],
      refine: {
        warrior_heart: 10,
        crown: 10,
        iron_plate: 4,
        jade: 5,
        whetstone: 10,
      },
      relic_bonuses: [{ id: 'iron_plate', block: 8, mods: { dodge: 6 } }],
    },
  });
  expect(report.refineBonus).toEqual({ hp: 15, block: 8, strength: 3 });
  expect(report.activeMods).toEqual({
    reach: 8,
    haste: 8,
    focus: 10,
    regen: 12,
    dodge: 10,
  });
  expect(report.nextMilestone).toBeNull();
  expect(report.complete).toBe(false);
});

test('first clears respect realm, prerequisites, actual unlocks, occupied slots and combat caps', () => {
  const input = {
    hero: {
      relics: ['warrior_heart'],
      worn: ['warrior_heart'],
      realm: 0,
      nodes: { c1_imps: { clears: 1 }, c1_gargoyle: { clears: 1 } },
      fight_mods: { haste: 79 },
    },
    info: {
      journey: {
        nodes: [
          {
            id: 'c1_chief',
            chapter: 0,
            requires: ['c1_imps'],
            relic: 'whetstone',
            first: { stone: 120 },
          },
          {
            id: 'c1_gargoyle',
            chapter: 0,
            requires: ['c1_valley'],
            relic: 'iron_plate',
          },
          {
            id: 'c2_troll',
            chapter: 1,
            requires: ['c2_lava'],
            relic: 'hawk_eye',
          },
        ],
      },
    },
  };
  const report = advisor.deriveTreasurePavilionAdvisor(input);
  expect(report.ranked.map((row) => row.id)).toEqual(['whetstone', 'hawk_eye']);
  expect(report.recommendation).toMatchObject({
    id: 'whetstone',
    score: 24,
    marginalGain: 4,
  });
  expect(report.ranked[1].source).toMatchObject({
    ready: false,
    realmGap: 1,
    missingPrerequisites: 1,
  });
  const blocked = advisor.deriveTreasurePavilionAdvisor({
    ...input,
    hero: { ...input.hero, open: [], relic_slots: 1 },
  });
  expect(blocked.recommendation).toBeNull();
  expect(blocked.ranked[0].marginalGain).toBeNull();
});

test('gear resonance uses distinct worn slots and stacks both thresholds at four pieces', () => {
  const gear = ['weapon_charm', 'robe', 'pendant', 'boots'].map(
    (slot, index) => ({ id: index + 1, slot, element: 0 }),
  );
  const equipped = Object.fromEntries(gear.map((item) => [item.slot, item]));
  const input = snapshot({
    gear_bag: gear,
    equip: { weapon_charm: 1, robe: 2, pendant: 2 },
  });
  const pair = advisor.deriveTreasurePavilionAdvisor(input);
  expect(pair.setMods).toEqual({ damage: 8, pierce: 1 });
  expect(pair.sets[0]).toMatchObject({
    element: 0,
    current: 2,
    target: 4,
    missing: 2,
  });
  const full = advisor.deriveTreasurePavilionAdvisor(
    snapshot({
      equip_summary: {
        equipped,
        set_mods: { damage: 24, pierce: 2, reach: 15 },
      },
    }),
  );
  expect(full.setMods).toEqual({ damage: 24, pierce: 2, reach: 15 });
  expect(full.sets[0].stages.map((s) => s.active)).toEqual([true, true]);
  expect(full.sets[0].missing).toBe(0);
  const compact = advisor.deriveTreasurePavilionAdvisor({
    hero: {
      equip_summary: {
        sets: [
          { element: 0, count: 4, pieces: 2 },
          { element: 0, count: 4, pieces: 4 },
        ],
      },
    },
  });
  expect(compact.setMods).toEqual(full.setMods);
  expect(compact.sets[0].current).toBe(4);
});

test('all five Go sets add the two-piece bonus once, then stack the four-piece bonus', () => {
  const expected = [
    [
      { damage: 8, pierce: 1 },
      { damage: 24, pierce: 2, reach: 15 },
    ],
    [
      { vigor: 25, regen: 20 },
      { vigor: 75, regen: 60, ward: 1 },
    ],
    [
      { focus: 8, regen: 25 },
      { focus: 22, regen: 70, dodge: 8 },
    ],
    [
      { damage: 10, haste: 8 },
      { damage: 28, haste: 22, speed: 8 },
    ],
    [
      { vigor: 30, ward: 1 },
      { vigor: 90, ward: 2, dodge: 10 },
    ],
  ];
  for (const [element, [pair, full]] of expected.entries()) {
    const equipped = {
      robe: { id: 1, element },
      boots: { id: 2, element },
      pendant: { id: 2, element },
      weapon_charm: { id: 3, element },
    };
    const report = advisor.deriveTreasurePavilionAdvisor({ equipped });
    expect(report.setMods).toEqual(pair);
    expect(report.sets[0]).toMatchObject({ current: 3, missing: 1 });
    const complete = advisor.deriveTreasurePavilionAdvisor({
      equipped: { ...equipped, pendant: { id: 4, element } },
    });
    expect(complete.setMods).toEqual(full);
    expect(complete.sets[0]).toMatchObject({ current: 4, missing: 0 });
  }
});

test('marginal gains use the already combined fight stats and respect each passive cap', () => {
  const { ranked } = advisor.deriveTreasurePavilionAdvisor({
    hero: {
      realm: 2,
      relics: ['warrior_heart'],
      worn: ['warrior_heart'],
      fight_mods: {
        speed: 299,
        haste: 79,
        pierce: 5,
        regen: 299,
        dodge: 79,
        focus: 79,
        reach: 299,
      },
    },
    rules: golden.rules,
  });
  expect(
    Object.fromEntries(
      ranked.map(({ id, marginalGain }) => [id, marginalGain]),
    ),
  ).toEqual({
    whetstone: 4,
    iron_plate: 3,
    jade: 5,
    hawk_eye: 0,
    guard_rune: 3,
    vampire_fang: 7,
    metronome: 4,
    crystal: 2,
    spiked_mail: 2,
    scroll: 4,
    eternal_flame: 6,
    potion_belt: 0,
    phoenix: 6,
    sage_tome: 6,
    crown: 8,
  });
});

test('shop planning uses frozen prices and exact budget, excluding sold and full slots', () => {
  const { exchange } = advisor.deriveTreasurePavilionAdvisor(
    snapshot({ realm: 4 }),
  );
  expect(exchange).toMatchObject({
    cost: 122,
    saving: 98,
    remaining: 0,
    refresh: 80,
  });
  expect(exchange.picks.map((row) => row.index)).toEqual([0, 1]);
  expect(exchange.offers[3]).toMatchObject({ price: 256, missing: 134 });
  const updated = {
    ...shop,
    offers: shop.offers.map((offer, i) => ({ ...offer, bought: i === 0 })),
    full: [false, false, false, true],
    refreshes: 3,
    refresh_stone: 0,
  };
  const reduced = advisor.deriveTreasurePavilionAdvisor(
    snapshot({ treasure_shop: updated }),
  );
  expect(reduced.exchange.offers.map((row) => row.index)).toEqual([1, 2]);
  expect(reduced.exchange.picks.map((row) => row.index)).toEqual([1]);
  expect(reduced.exchange).toMatchObject({
    cost: 72,
    saving: 48,
    remaining: 50,
    refresh: 0,
  });
  expect(
    advisor.deriveTreasurePavilionAdvisor(snapshot({ battle: {} })).exchange
      .picks,
  ).toEqual([]);
});

test('the chest and qi pills share the same stack across purchases on one shelf', () => {
  const shelf = {
    ...shop,
    offers: [
      {
        ...shop.offers[0],
        item: 'pill_qi',
        count: 3,
        base_stone: 180,
        price_stone: 90,
      },
      {
        ...shop.offers[1],
        item: 'break_chest',
        count: 1,
        base_stone: 320,
        price_stone: 192,
      },
      shop.offers[2],
      { ...shop.offers[3], bought: true },
    ],
  };
  const plan = (pills, stone = 282) =>
    advisor.deriveTreasurePavilionAdvisor(
      advisor.treasureAdvisorView({
        hero: { treasure_shop: shelf },
        res: { stone },
        pills,
      }),
    ).exchange;
  expect(plan({ qi: 95, break: 98 })).toMatchObject({
    picks: [{ index: 0 }, { index: 1 }],
    cost: 282,
    saving: 218,
    remaining: 0,
  });
  // Both slots are individually available. Buying both would give 100 qi.
  expect(plan({ qi: 96, break: 98 })).toMatchObject({
    picks: [{ index: 0 }, { index: 2 }],
    cost: 202,
    saving: 138,
    remaining: 80,
  });
  expect(plan({ qi: 96 }, 304)).toMatchObject({
    picks: [{ index: 1 }, { index: 2 }],
    cost: 304,
    saving: 176,
  });
  expect(plan({ qi: 99, break: 99 }).picks.map((row) => row.index)).toEqual([
    2,
  ]);
  expect(plan({ break: 99 }).offers.map((row) => row.index)).toEqual([0, 2]);
  expect(plan(undefined).picks.map((row) => row.index)).toEqual([0, 2]);
  expect(plan({ qi: NaN }).picks.map((row) => row.index)).toEqual([2]);
});

test('unusable shelf versions and corrupt first-clear counts cannot produce recommendations', () => {
  for (const version of [undefined, 0, -1, NaN, Infinity]) {
    expect(
      advisor.deriveTreasurePavilionAdvisor({
        shop: { ...shop, version },
        stone: 400,
      }).exchange,
    ).toBeNull();
  }
  const node = golden.rules.nodes[0];
  for (const clears of [-1, NaN, Infinity]) {
    const report = advisor.deriveTreasurePavilionAdvisor({
      relics: [],
      journeyNodes: [node],
      open: [node.id],
      nodes: { [node.id]: { clears } },
    });
    expect(report.recommendation).toBeNull();
    expect(report.sourceRanked).toEqual([]);
  }
});

test('unknown goods and repeated shelf entries cannot displace valid offers', () => {
  const shelf = {
    ...shop,
    offers: [
      { ...shop.offers[0], item: 'future_item' },
      shop.offers[1],
      shop.offers[1],
      { ...shop.offers[3], price_stone: -5 },
    ],
  };
  const { exchange } = advisor.deriveTreasurePavilionAdvisor({
    shop: shelf,
    stone: 144,
  });
  expect(exchange.picks.map((row) => row.index)).toEqual([1]);
  expect(exchange).toMatchObject({ cost: 72, saving: 48, remaining: 72 });
});

test('unknown worn relics still occupy slots and corrupt modifiers never imply free capacity', () => {
  const input = {
    relics: ['warrior_heart', 'future_relic'],
    worn: ['warrior_heart', 'future_relic'],
    realm: 0,
    fight_mods: {},
    journeyNodes: [golden.rules.nodes[0]],
  };
  const result = advisor.deriveTreasurePavilionAdvisor(input);
  expect(result.activeMods).toEqual({ reach: 8 });
  expect(result.ranked[0].marginalGain).toBeNull();
  for (const value of [-1, NaN, Infinity]) {
    const hero = { ...input, worn: ['warrior_heart'] };
    for (const invalid of [
      { relic_slots: value },
      { fight_mods: { haste: value } },
    ]) {
      const report = advisor.deriveTreasurePavilionAdvisor({
        ...hero,
        ...invalid,
      });
      expect(report.ranked[0].marginalGain).toBeNull();
      assertFinite(report);
    }
  }
});

test('zero relics and incomplete prerequisite data never imply a cleared or unlocked stage', () => {
  const report = advisor.deriveTreasurePavilionAdvisor({
    relics: [],
    worn: [],
    realm: 0,
    nodes: {},
    journeyNodes: golden.rules.nodes.map((node) => ({ ...node, chapter: 0 })),
  });
  expect(report).toMatchObject({
    collected: 0,
    totalCount: 15,
    partial: true,
    complete: false,
    nextMilestone: { current: 0, target: 6, missing: 6 },
    recommendation: null,
  });
  expect(report.sourceRanked.map(({ id, source }) => [id, source.id])).toEqual(
    golden.rules.nodes.map(({ relic, id }) => [relic, id]),
  );
});

test('only worn relics contribute even with stale or invalid refinement summaries', () => {
  const hero = {
    relics: ['iron_plate', 'jade'],
    worn: ['iron_plate'],
    refine: { iron_plate: 5, jade: 10 },
    refine_bonus: { hp: 30, block: -1, strength: 0 },
    relic_bonuses: [
      { id: 'iron_plate', block: Infinity, mods: { dodge: NaN } },
    ],
  };
  const report = advisor.deriveTreasurePavilionAdvisor({ hero });
  expect(report.refineBonus).toEqual({ hp: 0, block: 10, strength: 0 });
  expect(report.activeMods).toEqual({ dodge: 6 });
  const empty = advisor.deriveTreasurePavilionAdvisor({
    hero: { ...hero, worn: [] },
  });
  expect(empty.refineBonus).toEqual({ hp: 0, block: 0, strength: 0 });
  expect(empty.activeMods).toEqual({});
});

test('empty and damaged snapshots do not invent rewards, costs, nonfinite numbers or negative zero', () => {
  for (const input of [null, undefined, {}, { hero: { relics: null } }]) {
    const report = advisor.deriveTreasurePavilionAdvisor(input);
    expect(report).toMatchObject({
      partial: true,
      complete: false,
      totalCount: 0,
      recommendation: null,
      exchange: null,
    });
    assertFinite(report);
  }
  const report = advisor.deriveTreasurePavilionAdvisor({
    hero: {
      relics: ['constructor', 'unknown_id', 'iron_plate', 'iron_plate', null],
      worn: ['iron_plate'],
      refine: { iron_plate: Infinity },
      relic_bonuses: [
        { id: 'iron_plate', block: -0, mods: { regen: NaN, haste: Infinity } },
      ],
      treasure_shop: {
        ...shop,
        offers: [null, { ...shop.offers[0], price_stone: NaN }, shop.offers[2]],
      },
      equip_summary: { equipped: { robe: { slot: 'robe', element: -0 } } },
    },
    res: { stone: -0 },
    info: { journey: { nodes: [null, { id: 'bad', relic: '__proto__' }] } },
  });
  expect(report.unknownIds).toEqual(['unknown_id']);
  expect(report.collected).toBe(1);
  expect(report.exchange.offers.map((item) => item.index)).toEqual([2]);
  expect(report.exchange.picks).toEqual([]);
  assertFinite(report);
  expect(
    advisor.deriveTreasurePavilionAdvisor({ shop, stone: Infinity }).exchange,
  ).toBeNull();
});

test('pavilion advice is lazy, read-only and stable across filters while live quotes update', () => {
  const derive = spyOn(advisor, 'deriveTreasurePavilionAdvisor');
  let actions = 0;
  const data = snapshot({
    open: ['c2_troll'],
    equip_summary: { equipped: { robe: { slot: 'robe', element: 1 } } },
  });
  const page = (stone) => (
    <I18nextProvider i18n={i18n}>
      <TreasurePavilion
        shop={shop}
        stone={stone}
        advisorSnapshot={advisor.treasureAdvisorView({
          ...data,
          res: { stone },
        })}
        onAction={() => {
          actions++;
        }}
      />
    </I18nextProvider>
  );
  try {
    act(() => {
      rendered = create(page(122));
    });
    const root = rendered.root;
    const toggle = root.findByProps({
      'data-testid': 'treasure-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const exchange = root.findByProps({
      'data-testid': 'treasure-advisor-exchange',
    });
    expect(
      exchange.findAllByProps({ role: 'img', 'aria-label': 'Recommended' }),
    ).toHaveLength(2);
    expect(exchange.findAllByType('strong')[0].children.join('')).toContain(
      '122',
    );
    const filters = root
      .findByProps({ className: 'wd-tpa-filters' })
      .findAllByType('button');
    expect(filters).toHaveLength(3);
    act(() => filters[1].props.onClick());
    expect(filters[1].props['aria-pressed']).toBe(true);
    expect(root.findByType('ol').findAllByType('li')).toHaveLength(12);
    act(() => filters[2].props.onClick());
    expect(filters[2].props['aria-pressed']).toBe(true);
    expect(root.findAllByType('ol')).toHaveLength(0);
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => rendered.update(page(50)));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(exchange.findAllByType('strong')[0].children.join('')).toContain(
      '50',
    );
    act(() => toggle.props.onClick());
    act(() => rendered.update(page(122)));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(actions).toBe(0);
  } finally {
    derive.mockRestore();
  }
});

test('collapsed advisor does not inspect offer, gear or node rows and tolerates missing data on open', () => {
  let reads = 0;
  const view = advisor.treasureAdvisorView({
    hero: {
      gear_bag: [
        {
          get id() {
            reads++;
            return 1;
          },
        },
      ],
      treasure_shop: {
        get offers() {
          reads++;
          return [];
        },
      },
    },
    res: {},
    info: {
      journey: {
        nodes: [
          {
            get relic() {
              reads++;
              return '';
            },
          },
        ],
      },
    },
  });
  act(() => {
    rendered = create(
      <I18nextProvider i18n={i18n}>
        <TreasurePavilionAdvisorPanel {...view} />
      </I18nextProvider>,
    );
  });
  expect(reads).toBe(0);
  const toggle = rendered.root.findByProps({
    'data-testid': 'treasure-advisor-toggle',
  });
  act(() => toggle.props.onClick());
  expect(reads).toBeGreaterThan(0);
  const report = rendered.root.findByProps({
    'data-testid': 'treasure-advisor-report',
  });
  expect(report.findAllByType('progress')).toHaveLength(0);
  expect(report.findAllByType('p').at(-1).children).toEqual([
    en.translation['games.wendao.treasureAdvisor.empty'],
  ]);
});

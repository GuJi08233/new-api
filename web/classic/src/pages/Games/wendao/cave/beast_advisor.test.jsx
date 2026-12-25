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
import { afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import en from '../../../../i18n/locales/en.json';
import goRules from './beast_rules.fixture.json';
import * as advisor from './beast_advisor';
import BeastAdvisorPanel from './BeastAdvisorPanel';
import { beastAdvisorView, deriveBeastAdvisor } from './beast_advisor';

let i18n;
let renderer;

beforeAll(async () => {
  i18n = i18next.createInstance();
  await i18n.init({
    lng: 'en',
    resources: { en },
    interpolation: { escapeValue: false },
  });
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = null;
});

const rules = goRules;

const info = {
  beast: rules,
  beast_bonds: {
    bonds: [
      {
        id: 'element_trio',
        required_kinds: ['baihu', 'lu', 'gui'],
        target: 3,
        bonus: { cultivate_pct: 2 },
      },
      {
        id: 'element_full',
        required_kinds: ['baihu', 'lu', 'gui', 'que', 'yuan'],
        target: 5,
        bonus: { cultivate_pct: 5 },
      },
      {
        id: 'fox_aura',
        required_kinds: ['hu'],
        target: 1,
        bonus: { travel_pct: 2 },
      },
      {
        id: 'sacred_chorus',
        required_kinds: ['baihu', 'lu', 'gui', 'que', 'yuan', 'hu'],
        target: 2,
        bonus: { travel_pct: 4 },
      },
      {
        id: 'awakened_echo',
        required_kinds: ['baihu', 'lu', 'gui', 'que', 'yuan', 'hu'],
        target: 1,
        bonus: { cultivate_pct: 3 },
      },
      {
        id: 'heart_companions',
        required_kinds: ['baihu', 'lu', 'gui', 'que', 'yuan', 'hu'],
        target: 3,
        bonus: { feed_exp_pct: 10 },
      },
    ],
  },
};
const baseHero = {
  cave: { den: 8 },
  beasts: [
    {
      id: 1,
      kind: 'baihu',
      stage: 0,
      level: 1,
      aptitude: 3,
      bond: 0,
      exp: 0,
      cap: 10,
      fed_today: 0,
    },
    {
      id: 2,
      kind: 'lu',
      stage: 1,
      level: 12,
      aptitude: 4,
      bond: 80,
      exp: 0,
      cap: 20,
    },
    {
      id: 3,
      kind: 'hu',
      stage: 0,
      level: 1,
      aptitude: 5,
      bond: 0,
      exp: 0,
      cap: 10,
      hatch: 123,
    },
  ],
  beast_out: 1,
  beast_formation: { count: 2 },
  equip_summary: { sets: [{ element: 0, count: 2 }] },
  essence: 120,
};

function makeView(overrides = {}) {
  return beastAdvisorView({
    info,
    hero: { ...baseHero, ...overrides.hero },
    res: { stone: 5000, herb: 1000, ore: 300, ...overrides.res },
    pills: { qi: 1, peiyuan: 0, ...overrides.pills },
    rare: { zhuguo: 2, lotus: 0, ...overrides.rare },
  });
}

test('matches Go experience, power, mod and feeding formulas', () => {
  const result = deriveBeastAdvisor(makeView());
  const tiger = result.rows.find((row) => row.id === 1);
  expect(result.rows.find((row) => row.id === 3).hatched).toBe(false);
  expect(result.rows.find((row) => row.id === 1).power).toBe(1);
  expect(tiger.next_gain).toEqual({ power: 1, mods: {} });
  expect(result.rows.find((row) => row.id === 2).power).toBe(9);
  expect(tiger.feed.options.map((option) => option.exp)).toEqual([
    60, 400, 700,
  ]);
  expect(tiger.feed.next).toMatchObject({
    level: 2,
    need: 44,
    remaining_exp: 44,
  });
  expect(tiger.feed.levels).toBeGreaterThan(0);
  expect(tiger.feed.materials.missing).toEqual([]);
});

test('derives live bonds, formation milestones and equipment resonance without using history', () => {
  const result = deriveBeastAdvisor(makeView());
  expect(result.bonds.find((bond) => bond.id === 'element_trio')).toMatchObject(
    {
      progress: 2,
      remaining: 1,
      missing_kinds: ['gui'],
    },
  );
  expect(
    result.bonds.find((bond) => bond.id === 'sacred_chorus'),
  ).toMatchObject({
    progress: 1,
    remaining: 1,
  });
  expect(
    result.bonds.find((bond) => bond.id === 'heart_companions'),
  ).toMatchObject({
    progress: 1,
    remaining: 2,
  });
  expect(result.formation).toMatchObject({ count: 2, next: 3, remaining: 1 });
  expect(result.resonance).toMatchObject({
    active: true,
    matching_count: 2,
    missing_pieces: 0,
  });
});

test('returns finite zero-safe output for malformed snapshots and zero inventory', () => {
  const result = deriveBeastAdvisor(
    beastAdvisorView({
      info: { beast: { feeds: null, stage_levels: 'bad', exp_need: [null] } },
      hero: {
        cave: { den: 'bad' },
        beasts: [
          null,
          'bad',
          { id: -1, kind: null, level: -4, exp: NaN, stage: 99, bond: -3 },
        ],
        beast_out: 'bad',
        beast_formation: { count: -4 },
        equip_summary: { sets: 'bad' },
      },
      res: { stone: -1, herb: 'x', ore: null },
      pills: null,
      rare: { lotus: Infinity },
    }),
  );
  expect(result.rows).toEqual([]);
  expect(result.battle.owned_count).toBe(0);
  expect(result.bonds.every((b) => !b.unlocked)).toBe(true);
  expect(result.stock).toEqual({ stone: 0, herb: 0, ore: 0, rep: 0 });
  expect(result.resonance.missing_pieces).toBeGreaterThanOrEqual(0);
  const invalid = [];
  JSON.stringify(result, (key, value) => {
    if (typeof value === 'number' && (!Number.isFinite(value) || value < 0))
      invalid.push([key, value]);
    return value;
  });
  expect(invalid).toEqual([]);
});

test('collapsed panel does not derive until expanded and then renders recommendations', () => {
  const derive = spyOn(advisor, 'deriveBeastAdvisor');
  try {
    const view = makeView();
    const page = (
      <I18nextProvider i18n={i18n}>
        <BeastAdvisorPanel {...view} />
      </I18nextProvider>
    );
    act(() => {
      renderer = create(page);
    });
    expect(derive).toHaveBeenCalledTimes(0);
    const panel = renderer.root.findByProps({
      'data-testid': 'beast-advisor-panel',
    });
    expect(
      panel.findByProps({ 'data-testid': 'beast-advisor-toggle' }).props[
        'aria-expanded'
      ],
    ).toBe(false);
    expect(
      panel.findAllByProps({ 'data-testid': 'beast-advisor-recommendations' }),
    ).toHaveLength(0);
    act(() =>
      panel
        .findByProps({ 'data-testid': 'beast-advisor-toggle' })
        .props.onClick(),
    );
    expect(derive).toHaveBeenCalledTimes(1);
    expect(
      panel.findByProps({ 'data-testid': 'beast-advisor-recommendations' }),
    ).toBeTruthy();
    expect(
      panel.findByProps({ 'data-testid': 'beast-advisor-beast-1' }),
    ).toBeTruthy();

    const toggle = panel.findByType('button');
    expect(toggle.props.type).toBe('button');
    const body = panel.findByProps({ id: toggle.props['aria-controls'] });
    expect(body.props.hidden).toBe(false);
    act(() => toggle.props.onClick());
    expect(body.props.hidden).toBe(true);
    act(() =>
      renderer.update(
        <I18nextProvider i18n={i18n}>
          <BeastAdvisorPanel {...makeView({ res: { herb: 1 } })} />
        </I18nextProvider>,
      ),
    );
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    derive.mockRestore();
  }
});

const young = {
  id: 1,
  kind: 'baihu',
  stage: 0,
  level: 1,
  aptitude: 3,
  bond: 0,
};
const sacred = { ...young, stage: 2, level: 20, aptitude: 5 };

function analyze(beasts, hero = {}, inventory = {}) {
  return deriveBeastAdvisor({
    info,
    hero: { cave: { den: 14 }, beasts, ...hero },
    ...inventory,
  });
}

test('Go BeastRulesOf uses the actual slot breakpoints and level-indexed experience', () => {
  expect(rules.slots).toEqual([0, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4]);
  expect(rules.exp_need).toEqual(
    Array.from({ length: 31 }, (_, level) =>
      Math.round(40 * level * (1 + level / 10)),
    ),
  );
  expect(rules.feeds.map((f) => [f.key, f.cost, f.exp])).toEqual([
    ['herb', { herb: 100 }, 60],
    ['qi', {}, 400],
    ['peiyuan', {}, 700],
  ]);
});

test('current species, individual animals and permanent battle records have separate thresholds', () => {
  const result = analyze(
    [
      { ...sacred, bond: 90 },
      { ...sacred, id: 2, bond: 80 },
      { ...young, id: 3, kind: 'gui', hatch: 450 },
      { ...young, id: 2, kind: 'lu', bond: 100 },
      { ...sacred, id: 4, kind: 'unknown' },
    ],
    {
      beast_dex: { hu: 9, que: 1, yuan: 1, gui: -1, unknown: 3 },
      beast_out: 1,
    },
  );
  expect(result.rows.map((b) => b.id)).toEqual([1, 2, 3]);
  expect(result.battle).toEqual({
    dex: { baihu: 3, hu: 3, que: 1, yuan: 1 },
    owned_count: 4,
    active_ids: ['element_trio', 'fox_aura', 'sage_chorus'],
    power_pct: 35,
    mods: { vigor: 45, focus: 6, damage: 10 },
  });
  expect(result.bonds.map((b) => [b.id, b.progress, b.unlocked])).toEqual([
    ['element_trio', 1, false],
    ['element_full', 1, false],
    ['fox_aura', 0, false],
    ['sacred_chorus', 2, true],
    ['awakened_echo', 0, false],
    ['heart_companions', 2, false],
  ]);
  expect(
    result.bonds.find((b) => b.id === 'heart_companions').plan.unavailable,
  ).toBe(true);
  const released = analyze([], { beast_dex: result.battle.dex, beast_out: 1 });
  expect(released.battle).toEqual(result.battle);
  expect(released.assist).toBeNull();
  expect(released.bonds.every((b) => b.progress === 0)).toBe(true);
});

test('the third bond crosses 80 before a single feed but after the batch snapshot', () => {
  const hero = {
    tide: { tide: { effect_key: 'beast', bonus_pct: 25 } },
    meridian_resonance: { summary: { feed_exp_pct: 5 } },
  };
  const herd = [
    { ...young, bond: 79, level: 8, fed_today: 5 },
    { ...young, id: 2, kind: 'gui', bond: 80 },
    { ...young, id: 3, kind: 'lu', bond: 100 },
  ];
  const result = analyze(herd, hero, {
    pills: { qi: 2, peiyuan: 2 },
    res: { herb: 600 },
  });
  const feed = result.rows[0].feed;
  expect(feed.options.map((f) => [f.offered, f.batch_offered])).toEqual([
    [86, 79],
    [575, 525],
    [1006, 919],
  ]);
  expect(feed.remaining_today).toBe(1);
  expect(feed.steps.map((s) => s.key)).toEqual(['peiyuan']);
  expect(feed.levels).toBe(1);
  expect(result.bonds.find((b) => b.id === 'element_trio').unlocked).toBe(true);
  const exhausted = analyze(
    [{ ...young, fed_today: 6 }],
    {},
    { pills: { peiyuan: 6 } },
  );
  expect(exhausted.rows[0].feed).toMatchObject({
    remaining_today: 0,
    options: [],
    steps: [],
    ready: false,
  });
});

test('mixed feeds plan the exact order across a bond threshold and discard overflow at the cap', () => {
  const r = analyze(
    [
      { ...young, level: 9, bond: 78, fed_today: 4, exp: 190 },
      { ...young, id: 2, bond: 80 },
      { ...young, id: 3, bond: 80 },
    ],
    {},
    { res: { herb: 100 }, pills: { qi: 1 } },
  );
  expect(r.rows[0].feed.steps.map((s) => [s.key, s.exp])).toEqual([
    ['herb', 60],
    ['qi', 434],
  ]);
  const capped = analyze(
    [{ ...young, level: 9, exp: 680.5 }],
    {},
    { pills: { qi: 1 } },
  );
  expect(capped.rows[0].feed.options.map((o) => o.exp)).toEqual([3, 3, 3]);
  expect(capped.rows[0].feed.steps[0].exp).toBe(3);
  expect(capped.rows[0].feed.cost).toEqual({ pills: { qi: 1 } });
});

test('den constraints, realm gates, evolution and the final level remain distinct', () => {
  const gated = analyze([{ ...sacred, level: 24, cap: 30 }], {
    realm: 3,
    cave: { den: 8 },
  });
  expect(gated.rows[0]).toMatchObject({
    cap: 24,
    den_capped: true,
    maxed: false,
    required_den: 9,
    required_realm: 4,
  });
  expect(gated.allMaxed).toBe(false);
  const maxed = analyze([{ ...sacred, level: 30, awaken: 3 }]);
  expect(maxed.allMaxed).toBe(true);
  expect(maxed.rows[0]).toMatchObject({
    next_gain: null,
    evolution: null,
    awaken_plan: null,
    refine: null,
  });
  const ready = analyze(
    [{ ...young, level: 10 }],
    { realm: 1, cave: { den: 4 } },
    { res: { stone: 2000, herb: 1000 }, rare: { zhuguo: 2 } },
  );
  expect(ready.rows[0].evolution).toMatchObject({
    ready: true,
    target_stage: 1,
  });
  expect(ready.bonds.find((b) => b.id === 'awakened_echo').plan).toMatchObject({
    unavailable: true,
    required_den: 7,
    required_realm: 3,
  });
  expect(ready.rows[0].feed.ready).toBe(false);
});

test('refining and awakening debit essence, pills, rare items and all evolution stages', () => {
  const result = analyze(
    [{ ...sacred, stage: 1, aptitude: 4 }],
    { essence: 40 },
    {
      pills: { marrow: 1 },
      res: { stone: 9200, herb: 4000, ore: 2000 },
      rare: { lotus: 1, zhuguo: 1 },
    },
  );
  expect(result.rows[0].refine).toMatchObject({
    ready: true,
    aptitude: 5,
    cost: { pills: { marrow: 1 }, essence: 40 },
  });
  const plan = result.bonds.find((b) => b.id === 'awakened_echo').plan;
  expect(plan.cost).toEqual({
    stone: 9200,
    herb: 4000,
    ore: 2000,
    essence: 80,
    rare: { lotus: 1, zhuguo: 1 },
  });
  expect(plan.materials.missing).toEqual([
    { key: 'essence', need: 80, have: 40, missing: 40 },
  ]);
  const row = analyze(
    [{ ...sacred, awaken: 2 }],
    { essence: 279 },
    { res: { stone: 4500 }, rare: { lotus: 2 } },
  ).rows[0];
  expect(row.awaken_plan).toMatchObject({
    ready: false,
    level: 3,
    cost: { stone: 4500, essence: 280, rare: { lotus: 2 } },
  });
  expect(
    analyze([{ ...sacred, next_awaken_cost: null }]).rows[0].awaken_plan,
  ).toBeNull();
  const future = analyze([{ ...young, level: 10, fed_today: 6 }]).bonds.find(
    (b) => b.id === 'awakened_echo',
  ).plan;
  expect(future.feeding_days).toBeGreaterThan(1);
  expect(future.cost).toMatchObject({
    stone: 11200,
    herb: 5000,
    ore: 2000,
    rare: { zhuguo: 3, lotus: 1 },
    essence: 80,
  });
});

test('daily play selects the closest eligible individuals and handles a spent play', () => {
  const result = analyze([
    { ...young, bond: 1 },
    { ...young, id: 2, bond: 79, played_today: true },
    { ...young, id: 3, bond: 77 },
    { ...young, id: 4, bond: 80 },
  ]);
  expect(result.bonds.find((b) => b.id === 'heart_companions').plan).toEqual({
    beasts: [3, 2],
    days: [1, 2],
  });
});

test('a finished but unclaimed patrol keeps its frozen bonus, blocks actions and still counts for bonds', () => {
  const result = analyze(
    [{ ...sacred, kind: 'hu', bond: 100, awaken: 2, aptitude: 4 }],
    {
      beast_patrols: [{ beast_id: 1, ready: true, bonus_pct: 45 }],
      beast_out: 1,
      equip_summary: { sets: [{ element: 1, count: 2 }] },
    },
    { pills: { peiyuan: 6, marrow: 1 } },
  );
  expect(result.rows[0]).toMatchObject({
    patrolling: true,
    patrol_bonus_pct: 45,
    refine: null,
    awaken_plan: null,
    feed: { ready: false, steps: [] },
  });
  expect(result.bonds.find((b) => b.id === 'awakened_echo').unlocked).toBe(
    true,
  );
  expect(result.assist).toBeNull();
  expect(result.resonance.alternatives).toEqual([]);
  expect(result.recommendations.some((r) => r.type === 'immediate')).toBe(
    false,
  );
});

test('passives use personal power while assistance adds all percentages once before resonance', () => {
  const result = analyze([{ ...sacred, level: 30, awaken: 3, bond: 100 }], {
    beast_out: 1,
    meridian_summary: { beast_pct: 45 },
    beast_dex: { gui: 1, lu: 1, que: 1, yuan: 3, hu: 1 },
    equip_summary: {
      sets: [
        { element: 0, count: 4, pieces: 2 },
        { element: 0, count: 4, pieces: 4 },
      ],
    },
  });
  expect(result.rows[0]).toMatchObject({
    power: 46,
    mods: { damage: 13, haste: 19 },
    patrol_bonus_pct: 120,
  });
  expect(result.battle.power_pct).toBe(55);
  expect(result.assist).toMatchObject({
    power: 79,
    skill_cd: 210,
    resonance: true,
  });
  expect(result.resonance.matching_count).toBe(4);
});

test('only unique equipped items resonate and foxes may complete any set', () => {
  const gear = {
    equip: { robe: 1, pendant: 2, boots: 2 },
    gear_bag: [
      { id: 1, slot: 'robe', element: 1 },
      { id: 2, slot: 'pendant', element: 0 },
      { id: 3, slot: 'boots', element: 0 },
    ],
  };
  const beasts = [
    { ...young, kind: 'hu' },
    { ...young, id: 2, kind: 'lu' },
  ];
  expect(analyze(beasts, { ...gear, beast_out: 1 }).resonance).toMatchObject({
    active: false,
    missing_pieces: 1,
  });
  const result = analyze(beasts, {
    ...gear,
    beast_out: 2,
    equip_summary: { sets: [{ element: 0, count: 2 }] },
  });
  expect(result.resonance).toMatchObject({
    active: false,
    missing_pieces: 1,
    can_switch: true,
    alternatives: [{ id: 1, kind: 'hu' }],
  });
});

test('invalid catalogs cannot shift cost indexes, grant free actions or widen daily search', () => {
  const broken = {
    ...rules,
    feeds_per_day: 1e12,
    feeds: Array(50).fill(rules.feeds[1]),
    evolutions: [null, rules.evolutions[1]],
    awaken_costs: [{}, ...rules.awaken_costs.slice(1)],
  };
  const result = deriveBeastAdvisor({
    info: { beast: broken },
    hero: {
      cave: { den: 10 },
      beasts: [young, { ...young, id: 2, level: 10 }, { ...sacred, id: 3 }],
    },
    pills: { qi: 1e10 },
  });
  expect(result.rows[0].feed.remaining_today).toBe(6);
  expect(result.rows[0].feed.options).toHaveLength(1);
  expect(result.rows[1].evolution).toBeNull();
  expect(result.rows[2].awaken_plan).toBeNull();
  expect(
    deriveBeastAdvisor({
      rules: { stageLevels: true },
      beasts: [{ hatched: true, kind: 'constructor' }],
    }).rows,
  ).toEqual([]);
});

test('egg-only and malformed snapshots can expand without revealing species or invalid numbers', () => {
  for (const view of [
    {
      beasts: [
        { id: 1, hatch: 500 },
        { ...young, id: 2, kind: 'hu', hatch: 123 },
      ],
      essence: {},
    },
    {
      rules: { stageLevels: 42 },
      beasts: [null, {}, false, { ...young, kind: '__proto__' }, young],
      essence: {},
      den: 4,
    },
  ]) {
    act(() => {
      renderer = create(
        <I18nextProvider i18n={i18n}>
          <BeastAdvisorPanel {...view} />
        </I18nextProvider>,
      );
    });
    act(() => renderer.root.findByType('button').props.onClick());
    const body = JSON.stringify(renderer.toJSON());
    expect(body).not.toMatch(/NaN|Infinity|undefined|wendao\.beastAdvisor/);
    if (view.beasts[0]?.hatch) expect(body).not.toContain('Nine-Tailed Fox');
    expect(
      renderer.root.findByProps({ 'data-testid': 'beast-advisor-beast-1' }),
    ).toBeTruthy();
    act(() => renderer.unmount());
  }
});

test('the old bond panel backfills history without granting live bonuses for released species', () => {
  const hero = {
    beast_dex: { baihu: 3, lu: 1, gui: 1, hu: 1 },
    beasts: [
      { ...sacred, id: 5, kind: 'que' },
      { ...young, id: 6, kind: 'hu', hatch: 400 },
    ],
  };
  const fallback = advisor.fallbackBeastBonds(hero, info);
  expect(fallback.current_owned_count).toBe(1);
  expect(fallback.dex).toEqual({ ...hero.beast_dex, que: 3 });
  expect(fallback.bonds.filter((b) => b.unlocked)).toEqual([]);
  expect(fallback.summary).toEqual({});
});

test('play, hunt and care do not replenish an exhausted feeding budget', () => {
  const result = analyze(
    [{ ...young, fed_today: 6, played_today: false }],
    {
      beast_care: { remaining: 2, petted_ids: [] },
      beast_hunt: { remaining: 5 },
      beast_formation: { count: 25 },
    },
    { pills: { peiyuan: 6 } },
  );
  expect(result.formation).toMatchObject({
    complete: true,
    next: null,
    remaining: 0,
  });
  expect(result.rows[0].feed.remaining_today).toBe(0);
  expect(result.recommendations.some((r) => r.type === 'immediate')).toBe(
    false,
  );
});

test('a stocked Qi pill can finish the last level without a false Origin Pill shortage', () => {
  const result = analyze(
    [
      { ...young, level: 9, exp: 300 },
      { ...sacred, id: 2 },
    ],
    {},
    { res: { herb: 1000, stone: 2000 }, pills: { qi: 1 }, rare: { zhuguo: 2 } },
  );
  expect(result.bonds.find((b) => b.id === 'sacred_chorus').plan).toMatchObject(
    {
      ready: true,
      beasts: [1],
      cost: { pills: { qi: 1 } },
    },
  );
});

test('two evolutions share the same pill inventory and add both rare costs', () => {
  const first = { ...young, level: 9, exp: 300 };
  const result = analyze(
    [first, { ...first, id: 2 }],
    {},
    {
      res: { herb: 2000, stone: 4000 },
      pills: { qi: 1, peiyuan: 1 },
      rare: { zhuguo: 4 },
    },
  );
  const plan = result.bonds.find((b) => b.id === 'sacred_chorus').plan;
  expect(plan.ready).toBe(true);
  expect(plan.cost).toEqual({
    herb: 2000,
    stone: 4000,
    pills: { qi: 1, peiyuan: 1 },
    rare: { zhuguo: 4 },
  });
});

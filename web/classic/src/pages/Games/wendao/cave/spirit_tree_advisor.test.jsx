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
import SpiritTreeAdvisorPanel from './SpiritTreeAdvisorPanel';
import * as advisor from './spirit_tree_advisor';

const i18n = i18next.createInstance();
let renderer;

beforeAll(async () => {
  await i18n.init({
    resources: { en },
    lng: 'en',
    interpolation: { escapeValue: false },
  });
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = null;
});

const baseTree = {
  charges: 2,
  total_shakes: 4,
  today: 4,
  level: 1,
  max_level: 10,
  exp: 4,
  exp_need: 5,
  pity: 9,
  pity_limit: 10,
  max_charges: 12,
  recharge_seconds: 1800,
  pool: {
    common_pct: 72,
    spirit_pct: 24,
    gold_pct: 4,
    yield_pct: 100,
    rare: ['zhuguo', 'mystery_fruit'],
    gear_pct: 0,
    min_quality: 0,
  },
  dew: {
    claimed_today: false,
    streak: 4,
    total_days: 4,
    progress: 4,
    progress_max: 5,
    nourishment: 4,
  },
};

function view(overrides = {}) {
  return advisor.spiritTreeAdvisorView({
    tree: { ...baseTree, ...overrides.tree },
    res: { stone: 0, herb: 0, ore: 0, ...overrides.res },
    fortuneTree: { remaining: 3, used: 0, limit: 3, ...overrides.fortuneTree },
    graftView: {
      day: '2026-12-25',
      done: false,
      full: false,
      solves: 0,
      par: 6,
      ...overrides.graftView,
    },
  });
}

function render(input = view()) {
  const ui = (
    <I18nextProvider i18n={i18n}>
      <SpiritTreeAdvisorPanel {...input} />
    </I18nextProvider>
  );
  act(() => {
    renderer = create(ui);
  });
  return renderer.root;
}

function text() {
  const flatten = (node) =>
    typeof node === 'string'
      ? node
      : (node.children || []).map(flatten).join('');
  return flatten(renderer.toJSON());
}

test('derives Go thresholds, pity, yields and daily actions from a static snapshot', () => {
  const report = advisor.deriveSpiritTreeAdvisor(view());
  expect(report).toMatchObject({
    level: 1,
    exp: 4,
    expNeed: 5,
    expRemaining: 1,
    totalShakes: 4,
    charges: 2,
    canShake: true,
    canShakeFive: true,
    guaranteed: true,
    roadPoints: 10,
    rechargeSeconds: 1800,
    maxCharges: 12,
    noResourceCost: true,
  });
  expect(report.nextLevel).toEqual({
    level: 2,
    threshold: 5,
    remaining: 1,
    ready: false,
  });
  expect(report.rewardProfiles.map((row) => row.key)).toEqual([
    'common',
    'spirit',
    'gold',
  ]);
  expect(report.pool.goldPct).toBe(4);
  expect(report.rewardProfiles.map((row) => row.probability)).toEqual([
    0, 0, 100,
  ]);
  expect(report.rewardProfiles[2]).toMatchObject({
    probability: 100,
    resources: { stone: 65, herb: 30, ore: 20 },
    essence: 5,
    rare: ['zhuguo', 'mystery_fruit'],
  });
  expect(report.daily.map((item) => [item.key, item.status])).toEqual([
    ['dew', 'ready'],
    ['graft', 'ready'],
    ['fortune', 'ready'],
  ]);
  expect(report.unknownRare).toEqual(['mystery_fruit']);
});

test('bad or compact snapshots degrade to finite non-negative values', () => {
  const report = advisor.deriveSpiritTreeAdvisor({
    tree: {
      charges: -3,
      level: NaN,
      total_shakes: 0,
      exp: Infinity,
      exp_need: 0,
      pity: -4,
      max_charges: Infinity,
      pool: {
        common_pct: Infinity,
        spirit_pct: -2,
        gold_pct: NaN,
        yield_pct: Infinity,
        rare: [null, 'unknown'],
      },
      dew: { streak: -2, progress: Infinity, last_reward: null },
    },
    fortuneTree: { remaining: -1, limit: Infinity },
    graft: null,
  });
  const invalid = [];
  JSON.stringify(report, (key, value) => {
    if (typeof value === 'number' && (!Number.isFinite(value) || value < 0))
      invalid.push([key, value]);
    return value;
  });
  expect(invalid).toEqual([]);
  expect(report.level).toBe(1);
  expect(report.charges).toBe(0);
  expect(report.daily.map((item) => item.status)).toEqual([
    'unknown',
    'unknown',
    'unknown',
  ]);
  expect(report.rewardProfiles.every((row) => row.probability >= 0)).toBe(true);
});

test('collapsed panel skips derivation and expands into the read-only report', () => {
  const derive = spyOn(advisor, 'deriveSpiritTreeAdvisor');
  const prepare = spyOn(advisor, 'spiritTreeAdvisorView');
  try {
    const root = render({ tree: baseTree });
    expect(prepare).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(0);
    const toggle = root.findByProps({
      'data-testid': 'spirit-tree-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    const body = root.findByProps({ id: toggle.props['aria-controls'] });
    expect(body.props.hidden).toBe(true);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(
      root.findByProps({ 'data-testid': 'spirit-tree-advisor-report' }),
    ).toBeTruthy();
    expect(body.props.hidden).toBe(false);
    expect(toggle.props['aria-expanded']).toBe(true);
    expect(text()).toContain('Spirit tree 1/10');
    expect(text()).toContain('Next shake guarantees a golden branch');
    expect(text()).toContain('Today’s spirit-tree tasks');
    expect(text()).toContain('Dao points +10');
    expect(text()).toContain('Golden branch100%');
    expect(text()).toContain('Root nourishment +2');
    expect(text()).toContain('up to 120 cultivation');
    act(() => toggle.props.onClick());
    expect(body.props.hidden).toBe(true);
    expect(derive).toHaveBeenCalledTimes(1);
    expect(prepare).toHaveBeenCalledTimes(1);
  } finally {
    prepare.mockRestore();
    derive.mockRestore();
  }
});

test('missing tree stays safe and does not expose fake daily completion', () => {
  const root = render(advisor.spiritTreeAdvisorView({ tree: null }));
  act(() =>
    root
      .findByProps({ 'data-testid': 'spirit-tree-advisor-toggle' })
      .props.onClick(),
  );
  expect(text()).toContain('The spirit-tree snapshot is unavailable');
  expect(text()).not.toContain('Completed');
});

test.each([
  // Cumulative shakes, level, next cost in shakes, gold %, gear %, quality.
  [0, 1, 5, 4, 0, 0],
  [5, 2, 10, 5, 0, 0],
  [15, 3, 20, 6, 0, 0],
  [35, 4, 35, 7, 10, 2],
  [70, 5, 50, 8, 12, 2],
  [120, 6, 70, 9, 14, 2],
  [190, 7, 95, 10, 16, 2],
  [285, 8, 125, 11, 18, 3],
  [410, 9, 160, 12, 20, 3],
  [570, 10, 0, 13, 22, 3],
])(
  'at %i shakes the level, next threshold and drops change together',
  (total, level, need, gold, gear, quality) => {
    const report = advisor.deriveSpiritTreeAdvisor({
      tree: { total_shakes: total },
    });
    expect(report).toMatchObject({
      level,
      exp: 0,
      expNeed: need,
      expRemaining: need,
      maxed: level === 10,
    });
    expect(report.nextLevel?.threshold ?? null).toBe(
      need ? total + need : null,
    );
    expect(report.rewardProfiles.map(({ probability }) => probability)).toEqual(
      [76 - gold, 24, gold],
    );
    expect(report.rewardProfiles[2]).toMatchObject({
      gearPct: gear,
      minQuality: quality,
      rare: ['zhuguo', 'lingzhi', 'lotus'].slice(
        0,
        level < 3 ? 1 : level < 6 ? 2 : 3,
      ),
    });
    if (total > 0) {
      const before = advisor.deriveSpiritTreeAdvisor({
        tree: { total_shakes: total - 1 },
      });
      expect(before.nextLevel).toMatchObject({
        level,
        threshold: total,
        remaining: 1,
      });
      expect(before.pool.goldPct).toBe(gold - 1);
    }
  },
);

test('rounds resources but truncates essence and gives no extra multiplier for cave rooms or grafts', () => {
  const report = advisor.deriveSpiritTreeAdvisor(
    advisor.spiritTreeAdvisorView({
      hero: {
        realm: 2,
        cave: { spring: 14, quiet: 14 },
        spirit_tree: { level: 4, exp: 17, today: 5, charges: 1, pity: 8 },
      },
      graftView: { day: '2026-12-25', done: true, tier: 'supreme' },
    }),
  );
  expect(report).toMatchObject({
    totalShakes: 52,
    expRemaining: 18,
    canShake: true,
    canShakeFive: false,
    roadPoints: 0,
  });
  expect(report.pool.yieldPct).toBe(150);
  const [common, spirit, gold] = report.rewardProfiles;
  expect(common.resources).toEqual({
    stone: [15, 24],
    herb: [9, 14],
    ore: [6, 11],
  });
  expect(spirit).toMatchObject({
    essence: 1,
    resources: { stone: 24, herb: 12, ore: 9 },
  });
  expect(gold).toMatchObject({
    essence: 7,
    resources: { stone: 98, herb: 45, ore: 30 },
  });
  const fromPool = advisor.deriveSpiritTreeAdvisor({
    tree: { level: 4, pool: { yield_pct: 130 } },
  });
  expect(fromPool.rewardProfiles[2]).toMatchObject({
    essence: 6,
    resources: { stone: 85, herb: 39, ore: 26 },
  });
});

test('max level retains large totals without a progress denominator or a level 11 prediction', () => {
  const input = {
    tree: {
      total_shakes: Number.MAX_SAFE_INTEGER,
      exp: Infinity,
      exp_need: 99999,
      charges: 12,
      pity: 0,
      pool: { yield_pct: 999, rare: null },
    },
    realm: 7,
  };
  const report = advisor.deriveSpiritTreeAdvisor(input);
  expect(report).toMatchObject({
    level: 10,
    totalShakes: Number.MAX_SAFE_INTEGER,
    exp: 0,
    expNeed: 0,
    expRemaining: 0,
    nextLevel: null,
    canShake: true,
    pool: { yieldPct: 250 },
  });
  expect(report.rewardProfiles[1].essence).toBe(2);
  expect(report.rewardProfiles[2]).toMatchObject({
    essence: 12,
    resources: { stone: 163, herb: 75, ore: 50 },
  });
  const root = render(input);
  act(() => root.findByType('button').props.onClick());
  expect(root.findAllByType('progress')).toHaveLength(0);
  expect(text()).toContain('Max level');
  expect(text()).toContain('Spirit Treasure');
  expect(text()).not.toMatch(/0\/0|level 11|NaN|Infinity|undefined|\{\{/i);
});

test('empty or locked trees never offer shakes or daily tasks', () => {
  for (const input of [
    null,
    {},
    { hero: {} },
    { hero: { spirit_tree: null } },
    { tree: {} },
    { tree: { ...baseTree, unlocked: false } },
    { tree: { level: 0, charges: 12 } },
    { tree: { level: NaN, charges: 2 } },
    { tree: { level: Number.MAX_VALUE, total_shakes: Infinity } },
  ]) {
    const report = advisor.deriveSpiritTreeAdvisor(
      advisor.spiritTreeAdvisorView(input),
    );
    expect(report).toMatchObject({
      hasSnapshot: false,
      unlocked: false,
      daily: [],
      priority: [],
    });
  }
});

test('daily watering, a full graft store and remaining fortune draws are independent of shake charges', () => {
  const input = view({
    tree: {
      charges: 0,
      dew: {
        claimed_today: true,
        streak: 10,
        total_days: 12,
        last_reward: {
          resources: { stone: 24, herb: 12 },
          nourishment: 2,
          exp: 10,
          grand: true,
        },
      },
    },
    graftView: { full: true },
    fortuneTree: { used: 3, remaining: 0 },
  });
  const report = advisor.deriveSpiritTreeAdvisor(input);
  expect(report.canShake).toBe(false);
  expect(report.dew.progress).toBe(5);
  expect(report.daily.map((item) => item.status)).toEqual([
    'done',
    'blocked',
    'done',
  ]);
  expect(report.priority).toEqual([]);
  const root = render(input);
  act(() => root.findByType('button').props.onClick());
  expect(text()).toContain('Storage full');
  expect(text()).toContain('Root nourishment +2 · Cultivation +10');
  expect(text()).not.toContain('Cultivation +120');
  expect(text()).toContain('No dew available');
});

test('no invented receipts or truncated routes for incomplete daily snapshots', () => {
  const report = advisor.deriveSpiritTreeAdvisor({
    tree: {
      level: 2,
      charges: Number.MAX_VALUE,
      pity: Infinity,
      dew: {
        claimed_today: false,
        streak: 5,
        last_day: '2026-12-23',
      },
    },
    fortuneTree: { used: 2 },
    graft: {
      day: '2026-12-25',
      done: true,
      par: 4,
      reference_moves: [0, -1, 1, 2, 3],
    },
  });
  expect(report.dew.lastReward).toBeNull();
  expect(report.graft.referenceMoves).toEqual([]);
  expect(report.fortune.remaining).toBe(1);
  expect(report.priority).toEqual(['dew', 'fortune']);
  expect(report.charges).toBe(0);
  expect(report.guaranteed).toBe(false);
});

test('a compact watering snapshot shows only known counters and bounded receipt values', () => {
  const root = render({
    tree: { level: 3, pool: { rare: ['zhuguo', 'constructor'] } },
    dew: {
      claimed_today: true,
      streak: 6,
      last_reward: {
        resources: { stone: 12, herb: Number.MAX_SAFE_INTEGER },
        exp: Number.MAX_SAFE_INTEGER,
        nourishment: Infinity,
      },
    },
  });
  act(() => root.findByType('button').props.onClick());
  expect(text()).toContain('Streak 6 days');
  expect(text()).toContain('Last dew yield Spirit Stones +12');
  expect(text()).not.toMatch(
    /0 total days|9007199254740991|Infinity|constructor/,
  );
});

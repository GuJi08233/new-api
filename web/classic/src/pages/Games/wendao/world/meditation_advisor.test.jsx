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
import en from '../../../../i18n/locales/en.json';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import * as advisor from './meditation_advisor';
import MeditationAdvisorPanel from './MeditationAdvisorPanel';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN, en },
    fallbackLng: false,
  });
});

const snapshot = {
  region: 2,
  meditation: {
    available: [true, true, true, true, false, false],
    rates: [0, 0, 0, 0, 0, 0],
    active: {
      region: 2,
      bonus_pct: 75,
      base_rate: 100,
      rate: 175,
    },
  },
  hero: {
    realm: 1,
    layer: 3,
    exp: 200,
    sheet: {
      rate: [
        { key: 'base', n: 50 },
        { key: 'realm', n: 2 },
        { key: 'array', n: 12 },
        { key: 'quiet', n: 6 },
        { key: 'sect', n: 20 },
        { key: 'meridian', n: 10 },
        { key: 'meridian_resonance', n: 5 },
      ],
    },
    beast_bonds: { summary: { cultivate_pct: 3 } },
    tide: { tide: { key: 'star_surge' } },
    divination: { blessing: 'cultivate', bonus: 18 },
  },
};

test('mirrors Go constants for rates, region bonuses, offline cap and realm thresholds', () => {
  const report = advisor.deriveMeditationAdvisor(snapshot);
  expect(report).toMatchObject({
    region: 2,
    realm: 1,
    layer: 3,
    exp: 200,
    meditationBonusPct: 75,
    tideBonusPct: 15,
    divinationBonusPct: 18,
    beastBondBonusPct: 3,
    ratePerHour: 175,
    stonePerHour: 0,
    stonePerMinute: 0,
    offline: { capHours: 12, capSeconds: 43200, capExp: 2100 },
    current: { need: 560, gap: 360 },
    nextLayer: { gap: 360 },
  });
  expect(report.nextLayer.hours).toBeCloseTo(360 / 175);
  expect(report.sources.find((row) => row.key === 'array')).toMatchObject({
    pct: 12,
    active: true,
  });
  expect(report.sources.find((row) => row.key === 'meditation')).toMatchObject({
    pct: 75,
    active: true,
  });
});

test('a hero traveling in region zero pauses accrual until the world reports idle', () => {
  const input = {
    hero: { realm: 1, layer: 3, exp: 200, travel: { region: 0, elapsed: 60 } },
    meditation: { rates: [165] },
    region: 0,
  };
  expect(advisor.deriveMeditationAdvisor(input)).toMatchObject({
    ratePerHour: 0,
    offline: { capExp: 0 },
    nextLayer: { gap: 360, hours: null },
    nextRealm: { hours: null },
  });
  const idle = { ...input, travel: { active: null } };
  expect(advisor.deriveMeditationAdvisor(idle).ratePerHour).toBe(165);
});

test('uses no invented bonus for unknown tide or malformed scalar fields', () => {
  const malformed = {
    meditation: {
      active: {
        region: 99,
        bonus_pct: Infinity,
        base_rate: NaN,
        rate: Infinity,
      },
      rates: [Infinity],
    },
    hero: {
      realm: 99,
      layer: -4,
      exp: Infinity,
      tide: { tide: { key: 'future_tide', bonus_pct: 100000 } },
      divination: { blessing: 'cultivate', bonus: Infinity },
      beast_bonds: { summary: { cultivate_pct: -10 } },
    },
  };
  const report = advisor.deriveMeditationAdvisor(malformed);
  expect(report.ratePerHour).toBe(0);
  expect(report.tideBonusPct).toBe(0);
  expect(report.divinationBonusPct).toBe(0);
  expect(report.meditationBonusPct).toBe(0);
  expect(report.breakthrough.known).toBe(false);
  expect(Number.isFinite(report.offline.capExp)).toBe(true);
  expect(report.nextRealm.hours).toBeNull();
  expect(() => advisor.deriveMeditationAdvisor(null)).not.toThrow();
});

test('collapsed panel performs no derivation and expands with native button semantics', () => {
  const derive = spyOn(advisor, 'deriveMeditationAdvisor');
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <MeditationAdvisorPanel {...snapshot} />
        </I18nextProvider>,
      );
    });
    const panel = tree.root.findByProps({
      'data-testid': 'meditation-advisor-panel',
    });
    expect(derive).toHaveBeenCalledTimes(0);
    const toggle = panel.findByType('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(
      panel.findByProps({ 'data-testid': 'meditation-advisor-report' }),
    ).toBeDefined();
  } finally {
    derive.mockRestore();
    act(() => tree?.unmount());
  }
});

test('a compact view separates Yinwei from resonance and applies each multiplier once', () => {
  const hero = {
    realm: 2,
    layer: 4,
    exp: 123.75,
    sheet: {
      rate: [{ key: 'base', n: 50 }],
      beast_bond: { summary: { cultivate_pct: 3 } },
    },
    cave: { quiet: 3 },
    path: { sect: 'taixu' },
    meridian_summary: { cultivate_pct: 20 },
    tide: { day: '2024-01-07', tide: { key: 'star_surge' } },
    divination: { day: '2024-01-07', lot: 2, blessing: 'cultivate' },
    meditation: { region: 5, resonance_pct: 5 },
  };
  const report = advisor.deriveMeditationAdvisor({
    hero,
    sect: { buildings: [{ key: 'array', level: 2 }] },
  });
  const core = 200 * (1 + (0.06 * 2 + 0.06 * 3 + 0.2 + 0.2 + 0.05)) * 1.03;
  expect(report).toMatchObject({
    active: true,
    region: 5,
    additiveBonusPct: 75,
    beastBondBonusPct: 3,
    tideBonusPct: 15,
    divinationBonusPct: 18,
    meditationBonusPct: 95,
    current: { need: 2560, gap: 2436.25 },
  });
  expect(report.ratePerHour).toBe(core * 1.33 * 1.95);
  expect(report.nextLayer.hours).toBe(2436.25 / report.ratePerHour);
  const yinwei = advisor.deriveMeditationAdvisor({
    realm: 0,
    layer: 1,
    exp: 0,
    meridians: { yinwei: 2 },
    meridian_summary: { cultivate_pct: 20 },
  });
  expect(yinwei.additiveBonusPct).toBe(20);
  expect(yinwei.ratePerHour).toBe(60);
});

test('level-only snapshots recognize both resonance sets and ignore disciple and instant bonuses', () => {
  const report = advisor.deriveMeditationAdvisor({
    hero: {
      realm: 2,
      layer: 2,
      exp: 0,
      meridians: {
        ren: 3,
        du: 3,
        chong: 1,
        dai: 2,
        yangqiao: 2,
        yinqiao: 2,
        yangwei: 2,
        yinwei: 1,
      },
      tide: { tide: { key: 'sword_wind', bonus_pct: 15 } },
      divination: { blessing: 'travel', bonus: 28 },
      elixirs: { qi: 15 },
      pills: { qi: 3 },
    },
    sect: {
      manual_bonuses: { cultivate_pct: 25 },
      grand_array: { bonus: { cultivate_pct: 10 } },
      officers: [{ key: 'elder', cultivate_pct: 20 }],
    },
  });
  expect(report).toMatchObject({
    ratePerHour: 250,
    additiveBonusPct: 25,
    tideBonusPct: 0,
    divinationBonusPct: 0,
  });
});

test('an idle HeroView rate is the base of the preview, an active rate already includes its vein', () => {
  const hero = { realm: 1, layer: 1, exp: 20, rate: 100 };
  const expected = [165, 170, 175, 180, 185, 195];
  for (const [region, rate] of expected.entries()) {
    const idle = advisor.deriveMeditationAdvisor({
      hero,
      region,
      meditation: { available: [true] },
    });
    expect(idle.ratePerHour).toBe(rate);
    const active = advisor.deriveMeditationAdvisor({
      ...hero,
      rate,
      meditation: { region },
    });
    expect(active.region).toBe(region);
    expect(active.ratePerHour).toBe(rate);
  }
  const left = advisor.deriveMeditationAdvisor({
    hero: { ...hero, meditation: { region: 4, rate: 185, base_rate: 100 } },
    region: 1,
    meditation: { active: null },
  });
  expect(left).toMatchObject({ active: false, region: 1, ratePerHour: 170 });
});

test('the new tide invalidates yesterday’s divination when a summary retains the old lot', () => {
  const hero = {
    realm: 0,
    layer: 1,
    exp: 0,
    tide: { day: '2024-01-08', tide: { key: 'alchemy_flame' } },
    divination: { day: '2024-01-07', lot: 3, blessing: 'cultivate', bonus: 28 },
  };
  expect(advisor.deriveMeditationAdvisor(hero)).toMatchObject({
    divinationBonusPct: 0,
    rate: 50,
  });
  for (const value of [0, 11, 26, -1, NaN, Infinity]) {
    const divination = { blessing: 'cultivate', bonus: value };
    expect(
      advisor.deriveMeditationAdvisor({ ...hero, divination })
        .divinationBonusPct,
    ).toBe(0);
  }
});

test.each([
  ['beast_harmony', 82.5, 94.875],
  ['star_surge', 94.875, 82.5],
])(
  'offline settlement splits at server midnight for %s',
  (key, first, second) => {
    const report = advisor.deriveMeditationAdvisor({
      hero: { realm: 0, layer: 1, exp: 11.3125, tide: { tide: { key } } },
      region: 0,
      secondsToReset: 1800,
    });
    // pkg/wendao/meditation_test.go: either direction gives 88.6875 in the first hour.
    expect(report.nextLayer.hours).toBeCloseTo(1, 12);
    expect(report.offline.capExp).toBeCloseTo(first / 2 + second * 11.5, 10);
  },
);

test('the offline cap carries across layers and stops at the ninth even in the final realm', () => {
  const eighth = advisor.deriveMeditationAdvisor({
    realm: 0,
    layer: 8,
    exp: 239.75,
  });
  expect(eighth).toMatchObject({
    nextLayer: { gap: 0.25 },
    nextRealm: { gap: 260.25 },
    offline: { capExp: 260.25, remainingAfterCap: 0 },
  });
  const ninth = advisor.deriveMeditationAdvisor({
    realm: 1,
    layer: 9,
    exp: 1040,
  });
  expect(ninth).toMatchObject({
    breakthrough: { bottleneck: true },
    nextRealm: { gap: 0 },
    offline: { capExp: 0, warning: false },
  });
  const last = advisor.deriveMeditationAdvisor({
    realm: 6,
    layer: 9,
    exp: 1169999.5,
  });
  expect(last).toMatchObject({
    breakthrough: { maxed: true, bottleneck: false },
    current: { need: 1170000, gap: 0.5 },
    nextRealm: { gap: null, hours: null },
    offline: { capExp: 0.5 },
  });
  expect(
    advisor.deriveMeditationAdvisor({ realm: 6, layer: 9, bottleneck: true })
      .offline.capExp,
  ).toBe(0);
});

test('absent or invalid progress cannot create a breakthrough, an ETA or a fictitious hero', () => {
  for (const input of [
    null,
    {},
    { hero: null, region: 0, meditation: { rates: [165] } },
  ]) {
    expect(advisor.deriveMeditationAdvisor(input)).toMatchObject({
      valid: false,
      rate: 0,
      offline: { capExp: 0 },
      breakthrough: { known: false },
    });
  }
  for (const exp of [undefined, null, NaN, Infinity, -1, 261]) {
    const report = advisor.deriveMeditationAdvisor({ realm: 0, layer: 9, exp });
    expect(report).toMatchObject({
      breakthrough: { known: false, bottleneck: false },
      nextRealm: { gap: null, hours: null },
      offline: { warning: false },
    });
  }
  const frozen = advisor.deriveMeditationAdvisor({
    ...snapshot,
    meditation: { rates: [100, 105, 0] },
  });
  expect(frozen).toMatchObject({
    rate: 0,
    nextLayer: { hours: null },
    nextRealm: { hours: null },
    offline: { capExp: 0, warning: false },
  });
});

test('corrupt stat parts cannot override Go base constants or invent extra bonuses', () => {
  const hero = {
    realm: 1,
    layer: 1,
    exp: 0,
    beast_bonds: { summary: { cultivate_pct: 100000 } },
    sheet: {
      rate: [
        { key: 'base', n: Number.MAX_SAFE_INTEGER },
        { key: 'realm', n: 1e12 },
        { key: 'array', n: 100000 },
        { key: 'quiet', n: -6 },
        { key: 'sect', n: 3 },
        { key: 'meridian', n: NaN },
        { key: 'meridian_resonance', n: Infinity },
      ],
    },
  };
  const report = advisor.deriveMeditationAdvisor(hero);
  expect(report).toMatchObject({
    rate: 100,
    additiveBonusPct: 0,
    beastBondBonusPct: 0,
  });
  expect(report.current.hours).toBe(4);
});

test('long ETAs skip full tide rotations without renewing the first day’s lot', () => {
  const hero = {
    realm: 4,
    layer: 9,
    exp: 0,
    tide: { tide: { key: 'star_surge' } },
    divination: { blessing: 'cultivate', lot: 3 },
  };
  const report = advisor.deriveMeditationAdvisor({
    hero,
    secondsToReset: 3600,
  });
  expect(report.offline.capExp).toBeCloseTo(800 * 1.43 + 800 * 11);
  expect(report.nextRealm.hours).toBeCloseTo(1 + (78000 - 800 * 1.43) / 800);
  const long = advisor.deriveMeditationAdvisor({
    hero: { ...hero, realm: 5 },
    secondsToReset: 3600,
  });
  // One boosted hour, six days (one star surge), then two ordinary days.
  const afterCycle = 312000 - 1600 * 1.43 - 1600 * 24 * (5 + 1.15);
  expect(long.nextRealm.hours).toBeCloseTo(1 + 6 * 24 + afterCycle / 1600);
});

test('only currently hatched beasts grant cultivation bonds in legacy views', () => {
  const hero = {
    realm: 1,
    layer: 2,
    exp: 0,
    beast_dex: { que: 3, yuan: 3 },
    beasts: [
      { kind: 'baihu' },
      { kind: 'lu', awaken: 1 },
      { kind: 'gui' },
      { kind: 'que', hatch: 3000 },
    ],
  };
  expect(advisor.deriveMeditationAdvisor(hero)).toMatchObject({
    beastBondBonusPct: 5,
    rate: 105,
  });
});

test('unknown and tiny rates stay bounded even with an oversized sparse sheet', () => {
  const rows = [];
  rows[10000000] = { key: 'array', n: 60 };
  const hero = {
    realm: 5,
    layer: 9,
    exp: 0,
    sheet: { rate: rows },
    tide: { tide: { key: 'star_surge' } },
  };
  const report = advisor.deriveMeditationAdvisor({
    hero,
    secondsToReset: 60,
    region: 0,
    meditation: { rates: [Number.MIN_VALUE] },
  });
  expect(report.additiveBonusPct).toBe(0);
  expect(report.nextRealm.hours).toBeNull();
  expect(Number.isFinite(report.offline.capExp)).toBe(true);
});

test('a max realm hero can still train layers, and only a lower realm shows the opportunity rule', () => {
  const view = (realm, layer, exp) => (
    <I18nextProvider i18n={i18n}>
      <MeditationAdvisorPanel hero={{ realm, layer, exp }} region={0} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(view(6, 2, 1));
    });
    const button = tree.root.findByType('button');
    act(() => button.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'meditation-advisor-report',
    });
    expect(
      tree.root.findByProps({ id: button.props['aria-controls'] }).props.hidden,
    ).toBe(false);
    expect(
      report
        .findAllByType('span')
        .some((row) => row.children.includes('下一小境')),
    ).toBe(true);
    expect(
      report
        .findAllByType('span')
        .some((row) => row.children.includes('下一大境')),
    ).toBe(false);
    act(() => tree.update(view(6, 9, 1170000)));
    expect(
      report
        .findAllByType('p')
        .some((row) => row.children.join('').includes('已达最高境界')),
    ).toBe(true);
    expect(
      report
        .findAllByType('p')
        .some((row) => row.children.join('').includes('机缘')),
    ).toBe(false);
    act(() => tree.update(view(0, 9, 260)));
    expect(
      report
        .findAllByType('p')
        .some((row) => row.children.join('').includes('持有本境界机缘')),
    ).toBe(true);
    act(() => button.props.onClick());
    expect(button.props['aria-expanded']).toBe(false);
    expect(
      tree.root.findAllByProps({ 'data-testid': 'meditation-advisor-report' }),
    ).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
  }
});

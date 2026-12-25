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
import en from '../../../i18n/locales/en.json';
import SectEconomyPanel from './SectEconomyPanel';
import { RESOURCE_CAP, deriveSectEconomy } from './sect_economy';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en } });
});

const sect = {
  founded: true,
  now: 100,
  res: { stone: 8000, herb: 100, ore: 10, rep: 42 },
  rates: { stone: 120, herb: 60, ore: 20 },
  buildings: [
    {
      key: 'hall',
      level: 3,
      current: { stone_h: 60 },
      next: { stone_h: 80 },
      cost: { stone: 300 },
      blocked: false,
    },
    {
      key: 'field',
      level: 2,
      current: { herb_h: 50 },
      next: { herb_h: 75 },
      cost: { stone: 120 },
      blocked: false,
    },
  ],
  disciples: [
    {
      id: 1,
      job: 'field',
      mission: 0,
      outpost: 0,
      injured: 0,
      realm: 1,
      trait: 'clever',
    },
    { id: 2, job: 'cultivate', mission: 0, outpost: 0, injured: 0, realm: 1 },
  ],
  grand_array: {
    level: 2,
    max_level: 5,
    unlocked: true,
    bonus: { stone_ore_pct: 12 },
    next_cost: { stone: 3600, ore: 900 },
    next_bonus: { stone_ore_pct: 18 },
  },
  manual_bonuses: { prod_pct: 4 },
  alliance_level: 2,
};

const renderPanel = (economy) =>
  create(
    <I18nextProvider i18n={i18n}>
      <SectEconomyPanel economy={economy} />
    </I18nextProvider>,
  );

describe('deriveSectEconomy', () => {
  test('the collapsed warning matches the full report even with missing rates', () => {
    for (const snapshot of [
      sect,
      { ...sect, rates: { ...sect.rates, ore: 0 } },
      { ...sect, resource_caps: { stone: 9000, herb: 100 } },
      { ...sect, rates: undefined },
    ]) {
      const summary = deriveSectEconomy(snapshot, null, { summaryOnly: true });
      expect(summary.bottlenecks).toEqual(
        deriveSectEconomy(snapshot).bottlenecks,
      );
    }
  });

  test('keeps server totals authoritative and exposes four safe resource rows', () => {
    const economy = deriveSectEconomy(sect);
    expect(economy.founded).toBe(true);
    expect(economy.rates).toEqual({ stone: 120, herb: 60, ore: 20, rep: 0 });
    expect(economy.resources).toHaveLength(4);
    expect(
      economy.resources.find((resource) => resource.key === 'rep'),
    ).toMatchObject({
      rate: 0,
      status: 'zero_rate',
      hoursToFull: null,
    });
    expect(economy.upgrades.some((candidate) => candidate.key === 'hall')).toBe(
      true,
    );
    for (const value of JSON.stringify(economy).match(/-?Infinity|NaN/g) ||
      []) {
      expect(value).toBe('never');
    }
  });

  test('marks a static near-full inventory without using a timer', () => {
    const economy = deriveSectEconomy({
      founded: true,
      res: { stone: RESOURCE_CAP * 0.86 },
      rates: { stone: 10 },
      buildings: [],
    });
    const stone = economy.resources.find(
      (resource) => resource.key === 'stone',
    );
    expect(stone.nearFull).toBe(true);
    expect(stone.status).toBe('near_full');
    expect(stone.hoursToFull).toBeGreaterThan(0);
  });

  test('handles an unfounded or malformed snapshot as an empty projection', () => {
    const economy = deriveSectEconomy(
      { founded: false, rates: { stone: NaN } },
      null,
    );
    expect(economy.founded).toBe(false);
    expect(
      economy.resources.every((resource) => Number.isFinite(resource.rate)),
    ).toBe(true);
    expect(economy.upgrades).toEqual([]);
    expect(deriveSectEconomy(null).founded).toBe(false);
  });

  test('matches the SectView production formula when the snapshot omits rates', () => {
    const economy = deriveSectEconomy({
      founded: true,
      now: 100,
      buildings: [
        { key: 'hall', level: 3, current: { stone_h: 60 } },
        { key: 'field', level: 2, current: { herb_h: 50 } },
        { key: 'mine', level: 2, current: { ore_h: 24 } },
        { key: 'array', level: 2, current: { stone_h: 60 } },
      ],
      disciples: [
        {
          job: 'field',
          mission: '0',
          outpost: '0',
          injured: 0,
          realm: 1,
          trait: 'clever',
        },
        { job: 'mine', mission: 0, outpost: 0, injured: 0, realm: 2 },
        { job: 'array', mission: 0, outpost: 0, injured: 0, realm: 0 },
      ],
      alliance_level: 2,
      grand_array: { bonus: { stone_ore_pct: 12 } },
      manual_bonuses: { prod_pct: 4 },
    });
    expect(economy.rates.stone).toBeCloseTo(162.978816, 9);
    expect(economy.rates.herb).toBeCloseTo(76.6168, 9);
    expect(economy.rates.ore).toBeCloseTo(41.4855168, 9);
    for (const resource of economy.resources) {
      expect(
        resource.breakdown.reduce((sum, source) => sum + source.amount, 0),
      ).toBeCloseTo(resource.rate, 9);
    }
  });

  test('keeps outpost totals separate from the main-sect formula', () => {
    const economy = deriveSectEconomy(
      {
        founded: true,
        rates: { stone: 100, herb: 50, ore: 25 },
        buildings: [],
      },
      { total: { stone: 10, herb: 20, ore: 5 }, regions: [] },
    );
    expect(economy.outposts).toEqual({ stone: 10, herb: 20, ore: 5, rep: 0 });
    expect(economy.rates).toEqual({ stone: 100, herb: 50, ore: 25, rep: 0 });
    expect(
      economy.resources.find((resource) => resource.key === 'stone').breakdown,
    ).toContainEqual(expect.objectContaining({ kind: 'outpost', amount: 10 }));
  });

  test('uses the backend-sized cap for both 85% and full-stock boundaries', () => {
    const near = deriveSectEconomy({
      founded: true,
      res: { stone: RESOURCE_CAP * 0.85 },
      rates: { stone: 10 },
    }).resources.find((resource) => resource.key === 'stone');
    const full = deriveSectEconomy({
      founded: true,
      res: { stone: RESOURCE_CAP },
      rates: { stone: 10 },
    }).resources.find((resource) => resource.key === 'stone');
    expect(near.nearFull).toBe(true);
    expect(near.full).toBe(false);
    expect(full.full).toBe(true);
    expect(full.hoursToFull).toBe(0);
  });

  test('does not emit non-finite values for hostile numeric fields', () => {
    const economy = deriveSectEconomy({
      founded: 'true',
      now: 'invalid',
      res: { stone: 1e308, herb: -1, ore: 'bad' },
      rates: { stone: Infinity, herb: NaN, ore: -Infinity },
      alliance_level: 1e308,
      buildings: [
        {
          key: 'hall',
          level: 'bad',
          current: { stone_h: 1e308 },
          next: { stone_h: Infinity },
          cost: { stone: Infinity },
          blocked: 'false',
        },
      ],
      disciples: [
        { job: 'array', mission: '0', outpost: '0', realm: 1e308, injured: 0 },
      ],
      grand_array: {
        level: 1,
        unlocked: 'false',
        next_cost: { stone: 1e308 },
        bonus: { stone_ore_pct: 1e308 },
        next_bonus: { stone_ore_pct: Infinity },
      },
      manual_bonuses: { prod_pct: 1e308 },
    });
    expect(JSON.stringify(economy)).not.toMatch(/NaN|Infinity/);
  });
});

describe('SectEconomyPanel', () => {
  test('is folded by default and reveals the static report on demand', () => {
    const economy = deriveSectEconomy(sect);
    const tree = renderPanel(economy);
    const toggle = tree.root.findByProps({ className: 'sc-economy-toggle' });
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(
      tree.root.findAll((node) => node.props?.['data-resource']),
    ).toHaveLength(0);
    act(() => toggle.props.onClick());
    expect(toggle.props['aria-expanded']).toBe(true);
    expect(
      tree.root.findAll((node) => node.props?.['data-resource']),
    ).toHaveLength(4);
  });

  test('does not render for a scattered cultivator', () => {
    const tree = renderPanel(deriveSectEconomy({ founded: false }));
    expect(tree.toJSON()).toBeNull();
  });
});

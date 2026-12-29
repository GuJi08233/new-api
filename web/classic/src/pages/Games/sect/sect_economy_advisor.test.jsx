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
import { beforeAll, expect, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import SectEconomyAdvisorPanel from './SectEconomyAdvisorPanel';
import { deriveSectEconomyAdvisor as derive } from './sect_economy_advisor';

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en } });
});

const at = Date.parse('2026-12-31T23:59:56Z') / 1000;
const day = Math.floor(at / 86400);
const hall = {
  key: 'hall',
  level: 4,
  cost: { stone: 600, ore: 50 },
  blocked: false,
};
const sect = {
  founded: true,
  now: at,
  res: { stone: 100, herb: 999 },
  rates: { stone: 100.25, herb: 30, ore: 50 },
  buildings: [
    hall,
    { key: 'mine', level: 2, cost: { stone: 100 }, blocked: false },
    { key: 'array', level: 4, cost: { stone: 800 }, blocked: true },
    { key: 'field', level: 10, cost: null, blocked: false },
  ],
  grand_array: {
    level: 0,
    unlocked: true,
    next_cost: { stone: 800, rare_n: 1 },
  },
  log: [
    { k: 'sold', at, n: 5, v: 95 },
    { k: 'bought', at, n: 3, v: 120 },
  ],
};
const region = {
  region: 1,
  built: true,
  level: 1,
  rate: { stone: 12 },
  upgrade_cost: { stone: 500, ore: 100 },
  upgrade_hall: 4,
};
const outposts = {
  total: { stone: 25 },
  regions: [
    region,
    { ...region, region: 2, upgrade_hall: 5 },
    { ...region, region: 3, built: false, cost: { stone: 999 } },
  ],
};

test('counts inclusive production once and only unlocked next-tier stone costs', () => {
  expect(derive(sect, outposts, day)).toEqual({
    status: 'ready',
    stock: 100,
    hours: 12,
    output: {
      hourly: 100.25,
      income: 1203,
      main: 75.25,
      outpost: 25,
      outpostShare: 25 / 100.25,
    },
    budget: {
      total: 2000,
      items: [
        { kind: 'grand_array', amount: 800, share: 0.4 },
        { kind: 'building', amount: 700, share: 0.35 },
        { kind: 'outpost', amount: 500, share: 0.25 },
      ],
    },
    net: -797,
    balance: -697,
    gap: 697,
    trade: { sales: 95, purchases: 120, net: -25 },
    saving: 'defer',
    growth: 'workers',
  });
});

test('honors a zero total, falls back to built regions once and rejects impossible splits', () => {
  const view = {
    regions: [
      region,
      region,
      { ...region },
      { ...region, region: 2, built: false },
    ],
  };
  const fallback = derive(sect, view);
  expect(fallback.output.outpost).toBe(12);
  expect(fallback.budget.total).toBe(2000);
  expect(derive(sect, { ...view, total: { stone: 0 } }).output.main).toBe(
    100.25,
  );
  for (const stone of [NaN, 101, -2, Infinity, '12']) {
    expect(derive(sect, { total: { stone } }).output).toMatchObject({
      income: 1203,
      main: null,
      outpost: null,
      outpostShare: null,
    });
  }
});

test('malformed outpost rate containers cannot inject a split or run an accessor', () => {
  let reads = 0;
  const invalidRate = Object.freeze(
    Object.defineProperty([], 'stone', {
      get() {
        reads++;
        throw Error('invalid rate');
      },
    }),
  );
  for (const posts of [
    { total: invalidRate },
    { regions: [{ ...region, rate: invalidRate }] },
  ]) {
    expect(derive(sect, posts).output).toMatchObject({
      income: 1203,
      main: null,
      outpost: null,
      outpostShare: null,
    });
  }
  expect(reads).toBe(0);
});

test('maxed upgrades ignore stray quotes and a missing outpost view cannot imply a surplus', () => {
  const snapshot = {
    ...sect,
    has_outpost: true,
    grand_array: { ...sect.grand_array, level: 5 },
  };
  expect(derive(snapshot)).toEqual({ status: 'unavailable' });
  const posts = { regions: [{ ...region, level: 3 }] };
  expect(derive({ ...snapshot, outposts: posts }).budget).toEqual({
    total: 700,
    items: [{ kind: 'building', amount: 700, share: 1 }],
  });
  expect(derive(snapshot, { regions: {} }).status).toBe('unavailable');
});

test('incomplete eligibility or missing upgrade quotes cannot become free upgrades', () => {
  const snapshot = Object.freeze({
    ...sect,
    buildings: [hall],
    grand_array: null,
  });
  for (const cost of [null, undefined, {}, Object.create({ stone: 800 })]) {
    const reports = [
      derive({ ...snapshot, buildings: [{ ...hall, cost }] }),
      derive({ ...snapshot, grand_array: { unlocked: true, next_cost: cost } }),
      derive(snapshot, { regions: [{ ...region, upgrade_cost: cost }] }),
    ];
    for (const report of reports) expect(report.status).toBe('unavailable');
  }
  expect(
    derive({ ...snapshot, buildings: [{ ...hall, blocked: 'false' }] }).status,
  ).toBe('unavailable');
  expect(
    derive({
      ...snapshot,
      grand_array: { ...sect.grand_array, unlocked: 'true' },
    }).status,
  ).toBe('unavailable');
  expect(
    derive(snapshot, {
      regions: [
        { region: 1, built: true, level: 1, upgrade_cost: { stone: 20 } },
      ],
    }).status,
  ).toBe('unavailable');
  expect(
    derive(snapshot, {
      regions: [{ ...region, upgrade_hall: 5, upgrade_cost: null }],
    }).budget.total,
  ).toBe(600);
});

test('distinguishes spending reserves from a shortfall and rounds once at twelve hours', () => {
  const stock = { ...sect, res: { stone: 797 }, rates: { stone: 100.26 } };
  expect(derive(stock, outposts)).toMatchObject({
    net: -797,
    balance: 0,
    gap: 0,
    saving: 'reserve',
  });
  const locked = {
    ...sect,
    grand_array: { ...sect.grand_array, unlocked: false },
  };
  expect(derive(locked)).toMatchObject({
    net: 503,
    balance: 603,
    gap: 0,
    saving: 'surplus',
  });
});

test('Go omits zero stock, zero production has no percentage or infinite wait', () => {
  const empty = {
    ...sect,
    res: {},
    rates: { stone: 0 },
    buildings: [],
    grand_array: {},
  };
  expect(derive(empty)).toMatchObject({
    stock: 0,
    budget: { total: 0, items: [] },
    output: { outpostShare: null },
    net: 0,
    gap: 0,
    growth: 'restore',
  });
  expect(derive({ ...empty, buildings: [hall] })).toMatchObject({
    net: -600,
    gap: 600,
    saving: 'defer',
    growth: 'restore',
  });
});

test('the last 30 events use V once per trade on the same UTC day, never N or resource deltas', () => {
  const sale = Object.freeze({ k: 'sold', at: day * 86400, v: 51, n: 100 });
  const log = Object.freeze([
    { k: 'bought', at, v: 999 },
    ...Array(21).fill(null),
    { ...sale, at: day * 86400 - 1 },
    { ...sale, at: at + 1 },
    { ...sale, at: at * 1000 },
    { k: 'res', s: 'stone', n: -999, at },
    sale,
    sale,
    { ...sale },
    ...sect.log,
  ]);
  const report = derive({ ...sect, log });
  expect(report.trade).toEqual({ sales: 197, purchases: 120, net: 77 });
  expect(report.balance).toBe(derive({ ...sect, log: null }).balance);
});

test('zero-price gifts omit v in Go and preserve the other trades on the same UTC day', () => {
  const log = Object.freeze([
    { k: 'sold', at, n: 10 },
    ...sect.log,
    Object.assign(Object.create({ v: 999 }), { k: 'bought', at, n: 3 }),
  ]);
  expect(derive({ ...sect, log }).trade).toEqual({
    sales: 95,
    purchases: 120,
    net: -25,
  });
});

test('rejects stale, future and invalid clocks before reading financial data', () => {
  let reads = 0;
  const snapshot = {
    ...sect,
    get res() {
      reads++;
      return sect.res;
    },
  };
  for (const other of [day + 1, day - 1, null, NaN]) {
    expect(derive(snapshot, null, other)).toEqual({ status: 'stale' });
  }
  for (const now of [0, at * 1000, Infinity, '123', 1.5]) {
    expect(derive({ ...sect, now }).status).toBe('unavailable');
  }
  expect(reads).toBe(0);
});

test('does not coerce hostile amounts or publish unsafe totals', () => {
  const max = Number.MAX_SAFE_INTEGER;
  const omitted = {};
  expect(derive({ ...sect, res: omitted, rates: omitted }).status).toBe(
    'unavailable',
  );
  for (const stone of [
    NaN,
    Infinity,
    -Infinity,
    -1,
    max + 1,
    '42',
    4n,
    true,
    null,
    Symbol(),
    { valueOf: () => 5 },
  ]) {
    for (const patch of [
      { res: { stone } },
      { rates: { stone } },
      { buildings: [{ ...hall, cost: { stone } }] },
    ]) {
      expect(derive({ ...sect, ...patch }).status).toBe('unavailable');
    }
    expect(
      derive({ ...sect, log: [{ k: 'sold', at, v: stone }] }).trade,
    ).toBeNull();
  }
  for (const patch of [
    { res: { stone: 1.2 } },
    { rates: { stone: max } },
    { grand_array: { unlocked: true, next_cost: { stone: max } } },
    { res: { stone: max }, buildings: [], grand_array: {} },
  ]) {
    expect(derive({ ...sect, ...patch }).status).toBe('unavailable');
  }
  const log = [...sect.log, { k: 'sold', at, v: max }];
  expect(derive({ ...sect, log }).trade).toBeNull();
});

test('ignores prototype fields, duplicate keys and sparse inherited rows', () => {
  const log = new Array(2);
  Object.setPrototypeOf(log, { 0: sect.log[0] });
  log[1] = Object.create(sect.log[1]);
  const snapshot = {
    ...sect,
    res: Object.create({ stone: 1000 }),
    grand_array: Object.create(sect.grand_array),
    buildings: [
      hall,
      { ...hall },
      { ...hall, key: '__proto__' },
      { ...hall, key: 'constructor' },
    ],
    log,
  };
  expect(derive(snapshot)).toMatchObject({
    stock: 0,
    budget: { total: 600 },
    trade: { sales: 0, purchases: 0, net: 0 },
  });
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  for (const bad of [
    null,
    undefined,
    Object.create(sect),
    [],
    revoked.proxy,
    { ...sect, founded: false },
    { ...sect, rates: Object.create(sect.rates) },
  ]) {
    expect(derive(bad)).toEqual({ status: 'unavailable' });
  }
});

test('reads aliased getters once, including a throwing accessor', () => {
  let reads = 0;
  const cost = Object.freeze({
    get stone() {
      reads++;
      return reads === 1 ? 20 : Infinity;
    },
  });
  const snapshot = Object.freeze({
    ...sect,
    buildings: [{ ...hall, cost }],
    grand_array: { unlocked: true, next_cost: cost },
  });
  expect(derive(snapshot).budget.total).toBe(40);
  expect(reads).toBe(1);
  const bad = {
    ...sect,
    get log() {
      reads++;
      throw Error('broken snapshot');
    },
  };
  expect(derive(bad)).toEqual({ status: 'unavailable' });
  expect(reads).toBe(2);
});

test('read-only disclosure links its name and content and hides stale data', () => {
  const view = (utcDay) => (
    <I18nextProvider i18n={i18n}>
      <SectEconomyAdvisorPanel
        sect={sect}
        outposts={outposts}
        utcDay={utcDay}
      />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(view(day));
    });
    const section = tree.root.findByType('section');
    const toggle = tree.root.findByType('button');
    const body = tree.root.findByProps({ id: toggle.props['aria-controls'] });
    expect(toggle.props.type).toBe('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(section.props['aria-labelledby']).toBe(
      toggle.findByType('strong').props.id,
    );
    expect(body.props.hidden).toBe(true);
    expect(body.children).toHaveLength(0);
    act(() => toggle.props.onClick());
    expect(toggle.props['aria-expanded']).toBe(true);
    expect(body.props.hidden).toBe(false);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    const output = JSON.stringify(tree.toJSON());
    expect(output).toContain('697');
    expect(output).toContain('40%');
    expect(output).toContain('Grand Array');
    expect(output).toContain('-25');
    expect(output).not.toMatch(/NaN|Infinity|undefined|\{\{|games\.wendao/);
    act(() => tree.update(view(day + 1)));
    expect(body.findByProps({ role: 'status' }).children[0]).toContain(
      'The day has changed',
    );
    expect(JSON.stringify(tree.toJSON())).not.toContain('697');
    act(() => toggle.props.onClick());
    expect(body.props.hidden).toBe(true);
    expect(body.children).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
  }
});

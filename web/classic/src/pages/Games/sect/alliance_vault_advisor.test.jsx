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
import { beforeAll, expect, test } from 'bun:test';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import zhCN from '../../../i18n/locales/zh-CN.json';
import AllianceVaultGuide from './AllianceVaultGuide';
import { deriveAllianceVaultAdvisor } from './alliance_vault_advisor';

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en, 'zh-CN': zhCN } });
});

// controller/game_sect_alliance.go and pkg/wendao/alliance.go
const vault = [
  ['vault_essence', 'essence', '', 30, 60, 1, 3],
  ['vault_qi', 'pill', 'qi', 2, 50, 1, 3],
  ['vault_break', 'pill', 'break', 1, 100, 2, 2],
  ['vault_fruit', 'rare', 'zhuguo', 2, 90, 2, 2],
  ['vault_lotus', 'rare', 'lotus', 1, 180, 3, 1],
].map(([id, kind, item, amount, cost, min_level, weekly_limit]) =>
  Object.freeze({
    id,
    kind,
    item,
    amount,
    cost,
    min_level,
    weekly_limit,
    bought: 0,
    remaining: weekly_limit,
    unlocked: true,
  }),
);
const view = {
  day: '2027-01-03',
  week: '2026-W53',
  alliance: { level: 3 },
  member: { contribution: 390 },
  has_hero: true,
  vault: Object.freeze(vault),
  vault_bought: { vault_break: 1 },
};
const props = {
  day: view.day,
  week: view.week,
  allianceLevel: 3,
  contribution: 390,
  hasHero: true,
  heroEssence: 12,
  vault,
  vaultBought: view.vault_bought,
  sectPills: { qi: 96 },
  sectRare: { zhuguo: 1000 },
};

test('real view and Guide props give the same priority plan with one personal budget', () => {
  const report = deriveAllianceVaultAdvisor({
    view,
    sect: { pills: props.sectPills, rare: props.sectRare },
    heroEssence: 12,
  });
  expect(report).toEqual(deriveAllianceVaultAdvisor(props));
  expect(report).toMatchObject({
    status: 'ready',
    contribution: 390,
    lots: 3,
    spend: 370,
    balance: 20,
    reset: '2027-01-04',
    partial: false,
  });
  expect(
    report.rows.map(({ id, remaining, lots, status }) => [
      id,
      remaining,
      lots,
      status,
    ]),
  ).toEqual([
    ['vault_lotus', 1, 1, 'ready'],
    ['vault_break', 1, 1, 'ready'],
    ['vault_fruit', 2, 1, 'ready'],
    ['vault_essence', 3, 0, 'reserved'],
    ['vault_qi', 3, 0, 'reserved'],
  ]);
  expect(report.rows[2]).toMatchObject({ reward: 2, spend: 90 });
  expect(
    deriveAllianceVaultAdvisor({ ...props, vault: [...vault].reverse() }),
  ).toEqual(report);
});

test('weekly caps take the strictest of shared purchases, bought and remaining', () => {
  const report = deriveAllianceVaultAdvisor({
    ...props,
    contribution: 1000,
    vault: [
      { ...vault[0], remaining: 1 },
      { ...vault[1], bought: 3 },
      { ...vault[2], bought: 0 },
      { ...vault[3], remaining: 0 },
    ],
  });
  expect(
    report.rows.map(({ id, remaining, lots }) => [id, remaining, lots]),
  ).toEqual([
    ['vault_break', 1, 1],
    ['vault_fruit', 0, 0],
    ['vault_essence', 1, 1],
    ['vault_qi', 0, 0],
  ]);
  expect(report).toMatchObject({ spend: 160, balance: 840, lots: 2 });
});

test('only full lots fit, rare items can exceed 99, essence needs a hero and known stock', () => {
  const report = deriveAllianceVaultAdvisor({
    ...props,
    contribution: 1000,
    vaultBought: {},
    heroEssence: Number.MAX_SAFE_INTEGER - 30,
    sectPills: { qi: 96, break: 99 },
    sectRare: { zhuguo: 150, lotus: Number.MAX_SAFE_INTEGER },
  });
  expect(report.rows.map(({ status, lots }) => [status, lots])).toEqual([
    ['space', 0],
    ['space', 0],
    ['ready', 2],
    ['ready', 1],
    ['ready', 1],
  ]);
  expect(report).toMatchObject({ spend: 290, balance: 710 });
  for (const [patch, status] of [
    [{ hasHero: false }, 'hero'],
    [{ hasHero: 'false' }, 'unknown'],
    [{ hasHero: null }, 'unknown'],
    [{ heroEssence: undefined }, 'unknown'],
    [{ heroEssence: -1 }, 'unknown'],
    [{ heroEssence: Number.MAX_SAFE_INTEGER - 29 }, 'space'],
  ]) {
    const result = deriveAllianceVaultAdvisor({
      ...props,
      vault: [vault[0]],
      ...patch,
    });
    expect(result.rows[0]).toMatchObject({ status, lots: 0 });
  }
});

test('level and server lock both apply, and a zero balance shows the exact gap', () => {
  const report = deriveAllianceVaultAdvisor({
    ...props,
    contribution: 0,
    allianceLevel: 2,
    vault: [vault[4], { ...vault[2], unlocked: false }, vault[1]],
  });
  expect(report).toMatchObject({ lots: 0, spend: 0, balance: 0 });
  expect(report.rows.map((row) => row.spend)).toEqual([0, 0, 0]);
  expect(report.rows.map((row) => row.status)).toEqual([
    'locked',
    'locked',
    'short',
  ]);
  expect(report.rows[2].gap).toBe(50);
  expect(
    deriveAllianceVaultAdvisor({ ...props, allianceLevel: 0 }).status,
  ).toBe('join');
});

test('reset follows the server ISO calendar, including Monday and week 53', () => {
  for (const [day, week, reset] of [
    ['2026-12-28', '2026-W53', '2027-01-04'],
    ['2025-12-29', '2026-W01', '2026-01-05'],
    ['2027-01-04', undefined, '2027-01-11'],
    [undefined, '2026-W53', '2027-01-04'],
    [undefined, undefined, null],
  ]) {
    expect(deriveAllianceVaultAdvisor({ ...props, day, week }).reset).toBe(
      reset,
    );
  }
  for (const patch of [
    { day: '2027-02-29' },
    { day: '2027-01-04' },
    { week: '2027-W53', day: undefined },
    { week: undefined, day: '0000-01-01' },
    { week: undefined, day: '9999-12-31' },
    { refreshRequired: true },
  ]) {
    expect(deriveAllianceVaultAdvisor({ ...props, ...patch })).toEqual({
      status: 'refresh',
    });
  }
});

test('a newer server week or incomplete purchase response invalidates old quotas', () => {
  const sect = { daily: { day: '2027-01-04' }, pills: {}, rare: {} };
  for (const input of [
    { view, sect },
    { ...props, gameDay: sect.daily.day },
    { ...props, gameDay: sect.daily.day, day: undefined },
    { view: { ...view, refresh_required: true }, sect: { pills: {} } },
    { view: { refresh_required: true, replayed: true } },
  ]) {
    expect(deriveAllianceVaultAdvisor(input)).toEqual({ status: 'refresh' });
  }
  // An ordinary local midnight does not reset the quota.
  expect(
    deriveAllianceVaultAdvisor({
      ...props,
      day: '2027-01-02',
      gameDay: '2027-01-02',
      gameDayExpired: true,
    }).reset,
  ).toBe('2027-01-04');
  // The member's boss week can lag. Only the alliance calendar dates the vault.
  const current = {
    ...view,
    day: '2027-01-04',
    week: '2027-W01',
    member: { contribution: 100, week: '2026-W53' },
    vault: [vault[2]],
    vault_bought: {},
  };
  expect(deriveAllianceVaultAdvisor({ view: current, sect })).toMatchObject({
    reset: '2027-01-11',
    lots: 1,
    spend: 100,
  });
});

test('only a missing key in a known inventory map means zero stock', () => {
  for (const [row, field] of [
    [vault[1], 'sectPills'],
    [vault[3], 'sectRare'],
  ]) {
    const input = { ...props, vault: [row] };
    for (const stock of [
      undefined,
      null,
      [],
      true,
      new Map([[row.item, 99]]),
      { [row.item]: undefined },
    ]) {
      const report = deriveAllianceVaultAdvisor({ ...input, [field]: stock });
      expect(report.rows[0].status).toBe('unknown');
      expect(report.spend).toBe(0);
    }
    const empty = Object.freeze(Object.create(null));
    expect(
      deriveAllianceVaultAdvisor(Object.freeze({ ...input, [field]: empty }))
        .lots,
    ).toBe(row.weekly_limit);
  }
});

test('invalid or unsafe quantities never produce a recommendation or bypass a limit', () => {
  const qi = vault[1];
  for (const value of [
    -1,
    1.5,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    '1',
    null,
    true,
  ]) {
    expect(
      deriveAllianceVaultAdvisor({ ...props, contribution: value }).status,
    ).toBe('refresh');
    for (const field of [
      'cost',
      'amount',
      'bought',
      'remaining',
      'weekly_limit',
      'min_level',
    ]) {
      const result = deriveAllianceVaultAdvisor({
        ...props,
        vault: [{ ...qi, [field]: value }],
      });
      expect(result.status, field).toBe('refresh');
    }
    const invalidStock = deriveAllianceVaultAdvisor({
      ...props,
      vault: [qi],
      sectPills: { qi: value },
    });
    expect(invalidStock.rows[0].status).toBe('unknown');
    expect(invalidStock.spend).toBe(0);
  }
  for (const patch of [
    { amount: 0 },
    { amount: undefined },
    { cost: 0 },
    { cost: undefined },
    { weekly_limit: 0 },
    { weekly_limit: 4 },
    { bought: 4 },
    { remaining: 4 },
    { remaining: undefined },
    { min_level: 0 },
    { kind: 'rare' },
    { item: 'break' },
    { unlocked: 'true' },
  ]) {
    expect(
      deriveAllianceVaultAdvisor({
        ...props,
        vault: [{ ...qi, ...patch }],
      }).status,
    ).toBe('refresh');
  }
  const max = Number.MAX_SAFE_INTEGER;
  const result = deriveAllianceVaultAdvisor({
    ...props,
    contribution: max,
    vault: [{ ...qi, cost: max }],
    sectPills: {},
  });
  expect(result).toMatchObject({ lots: 1, spend: max, balance: 0 });
});

test('skips ambiguous duplicates, prototype properties, sparse rows and unrecognized IDs', () => {
  const inherited = Object.create({ id: 'vault_lotus', remaining: 1 });
  const rows = [
    inherited,
    { id: '__proto__' },
    { id: 'constructor' },
    vault[1],
    { ...vault[1], remaining: 0 },
    vault[3],
  ];
  rows.length++;
  const result = deriveAllianceVaultAdvisor({
    ...props,
    vault: rows,
    vaultBought: Object.create({ vault_fruit: 2 }),
    sectRare: Object.create({ zhuguo: Infinity }),
  });
  expect(result.partial).toBe(true);
  expect(result.rows.map((row) => row.id)).toEqual(['vault_fruit']);
  expect(result.spend).toBe(180);
  for (const input of [
    null,
    [],
    Object.create(props),
    { ...props, vault: Object.create(vault) },
    { ...props, vault: Array(1_000_000) },
    { ...props, vault: [null, {}, 1] },
    { ...props, vault: [{ id: 'vault_qi' }] },
  ]) {
    expect(deriveAllianceVaultAdvisor(input).status).not.toBe('ready');
  }
});

test('throwing or changing getters are read once, never as free inventory or quota', () => {
  const reads = {};
  function once(key, value) {
    reads[key] = (reads[key] ?? 0) + 1;
    if (reads[key] !== 1 || value === undefined) throw new Error(key);
    return value;
  }
  const duplicate = {
    get id() {
      return once('id', 'vault_lotus');
    },
  };
  const result = deriveAllianceVaultAdvisor({
    ...props,
    get contribution() {
      return once('contribution', 300);
    },
    get vault() {
      return once('vault', [
        duplicate,
        duplicate,
        {
          ...vault[1],
          get cost() {
            return once('cost', 50);
          },
        },
        {
          ...vault[2],
          get bought() {
            return once('bought');
          },
        },
        vault[3],
        vault[0],
      ]);
    },
    get sectPills() {
      return once('pills', {
        get qi() {
          return once('stock');
        },
      });
    },
    vaultBought: {
      get vault_fruit() {
        return once('shared');
      },
    },
  });
  expect(reads).toEqual({
    contribution: 1,
    vault: 1,
    pills: 1,
    id: 1,
    cost: 1,
    bought: 1,
    stock: 1,
    shared: 1,
  });
  expect(result.rows.map(({ id, status }) => [id, status])).toEqual([
    ['vault_essence', 'ready'],
    ['vault_qi', 'unknown'],
  ]);
  expect(result).toMatchObject({ partial: true, spend: 180, balance: 120 });
  expect(
    deriveAllianceVaultAdvisor({
      ...props,
      get contribution() {
        throw new Error('unavailable');
      },
    }),
  ).toEqual({ status: 'refresh' });
});

test('an explicit unreadable counter cannot fall back to unused quota', () => {
  let reads = 0;
  const vaultBought = Object.freeze({
    get vault_qi() {
      reads++;
      return undefined;
    },
  });
  const report = deriveAllianceVaultAdvisor({
    ...props,
    vault: [vault[1]],
    vaultBought,
  });
  expect(reads).toBe(1);
  expect(report).toEqual({ status: 'refresh' });
  expect(
    deriveAllianceVaultAdvisor({
      ...props,
      vaultBought: new Map([['vault_qi', 3]]),
    }),
  ).toEqual({ status: 'refresh' });
});

test('Guide exposes an independent labelled disclosure with no exchange action', async () => {
  const page = (patch) => (
    <I18nextProvider i18n={i18n}>
      <AllianceVaultGuide {...props} {...patch} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page());
    });
    const node = (id) =>
      tree.root.findByProps({ 'data-testid': 'alliance-vault-advisor-' + id });
    const toggle = node('toggle');
    const panel = node('panel');
    const content = panel.findByProps({ id: toggle.props['aria-controls'] });
    expect(toggle.props.type).toBe('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(content.props.hidden).toBe(true);
    expect(
      panel.findByProps({ id: panel.props['aria-labelledby'] }).children[0],
    ).toContain('vault');
    expect(panel.findAllByType('li')).toHaveLength(0);
    act(() => toggle.props.onClick());
    expect(toggle.props['aria-expanded']).toBe(true);
    expect(content.props.hidden).toBe(false);
    expect(panel.findAllByType('button')).toHaveLength(1);
    expect(node('report').findAllByType('li')).toHaveLength(5);
    expect(node('report').findAllByType('b')[0].children[0]).toContain(
      'Spend 180',
    );
    await act(async () => {
      await i18n.changeLanguage('zh-CN');
    });
    expect(node('report').findAllByType('b')[0].children[0]).toContain(
      '建议兑 1 次',
    );
    act(() => tree.update(page({ refreshRequired: true })));
    expect(node('report').findByType('p').children[0]).toContain('请刷新');
    act(() => toggle.props.onClick());
    expect(content.props.hidden).toBe(true);
    expect(content.children).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
    await i18n.changeLanguage('en');
  }
});

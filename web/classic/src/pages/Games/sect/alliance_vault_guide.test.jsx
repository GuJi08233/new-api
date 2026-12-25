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
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { createInstance } from 'i18next';
import zhCN from '../../../i18n/locales/zh-CN.json';
import AllianceVaultGuide from './AllianceVaultGuide';
import { buildAllianceVaultGuide } from './alliance_vault_guide';

const vault = [
  {
    id: 'vault_essence',
    kind: 'essence',
    amount: 30,
    cost: 60,
    min_level: 1,
    weekly_limit: 3,
    bought: 1,
    remaining: 2,
    unlocked: true,
  },
  {
    id: 'vault_qi',
    kind: 'pill',
    item: 'qi',
    amount: 2,
    cost: 50,
    min_level: 1,
    weekly_limit: 3,
    bought: 0,
    remaining: 3,
    unlocked: true,
  },
  {
    id: 'vault_break',
    kind: 'pill',
    item: 'break',
    amount: 1,
    cost: 100,
    min_level: 2,
    weekly_limit: 2,
    bought: 2,
    remaining: 0,
    unlocked: true,
  },
  {
    id: 'vault_fruit',
    kind: 'rare',
    item: 'zhuguo',
    amount: 2,
    cost: 90,
    min_level: 2,
    weekly_limit: 2,
    bought: 0,
    remaining: 2,
    unlocked: true,
  },
  {
    id: 'vault_lotus',
    kind: 'rare',
    item: 'lotus',
    amount: 1,
    cost: 180,
    min_level: 3,
    weekly_limit: 1,
    bought: 0,
    remaining: 1,
    unlocked: true,
  },
];

describe('AllianceVaultGuide pure planning', () => {
  test('uses the real vault limits, stock room, and contribution sources', () => {
    const guide = buildAllianceVaultGuide({
      alliance: { id: 9, level: 3 },
      member: { contribution: 100 },
      vault,
      hasHero: true,
      sect: {
        res: { stone: 10, herb: 2, ore: 1 },
        pills: { qi: 99 },
        rare: { zhuguo: 0, lotus: 98 },
      },
      assist_used: 2,
      assist_limit: 3,
      gift: {
        remaining: 2,
        claimed: 1,
        claim_limit: 3,
        claimable: true,
        sent: false,
        sendable: true,
        contribution: 2,
      },
      mentor: {
        learnable: true,
        learned: false,
        stock_full: false,
        reward: { contribution: 8 },
        bonus_reward: { contribution: 11 },
      },
      wish: {
        boost_used: 1,
        boost_limit: 3,
        required: 2,
        wishes: [{ boosts: 0 }, { boosts: 1, boosted: true }],
      },
      astrolabe: {
        infused: false,
        week: '2027-W01',
        day: '2027-01-04',
        contribution: 6,
        tiers: [
          {
            reached: true,
            claimed: false,
            claimable: true,
            contribution: 10,
          },
        ],
      },
      bounties: [{ claimable: true, claimed: false, contribution: 20 }],
      banquet: { toasted: false },
      boss: { hp: 100 },
      member: { contribution: 100, attack_day: '2027-01-03' },
      day: '2027-01-04',
    });

    expect(guide.totalCost).toBe(630);
    expect(guide.coveredContribution).toBe(100);
    expect(guide.shortfall).toBe(530);
    expect(guide.items.find((item) => item.id === 'vault_qi')).toMatchObject({
      remaining: 3,
      stockFull: true,
      stockOverflow: true,
      redeemable: false,
    });
    expect(guide.recommendedOrder[0]).toBe('vault_lotus');
    expect(
      guide.sources.find((source) => source.id === 'assist'),
    ).toMatchObject({
      remaining: 1,
      totalContribution: 20,
    });
    expect(
      guide.sources.find((source) => source.id === 'donate'),
    ).toMatchObject({
      totalContribution: 15,
    });
    expect(guide.sources.find((source) => source.id === 'gift')).toMatchObject({
      available: true,
      totalContribution: 2,
    });
    expect(
      guide.sources.find((source) => source.id === 'mentor'),
    ).toMatchObject({
      available: true,
      contribution: 8,
      bonusContribution: 11,
      totalContribution: 11,
    });
    expect(
      guide.sources.find((source) => source.id === 'astrolabe'),
    ).toMatchObject({
      totalContribution: 16,
      remaining: 2,
    });
    expect(
      guide.sources.find((source) => source.id === 'banquet'),
    ).toMatchObject({
      available: true,
      totalContribution: 0,
    });
    expect(
      guide.sources.find((source) => source.id === 'attack'),
    ).toMatchObject({
      available: true,
      totalContribution: 0,
    });
  });

  test('returns finite safe results for no alliance and malformed snapshots', () => {
    const guide = buildAllianceVaultGuide({
      alliance: null,
      member: { contribution: Number.NaN },
      vault: [{ id: 'vault_qi', cost: Infinity, remaining: -4 }],
      sect: { pills: null, rare: null },
    });
    expect(guide).toMatchObject({
      joined: false,
      contribution: 0,
      totalCost: 0,
      coveredContribution: 0,
      shortfall: 0,
      coveragePercent: 0,
    });
    expect(Number.isFinite(guide.coverage)).toBe(true);
    expect(guide.items).toHaveLength(5);
    expect(guide.sources).toEqual([]);
  });
});

test('AllianceVaultGuide is collapsed by default and uses localized text', async () => {
  const i18n = createInstance();
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <AllianceVaultGuide
        allianceLevel={1}
        contribution={60}
        hasHero
        vault={vault}
        sectPills={{}}
        sectRare={{}}
      />
    </I18nextProvider>,
  );
  expect(html).toContain('data-testid="alliance-vault-guide"');
  expect(html).toContain('藏宝库周限兑顾问');
  expect(html).not.toContain('<details open');
});

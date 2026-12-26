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
import zhCN from '../../../i18n/locales/zh-CN.json';
import SectMarketAdvisorPanel from './SectMarketAdvisorPanel';
import * as advisor from './sect_market_advisor';

const i18n = i18next.createInstance();

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

const sect = {
  founded: true,
  buildings: [{ key: 'hall', level: 2 }],
  res: { stone: 2000, herb: 100, ore: 20 },
  pills: { qi: 2 },
  rare: { zhuguo: 1 },
  officer_bonus: { alchemy_disc: 20 },
};
const market = {
  now: 1000,
  rules: {
    min_hall: 2,
    max_listings: 6,
    tax_pct: 5,
    ttl: 259200,
    max_price: 10_000_000,
  },
  listings: [
    { id: 1, goods: 'herb', count: 10, price: 50 },
    { id: 2, goods: 'herb', count: 10, price: 100 },
    { id: 3, goods: 'ore', count: 10, price: 500 },
    { id: 4, goods: 'unknown', count: 1, price: 1 },
  ],
  mine: [{ id: 5, goods: 'ore', count: 10, price: 0, target_id: 3 }],
};

const page = (value = { sect, market }) => (
  <I18nextProvider i18n={i18n}>
    <SectMarketAdvisorPanel {...advisor.marketAdvisorView(value)} />
  </I18nextProvider>
);

const textOf = (node) =>
  typeof node === 'string' ? node : (node.children || []).map(textOf).join('');

test('Go 坊市常数、税率与真实货物范围保持一致', () => {
  expect(advisor.MARKET_MIN_HALL).toBe(2);
  expect(advisor.MARKET_MAX_LISTINGS).toBe(6);
  expect(advisor.MARKET_TAX_PCT).toBe(5);
  expect(advisor.MARKET_LISTING_SECONDS).toBe(259200);
  expect(advisor.MARKET_MAX_PRICE).toBe(10_000_000);
  expect(advisor.MARKET_GOODS).toEqual([
    { key: 'herb', min: 10, max: 100000 },
    { key: 'ore', min: 10, max: 100000 },
    { key: 'essence', min: 1, max: 500 },
    { key: 'pill_heal', min: 1, max: 99 },
    { key: 'pill_qi', min: 1, max: 99 },
    { key: 'pill_peiyuan', min: 1, max: 99 },
    { key: 'pill_break', min: 1, max: 99 },
    { key: 'pill_marrow', min: 1, max: 99 },
    { key: 'rare_zhuguo', min: 1, max: 99 },
    { key: 'rare_lingzhi', min: 1, max: 99 },
    { key: 'rare_lotus', min: 1, max: 99 },
  ]);
});

test('派生函数接收已归一化的视图时仍保留坊市规则边界', () => {
  const report = advisor.deriveMarketAdvisor({
    hasSnapshot: true,
    hasSect: true,
    founded: true,
    hall: 2,
    rules: {
      minHall: 2,
      maxListings: 6,
      taxPct: 5,
      ttl: 259200,
      maxPrice: 10_000_000,
    },
    listings: [{ goods: 'herb', count: 10, price: 50 }],
    mine: [],
  });
  expect(report.listingCount).toBe(0);
  expect(report.references).toContainEqual({ goods: 'herb', unitPrice: 5 });
});

test('不把非 Go 坊市快照字段当作基准价、品质或每日限额', () => {
  const report = advisor.deriveMarketAdvisor(
    advisor.marketAdvisorView({
      sect,
      market: {
        rules: { tax_pct: 5, max_listings: 6, max_price: 10_000_000 },
        listings: [{ goods: 'herb', count: 10, price: 50 }],
        mine: [],
        reference_prices: { herb: 999 },
        base_prices: { herb: 999 },
        daily: { limit: 1, used: 0 },
      },
    }),
  );
  expect(report.references).toContainEqual({ goods: 'herb', unitPrice: 5 });
  expect(report.daily).toEqual({
    limit: null,
    used: null,
    remaining: null,
    unlimited: true,
  });
});

test('只按公开盘口推导参考价、折价标的与扣税后的库存到手', () => {
  const report = advisor.deriveMarketAdvisor(
    advisor.marketAdvisorView({ sect, market }),
  );
  expect(report).toMatchObject({
    founded: true,
    canTrade: true,
    taxPct: 5,
    taxReductionPct: 0,
    netTaxPct: 5,
    listingCount: 1,
    listingRemaining: 5,
    daily: { unlimited: true, remaining: null },
  });
  expect(report.references).toContainEqual({ goods: 'herb', unitPrice: 7.5 });
  expect(report.discounts[0]).toMatchObject({
    goods: 'herb',
    price: 50,
    count: 10,
    discountPct: 33.33333333333333,
  });
  expect(report.inventory[0]).toMatchObject({
    goods: 'ore',
    grossStone: 1000,
    tax: 50,
    netStone: 950,
  });
});

test('参考单价保留小数，避免低于一灵石时显示成零', () => {
  const tree = create(
    page({
      sect: { ...sect, res: { ...sect.res, herb: 100 } },
      market: {
        ...market,
        listings: [{ id: 1, goods: 'herb', count: 100, price: 1 }],
      },
    }),
  );
  try {
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'sect-market-advisor-toggle' })
        .props.onClick(),
    );
    expect(textOf(tree.toJSON())).toContain('0.01');
  } finally {
    act(() => tree.unmount());
  }
});

test('库存收益受剩余挂单槽位与单笔数量上限约束，并按每笔税额结算', () => {
  const report = advisor.deriveMarketAdvisor(
    advisor.marketAdvisorView({
      sect: {
        ...sect,
        res: { ...sect.res, herb: 600000 },
      },
      market: {
        rules: { max_listings: 2, tax_pct: 5, max_price: 10_000_000 },
        listings: [{ goods: 'herb', count: 10, price: 1000 }],
        mine: [],
      },
    }),
  );
  expect(report.listingRemaining).toBe(2);
  expect(report.inventory[0]).toMatchObject({
    goods: 'herb',
    quantity: 200000,
    grossStone: 20000000,
    tax: 1000000,
    netStone: 19000000,
  });

  const full = advisor.deriveMarketAdvisor(
    advisor.marketAdvisorView({
      sect,
      market: {
        rules: { max_listings: 1, tax_pct: 5, max_price: 10_000_000 },
        listings: [],
        mine: [{ id: 1, goods: 'herb', count: 10, price: 100 }],
      },
    }),
  );
  expect(full.listingRemaining).toBe(0);
  expect(full.inventory).toEqual([]);
});

test('空档、坏数值和未知物品安全降级，超大盘口按固定上限扫描', () => {
  const huge = Array.from({ length: 10000 }, (_, id) => ({
    id,
    goods: id % 2 ? 'bad' : 'herb',
    count: id % 2 ? NaN : 10,
    price: id % 3 ? Infinity : 10,
  }));
  const report = advisor.deriveMarketAdvisor(
    advisor.marketAdvisorView({
      sect: null,
      market: {
        rules: { max_listings: NaN, tax_pct: Infinity },
        listings: huge,
        mine: [null, { goods: 'herb', count: -1, price: 2 }],
      },
    }),
  );
  expect(report.listingLimit).toBe(6);
  expect(report.taxPct).toBe(5);
  expect(report.listingsTruncated).toBe(true);
  expect(report.malformedRows).toBeLessThanOrEqual(
    advisor.MARKET_ADVISOR_ROW_LIMIT,
  );
  expect(JSON.stringify(report)).not.toMatch(/NaN|Infinity|undefined/);
  expect(advisor.deriveMarketAdvisor(null).discounts).toEqual([]);
});

test('折叠时完全跳过派生，展开后显示只读报告', () => {
  const derive = spyOn(advisor, 'deriveMarketAdvisor');
  let tree;
  try {
    act(() => {
      tree = create(page());
    });
    expect(derive).toHaveBeenCalledTimes(0);
    const panel = tree.root.findByProps({
      'data-testid': 'sect-market-advisor-panel',
    });
    const toggle = panel.findByProps({
      'data-testid': 'sect-market-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(
      tree.root.findByProps({ 'data-testid': 'sect-market-advisor-report' }),
    ).toBeTruthy();
    expect(textOf(tree.toJSON())).toContain('成交税率');
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
  }
});

test('未开宗或缺少快照只显示安全提示，不读写游戏状态', () => {
  let tree;
  try {
    act(() => {
      tree = create(page({ sect: { founded: false }, market: null }));
    });
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'sect-market-advisor-toggle' })
        .props.onClick(),
    );
    expect(textOf(tree.toJSON())).toContain('宗门尚未开立');
  } finally {
    act(() => tree?.unmount());
  }
});

test('已开宗但市场快照尚未返回时不展示伪造的行情结论', () => {
  let tree;
  try {
    act(() => {
      tree = create(page({ sect, market: null }));
    });
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'sect-market-advisor-toggle' })
        .props.onClick(),
    );
    expect(textOf(tree.toJSON())).toContain('坊市快照暂不可用');
    expect(textOf(tree.toJSON())).not.toContain('成交税率');
  } finally {
    act(() => tree?.unmount());
  }
});

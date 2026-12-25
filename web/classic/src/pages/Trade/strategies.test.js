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

import { describe, expect, test } from 'bun:test';
import {
  buildFundingArbPlan,
  buildGridOrderPlan,
  executeFundingArb,
  poolFeePercent,
  rankFundingArbOpportunities,
} from './strategies';

describe('steady yield strategies', () => {
  test('ranks positive funding rate arbitrage pairs and builds delta-neutral hedge', () => {
    const spots = [
      {
        symbol: 'BTCUSDT',
        ticker: 'BTC',
        open: true,
        rules: { step_size: '0.0001', min_qty: '0.0001', min_notional: '5' },
      },
      {
        symbol: 'NVDABUSDT',
        ticker: 'NVDA',
        open: true,
        rules: { step_size: '0.01', min_qty: '0.01', min_notional: '5' },
      },
    ];
    const futures = [
      {
        symbol: 'BTCUSDT',
        ticker: 'BTC',
        open: true,
        rules: { step_size: '0.001', min_qty: '0.001', min_notional: '5' },
      },
      {
        symbol: 'NVDAUSDT',
        ticker: 'NVDA',
        open: true,
        rules: { step_size: '0.1', min_qty: '0.1', min_notional: '5' },
      },
    ];

    const ranked = rankFundingArbOpportunities(
      spots,
      futures,
      {
        BTCUSDT: { price: '100000', ask: '100000' },
        NVDABUSDT: { price: '140', ask: '140' },
      },
      {
        BTCUSDT: { price: '100100', bid: '100100', funding_rate: '0.0001' },
        NVDAUSDT: { price: '140.5', bid: '140.5', funding_rate: '0.0005' },
      },
    );
    expect(ranked.length).toBe(2);
    expect(ranked[0].ticker).toBe('NVDA');
    expect(ranked[0].aprPct).toBeCloseTo(54.75, 2);

    const plan = buildFundingArbPlan({
      opportunity: ranked[0],
      totalUsdt: 300,
      leverage: 1,
    });
    expect(plan.valid).toBe(true);
    expect(plan.spotPayload.qty).toBe(plan.futuresPayload.qty);
    expect(plan.futuresPayload.side).toBe('short');
    expect(plan.futuresPayload.margin_mode).toBe('isolated');
    expect(plan.dailyIncome).toBeGreaterThan(0);
  });

  test('builds valid spot and neutral futures grid limit orders', () => {
    const item = {
      symbol: 'ETHUSDT',
      ticker: 'ETH',
      rules: {
        tick_size: '0.01',
        step_size: '0.001',
        min_qty: '0.001',
        min_notional: '5',
      },
    };

    const spotGrid = buildGridOrderPlan({
      market: 'spot',
      symbolItem: item,
      currentPrice: 3000,
      lowerPrice: 2700,
      upperPrice: 3300,
      gridCount: 6,
      totalUsdt: 300,
      feeBps: 10,
    });
    expect(spotGrid.valid).toBe(true);
    expect(spotGrid.orders.length).toBe(3); // 2700, 2800, 2900 below 3000
    expect(spotGrid.orders.every((o) => o.payload.side === 'buy')).toBe(true);
    expect(spotGrid.profitPerGridPct).toBeGreaterThan(2);

    const futGrid = buildGridOrderPlan({
      market: 'futures',
      symbolItem: item,
      currentPrice: 3000,
      lowerPrice: 2700,
      upperPrice: 3300,
      gridCount: 6,
      totalUsdt: 300,
      leverage: 5,
      feeBps: 2,
    });
    expect(futGrid.valid).toBe(true);
    expect(futGrid.orders.some((o) => o.payload.side === 'long')).toBe(true);
    expect(futGrid.orders.some((o) => o.payload.side === 'short')).toBe(true);
  });
});

test('pool fee prefers the snapshot and preserves a configured zero', () => {
  expect(poolFeePercent({ fee_bps: 0 }, { fee_bps: 300 }, 300)).toBe(0);
  expect(poolFeePercent({}, { fee_bps: 0 }, 500)).toBe(0);
  expect(poolFeePercent({ fee_bps: 125 }, { fee_bps: 0 }, 500)).toBe(1.25);
  expect(poolFeePercent({}, null, 300)).toBe(3);
});

describe('funding hedge', () => {
  const opportunity = {
    spot: { symbol: 'BTCUSDT', rules: { step_size: '0.0001' } },
    futures: {
      symbol: 'BTCUSDT',
      rules: { step_size: '0.001', min_qty: '0.01', min_notional: '5' },
    },
    spotPrice: 100,
    futuresPrice: 100,
    fundingRate: 0.0001,
  };
  const plan = buildFundingArbPlan({
    opportunity,
    totalUsdt: 200,
    spotFeeBps: 0,
    futuresTakerFeeBps: 0,
  });
  const inputs = {
    plan,
    opportunity,
    capital: 200,
    available: 200,
    perUnit: 1000,
  };

  test('includes basis, both fees and margin in the largest affordable size', () => {
    const priced = buildFundingArbPlan({
      opportunity: { ...opportunity, spotPrice: 102 },
      totalUsdt: 200,
    });
    expect(priced.valid).toBe(true);
    expect(priced.qty).toBe('0.989');
    expect(priced.totalCost).toBeCloseTo(0.989 * 202.142, 10);
    expect(
      priced.spotNotional + priced.futuresMargin + priced.estFees,
    ).toBeLessThanOrEqual(200);
    expect((Number(priced.qty) + 0.001) * 202.142).toBeGreaterThan(200);
    expect(plan.qty).toBe('1');
    expect(plan.totalCost).toBe(200);
  });

  test('aligns both legs to a multiple of both lot sizes', () => {
    const aligned = buildFundingArbPlan({
      opportunity: {
        ...opportunity,
        spot: { rules: { step_size: '0.02' } },
        futures: { rules: { step_size: '0.03' } },
      },
      totalUsdt: 200,
      leverage: 2,
      spotFeeBps: 0,
      futuresTakerFeeBps: 0,
    });
    expect(aligned.spotPayload.qty).toBe('1.32');
    expect(aligned.futuresPayload.qty).toBe('1.32');
    expect(aligned.totalCost).toBe(198);
  });

  test('submits neither leg if cash or capital no longer covers the plan', async () => {
    const post = () => {
      throw new Error('unexpected order');
    };
    for (const changed of [{ available: 199.99 }, { capital: 199.99 }]) {
      expect(await executeFundingArb({ ...inputs, ...changed, post })).toEqual({
        insufficient: true,
      });
    }
  });

  test('caps the short at the actual spot fill and reports the unhedged quantity', async () => {
    const sent = [];
    const orders = [
      {
        status: 'canceled',
        qty: '1',
        filled_qty: '0.4',
        filled_amount: 40000,
        fee: 0,
      },
      { status: 'canceled', qty: '0.4', filled_qty: '0.3' },
    ];
    const result = await executeFundingArb({
      ...inputs,
      post: async (url, payload) => {
        sent.push([url, payload.qty]);
        return { data: orders.shift() };
      },
    });
    expect(sent).toEqual([
      ['/api/trade/orders', '1'],
      ['/api/trade/futures/orders', '0.4'],
    ]);
    expect(result).toEqual({
      complete: false,
      spot: '0.4',
      futures: '0.3',
      netLong: '0.1',
    });
  });

  test('floors the second leg to the futures step and remaining funds', async () => {
    for (const [fill, amount, expected, net] of [
      ['0.4005', 40050, '0.4', '0.0005'],
      ['1', 101000, '0.99', '0.01'],
      ['1', 100000, '1', '0'],
    ]) {
      const result = await executeFundingArb({
        ...inputs,
        post: async (_, payload) => {
          if (payload.side === 'buy')
            return {
              data: {
                status: fill === '1' ? 'filled' : 'canceled',
                qty: '1',
                filled_qty: fill,
                filled_amount: amount,
                fee: 0,
              },
            };
          expect(payload.qty).toBe(expected);
          return {
            data: { status: 'filled', qty: expected, filled_qty: expected },
          };
        },
      });
      expect(result.netLong).toBe(net);
      expect(result.complete).toBe(net === '0');
    }
  });

  test('does not place a short when the spot receipt cannot confirm the fill', async () => {
    const result = await executeFundingArb({
      ...inputs,
      post: async (url) => {
        expect(url).toBe('/api/trade/orders');
        return { data: { status: 'filled', qty: '1' } };
      },
    });
    expect(result.checkOrders).toBe(true);
  });

  test('stops after zero fills and below futures minimum quantity or notional', async () => {
    for (const [fill, reason] of [
      ['0', 'spotFailed'],
      ['0.009', 'belowQty'],
      ['0.049', 'belowNotional'],
    ]) {
      const result = await executeFundingArb({
        ...inputs,
        post: async (url) => {
          expect(url).toBe('/api/trade/orders');
          return {
            data: {
              status: 'canceled',
              qty: '1',
              filled_qty: fill,
              filled_amount: Number(fill) * 100000,
              fee: 0,
            },
          };
        },
      });
      expect(result[reason]).toBe(true);
    }
  });
});

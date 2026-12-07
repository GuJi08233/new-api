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
import { parseTradePath } from './tradeRouting';

describe('parseTradePath', () => {
  test('parses root and tab paths without remounting', () => {
    expect(parseTradePath('/trade')).toEqual({
      tab: 'spot',
      symbol: '',
      shortSubTab: 'pk',
    });
    expect(parseTradePath('/trade/')).toEqual({
      tab: 'spot',
      symbol: '',
      shortSubTab: 'pk',
    });
    expect(parseTradePath('/trade/assets')).toEqual({
      tab: 'assets',
      symbol: '',
      shortSubTab: 'pk',
    });
    expect(parseTradePath('/trade/leaderboard')).toEqual({
      tab: 'leaderboard',
      symbol: '',
      shortSubTab: 'pk',
    });
    expect(parseTradePath('/trade/insights')).toEqual({
      tab: 'insights',
      symbol: '',
      shortSubTab: 'pk',
    });
    expect(parseTradePath('/trade/short')).toEqual({
      tab: 'short',
      symbol: '',
      shortSubTab: 'pk',
    });
    expect(parseTradePath('/trade/prediction')).toEqual({
      tab: 'short',
      symbol: '',
      shortSubTab: 'prediction',
    });
    expect(parseTradePath('/trade/baskets')).toEqual({
      tab: 'baskets',
      symbol: '',
      shortSubTab: 'pk',
    });
    expect(parseTradePath('/trade/arena')).toEqual({
      tab: 'arena',
      symbol: '',
      shortSubTab: 'pk',
    });
  });

  test('parses spot and futures symbols', () => {
    expect(parseTradePath('/trade/BTCUSDT')).toEqual({
      tab: 'spot',
      symbol: 'BTCUSDT',
      shortSubTab: 'pk',
    });
    expect(parseTradePath('/trade/futures')).toEqual({
      tab: 'futures',
      symbol: '',
      shortSubTab: 'pk',
    });
    expect(parseTradePath('/trade/futures/NVDAUSDT')).toEqual({
      tab: 'futures',
      symbol: 'NVDAUSDT',
      shortSubTab: 'pk',
    });
  });
});

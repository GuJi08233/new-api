/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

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
  marketQuotePrice,
  mergeCandleBars,
  panelModalVisible,
  sameOrderIds,
  transferModalVisible,
} from './keepAlive';

describe('trade keep-alive recovery contracts', () => {
  test('market orders require a fresh side-specific book price', () => {
    const oldQuote = { price: 100, ask: 100, bid: 99 };
    expect(marketQuotePrice(oldQuote, 'long', false)).toBe(0);
    expect(marketQuotePrice(oldQuote, 'short', false)).toBe(0);
    expect(marketQuotePrice({ ...oldQuote, ask: 125 }, 'long', true)).toBe(125);
    expect(marketQuotePrice({ ...oldQuote, bid: 123 }, 'short', true)).toBe(
      123,
    );
    expect(marketQuotePrice({ ...oldQuote, ask: 0 }, 'long', true)).toBe(0);
  });

  test('recovered candle history fills gaps and replaces duplicate buckets', () => {
    const existing = [
      { openMs: 60_000, close: 101 },
      { openMs: 120_000, close: 102 },
    ];
    const recovered = [
      { openMs: 120_000, close: 202 },
      { openMs: 180_000, close: 203 },
    ];
    expect(mergeCandleBars(existing, recovered)).toEqual([
      { openMs: 60_000, close: 101 },
      { openMs: 120_000, close: 202 },
      { openMs: 180_000, close: 203 },
    ]);
    expect(
      mergeCandleBars(
        [{ openMs: 900_000, high: 110, low: 90, close: 100, volume: 100 }],
        [{ openMs: 900_000, high: 120, low: 80, close: 105, volume: 160 }],
        [{ openMs: 900_000, high: 115, low: 85, close: 106, volume: 130 }],
      ),
    ).toEqual([
      { openMs: 900_000, high: 120, low: 80, close: 106, volume: 160 },
    ]);
  });

  test('grid cancellation only proceeds when the displayed range is unchanged', () => {
    expect(sameOrderIds(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(sameOrderIds(['a'], ['a', 'b'])).toBe(false);
    expect(sameOrderIds(['a', 'b'], ['a', 'c'])).toBe(false);
  });

  test('private operation modals are hidden as soon as their panel is inactive', () => {
    expect(panelModalVisible(true, true)).toBe(true);
    expect(panelModalVisible(false, true)).toBe(false);
    expect(transferModalVisible(false, 'in')).toBe(false);
    expect(transferModalVisible(true, 'out')).toBe(true);
  });
});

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
import { sortHandCards } from './cards';

describe('sortHandCards', () => {
  test('sorts descending by card value in rank mode', () => {
    expect(sortHandCards([0, 53, 12, 52, 4], 'rank')).toEqual([
      53, 52, 12, 4, 0,
    ]);
  });

  test('groups rocket, bombs, triples, pairs, then singles in count mode', () => {
    // 53/52 rocket, 4/5/6/7 bomb of 4s, 0/1/2 triple of 3s, 8/9 pair of 5s, 48 single 2
    const hand = [48, 8, 0, 52, 4, 9, 1, 5, 53, 6, 2, 7];
    expect(sortHandCards(hand, 'count')).toEqual([
      53, 52, 7, 6, 5, 4, 2, 1, 0, 9, 8, 48,
    ]);
  });
});

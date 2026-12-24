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
  isValidSpeedTierKey,
  isValidSpeedTierRatio,
  validateSpeedTierRows,
} from './speedTierRatioUtils';

describe('SpeedTierRatioSettings validation', () => {
  test('isValidSpeedTierKey accepts provider:tier and provider:model:tier', () => {
    expect(isValidSpeedTierKey('openai:priority')).toBe(true);
    expect(isValidSpeedTierKey('claude:fast')).toBe(true);
    expect(isValidSpeedTierKey('openai:gpt-5.4:ultrafast')).toBe(true);
    expect(isValidSpeedTierKey('claude:claude-opus-4-6:fast')).toBe(true);

    expect(isValidSpeedTierKey('')).toBe(false);
    expect(isValidSpeedTierKey('priority')).toBe(false);
    expect(isValidSpeedTierKey('openai:')).toBe(false);
    expect(isValidSpeedTierKey(':fast')).toBe(false);
    expect(isValidSpeedTierKey('openai:gpt-5:fast:extra')).toBe(false);
    expect(isValidSpeedTierKey('openai: priority')).toBe(false);
  });

  test('isValidSpeedTierRatio enforces finite (0, 1000]', () => {
    expect(isValidSpeedTierRatio(0.5)).toBe(true);
    expect(isValidSpeedTierRatio(1)).toBe(true);
    expect(isValidSpeedTierRatio(2)).toBe(true);
    expect(isValidSpeedTierRatio(1000)).toBe(true);

    expect(isValidSpeedTierRatio(0)).toBe(false);
    expect(isValidSpeedTierRatio(-1)).toBe(false);
    expect(isValidSpeedTierRatio(1000.01)).toBe(false);
    expect(isValidSpeedTierRatio(Number.NaN)).toBe(false);
    expect(isValidSpeedTierRatio(Number.POSITIVE_INFINITY)).toBe(false);
  });

  test('validateSpeedTierRows accepts empty list and normalizes valid entries', () => {
    expect(validateSpeedTierRows([])).toEqual({
      valid: true,
      error: '',
      data: {},
    });

    expect(
      validateSpeedTierRows([
        { id: 1, key: ' OpenAI:Priority ', ratio: 2 },
        { id: 2, key: 'claude:fast', ratio: 6 },
      ]),
    ).toEqual({
      valid: true,
      error: '',
      data: {
        'openai:priority': 2,
        'claude:fast': 6,
      },
    });
  });

  test('validateSpeedTierRows rejects duplicates, empty keys, and out-of-range ratios', () => {
    expect(validateSpeedTierRows([{ id: 1, key: '', ratio: 2 }]).valid).toBe(
      false,
    );
    expect(
      validateSpeedTierRows([
        { id: 1, key: 'openai:priority', ratio: 2 },
        { id: 2, key: 'OpenAI:Priority', ratio: 3 },
      ]).valid,
    ).toBe(false);
    expect(
      validateSpeedTierRows([{ id: 1, key: 'openai:priority', ratio: 0 }])
        .valid,
    ).toBe(false);
    expect(
      validateSpeedTierRows([{ id: 1, key: 'openai:priority', ratio: 1001 }])
        .valid,
    ).toBe(false);
  });
});

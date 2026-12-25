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
import fs from 'node:fs';
import { describe, expect, test } from 'bun:test';
import {
  appendPracticeRecord,
  calcPracticeDpsDelta,
  choosePracticeBaseline,
  clearPracticeHistory,
  MAX_PRACTICE_RECORDS,
  selectPracticeBaseline,
} from './practice_history';

const record = (id, dps, complete = true) => ({ id, dps, complete });

describe('doufa practice comparison history', () => {
  test('retains only the five newest records and chooses a complete best baseline', () => {
    let history = [];
    for (let id = 1; id <= 6; id++) {
      history = appendPracticeRecord(history, record(id, id * 10, id !== 6));
    }
    expect(history).toHaveLength(MAX_PRACTICE_RECORDS);
    expect(history.map((item) => item.id)).toEqual([6, 5, 4, 3, 2]);
    expect(selectPracticeBaseline(history)).toBe(5);
    expect(choosePracticeBaseline(history, 3)).toBe(3);
  });

  test('calculates DPS changes and safely handles a zero baseline', () => {
    expect(calcPracticeDpsDelta(114.2, 100)).toBeCloseTo(14.2, 5);
    expect(calcPracticeDpsDelta(93.2, 100)).toBeCloseTo(-6.8, 5);
    expect(calcPracticeDpsDelta(50, 0)).toBeNull();
    expect(calcPracticeDpsDelta(50, 'invalid')).toBeNull();
  });

  test('supports clearing records and manual baseline switching', () => {
    const history = [record(3, 300), record(2, 200), record(1, 100)];
    expect(choosePracticeBaseline(history, 1)).toBe(1);
    expect(clearPracticeHistory()).toEqual([]);
  });

  test('keeps practice comparisons local without storage requests', () => {
    const source = fs.readFileSync(
      new URL('./index.jsx', import.meta.url),
      'utf8',
    );
    expect(source).not.toMatch(/\bAPI\.(?:get|post|put|patch|delete)\b/);
    expect(source).not.toMatch(/\b(?:localStorage|sessionStorage)\b/);
  });
});

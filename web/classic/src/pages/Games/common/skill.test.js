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
import { skillResultMessage } from './skillRules';

const t = (key, vars = {}) =>
  key.replace(/\{\{(\w+)\}\}/g, (_, name) => String(vars[name] ?? ''));

describe('skillResultMessage daily cap clarity', () => {
  const rule = {
    daily_rewards: 3,
    tiers: [
      { score: 100, coins: 2 },
      { score: 300, coins: 5 },
    ],
  };

  test('distinguishes round score tier reward vs partial credited coins on total cap', () => {
    const msg = skillResultMessage(
      { score: 350, reward: 1.5, limited_by: 'total', rule },
      t,
      '币',
    );
    expect(msg.kind).toBe('win');
    expect(msg.text).toContain('1.5 币');
    expect(msg.text).toContain('5 币');
    expect(msg.note).toContain('上限');
  });

  test('distinguishes qualifying round score vs 0 credited coins on total cap', () => {
    const msg = skillResultMessage(
      { score: 350, reward: 0, limited_by: 'total', rule },
      t,
      '币',
    );
    expect(msg.text).toContain('5 币');
    expect(msg.text).toContain('0 币');
    expect(msg.note).toContain('上限');
  });

  test('distinguishes qualifying round score vs 0 credited coins on daily or ip cap', () => {
    const daily = skillResultMessage(
      { score: 150, reward: 0, limited_by: 'daily', rule },
      t,
      '币',
    );
    expect(daily.text).toContain('2 币');
    expect(daily.text).toContain('0 币');
    expect(daily.note).toContain('纪录');

    const ip = skillResultMessage(
      { score: 150, reward: 0, limited_by: 'ip', rule },
      t,
      '币',
    );
    expect(ip.text).toContain('2 币');
    expect(ip.text).toContain('0 币');
    expect(ip.note).toContain('IP');
  });
});

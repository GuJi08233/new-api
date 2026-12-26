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

import { expect, test } from 'bun:test';
import { readStoredUser } from './data';

test('a damaged saved login does not block startup or erase a pending round', () => {
  const replay = 'game-replay:v1:31:undead:17';
  const values = new Map([[replay, 'pending']]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    removeItem: (key) => values.delete(key),
  };
  for (const raw of [
    '{',
    'null',
    '[]',
    '{"id":{}}',
    '{"id":-1}',
    '{"id":"31"}',
  ]) {
    values.set('user', raw);
    expect(readStoredUser(storage)).toBeNull();
    expect(values.has('user')).toBe(false);
    expect(values.get(replay)).toBe('pending');
  }
  values.set('user', '{"id":31,"username":"player"}');
  expect(readStoredUser(storage)).toEqual({ id: 31, username: 'player' });
  expect(values.has('user')).toBe(true);
});

test('failed storage access and concurrent login recovery leave the replacement alone', () => {
  const denied = () => {
    throw new Error('permission denied');
  };
  expect(readStoredUser({ getItem: denied })).toBeNull();
  expect(readStoredUser({ getItem: () => '{', removeItem: denied })).toBeNull();
  let raw = '{';
  const storage = {
    getItem() {
      const previous = raw;
      raw = '{"id":32}';
      return previous;
    },
    removeItem() {
      raw = null;
    },
  };
  expect(readStoredUser(storage)).toBeNull();
  expect(raw).toBe('{"id":32}');
  expect(readStoredUser(storage)).toEqual({ id: 32 });
});

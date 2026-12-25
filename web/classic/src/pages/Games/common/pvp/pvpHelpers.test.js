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
  buildRoomTerms,
  extractInviteCode,
  needsSeatConfirmation,
} from './pvpHelpers';

describe('extractInviteCode', () => {
  test('extracts raw invite code with whitespace trimmed', () => {
    expect(extractInviteCode('  AbCd1234  ')).toBe('AbCd1234');
    expect(extractInviteCode('')).toBe('');
    expect(extractInviteCode('   ')).toBe('');
  });

  test('extracts invite code from full URL or relative query', () => {
    expect(
      extractInviteCode('https://example.com/games/gomoku?invite=XyZ98765'),
    ).toBe('XyZ98765');
    expect(extractInviteCode('/games/landlord?foo=1&invite=RoomCode#top')).toBe(
      'RoomCode',
    );
  });
});

describe('buildRoomTerms and needsSeatConfirmation', () => {
  test('builds normalized room terms matching backend gameRoomTerms', () => {
    expect(
      buildRoomTerms({
        game: 'landlord',
        stake: 10,
        escrow: 20,
        seats: 3,
        rake_percent: 5,
        move_seconds: 45,
      }),
    ).toEqual({
      game: 'landlord',
      stake: 10,
      escrow: 20,
      seats: 3,
      rake_percent: 5,
      move_seconds: 45,
    });
  });

  test('only unlocked zero-stake friendly rooms skip confirmation modal', () => {
    expect(needsSeatConfirmation({ stake: 0, escrow: 0, locked: false })).toBe(
      false,
    );
    expect(needsSeatConfirmation({ stake: 0, escrow: 0, locked: true })).toBe(
      true,
    );
    expect(
      needsSeatConfirmation({ stake: 10, escrow: 10, locked: false }),
    ).toBe(true);
    expect(
      needsSeatConfirmation({ stake: 10, escrow: 20, locked: false }),
    ).toBe(true);
  });
});

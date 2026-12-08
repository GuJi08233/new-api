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
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { FLAGSHIP_ART, HUB_ART, SECTION_BANNERS, WENDAO_ART } from './gameArt';
import {
  getAchievementCatalog,
  pickDailyChallenges,
  readGameProgress,
  recordBestBroken,
  recordFavoritesCount,
  recordGameResult,
  recordGameVisit,
  syncDailyChallengeTargets,
} from './gameAchievements';

const PUBLIC_ROOT = path.resolve(import.meta.dir, '../../../..', 'public');

function flattenArtUrls(node, out = []) {
  if (typeof node === 'string') {
    out.push(node);
    return out;
  }
  if (Array.isArray(node)) {
    node.forEach((item) => flattenArtUrls(item, out));
    return out;
  }
  if (node && typeof node === 'object') {
    Object.values(node).forEach((val) => flattenArtUrls(val, out));
  }
  return out;
}

describe('gameArt asset manifest integrity', () => {
  test('every registered WebP illustration exists in public/ and stays lightweight', () => {
    const urls = [
      ...new Set([
        ...flattenArtUrls(HUB_ART),
        ...flattenArtUrls(SECTION_BANNERS),
        ...flattenArtUrls(WENDAO_ART),
        ...flattenArtUrls(FLAGSHIP_ART),
      ]),
    ];
    expect(urls.length).toBeGreaterThanOrEqual(45);
    let totalBytes = 0;
    const missing = [];
    for (const url of urls) {
      expect(url.startsWith('/games/art/')).toBe(true);
      expect(url.endsWith('.webp')).toBe(true);
      const diskPath = path.join(PUBLIC_ROOT, url.replace(/^\//, ''));
      if (!fs.existsSync(diskPath)) {
        missing.push(url);
        continue;
      }
      totalBytes += fs.statSync(diskPath).size;
    }
    expect(missing).toEqual([]);
    // 全套轻量化 WebP 总体积应控制在 3MB 内，避免膨胀 go:embed 产物。
    expect(totalBytes).toBeLessThan(3 * 1024 * 1024);
  });
});

describe('gameAchievements progression and daily challenge', () => {
  let prevStorage;
  let store;

  beforeEach(() => {
    store = new Map();
    prevStorage = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => {
        store.set(k, String(v));
      },
      removeItem: (k) => {
        store.delete(k);
      },
    };
  });

  afterEach(() => {
    globalThis.localStorage = prevStorage;
  });

  test('pickDailyChallenges deterministically selects 3 distinct games across sections', () => {
    const enabled = [
      'tetris',
      'klotski',
      'xiangqi',
      'blackjack',
      'slots',
      'wendao',
      'jackpot',
    ];
    const dayA = pickDailyChallenges(enabled, '2026-12-09');
    const dayARepeat = pickDailyChallenges(enabled, '2026-12-09');
    expect(dayA).toEqual(dayARepeat);
    expect(dayA.length).toBe(3);
    expect(new Set(dayA).size).toBe(3);
  });

  test('tracks consecutive day streak, resets after a missed day, and unlocks core achievements', () => {
    const uid = 42;
    const day1 = new Date(2026, 11, 1, 10, 0, 0);
    const day2 = new Date(2026, 11, 2, 11, 0, 0);
    const day3 = new Date(2026, 11, 3, 12, 0, 0);
    const day6 = new Date(2026, 11, 6, 9, 0, 0);

    const r1 = recordGameVisit('tetris', uid, day1);
    expect(r1.progress.streakDays).toBe(1);
    expect(r1.newlyUnlocked).toContain('first_step');

    // Same day visit does not double-increment streak
    const r1b = recordGameVisit('wendao', uid, day1);
    expect(r1b.progress.streakDays).toBe(1);
    expect(r1b.newlyUnlocked).toContain('wendao_path');

    recordGameVisit('klotski', uid, day2);
    const r3 = recordGameVisit('slots', uid, day3);
    expect(r3.progress.streakDays).toBe(3);
    expect(r3.newlyUnlocked).toContain('streak_3');

    const r4 = recordGameVisit('crash', uid, day3);
    expect(r4.newlyUnlocked).toContain('explorer_5');

    // Missing days resets consecutive streak to 1
    const rGap = recordGameVisit('mines', uid, day6);
    expect(rGap.progress.streakDays).toBe(1);
  });

  test('tracks win streak, big wins, local bests, favorites, and daily trio completion', () => {
    const uid = 77;
    const now = new Date(2026, 11, 9, 14, 0, 0);
    const enabled = ['tetris', 'xiangqi', 'slots', 'wendao', 'klotski'];
    const synced = syncDailyChallengeTargets(enabled, uid, now);
    expect(synced.progress.dailyTargets.length).toBe(3);

    let lastUnlock = [];
    for (const target of synced.progress.dailyTargets) {
      lastUnlock = recordGameVisit(target, uid, now).newlyUnlocked;
    }
    expect(lastUnlock).toContain('daily_trio');

    const w1 = recordGameResult({ won: true }, uid, now);
    expect(w1.newlyUnlocked).toContain('first_win');
    recordGameResult({ won: true }, uid, now);
    const w3 = recordGameResult(
      { won: true, bigWin: true, jackpot: true },
      uid,
      now,
    );
    expect(w3.newlyUnlocked).toContain('win_streak_3');
    expect(w3.newlyUnlocked).toContain('nice_win');
    expect(w3.newlyUnlocked).toContain('mega_win');

    // Loss resets current streak while preserving bestWinStreak
    recordGameResult({ lost: true }, uid, now);
    const afterLoss = readGameProgress(uid);
    expect(afterLoss.winStreak).toBe(0);
    expect(afterLoss.bestWinStreak).toBe(3);

    expect(recordBestBroken(uid, now).newlyUnlocked).toContain(
      'record_breaker',
    );
    expect(recordFavoritesCount(5, uid, now).newlyUnlocked).toContain(
      'collector_5',
    );
    expect(getAchievementCatalog((k) => k).length).toBe(15);
  });
});

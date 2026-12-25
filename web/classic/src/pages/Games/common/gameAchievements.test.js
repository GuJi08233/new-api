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
  ACHIEVEMENT_UNLOCK_EVENT,
  getAchievementCatalog,
  getGameDay,
  localDayKey,
  pickDailyChallenges,
  readGameProgress,
  recordBestBroken,
  recordFavoritesCount,
  recordGameResult,
  recordGameVisit,
  setGameCalendar,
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
  let prevWindow;
  let events;
  let store;

  beforeEach(() => {
    store = new Map();
    prevWindow = globalThis.window;
    globalThis.window = new EventTarget();
    events = [];
    window.addEventListener('game-meta-progress-change', () =>
      events.push('progress'),
    );
    window.addEventListener(ACHIEVEMENT_UNLOCK_EVENT, (event) =>
      events.push(event.detail.id),
    );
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
    globalThis.window = prevWindow;
    setGameCalendar(null);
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

  test('UTC+8 midnight changes challenges and check-in once while UTC-8 is still on the same day', () => {
    const games = [
      'tetris',
      'klotski',
      'xiangqi',
      'blackjack',
      'slots',
      'wendao',
    ];
    const before = new Date('2026-01-01T07:59:59-08:00');
    const after = new Date('2026-01-01T08:00:00-08:00');
    const serverTime = before.getTime() / 1000;
    setGameCalendar(
      {
        game_day: '2026-01-01',
        server_time: serverTime,
        day_ends_at: serverTime + 1,
      },
      before.getTime(),
    );
    syncDailyChallengeTargets(games, 1, before);
    recordGameVisit('slots', 1, before);
    expect(getGameDay(after)).toEqual({
      day: '2026-01-02',
      authoritative: false,
    });
    const switched = syncDailyChallengeTargets(games, 1, after).progress;
    expect(switched.todayPlayed).toEqual([]);
    expect(switched.dailyTargets).toEqual(
      pickDailyChallenges(games, '2026-01-02'),
    );

    setGameCalendar({ game_day: '2026-01-02' });
    expect(getGameDay(after)).toEqual({
      day: '2026-01-02',
      authoritative: true,
    });
    recordGameVisit('tetris', 1, after);
    const synced = syncDailyChallengeTargets(games, 1, after).progress;
    expect(synced.todayPlayed).toEqual(['tetris']);
    expect(synced.dailyTargets).toEqual(switched.dailyTargets);
    expect(synced.lastPlayDate).toBe('2026-01-02');
    expect(synced.streakDays).toBe(2);
  });

  test('server days across DST use their actual 23 or 25 hour duration', () => {
    for (const [day, nextDay, hours] of [
      ['2026-03-08', '2026-03-09', 23],
      ['2026-11-01', '2026-11-02', 25],
    ]) {
      setGameCalendar(
        { game_day: day, server_time: 100, day_ends_at: 100 + hours * 3600 },
        0,
      );
      const end = hours * 3600000;
      expect(
        recordGameVisit('slots', hours, new Date(end - 1)).progress.todayDate,
      ).toBe(day);
      const next = recordGameVisit('slots', hours, new Date(end)).progress;
      expect(next.todayDate).toBe(nextDay);
      expect(next.streakDays).toBe(2);
    }
  });

  test('missing or invalid server day clears the authoritative date', () => {
    const now = new Date(2026, 4, 7);
    for (const data of [{}, { game_day: '2026-02-30' }]) {
      setGameCalendar({ game_day: '2026-05-06' });
      setGameCalendar(data);
      expect(getGameDay(now)).toEqual({
        day: localDayKey(now),
        authoritative: false,
      });
    }
  });

  test('replayed wins and losses cannot change streaks, even on a later day', () => {
    const win = { eventId: 'round-1', won: true, bigWin: true, jackpot: true };
    const first = recordGameResult(win, 1, new Date(2026, 0, 1));
    const replay = recordGameResult({ ...win }, 1, new Date(2026, 0, 2));
    expect(replay.progress).toEqual(first.progress);
    expect(replay.progress).toMatchObject({
      wins: 1,
      winStreak: 1,
      bestWinStreak: 1,
      bigWins: 1,
      jackpots: 1,
    });
    expect(replay.newlyUnlocked).toEqual([]);
    expect(events).toEqual(['progress', ...first.newlyUnlocked]);
    expect(first.newlyUnlocked).toContain('mega_win');
    expect(recordGameResult(win, 2).progress.wins).toBe(1);

    recordGameResult({ eventId: 'round-2', won: true }, 1);
    recordGameResult({ eventId: 'round-3', lost: true }, 1);
    recordGameResult({ eventId: 'round-4', won: true }, 1);
    const lossReplay = recordGameResult({ eventId: 'round-3', lost: true }, 1);
    expect(lossReplay.progress).toMatchObject({
      wins: 3,
      winStreak: 1,
      bestWinStreak: 2,
    });
  });

  test('a full history drops its oldest ID and keeps the latest settlement', () => {
    const ids = Array.from({ length: 128 }, (_, i) => String(i + 1));
    store.set(
      'game-meta-progress:v1:1',
      JSON.stringify({ processedResultIds: ids }),
    );
    const result = recordGameResult({ eventId: '129', won: true }, 1);
    expect(result.progress.processedResultIds).toEqual([
      ...ids.slice(1),
      '129',
    ]);
    expect(
      recordGameResult({ eventId: '129', won: true }, 1).progress.wins,
    ).toBe(1);
  });

  test('unkeyed callbacks reuse the same result object without merging separate rounds', () => {
    const win = { won: true };
    recordGameResult(win, 1);
    expect(recordGameResult(win, 1).progress.wins).toBe(1);
    expect(recordGameResult({ ...win }, 1).progress.wins).toBe(2);
  });

  test('quota failure rolls back both the unlock and its ID, retry saves before notifying', () => {
    const result = { eventId: 'retry', won: true };
    const previous = recordGameVisit('tetris', 1).progress;
    events.length = 0;
    const write = localStorage.setItem;
    const error = new DOMException('Full', 'QuotaExceededError');
    localStorage.setItem = () => {
      throw error;
    };
    const failed = recordGameResult(result, 1);
    expect(failed).toEqual({
      progress: previous,
      persisted: false,
      error,
      newlyUnlocked: [],
    });
    expect(readGameProgress(1)).toEqual(previous);
    expect(events).toEqual([]);

    localStorage.setItem = (key, value) => {
      write(key, value);
      events.push('saved');
    };
    expect(recordGameResult(result, 1).persisted).toBe(true);
    expect(recordGameResult(result, 1).newlyUnlocked).toEqual([]);
    expect(events).toEqual(['saved', 'progress', 'first_win']);
    expect(readGameProgress(1).wins).toBe(1);
  });

  test('unreadable or incompatible data never overwrites a saved record', () => {
    const key = 'game-meta-progress:v1:1';
    for (const raw of ['{', '{"version":2,"wins":23}']) {
      store.set(key, raw);
      expect(readGameProgress(1).wins).toBe(0);
      expect(recordGameResult({ won: true }, 1).persisted).toBe(false);
      expect(store.get(key)).toBe(raw);
    }
    localStorage.getItem = () => {
      throw new Error('Denied');
    };
    expect(recordGameResult({ won: true }, 1).persisted).toBe(false);
    expect(events).toEqual([]);
  });

  test('legacy records keep valid counts and discard invalid counters', () => {
    store.set(
      'game-meta-progress:v1:1',
      JSON.stringify({
        wins: 4,
        winStreak: '2',
        bestWinStreak: 3,
        bigWins: -1,
        jackpots: 0.5,
      }),
    );
    const { progress } = recordGameResult({ won: true }, 1);
    expect(progress).toMatchObject({
      wins: 5,
      winStreak: 1,
      bestWinStreak: 3,
      bigWins: 0,
      jackpots: 0,
    });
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

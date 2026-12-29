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

import { getArenaRank } from '../sect/text';

// Descending public fields in wendaoPersonalBoard and ListSectAlliances.
// The remaining tie breakers (timestamp and/or ID) aren't sprint goals.
const METRICS = {
  realm: ['realm', 'layer', 'steps'],
  gear: ['score', 'realm', 'layer'],
  tower: ['best_floor', 'week_floor', 'realm'],
  rift: ['score', 'floors'],
  tribulation: ['best_tribulation', 'best_floors', 'earned'],
  arena: ['rating'],
  alliance: ['level', 'members'],
};
const LIMIT = 20;
const DAY = 86400;
const count = (n) => Number.isSafeInteger(n) && n >= 0;
const record = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// Multiple targets share the viewer's scores. Cache failed reads too, even
// when a malformed snapshot aliases two objects.
function snapshotReader() {
  const cache = new WeakMap();
  return (source, key) => {
    if (!source || typeof source !== 'object') return undefined;
    let fields = cache.get(source);
    if (!fields) {
      fields = new Map();
      cache.set(source, fields);
    }
    if (!fields.has(key)) {
      try {
        fields.set(key, Object.hasOwn(source, key) ? source[key] : undefined);
      } catch {
        fields.set(key, null);
      }
    }
    return fields.get(key);
  };
}

function scoreGap(read, board, mine, target) {
  if (!mine || !target) return null;
  for (const field of METRICS[board]) {
    const a = read(mine, field);
    const b = read(target, field);
    if (!count(a) || !count(b) || b < a) return null;
    if (b > a) return { field, difference: b - a };
  }
  return { field: 'tie', difference: 0 };
}

// WeeklyView and StarTowerView share the server's WeekEnd. A carried-over
// trial may have ends = 0. The rankings response itself has no reset time.
function settlement(read, hero) {
  if (!record(hero)) return null;
  const now = read(hero, 'now');
  if (!count(now) || !now) return null;
  for (const key of ['weekly', 'tower']) {
    const view = read(hero, key);
    if (!record(view)) continue;
    const ends = read(view, 'ends');
    // Allow for the server's local daylight saving change.
    if (count(ends) && ends > 0 && ends - now <= 7 * DAY + 3600) {
      return { now, closing: ends - DAY, ends };
    }
  }
  return null;
}

// Board responses have no calendar. Anchor the cache to the server's
// Monday when available, otherwise use Monday 00:00 UTC.
export function rankingsWeekIndex(week, seconds) {
  const now = count(seconds) ? Math.max(week?.now ?? 0, seconds) : week?.now;
  if (!now) return null;
  const monday = week?.ends ?? -3 * DAY;
  return (
    Math.round((monday + 3 * DAY) / (7 * DAY)) +
    Math.floor((now - monday) / (7 * DAY))
  );
}

export function readRankingsWeek(hero) {
  try {
    return settlement(snapshotReader(), hero);
  } catch {
    return null;
  }
}

export function rankingsWeekWindow(week, clock) {
  if (!week) return 'unknown';
  const time = count(clock) ? Math.max(week.now, clock) : week.now;
  if (time >= week.ends) return 'closed';
  return time >= week.closing ? 'closing' : 'open';
}

export function deriveRankingsAdvisor(data, board, hero) {
  if (typeof board !== 'string' || !Object.hasOwn(METRICS, board)) return null;
  const read = snapshotReader();
  try {
    if (!record(data)) return null;
    const requested = read(data, 'board');
    if (requested !== undefined && requested !== board) return null;
    const rows = read(data, board);
    if (!Array.isArray(rows)) return null;
    const length = read(rows, 'length');
    if (!count(length) || length > LIMIT) return null;

    const alliance = board === 'alliance';
    const me = read(data, 'me');
    const legacy = me === undefined;
    const summary = legacy ? read(data, 'my_ranks') : me;
    if (summary !== undefined && !record(summary)) return null;
    const userId = legacy ? read(data, 'self') : read(me, 'user_id');
    const id = alliance ? read(summary, 'alliance_id') : userId;
    // Legacy my_ranks has an alliance_id but no alliance position.
    const reported =
      legacy && alliance ? undefined : read(summary, legacy ? board : 'rank');
    if (id !== undefined && (!count(id) || (!alliance && !id))) return null;
    if (reported !== undefined && !count(reported)) return null;

    const byRank = new Map();
    const seen = new Set();
    let mine;
    let position;
    for (let index = 0; index < length; index++) {
      const row = read(rows, index);
      if (!record(row)) return null;
      const rowId = read(row, alliance ? 'id' : 'user_id');
      const rank = read(row, 'rank');
      if (!count(rowId) || !rowId || seen.has(rowId)) return null;
      if (!count(rank) || !rank || rank > LIMIT || byRank.has(rank))
        return null;
      seen.add(rowId);
      byRank.set(rank, row);
      if (rowId === id) {
        mine = row;
        position = rank;
      }
    }

    // Never borrow another player's score from a reported rank. Personal
    // rankings may extend past the visible rows, alliance ranks do not.
    if (mine && reported !== undefined && reported !== position) return null;
    if (!mine && reported && (alliance || reported <= LIMIT)) return null;
    const rank = position ?? reported ?? 0;
    const week = settlement(read, hero);
    if (alliance && !id && record(summary)) {
      return { status: 'unaffiliated', rank, targets: [], week };
    }
    if (!length && !rank) return { status: 'empty', rank, targets: [], week };
    if (!id) return null;
    if (!rank) {
      if (!alliance && reported === undefined) return null;
      return {
        status: alliance ? 'outside' : 'unranked',
        rank,
        targets: [],
        week,
      };
    }

    const nextTier = [LIMIT, 10, 3, 1].find((place) => place < rank);
    const targets = [];
    for (const place of new Set([rank - 1, nextTier, 10, 1])) {
      if (!place || place >= rank) continue;
      targets.push({
        rank: place,
        places: rank - place,
        gap: scoreGap(read, board, mine, byRank.get(place)),
      });
    }
    let tierGap = null;
    if (board === 'arena' && mine) {
      const rating = read(mine, 'rating');
      if (count(rating)) {
        const { next } = getArenaRank(rating);
        if (next > rating) tierGap = next - rating;
      }
    }
    return { status: 'ranked', rank, targets, week, tierGap };
  } catch {
    // Even Array.isArray can throw on a revoked proxy.
    return null;
  }
}

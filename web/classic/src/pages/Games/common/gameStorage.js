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

const boundedPuzzleKey =
  /^(?:battleship|dominosa|fillomino|galaxies|slant|starbattle):v1:|^game-replay:v1:\d+:(?:battleship|dominosa|fillomino|galaxies|slant|starbattle):/;

// 浏览器拒绝存储或配额用完时，游戏继续运行；调用方负责提示无法刷新恢复。
export function readGameStorage(
  key,
  maxLength = Infinity,
  storage = () => localStorage,
) {
  if (typeof maxLength === 'function') {
    storage = maxLength;
    maxLength = Infinity;
  }
  const limit =
    maxLength === Infinity && boundedPuzzleKey.test(key)
      ? PUZZLE_STORAGE_LIMIT
      : maxLength;
  try {
    const raw = storage().getItem(key);
    if (raw?.length > limit) throw new SyntaxError('Oversized game data');
    const value = raw === null ? null : JSON.parse(raw);
    if (
      raw !== null &&
      (key.startsWith('dominosa:v1:') ||
        key.startsWith('galaxies:v1:') ||
        key.startsWith('slant:v1:') ||
        /^game-replay:v1:\d+:galaxies:/.test(key)) &&
      (!value || JSON.stringify(value) !== raw)
    ) {
      throw new SyntaxError('Invalid puzzle record');
    }
    // Only the bounded puzzle reads need the original bytes to recognize
    // a replacement while a request is in flight.
    return maxLength === Infinity
      ? { ok: true, value }
      : { ok: true, value, raw };
  } catch (error) {
    return { ok: false, value: null, error };
  }
}

export function writeGameStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

export function removeGameStorage(key) {
  try {
    localStorage.removeItem(key);
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

// The largest 10×10 draft and replay each fit in 512 characters.
export const PUZZLE_STORAGE_LIMIT = 2048;
export const REPLAY_TTL_MS = 2 * 60 * 60 * 1000;

// Both the lobby and the game page read these records. Validate before
// sorting or comparing timestamps, which can otherwise coerce arbitrary JSON.
function readReplayRecord(target, key, userId, game, now) {
  // A storage access error is not evidence of a corrupt record.
  const raw = target.getItem(key);
  if (raw === null) return null;
  const puzzle =
    game === 'battleship' ||
    game === 'dominosa' ||
    game === 'fillomino' ||
    game === 'galaxies' ||
    game === 'slant' ||
    game === 'starbattle';
  let record;
  if (!puzzle || raw.length <= PUZZLE_STORAGE_LIMIT) {
    try {
      record = JSON.parse(raw);
      // As with drafts, reject duplicate keys and noncanonical numbers
      // before a locally edited partition can enter the recovery queue.
      if (
        (game === 'galaxies' || game === 'slant') &&
        JSON.stringify(record) !== raw
      )
        record = null;
    } catch {
      record = null;
    }
  }
  if (
    record?.version === 1 &&
    record.userId === userId &&
    game &&
    record.game === game &&
    Number.isSafeInteger(record.sessionId) &&
    record.sessionId > 0 &&
    key === `game-replay:v1:${userId}:${game}:${record.sessionId}` &&
    record.payload?.session_id === record.sessionId &&
    Number.isFinite(record.savedAt) &&
    Number.isFinite(record.startedAt) &&
    record.expiresAt === record.startedAt + REPLAY_TTL_MS &&
    record.expiresAt > now &&
    (!puzzle ||
      (Object.keys(record).length === 8 &&
        Number.isSafeInteger(record.startedAt) &&
        Number.isSafeInteger(record.savedAt) &&
        record.startedAt <= now &&
        (game !== 'galaxies' ||
          (record.startedAt >= 0 && record.savedAt >= record.startedAt)) &&
        record.savedAt <= now))
  )
    return record;
  if (target.getItem(key) === raw) target.removeItem(key);
  return null;
}

// 每个账户、游戏、会话单独保存。storage 可注入，验证不会接触玩家数据。
export function createReplayStore(storage, userId, game, now = Date.now) {
  const prefix = `game-replay:v1:${userId}:${game}:`;
  const memory = new Map();
  const removed = new Set();
  const volatile =
    game === 'dominosa' || game === 'galaxies' || game === 'slant'
      ? new Set()
      : null;
  const validOwner = Number.isSafeInteger(userId) && userId > 0;
  return {
    save(payload, startedAt, memoryOnly = false, includeRaw = false) {
      if (
        !validOwner ||
        !Number.isSafeInteger(payload?.session_id) ||
        payload.session_id <= 0 ||
        !Number.isFinite(startedAt)
      ) {
        return { ok: false };
      }
      const record = {
        version: 1,
        userId,
        game,
        sessionId: payload.session_id,
        startedAt,
        expiresAt: startedAt + REPLAY_TTL_MS,
        savedAt: now(),
        payload,
      };
      try {
        const serialized = JSON.stringify(record);
        if (
          game === 'galaxies' &&
          (serialized.length > PUZZLE_STORAGE_LIMIT ||
            !Number.isSafeInteger(startedAt) ||
            startedAt < 0 ||
            !Number.isSafeInteger(record.savedAt) ||
            record.savedAt < startedAt ||
            record.savedAt >= record.expiresAt)
        )
          return { ok: false };
        memory.set(record.sessionId, JSON.parse(serialized));
        removed.delete(record.sessionId);
        volatile?.add(record.sessionId);
        if (memoryOnly) return { ok: false };
        storage().setItem(prefix + record.sessionId, serialized);
        volatile?.delete(record.sessionId);
        // A read after setItem could already see another tab's record.
        return includeRaw ? { ok: true, raw: serialized } : { ok: true };
      } catch (error) {
        return { ok: false, error };
      }
    },
    list() {
      let ok = validOwner;
      if (!validOwner) return { ok: false, value: [] };
      try {
        const target = storage();
        const keys = Array.from({ length: target.length }, (_, index) =>
          target.key(index),
        );
        const missing = volatile && new Set(memory.keys());
        for (const key of keys) {
          if (!key?.startsWith(prefix)) continue;
          const record = readReplayRecord(target, key, userId, game, now());
          if (!record) continue;
          missing?.delete(record.sessionId);
          const previous = memory.get(record.sessionId);
          const useDisk = volatile
            ? !volatile.has(record.sessionId)
            : !previous || previous.savedAt < record.savedAt;
          if (!removed.has(record.sessionId) && useDisk)
            memory.set(record.sessionId, record);
        }
        if (missing) {
          for (const id of missing) {
            if (!volatile.has(id)) memory.delete(id);
          }
        }
      } catch {
        ok = false;
      }
      for (const [id, record] of memory) {
        if (record.expiresAt <= now()) {
          memory.delete(id);
          volatile?.delete(id);
        }
      }
      return {
        ok,
        value: [...memory.values()].sort((a, b) => a.savedAt - b.savedAt),
      };
    },
    // A different tab replaced or removed one record. Keep unrelated
    // memory-only replays, including saves made while storage was full.
    forget(sessionId) {
      memory.delete(sessionId);
      volatile?.delete(sessionId);
      removed.delete(sessionId);
    },
    remove(sessionId) {
      memory.delete(sessionId);
      volatile?.delete(sessionId);
      removed.add(sessionId);
      try {
        storage().removeItem(prefix + sessionId);
        if (volatile) removed.delete(sessionId);
        return { ok: true };
      } catch (error) {
        return { ok: false, error };
      }
    },
  };
}

// 供游戏中心首页汇总当前登录账号在本设备上尚未提交结算的街机录像，严格按 userId 隔离，不读取其他账号记录。
export function listUserPendingReplays(storage, userId, now = Date.now) {
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    return { ok: true, value: [] };
  }
  const userPrefix = `game-replay:v1:${userId}:`;
  const records = [];
  let ok = true;
  try {
    const target = storage();
    const keys = Array.from({ length: target.length }, (_, index) =>
      target.key(index),
    );
    for (const key of keys) {
      if (!key?.startsWith(userPrefix)) continue;
      const game = key.slice(userPrefix.length, key.lastIndexOf(':'));
      const record = readReplayRecord(target, key, userId, game, now());
      if (record) records.push(record);
    }
  } catch {
    ok = false;
  }
  records.sort((a, b) => a.savedAt - b.savedAt);
  return { ok, value: records };
}

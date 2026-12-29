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

import { accountId } from '../../../helpers/data';

export function gameContextUserId(context) {
  try {
    return accountId(context?.[0]?.user);
  } catch {
    return null;
  }
}

// Strict puzzles compare the canonical serialized replay across tabs.
export const strictPuzzle = (game) =>
  game === 'galaxies' ||
  game === 'heyawake' ||
  game === 'kurodoko' ||
  game === 'yajilin' ||
  game === 'thermometers' ||
  game === 'numberlink' ||
  game === 'tapa' ||
  game === 'hidato' ||
  game === 'norinori' ||
  game === 'lits' ||
  game === 'stitches' ||
  game === 'kakurasu' ||
  game === 'kropki' ||
  game === 'creek' ||
  game === 'ripple' ||
  game === 'yinyang' ||
  game === 'shingoki' ||
  game === 'nurimisaki' ||
  game === 'countryroad' ||
  game === 'corral' ||
  game === 'snakegrid' ||
  game === 'shimaguni' ||
  game === 'tatamibari' ||
  game === 'mochikoro' ||
  game === 'chocobanana' ||
  game === 'midloop' ||
  game === 'doubleback' ||
  game === 'moonsun' ||
  game === 'fivecells' ||
  game === 'sashigane' ||
  game === 'geradeweg' ||
  game === 'dosunfuwari' ||
  game === 'hotaru' ||
  game === 'tilepaint' ||
  game === 'tasquare' ||
  game === 'lookair' ||
  game === 'kuroshiro' ||
  game === 'reflectlink' ||
  game === 'fillmat' ||
  game === 'kuroshuto' ||
  game === 'pentominous' ||
  game === 'regionalyajilin' ||
  game === 'killer' ||
  game === 'sandwich' ||
  game === 'antiknight' ||
  game === 'fourwinds' ||
  game === 'renban' ||
  game === 'lighthouses' ||
  game === 'herugolf' ||
  game === 'nuribou' ||
  game === 'aqre' ||
  game === 'nurimaze' ||
  game === 'easyasabc' ||
  game === 'castlewall' ||
  game === 'dbchoco' ||
  game === 'aquapelago' ||
  game === 'yajikazu' ||
  game === 'tetrominous' ||
  game === 'suguru' ||
  game === 'nanro' ||
  game === 'kurotto' ||
  game === 'compass' ||
  game === 'tracks' ||
  game === 'undead' ||
  game === 'statuepark' ||
  game === 'chocona' ||
  game === 'balanceloop';

const boundedPuzzleKey =
  /^(?:statuepark|aquapelago|balanceloop|battleship|castlewall|chocona|compass|corral|countryroad|creek|dominosa|easyasabc|fillomino|galaxies|heyawake|hidato|kakurasu|kropki|kurodoko|kurotto|lits|norinori|numberlink|nurimisaki|ripple|shakashaka|shikaku|slant|starbattle|shingoki|snakegrid|shimaguni|tatamibari|mochikoro|chocobanana|nurimaze|nanro|doubleback|moonsun|fivecells|sashigane|geradeweg|dosunfuwari|hotaru|tilepaint|tasquare|lookair|kuroshiro|reflectlink|fillmat|kuroshuto|pentominous|regionalyajilin|killer|sandwich|antiknight|fourwinds|renban|lighthouses|herugolf|midloop|nuribou|aqre|stitches|suguru|tapa|tetrominous|thermometers|tracks|undead|yajikazu|yajilin|yinyang):v1:|^game-replay:v1:\d+:(?:statuepark|aquapelago|balanceloop|battleship|castlewall|chocona|compass|corral|countryroad|creek|dominosa|easyasabc|fillomino|galaxies|heyawake|hidato|kakurasu|kropki|kurodoko|kurotto|lits|norinori|numberlink|nurimisaki|ripple|shakashaka|shikaku|slant|starbattle|shingoki|snakegrid|shimaguni|tatamibari|mochikoro|chocobanana|nurimaze|nanro|doubleback|moonsun|fivecells|sashigane|geradeweg|dosunfuwari|hotaru|tilepaint|tasquare|lookair|kuroshiro|reflectlink|fillmat|kuroshuto|pentominous|regionalyajilin|killer|sandwich|antiknight|fourwinds|renban|lighthouses|herugolf|midloop|nuribou|aqre|stitches|suguru|tapa|tetrominous|thermometers|tracks|undead|yajikazu|yajilin|yinyang):/;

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
  const limit = boundedPuzzleKey.test(key)
    ? Math.min(maxLength, PUZZLE_STORAGE_LIMIT)
    : maxLength;
  try {
    const raw = storage().getItem(key);
    if (raw?.length > limit) throw new SyntaxError('Oversized game data');
    const value = raw === null ? null : JSON.parse(raw);
    if (
      raw !== null &&
      (key.startsWith('dominosa:v1:') ||
        /^(?:statuepark|aquapelago|balanceloop|castlewall|chocona|compass|corral|countryroad|creek|easyasabc|galaxies|heyawake|hidato|kakurasu|kropki|kurodoko|kurotto|lits|norinori|numberlink|nurimisaki|ripple|slant|shingoki|snakegrid|shimaguni|tatamibari|mochikoro|chocobanana|nurimaze|nanro|doubleback|moonsun|fivecells|sashigane|geradeweg|dosunfuwari|hotaru|tilepaint|tasquare|lookair|kuroshiro|reflectlink|fillmat|kuroshuto|pentominous|regionalyajilin|killer|sandwich|antiknight|fourwinds|renban|lighthouses|herugolf|midloop|nuribou|aqre|stitches|suguru|tapa|tetrominous|thermometers|tracks|undead|yajikazu|yajilin|yinyang):v1:/.test(key) ||
        /^game-replay:v1:\d+:(?:statuepark|aquapelago|balanceloop|castlewall|chocona|compass|corral|countryroad|creek|easyasabc|galaxies|heyawake|hidato|kakurasu|kropki|kurodoko|kurotto|lits|norinori|numberlink|nurimisaki|ripple|shingoki|snakegrid|shimaguni|tatamibari|mochikoro|chocobanana|nurimaze|nanro|doubleback|moonsun|fivecells|sashigane|geradeweg|dosunfuwari|hotaru|tilepaint|tasquare|lookair|kuroshiro|reflectlink|fillmat|kuroshuto|pentominous|regionalyajilin|killer|sandwich|antiknight|fourwinds|renban|lighthouses|herugolf|midloop|nuribou|aqre|stitches|suguru|tapa|tetrominous|thermometers|tracks|undead|yajikazu|yajilin|yinyang):/.test(key)) &&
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

// Bound puzzle records before parsing, including a 10×10 Shikaku draft with 50 rectangles.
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
    strictPuzzle(game) ||
    game === 'shakashaka' ||
    game === 'shikaku' ||
    game === 'slant' ||
    game === 'starbattle';
  let record;
  if (!puzzle || raw.length <= PUZZLE_STORAGE_LIMIT) {
    try {
      record = JSON.parse(raw);
      // As with drafts, reject duplicate keys and noncanonical numbers
      // before a locally edited partition can enter the recovery queue.
      if (
        (strictPuzzle(game) || game === 'slant') &&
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
    Number.isSafeInteger(record.savedAt) &&
    record.savedAt > 0 &&
    Number.isSafeInteger(record.startedAt) &&
    record.startedAt > 0 &&
    record.startedAt <= now &&
    Number.isSafeInteger(record.expiresAt) &&
    record.expiresAt === record.startedAt + REPLAY_TTL_MS &&
    record.expiresAt > now &&
    (!puzzle ||
      (Object.keys(record).length === 8 &&
        Number.isSafeInteger(record.startedAt) &&
        Number.isSafeInteger(record.savedAt) &&
        record.startedAt <= now &&
        (!strictPuzzle(game) ||
          (record.startedAt >= 0 &&
            Number.isSafeInteger(record.expiresAt) &&
            record.savedAt >= record.startedAt)) &&
        record.savedAt <= now))
  )
    return { record, raw };
  if (target.getItem(key) === raw) target.removeItem(key);
  return null;
}

// 每个账户、游戏、会话单独保存。storage 可注入，验证不会接触玩家数据。
export function createReplayStore(storage, userId, game, now = Date.now) {
  const prefix = `game-replay:v1:${userId}:${game}:`;
  const memory = new Map();
  // Keep the exact bytes observed for each in-memory record. A late receipt
  // may only remove the record it submitted, never a replacement from another
  // tab with the same session id.
  const observedRaw = new Map();
  // A record saved by this store belongs to the in-flight request that
  // created it. Keep that ownership token even if list() later observes a
  // replacement from another tab.
  const ownedRaw = new Map();
  const removed = new Set();
  const volatile =
    game === 'dominosa' || strictPuzzle(game) || game === 'slant'
      ? new Set()
      : null;
  const validOwner = Number.isSafeInteger(userId) && userId > 0;
  return {
    save(payload, startedAt, memoryOnly = false, includeRaw = false) {
      const savedAt = now();
      if (
        !validOwner ||
        !Number.isSafeInteger(payload?.session_id) ||
        payload.session_id <= 0 ||
        !Number.isSafeInteger(startedAt) ||
        startedAt <= 0 ||
        !Number.isSafeInteger(savedAt) ||
        savedAt <= 0 ||
        !Number.isSafeInteger(startedAt + REPLAY_TTL_MS)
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
        savedAt,
        payload,
      };
      try {
        const serialized = JSON.stringify(record);
        if (
          strictPuzzle(game) &&
          (serialized.length > PUZZLE_STORAGE_LIMIT ||
            !Number.isSafeInteger(startedAt) ||
            startedAt < 0 ||
            !Number.isSafeInteger(record.expiresAt) ||
            !Number.isSafeInteger(record.savedAt) ||
            record.savedAt < startedAt ||
            record.savedAt >= record.expiresAt)
        )
          return { ok: false };
        memory.set(record.sessionId, JSON.parse(serialized));
        observedRaw.set(record.sessionId, memoryOnly ? null : serialized);
        ownedRaw.set(record.sessionId, memoryOnly ? null : serialized);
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
      const current = now();
      try {
        const target = storage();
        const keys = Array.from({ length: target.length }, (_, index) =>
          target.key(index),
        );
        const missing = volatile && new Set(memory.keys());
        for (const key of keys) {
          if (!key?.startsWith(prefix)) continue;
          const entry = readReplayRecord(target, key, userId, game, current);
          if (!entry) continue;
          const { record, raw } = entry;
          missing?.delete(record.sessionId);
          const previous = memory.get(record.sessionId);
          const useDisk = volatile
            ? !volatile.has(record.sessionId)
            : !previous || previous.savedAt < record.savedAt;
          if (!removed.has(record.sessionId) && useDisk) {
            memory.set(record.sessionId, record);
            observedRaw.set(record.sessionId, raw);
          }
        }
        if (missing) {
          for (const id of missing) {
            if (!volatile.has(id)) memory.delete(id);
            if (!volatile?.has(id)) {
              observedRaw.delete(id);
              ownedRaw.delete(id);
            }
          }
        }
      } catch {
        ok = false;
      }
      for (const [id, record] of memory) {
        if (record.expiresAt <= current) {
          memory.delete(id);
          observedRaw.delete(id);
          ownedRaw.delete(id);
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
      observedRaw.delete(sessionId);
      ownedRaw.delete(sessionId);
      volatile?.delete(sessionId);
      removed.delete(sessionId);
    },
    remove(sessionId, expectedPayload) {
      const expected = ownedRaw.has(sessionId)
        ? ownedRaw.get(sessionId)
        : observedRaw.get(sessionId);
      try {
        const target = storage();
        const key = prefix + sessionId;
        const current = target.getItem(key);
        if (expectedPayload !== undefined && current != null) {
          let matches = false;
          try {
            const record = JSON.parse(current);
            matches =
              JSON.stringify(record?.payload) ===
              JSON.stringify(expectedPayload);
          } catch {
            matches = false;
          }
          if (!matches) {
            memory.delete(sessionId);
            observedRaw.delete(sessionId);
            ownedRaw.delete(sessionId);
            volatile?.delete(sessionId);
            removed.delete(sessionId);
            return { ok: true };
          }
        }
        // When this store observed or saved exact bytes, only remove matching
        // bytes so another tab's replacement is preserved. A null snapshot is
        // the deliberate memory-only case. A freshly created store has no
        // prior snapshot and relies on expectedPayload matching above.
        if (expected !== undefined && current === expected) {
          target.removeItem(key);
          if (volatile) removed.delete(sessionId);
          else removed.add(sessionId);
        } else if (expected === null && current == null) {
          if (volatile) removed.delete(sessionId);
          else removed.add(sessionId);
        } else if (expected !== undefined && current !== expected) {
          // The replacement belongs to another writer. Forget the stale
          // in-memory record and let the next list() adopt the new bytes.
          removed.delete(sessionId);
        } else if (expected === undefined) {
          target.removeItem(key);
          if (volatile) removed.delete(sessionId);
          else removed.add(sessionId);
        }
        memory.delete(sessionId);
        observedRaw.delete(sessionId);
        ownedRaw.delete(sessionId);
        volatile?.delete(sessionId);
        return { ok: true };
      } catch (error) {
        memory.delete(sessionId);
        observedRaw.delete(sessionId);
        ownedRaw.delete(sessionId);
        volatile?.delete(sessionId);
        removed.add(sessionId);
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
  const current = now();
  try {
    const target = storage();
    const keys = Array.from({ length: target.length }, (_, index) =>
      target.key(index),
    );
    for (const key of keys) {
      if (!key?.startsWith(userPrefix)) continue;
      const game = key.slice(userPrefix.length, key.lastIndexOf(':'));
      const entry = readReplayRecord(target, key, userId, game, current);
      if (entry) records.push(entry.record);
    }
  } catch {
    ok = false;
  }
  records.sort((a, b) => a.savedAt - b.savedAt);
  return { ok, value: records };
}

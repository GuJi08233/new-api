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

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  PUZZLE_STORAGE_LIMIT,
  createReplayStore,
  readGameStorage,
  strictPuzzle,
  removeGameStorage,
  writeGameStorage,
} from './gameStorage';

export function useMounted() {
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

const browserStorage = () => localStorage;

export function usePuzzleStorage(
  userId,
  game,
  parseDraft,
  validReplay,
  {
    read = readGameStorage,
    write = writeGameStorage,
    remove = removeGameStorage,
    storage = browserStorage,
    events = globalThis.window,
    locks,
    getUserId,
  } = {},
) {
  if (!Number.isSafeInteger(userId) || userId <= 0) userId = 0;
  const key = `${game}:v1:${userId}`;
  const prefix = `game-replay:v1:${userId}:${game}:`;
  const newScope = () => {
    const owner = userId > 0;
    const result = owner
      ? read(key, PUZZLE_STORAGE_LIMIT)
      : { ok: false, value: null };
    const snapshot = parseDraft(result.value);
    return {
      key,
      owner,
      snapshot,
      readable: result.ok && (result.value === null || !!snapshot),
      unsaved: null,
      memoryReplay: null,
      active: null,
      activeReplayRaw: null,
      version: 0,
      mounted: false,
      store: { current: createReplayStore(storage, userId, game) },
    };
  };
  const [scope, setScope] = useState(newScope);
  const [warning, setWarning] = useState(!scope.readable);
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState([]);
  // Reset synchronously on account changes. Old callbacks and queued locks
  // retain their retired scope and cannot act on the next account.
  if (scope.key !== key) {
    const next = newScope();
    setScope(next);
    setWarning(!next.readable);
    setPending([]);
    setRevision(0);
  }
  useLayoutEffect(() => {
    scope.mounted = true;
    return () => {
      scope.mounted = false;
    };
  }, [scope]);

  const current = useCallback(
    () =>
      scope.mounted &&
      scope.owner &&
      scope.version === revision &&
      (!getUserId || getUserId() === userId),
    [scope, revision, getUserId, userId],
  );
  const invalidate = useCallback(() => {
    if (!current()) return;
    scope.active = null;
    scope.unsaved = null;
    setRevision(++scope.version);
  }, [current, scope]);

  const unchanged = useCallback(() => {
    if (!current()) return false;
    const result = read(key, PUZZLE_STORAGE_LIMIT);
    // Malformed JSON can be replaced. Access failures must never authorize
    // overwriting or removing data we have not seen.
    scope.readable = result.ok || result.error instanceof SyntaxError;
    if (!scope.readable) {
      setWarning(true);
      return true;
    }
    const next = parseDraft(result.value);
    if (!result.ok || (result.value !== null && !next)) setWarning(true);
    if (JSON.stringify(scope.snapshot) === JSON.stringify(next)) return true;
    const sameRound = next?.session_id === scope.snapshot?.session_id;
    scope.snapshot = next;
    if (sameRound && !scope.active) {
      scope.unsaved = null;
      return true;
    }
    invalidate();
    return false;
  }, [current, key, read, scope, invalidate, parseDraft]);

  const { store } = scope;
  const refresh = useCallback(() => {
    if (!current()) return false;
    const loaded = store.current.list();
    if (!loaded.ok) setWarning(true);
    const records = loaded.value.filter((record) => {
      if (!validReplay(record.payload)) {
        const disk = read(prefix + record.sessionId, PUZZLE_STORAGE_LIMIT);
        if (disk.ok && !validReplay(disk.value?.payload))
          store.current.remove(record.sessionId);
        else store.current.forget(record.sessionId);
        setWarning(true);
        return false;
      }
      return record.sessionId !== scope.active;
    });
    setPending(records);
    return records.length > 0;
  }, [current, prefix, read, scope, store, validReplay]);

  useEffect(() => {
    if (!current()) return;
    const sync = (event) => {
      if (!current()) return;
      try {
        if (event.storageArea && event.storageArea !== storage()) return;
      } catch {
        setWarning(true);
        return;
      }
      if (event.key === null) {
        store.current = createReplayStore(storage, userId, game);
        scope.memoryReplay = null;
        unchanged();
        invalidate();
      } else if (event.key === key) {
        unchanged();
        return;
      } else if (event.key?.startsWith(prefix)) {
        const id = Number(event.key.slice(prefix.length));
        if (!Number.isSafeInteger(id) || id <= 0 || event.key !== prefix + id)
          return;
        store.current.forget(id);
        if (scope.memoryReplay === id) scope.memoryReplay = null;
        if (scope.active === id) invalidate();
      } else return;
      refresh();
    };
    events?.addEventListener('storage', sync);
    unchanged();
    refresh();
    return () => events?.removeEventListener('storage', sync);
  }, [
    events,
    current,
    key,
    prefix,
    unchanged,
    invalidate,
    refresh,
    scope,
    store,
    storage,
    userId,
    game,
  ]);

  // Serialize the comparisons and mutations, never the HTTP request.
  const persist = useCallback(
    (commit) => {
      if (!current()) return null;
      let manager = locks;
      if (manager === undefined) {
        try {
          manager = globalThis.navigator?.locks;
        } catch {
          // Even reading the getter can be denied in restricted frames.
          setWarning(true);
        }
      }
      if (!manager) return commit();
      let started = false;
      const denied = () => {
        if (!current()) return null;
        setWarning(true);
        // Some browsers expose Web Locks but reject access in private
        // contexts. Fall back to the same snapshot check as without locks.
        return started ? null : commit();
      };
      try {
        return manager
          .request(key, () => {
            started = true;
            return current() ? commit() : null;
          })
          .catch(denied);
      } catch {
        return denied();
      }
    },
    [key, locks, current],
  );

  const save = useCallback(
    (id, marks) => {
      if (!current() || scope.active !== id) return;
      const next = parseDraft({ session_id: id, marks });
      if (!next) return;
      scope.unsaved = next;
      persist(() => {
        if (!unchanged() || scope.unsaved !== next) return;
        // A submission queued behind this save already holds `next`.
        // Adopt that same snapshot even when the bytes need no rewrite.
        if (
          JSON.stringify(scope.snapshot) === JSON.stringify(next) ||
          (scope.readable && write(key, next).ok)
        ) {
          scope.snapshot = next;
          scope.unsaved = null;
        } else setWarning(true);
      });
    },
    [current, key, parseDraft, scope, write, unchanged, persist],
  );

  const retireRound = (id) => {
    if (scope.active === id) scope.active = null;
    if (scope.unsaved?.session_id === id) scope.unsaved = null;
  };
  const removeDraft = (id, saved) => {
    if (!scope.readable || saved?.session_id !== id || saved !== scope.snapshot)
      return;
    if (remove(key).ok) scope.snapshot = null;
    else setWarning(true);
  };

  return {
    pending,
    warning,
    revision,
    unchanged,
    refresh,
    save,
    store,
    beginReplay: (payload, recovering) => {
      // A queued autosave may succeed or fail before the replay gets the
      // lock. Only the original disk snapshot or that save belongs to us.
      const diskDraft = scope.snapshot;
      const submittedDraft = scope.unsaved ?? diskDraft;
      const id = payload?.session_id;
      // Capture the record the player chose before waiting for a Web Lock.
      // An in-memory attempt has no claim on a later copy on disk, even
      // when another tab submitted exactly the same solution.
      const strict = strictPuzzle(game);
      const expected =
        !strict || !recovering || scope.memoryReplay === id
          ? null
          : scope.active === id
            ? scope.activeReplayRaw
            : JSON.stringify(pending.find((r) => r.sessionId === id));
      return persist(() => {
        if (!unchanged() || !validReplay(payload)) return null;
        const replayKey = prefix + id;
        const before = read(replayKey, PUZZLE_STORAGE_LIMIT);
        const other = before.value?.payload;
        const present = validReplay(other);
        // The other tab may have resolved this pending result before our
        // lock was granted. A failed local write is the only exception.
        const missing =
          recovering && before.ok && scope.memoryReplay !== id && !present;
        const replaced =
          strict &&
          ((recovering && before.error instanceof SyntaxError) ||
            (before.ok && expected !== before.raw));
        // Both payloads have passed the game's strict, bounded schema.
        // Compare every field independently of JSON property order.
        const conflict =
          present &&
          Object.keys(payload).some(
            (field) =>
              JSON.stringify(other[field]) !== JSON.stringify(payload[field]),
          );
        if (missing || replaced || conflict) {
          store.current.forget(id);
          if (scope.memoryReplay === id) scope.memoryReplay = null;
          invalidate();
          return null;
        }
        if (!before.ok) setWarning(true);
        let saved = before;
        if (!recovering) {
          saved = store.current.save(payload, Date.now(), !before.ok, true);
          scope.memoryReplay = saved.ok ? null : id;
          if (scope.active === id) scope.activeReplayRaw = saved.raw;
          if (!saved.ok) setWarning(true);
        }
        return ({ clearDraft = false } = {}) =>
          persist(() => {
            if (!unchanged()) return false;
            const latest = read(replayKey, PUZZLE_STORAGE_LIMIT);
            if (scope.memoryReplay === id) scope.memoryReplay = null;
            if (!before.ok || !latest.ok) {
              store.current.forget(id);
              if (clearDraft) retireRound(id);
              setWarning(true);
              return true;
            }
            // A quota failure left the replay in memory. Only an empty
            // slot still belongs to this attempt when its receipt arrives.
            const savedRaw = saved.ok ? saved.raw : null;
            if (latest.raw !== savedRaw) {
              store.current.forget(id);
              invalidate();
              return false;
            }
            if (savedRaw === null) store.current.forget(id);
            else if (!store.current.remove(id).ok) setWarning(true);
            // Clear the exact draft under the same lock as the receipt.
            // While on the menu a newer draft can be adopted without remounting.
            if (clearDraft) {
              retireRound(id);
              removeDraft(
                id,
                scope.snapshot === submittedDraft ? submittedDraft : diskDraft,
              );
            }
            return true;
          });
      });
    },
    open: (id) => {
      if (!current() || !Number.isSafeInteger(id) || id <= 0) return null;
      scope.active = id;
      scope.activeReplayRaw = null;
      const draft = scope.unsaved ?? scope.snapshot;
      return draft?.session_id === id ? draft.marks : null;
    },
    leave: () => {
      if (!current()) return;
      scope.active = null;
      refresh();
    },
    clear: (id) => {
      if (!unchanged()) return;
      retireRound(id);
      const saved = scope.snapshot;
      if (saved?.session_id !== id) return;
      persist(() => {
        if (unchanged()) removeDraft(id, saved);
      });
    },
  };
}

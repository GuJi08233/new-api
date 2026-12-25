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
import { parseDraft, validReplay } from './engine';
import {
  createReplayStore,
  readGameStorage,
  removeGameStorage,
  writeGameStorage,
} from '../common/gameStorage';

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

// Compare against the last observed disk snapshot before every write. A
// delayed storage event must never let an old tab resurrect a cleared round.
function useDominosaStorageCore(
  userId,
  game,
  parseDraft,
  validReplay,
  {
    read = readGameStorage,
    write = writeGameStorage,
    remove = removeGameStorage,
    storage = () => localStorage,
    events = globalThis.window,
    locks = globalThis.navigator?.locks,
  } = {},
) {
  const mounted = useMounted();
  const key = `${game}:v1:${userId}`;
  const prefix = `game-replay:v1:${userId}:${game}:`;
  const [initial] = useState(() => {
    const result = read(key);
    const draft = parseDraft(result.value);
    return { draft, ok: result.ok && (result.value === null || !!draft) };
  });
  const snapshot = useRef(initial.draft);
  const readable = useRef(initial.ok);
  const unsaved = useRef(null);
  const active = useRef(null);
  const [warning, setWarning] = useState(!initial.ok);
  const [revision, setRevision] = useState(0);
  const version = useRef(0);
  const [pending, setPending] = useState([]);
  const store = useRef(null);
  if (!store.current) store.current = createReplayStore(storage, userId, game);

  const invalidate = useCallback(() => {
    active.current = null;
    unsaved.current = null;
    setRevision(++version.current);
  }, []);

  // The game pages key their sessions by user. Also isolate direct hook
  // consumers that change account or game without remounting.
  const owner = useRef(key);
  useLayoutEffect(() => {
    if (owner.current === key) return;
    owner.current = key;
    const result = read(key);
    snapshot.current = parseDraft(result.value);
    setWarning(!result.ok || (result.value !== null && !snapshot.current));
    store.current = createReplayStore(storage, userId, game);
    setPending([]);
    invalidate();
  }, [key, read, parseDraft, storage, userId, game, invalidate]);

  const unchanged = useCallback(() => {
    if (!mounted.current || version.current !== revision) return false;
    const result = read(key);
    // A malformed JSON document can be replaced, but when access itself
    // failed we cannot safely overwrite or remove an unseen draft.
    readable.current = result.ok || result.error instanceof SyntaxError;
    if (!readable.current) {
      setWarning(true);
      return true;
    }
    const next = parseDraft(result.value);
    if (!result.ok || (result.value !== null && !next)) setWarning(true);
    if (JSON.stringify(snapshot.current) === JSON.stringify(next)) return true;
    const sameRound = next?.session_id === snapshot.current?.session_id;
    snapshot.current = next;
    // On the menu, new notes for the same round need no server reload.
    if (sameRound && !active.current) {
      unsaved.current = null;
      return true;
    }
    invalidate();
    return false;
  }, [key, read, revision, invalidate, parseDraft, mounted]);

  const refresh = useCallback(() => {
    if (!mounted.current || version.current !== revision) return false;
    const loaded = store.current.list();
    if (!loaded.ok) setWarning(true);
    const records = loaded.value.filter((record) => {
      if (!validReplay(record.payload)) {
        const latest = read(prefix + record.sessionId);
        if (latest.ok && !validReplay(latest.value?.payload))
          store.current.remove(record.sessionId);
        setWarning(true);
        return false;
      }
      return record.sessionId !== active.current;
    });
    setPending(records);
    return records.length > 0;
  }, [validReplay, read, prefix, revision, mounted]);

  useEffect(() => {
    const sync = (event) => {
      if (event.key === key || event.key === null) unchanged();
      if (event.key !== null && !event.key?.startsWith(prefix)) return;
      if (
        active.current &&
        (event.key === null || event.key === prefix + active.current)
      )
        invalidate();
      refresh();
    };
    events?.addEventListener('storage', sync);
    unchanged();
    refresh();
    return () => events?.removeEventListener('storage', sync);
  }, [events, key, prefix, unchanged, invalidate, refresh]);

  // Web Locks serialize the read/compare/write across tabs. In contexts
  // without locks the snapshot check still protects against delayed events.
  const persist = useCallback(
    (commit) => {
      if (!mounted.current) return null;
      if (!locks) return commit();
      // A blocked Web Locks API must not disable play or retry a commit
      // that already ran. Fall back to snapshot checks on acquisition failure.
      let entered = false;
      return locks
        .request(key, () => {
          entered = true;
          return mounted.current ? commit() : null;
        })
        .catch(() => {
          if (!mounted.current) return null;
          setWarning(true);
          return entered ? null : commit();
        });
    },
    [key, locks, mounted],
  );

  const save = useCallback(
    (id, marks) => {
      if (
        !mounted.current ||
        active.current !== id ||
        version.current !== revision
      )
        return;
      const next = parseDraft({ session_id: id, marks });
      if (!next) return;
      unsaved.current = next;
      persist(() => {
        // A faster edit or a receipt may already have superseded this write.
        if (!unchanged() || unsaved.current !== next) return;
        if (JSON.stringify(snapshot.current) === JSON.stringify(next)) {
          unsaved.current = null;
          return;
        }
        if (readable.current && write(key, next).ok) {
          snapshot.current = next;
          unsaved.current = null;
        } else setWarning(true);
      });
    },
    [key, write, unchanged, persist, revision, mounted, parseDraft],
  );

  return {
    pending,
    warning,
    revision,
    unchanged,
    refresh,
    save,
    store,
    // Keep a replay until a matching receipt or a definite rejection.
    // A delayed response must not delete another tab's replacement.
    // Only the local compare/write and compare/remove hold a Web Lock.
    // The network request runs outside the lock.
    beginReplay: (payload, recovering) =>
      persist(() => {
        if (!unchanged() || !validReplay(payload)) return null;
        const id = payload.session_id;
        const replayKey = prefix + id;
        const before = read(replayKey);
        const current = store.current;
        const other = before.value?.payload;
        const matches = (candidate) =>
          validReplay(candidate) &&
          JSON.stringify(candidate) === JSON.stringify(payload);
        if (validReplay(other) && !matches(other)) {
          current.forget(id);
          invalidate();
          return null;
        }
        if (
          recovering &&
          !current
            .list()
            .value.some(
              (record) => record.sessionId === id && matches(record.payload),
            )
        ) {
          invalidate();
          return null;
        }
        if (!recovering && !current.save(payload, Date.now(), !before.ok).ok)
          setWarning(true);
        const saved = read(replayKey);
        if (saved.value && !matches(saved.value.payload)) {
          current.forget(id);
          invalidate();
          return null;
        }
        return () =>
          persist(() => {
            if (!unchanged() || current !== store.current) return false;
            const latest = read(replayKey);
            if (!latest.ok || !saved.ok || !before.ok) {
              // Release the memory-only copy without deleting unseen data.
              current.forget(id);
              setWarning(true);
            } else if (
              JSON.stringify(latest.value) !== JSON.stringify(saved.value)
            ) {
              current.forget(id);
              invalidate();
              return false;
            } else if (!current.remove(id).ok) setWarning(true);
            return true;
          });
      }),
    open: (id) => {
      if (!unchanged()) return null;
      active.current = id;
      const draft = unsaved.current ?? snapshot.current;
      return draft?.session_id === id ? draft.marks : null;
    },
    leave: () => {
      if (!mounted.current || version.current !== revision) return;
      active.current = null;
      refresh();
    },
    clear: (id) => {
      if (!unchanged()) return;
      if (active.current === id) active.current = null;
      if (unsaved.current?.session_id === id) unsaved.current = null;
      const saved = snapshot.current;
      if (saved?.session_id !== id) return;
      persist(() => {
        if (!unchanged() || !readable.current || saved !== snapshot.current)
          return;
        if (remove(key).ok) snapshot.current = null;
        else setWarning(true);
      });
    },
  };
}

export function useDominosaStorage(userId, options) {
  return useDominosaStorageCore(
    userId,
    'dominosa',
    parseDraft,
    validReplay,
    options,
  );
}

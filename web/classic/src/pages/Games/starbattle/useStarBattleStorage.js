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
  createReplayStore,
  readGameStorage,
  removeGameStorage,
  writeGameStorage,
} from '../common/gameStorage';
import { parseDraft, validReplay } from './engine';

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
export function useStarBattleStorage(
  userId,
  {
    read = readGameStorage,
    write = writeGameStorage,
    remove = removeGameStorage,
    storage = () => localStorage,
    events = window,
    locks = globalThis.navigator?.locks,
  } = {},
) {
  const mounted = useMounted();
  const key = `starbattle:v1:${userId}`;
  const prefix = `game-replay:v1:${userId}:starbattle:`;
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
  const [openStore] = useState(
    () => () => createReplayStore(storage, userId, 'starbattle'),
  );
  const store = useRef(null);
  if (!store.current) store.current = openStore();

  const invalidate = useCallback(() => {
    active.current = null;
    unsaved.current = null;
    setRevision(++version.current);
  }, []);

  const unchanged = useCallback(() => {
    if (version.current !== revision) return false;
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
  }, [key, read, revision, invalidate]);

  const refresh = useCallback(() => {
    const loaded = store.current.list();
    if (!loaded.ok) setWarning(true);
    const records = loaded.value.filter((record) => {
      if (!validReplay(record.payload)) {
        store.current.remove(record.sessionId);
        setWarning(true);
        return false;
      }
      return record.sessionId !== active.current;
    });
    setPending(records);
    return records.length > 0;
  }, []);

  useEffect(() => {
    const sync = (event) => {
      if (event.key === key || event.key === null) unchanged();
      if (event.key !== null && !event.key?.startsWith(prefix)) return;
      // A resolved replay may still exist in the common store's memory.
      if (event.newValue === null) store.current = openStore();
      if (active.current && event.key === prefix + active.current) invalidate();
      refresh();
    };
    events.addEventListener('storage', sync);
    unchanged();
    refresh();
    return () => events.removeEventListener('storage', sync);
  }, [events, key, prefix, unchanged, invalidate, refresh, openStore]);

  // Web Locks serialize the read/compare/write across tabs. In contexts
  // without locks the snapshot check still protects against delayed events.
  const persist = useCallback(
    (commit) => {
      if (!locks) return commit();
      locks
        .request(key, () => {
          if (mounted.current) commit();
        })
        .catch(() => {
          if (mounted.current) setWarning(true);
        });
    },
    [key, locks, mounted],
  );

  const save = useCallback(
    (id, marks) => {
      if (active.current !== id || version.current !== revision) return;
      const next = { session_id: id, marks };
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
    [key, write, unchanged, persist, revision],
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
    beginReplay: (payload, recovering) => {
      const id = payload.session_id;
      const replayKey = prefix + id;
      const before = read(replayKey);
      const other = before.value?.payload;
      if (
        validReplay(other) &&
        JSON.stringify(other.grid) !== JSON.stringify(payload.grid)
      ) {
        store.current = openStore();
        invalidate();
        return null;
      }
      const current = store.current;
      if (!recovering && !current.save(payload, Date.now()).ok)
        setWarning(true);
      const saved = read(replayKey);
      return () => {
        const latest = read(replayKey);
        if (
          current !== store.current ||
          version.current !== revision ||
          JSON.stringify(latest.value) !== JSON.stringify(saved.value)
        ) {
          store.current = openStore();
          invalidate();
          return false;
        }
        if (!latest.ok || !saved.ok) {
          // Release the memory-only copy without deleting unseen data.
          store.current = openStore();
          setWarning(true);
        } else if (!current.remove(id).ok) setWarning(true);
        return true;
      };
    },
    open: (id) => {
      active.current = id;
      const draft = unsaved.current ?? snapshot.current;
      return draft?.session_id === id ? draft.marks : null;
    },
    leave: () => {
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

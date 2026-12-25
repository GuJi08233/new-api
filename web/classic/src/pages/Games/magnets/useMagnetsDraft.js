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
  readGameStorage,
  removeGameStorage,
  writeGameStorage,
} from '../common/gameStorage';
import { validMarks } from './engine';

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

function validDraft(value) {
  if (!Number.isSafeInteger(value?.session_id) || value.session_id <= 0)
    return null;
  if (Object.keys(value).length !== 2 || !validMarks(value.marks)) return null;
  return { session_id: value.session_id, marks: value.marks };
}

// Keep the last observed snapshot separate from unsaved progress. A tab
// resuming an old copy must not recreate a cleared draft or overwrite edits
// from another tab, even before the browser delivers its storage event.
export function useMagnetsDraft(
  userId,
  {
    read = readGameStorage,
    write = writeGameStorage,
    remove = removeGameStorage,
    events = window,
  } = {},
) {
  const key = `magnets:v1:${userId}`;
  const [initial] = useState(() => validDraft(read(key).value));
  const stored = useRef(initial);
  const unsaved = useRef(null);
  const editing = useRef(false);
  const version = useRef(0);
  const [revision, setRevision] = useState(0);
  const [warning, setWarning] = useState(false);

  const unchanged = useCallback(() => {
    if (version.current !== revision) return false;
    const current = validDraft(read(key).value);
    if (JSON.stringify(stored.current) === JSON.stringify(current)) return true;
    const sameRound = stored.current?.session_id === current?.session_id;
    stored.current = current;
    unsaved.current = null;
    // On the menu, just keep the latest marks for a pending resume. Avoid
    // remounting the panel for every tap in the other tab.
    if (sameRound && !editing.current) return true;
    editing.current = false;
    setRevision(++version.current);
    return false;
  }, [key, read, revision]);

  useEffect(() => {
    const sync = (event) => {
      if (event.key === key || event.key === null) unchanged();
      // The shared replay store caches records in memory. Drop the menu's
      // stale copy when a different tab resolves a pending submission.
      if (
        !editing.current &&
        event.newValue === null &&
        event.key?.startsWith(`game-replay:v1:${userId}:magnets:`)
      )
        setRevision(++version.current);
    };
    events.addEventListener('storage', sync);
    unchanged();
    return () => events.removeEventListener('storage', sync);
  }, [events, key, unchanged, userId]);

  const save = useCallback(
    (sessionId, marks) => {
      if (!unchanged()) return;
      const next = { session_id: sessionId, marks };
      if (JSON.stringify(stored.current) === JSON.stringify(next)) {
        // Undo can return to the last persisted board after a failed write.
        unsaved.current = null;
        setWarning(false);
      } else if (write(key, next).ok) {
        stored.current = next;
        if (unsaved.current) setWarning(false);
        unsaved.current = null;
      } else {
        unsaved.current = next;
        setWarning(true);
      }
    },
    [key, unchanged, write],
  );

  const clear = (sessionId) => {
    if (!unchanged()) return;
    if ((unsaved.current ?? stored.current)?.session_id === sessionId)
      editing.current = false;
    if (unsaved.current?.session_id === sessionId) unsaved.current = null;
    if (stored.current?.session_id !== sessionId) return;
    if (remove(key).ok) stored.current = null;
    else setWarning(true);
  };

  return {
    revision,
    warning,
    unchanged,
    save,
    clear,
    open: () => {
      editing.current = true;
    },
    leave: () => {
      editing.current = false;
    },
    read: () => unsaved.current ?? stored.current,
  };
}

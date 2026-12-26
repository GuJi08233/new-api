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

import { useCallback, useRef, useSyncExternalStore } from 'react';
import { storedUserId } from './draft';

export function useTracksAccount(
  read = storedUserId,
  events = globalThis.window,
) {
  const notify = useRef(null);
  const subscribe = useCallback(
    (changed) => {
      notify.current = changed;
      const sync = (event) => {
        if (event.key === 'user' || event.key === null) changed();
      };
      events.addEventListener('storage', sync);
      events.addEventListener('pageshow', changed);
      events.addEventListener('focus', changed);

      // Storage events skip the document that performed the write. A blank
      // same-origin frame receives those events even when the board is idle,
      // without polling or patching Storage.prototype for the entire app.
      const frame = events.document?.createElement('iframe');
      let local;
      try {
        if (frame) {
          frame.hidden = true;
          events.document.body.append(frame);
          local = frame.contentWindow;
          local?.addEventListener('storage', sync);
        }
      } catch {
        local = null;
      }
      if (!local) {
        // Embedded browsers can deny access to child windows.
        frame?.remove();
        events.addEventListener('pointerdown', changed, true);
        events.addEventListener('keydown', changed, true);
      }
      return () => {
        notify.current = null;
        local?.removeEventListener('storage', sync);
        frame?.remove();
        events.removeEventListener('pointerdown', changed, true);
        events.removeEventListener('keydown', changed, true);
        events.removeEventListener('storage', sync);
        events.removeEventListener('pageshow', changed);
        events.removeEventListener('focus', changed);
      };
    },
    [events],
  );
  const owner = useSyncExternalStore(subscribe, read, () => null);
  // A request or a queued storage lock may see the new ID before either
  // storage event arrives. Retire the visible session on that very read.
  const getUserId = useCallback(() => {
    const id = read();
    if (id !== owner) notify.current?.();
    return id;
  }, [owner, read]);
  return { owner, getUserId };
}

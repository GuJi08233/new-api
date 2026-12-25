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

import { useCallback, useSyncExternalStore } from 'react';
import { readGameStorage } from '../common/gameStorage';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import { parseDraft, validReplay } from './engine';

export { useMounted } from '../common/usePuzzleStorage';

export function useFillominoDraft(userId, options) {
  return usePuzzleStorage(
    userId,
    'fillomino',
    parseDraft,
    validReplay,
    options,
  );
}

// The HTTP client reads the stored user on each request. A login in
// another tab can change it before this tab's React context catches up.
export function accountMatches(userId, read = readGameStorage) {
  const { ok, value } = read('user');
  return !ok || value?.id === userId;
}

export function useFillominoAccount(
  userId,
  events = globalThis.window,
  read = readGameStorage,
) {
  const subscribe = useCallback(
    (notify) => {
      const sync = (event) => {
        if (event.key === 'user' || event.key === null) notify();
      };
      events?.addEventListener('storage', sync);
      return () => events?.removeEventListener('storage', sync);
    },
    [events],
  );
  return useSyncExternalStore(
    subscribe,
    () => accountMatches(userId, read),
    () => false,
  );
}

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
import { USER_DATA_EVENT } from '../../../helpers/data';
import { storedUserId } from '../common/usePuzzleRequest';
export { accountId } from '../../../helpers/data';

// Retire the previous snapshot synchronously, even if React batches
// A -> B -> A into a single render. Old Web Locks and HTTP callbacks
// retain the old identity object and can never regain ownership.
export function useGameAccount(userId) {
  const snapshot = useRef({ owner: null, revision: 0 });
  const notify = useRef(null);
  const read = useCallback(() => {
    const owner = storedUserId();
    if (owner !== snapshot.current.owner) {
      snapshot.current = { owner, revision: snapshot.current.revision + 1 };
    }
    return snapshot.current;
  }, []);
  const subscribe = useCallback(
    (onChange) => {
      notify.current = onChange;
      const sync = (event) => {
        if (event.type === 'storage') {
          if (event.key !== null && event.key !== 'user') return;
          // localStorage can already reflect a later event.
          if (
            event.key === null ||
            storedUserId({ getItem: () => event.newValue }) !==
              snapshot.current.owner
          ) {
            snapshot.current = {
              owner: null,
              revision: snapshot.current.revision + 1,
            };
          }
        }
        read();
        onChange();
      };
      const host = globalThis.window;
      const events = ['storage', 'focus', 'pageshow', USER_DATA_EVENT];
      for (const type of events) host?.addEventListener(type, sync);
      globalThis.document?.addEventListener('visibilitychange', sync);
      return () => {
        notify.current = null;
        for (const type of events) host?.removeEventListener(type, sync);
        globalThis.document?.removeEventListener('visibilitychange', sync);
      };
    },
    [read],
  );
  const identity = useSyncExternalStore(subscribe, read, read);
  const getUserId = useCallback(() => {
    if (identity !== read() || identity.owner !== userId) {
      notify.current?.();
      return null;
    }
    return userId;
  }, [identity, read, userId]);
  return { ...identity, getUserId };
}
// A late 401 must never run the shared logout handler for another account.
// Check ownership after Axios's request interceptor too, since it obtains
// the user header asynchronously and may retry a security challenge.
export async function requestGame(
  api,
  userId,
  t,
  url,
  { body, signal, getUserId = storedUserId } = {},
) {
  const current = () => {
    try {
      return (
        !signal?.aborted &&
        Number.isSafeInteger(userId) &&
        userId > 0 &&
        getUserId() === userId
      );
    } catch {
      return false;
    }
  };
  const changed = () => ({
    error: t('games.fivecells.changed'),
    network: true,
  });
  if (!current()) return changed();
  try {
    const { data } = await api.request({
      method: body ? 'POST' : 'GET',
      url,
      data: body,
      signal,
      disableDuplicate: true,
      skipErrorHandler: true,
      headers: { 'New-API-User': userId },
      transformRequest: [
        ...api.defaults.transformRequest,
        (data, headers) => {
          if (
            !current() ||
            String(headers.get('New-API-User')) !== String(userId)
          )
            throw new Error('Account changed');
          return data;
        },
      ],
    });
    if (!current()) return changed();
    if (data?.success === true) return { data: data.data };
    if (
      data?.success === false &&
      typeof data.message === 'string' &&
      data.message.trim()
    )
      return { error: data.message };
    return { error: t('games.fivecells.invalid'), network: true };
  } catch (error) {
    if (!current()) return changed();
    const status = error?.response?.status;
    if (status === 401)
      return { error: t('登录已过期，请重新登录'), auth: true };
    if (status === 429)
      return { error: t('操作太快了，请稍后再试'), limited: true };
    const message = error?.response?.data?.message;
    const reason = typeof message === 'string' ? message.trim() : '';
    // A timeout or an unrecognizable gateway response does not confirm
    // rejection. Keep the exact replay until the outcome is known.
    return {
      error: reason || t('网络异常，本次结果以游戏币明细为准'),
      network: !reason || !status || status === 408 || status >= 500,
    };
  }
}

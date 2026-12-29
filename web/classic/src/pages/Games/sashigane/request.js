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
import { USER_DATA_EVENT, accountId } from '../../../helpers/data';
import { storedUserId } from '../common/usePuzzleRequest';
export { accountId, storedUserId };

// A→B→A can be batched into one React render. Retire callbacks at the
// first observed transition, even when the final numeric ID is unchanged.
export function useGameAccount(userId) {
  const snapshot = useRef(null);
  const notify = useRef(null);
  const read = useCallback(() => {
    const owner = storedUserId();
    if (snapshot.current?.owner !== owner) {
      snapshot.current = {
        owner,
        revision: (snapshot.current?.revision ?? 0) + 1,
      };
    }
    return snapshot.current;
  }, []);
  const subscribe = useCallback(
    (onChange) => {
      notify.current = onChange;
      const sync = (event) => {
        if (
          event.type === 'storage' &&
          event.key !== 'user' &&
          event.key !== null
        )
          return;
        const previous = snapshot.current;
        const next = read();
        // Other tabs may already be back on A by the time B's event arrives.
        if (
          next === previous &&
          event.type === 'storage' &&
          event.oldValue !== event.newValue
        ) {
          snapshot.current = { owner: next.owner, revision: next.revision + 1 };
        }
        onChange();
      };
      const target = globalThis.window,
        doc = globalThis.document;
      const events = ['storage', 'focus', 'pageshow', USER_DATA_EVENT];
      for (const name of events) target?.addEventListener(name, sync);
      doc?.addEventListener('visibilitychange', sync);
      return () => {
        notify.current = null;
        for (const name of events) target?.removeEventListener(name, sync);
        doc?.removeEventListener('visibilitychange', sync);
      };
    },
    [read],
  );
  const account = useSyncExternalStore(subscribe, read, read);
  const getUserId = useCallback(() => {
    const current = read();
    if (current !== account || current.owner !== userId) {
      notify.current?.();
      return null;
    }
    return current.owner;
  }, [read, userId, account]);
  return { ...account, getUserId };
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
    error: t('games.sashigane.changed'),
    network: true,
  });
  if (!current()) return changed();
  try {
    const { data } = await api.request({
      method: body ? 'POST' : 'GET',
      url,
      data: body,
      signal,
      skipErrorHandler: true,
      disableDuplicate: true,
      headers: { 'New-API-User': String(userId) },
      transformRequest: [
        ...[].concat(api.defaults?.transformRequest ?? []),
        function checkOwner(data, headers) {
          if (
            !current() ||
            String(headers.get('New-API-User')) !== String(userId)
          )
            throw Object.assign(new Error('Account changed'), { config: this });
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
    return { error: t('games.sashigane.invalid'), network: true };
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

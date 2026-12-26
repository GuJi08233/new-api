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
import { readGameStorage } from '../common/gameStorage';

export function accountId(user) {
  try {
    if (
      !user ||
      typeof user !== 'object' ||
      Array.isArray(user) ||
      !Object.hasOwn(user, 'id')
    )
      return null;
    const id = user.id;
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  } catch {
    // A revoked Proxy or a throwing getter must retire the current account.
    return null;
  }
}

export function useTatamibariAccount(state, host = window) {
  const notify = useRef(null);
  const snapshot = useCallback(() => {
    try {
      const id = accountId(state?.user);
      if (!id) return null;
      const stored = readGameStorage('user', () => host.localStorage).value;
      return accountId(stored) === id ? id : null;
    } catch {
      return null;
    }
  }, [state, host]);
  const subscribe = useCallback(
    (update) => {
      notify.current = update;
      const sync = (event) => {
        if (event.key === 'user' || event.key === null) update();
      };
      host.addEventListener('storage', sync);
      host.addEventListener('focus', update);
      host.addEventListener('pageshow', update);
      host.document?.addEventListener('visibilitychange', update);
      return () => {
        notify.current = null;
        host.removeEventListener('storage', sync);
        host.removeEventListener('focus', update);
        host.removeEventListener('pageshow', update);
        host.document?.removeEventListener('visibilitychange', update);
      };
    },
    [host],
  );
  const userId = useSyncExternalStore(subscribe, snapshot, () => null);
  // Same-tab changes do not emit storage events. Recheck at each boundary,
  // including queued Web Locks callbacks and delayed HTTP responses.
  const getUserId = useCallback(() => {
    const current = snapshot();
    if (current !== userId) notify.current?.();
    return current;
  }, [snapshot, userId]);
  return { userId, getUserId };
}

// The shared 401 handler clears whichever account is currently signed in.
// Handle this game's auth failures locally, scoped to the issuing session.
export async function requestTatamibari(
  api,
  userId,
  getUserId,
  signal,
  t,
  path,
  body,
) {
  const current = () =>
    !signal.aborted &&
    Number.isSafeInteger(userId) &&
    userId > 0 &&
    getUserId() === userId;
  const stale = { network: true, error: t('登录已过期，请重新登录') };
  if (!current()) return stale;
  try {
    const { data } = await api.request({
      method: body === undefined ? 'GET' : 'POST',
      url: '/api/game/tatamibari' + path,
      data: body,
      signal,
      skipErrorHandler: true,
      transformRequest: [
        ...api.defaults.transformRequest,
        (value, headers) => {
          // Axios fills this header asynchronously, including challenge retries.
          if (!current() || headers.get('New-API-User') !== String(userId))
            throw new Error('Account changed');
          return value;
        },
      ],
    });
    if (!current()) return stale;
    if (data?.success === true) return { data: data.data };
    if (
      data?.success === false &&
      typeof data.message === 'string' &&
      data.message.trim()
    )
      return { error: data.message };
    return { network: true, error: t('games.tatamibari.invalid') };
  } catch (error) {
    if (!current()) return stale;
    const status = error?.response?.status;
    if (status === 401)
      return { auth: true, error: t('登录已过期，请重新登录') };
    if (status === 429)
      return { limited: true, error: t('操作太快了，请稍后再试') };
    const message = error?.response?.data?.message;
    const reason = typeof message === 'string' ? message.trim() : '';
    return {
      error: reason || t('网络异常，本次结果以游戏币明细为准'),
      network: !reason || !status || status === 408 || status >= 500,
    };
  }
}

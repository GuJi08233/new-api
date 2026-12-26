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

// Invalid accounts must produce a stable snapshot. Read the context and
// storage defensively, including objects with accessors or revoked proxies.
function accountId(user) {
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
    return null;
  }
}

export function contextUserId(context) {
  try {
    return accountId(context?.[0]?.user);
  } catch {
    return null;
  }
}

export function storedUserId() {
  return accountId(readGameStorage('user').value);
}

// The browser only emits storage events in *other* tabs. Also notify React
// when an interaction, request or queued storage operation sees a new owner.
export function useGameAccount(userId) {
  const notify = useRef(null);
  const subscribe = useCallback((onChange) => {
    if (typeof window === 'undefined' || typeof document === 'undefined')
      return;
    notify.current = onChange;
    const sync = (event) => {
      if (event.key === 'user' || event.key === null) onChange();
    };
    window.addEventListener('storage', sync);
    window.addEventListener('focus', onChange);
    window.addEventListener('pageshow', onChange);
    document.addEventListener('visibilitychange', onChange);
    return () => {
      notify.current = null;
      window.removeEventListener('storage', sync);
      window.removeEventListener('focus', onChange);
      window.removeEventListener('pageshow', onChange);
      document.removeEventListener('visibilitychange', onChange);
    };
  }, []);
  const owner = useSyncExternalStore(subscribe, storedUserId, () => null);
  const getUserId = useCallback(() => {
    const id = storedUserId();
    if (id !== userId) notify.current?.();
    return id;
  }, [userId]);
  return { owner, getUserId };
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
    if (signal?.aborted || !Number.isSafeInteger(userId) || userId <= 0)
      return false;
    try {
      return getUserId() === userId;
    } catch {
      return false;
    }
  };
  const changed = () => ({
    error: t('games.shimaguni.changed'),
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
    return { error: t('games.shimaguni.invalid'), network: true };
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

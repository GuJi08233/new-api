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
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from 'react';
import { useTranslation } from 'react-i18next';

export function accountId(user) {
  try {
    if (!user || typeof user !== 'object' || Array.isArray(user)) return null;
    // Account IDs come from JSON. Never invoke an accessor or trust a
    // proxy whose visible value disagrees with its own data property.
    const id = Object.getOwnPropertyDescriptor(user, 'id')?.value;
    return Number.isSafeInteger(id) && id > 0 && user.id === id ? id : null;
  } catch {
    return null;
  }
}

export function storedUserId(storage) {
  try {
    const raw = (storage ?? globalThis.localStorage).getItem('user');
    if (!raw) return null;
    const user = JSON.parse(raw);
    // setUserData writes JSON.stringify. Reject duplicate keys and numbers
    // that only look like integer IDs after rounding during JSON.parse.
    return JSON.stringify(user) === raw ? accountId(user) : null;
  } catch {
    return null;
  }
}

// A storage event only reaches other tabs. Recheck on page restoration and
// retire this page on the first edit or response that observes a local switch.
export function usePuzzleOwner(userId, readOwner = storedUserId) {
  const refresh = useRef(null);
  const subscribe = useCallback((notify) => {
    const events = globalThis.window;
    const sync = (event) => {
      if (event.key === 'user' || event.key === null) notify();
    };
    refresh.current = notify;
    events?.addEventListener('storage', sync);
    events?.addEventListener('pageshow', notify);
    events?.addEventListener('focus', notify);
    return () => {
      refresh.current = null;
      events?.removeEventListener('storage', sync);
      events?.removeEventListener('pageshow', notify);
      events?.removeEventListener('focus', notify);
    };
  }, []);
  const owner = useSyncExternalStore(subscribe, readOwner, () => null);
  const getUserId = useCallback(() => {
    const current = readOwner();
    if (current !== userId) refresh.current?.();
    return current;
  }, [readOwner, userId]);
  return userId && owner === userId ? getUserId : null;
}

// The common game client performs a global logout on every 401. Only the
// account and page that issued a request may act on its response.
export function usePuzzleRequest(
  userId,
  api,
  onUnauthorized,
  owner = storedUserId,
) {
  const { t } = useTranslation();
  const scope = useRef(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    return () => controller.abort();
  }, [userId]);

  return useCallback(
    async (url, body, signal = scope.current?.signal) => {
      const lifetime = scope.current;
      const live = () =>
        lifetime &&
        !lifetime.signal.aborted &&
        signal &&
        !signal.aborted &&
        Number.isSafeInteger(userId) &&
        userId > 0 &&
        owner() === userId;
      const expired = { auth: true, error: t('登录已过期，请重新登录') };
      if (!live()) return expired;
      const config = {
        signal,
        disableDuplicate: true,
        skipErrorHandler: true,
        headers: { 'New-API-User': userId },
        transformRequest: [
          // Axios runs its account interceptor asynchronously, including on
          // security-challenge retries. Check the final identity before sending.
          function checkOwner(data, headers) {
            if (!live() || headers.get('New-API-User') !== String(userId))
              throw Object.assign(new Error('Account changed'), {
                config: this,
              });
            return data;
          },
          ...[].concat(api.defaults?.transformRequest ?? []),
        ],
      };
      const uncertain = {
        network: true,
        error: t('网络异常，本次结果以游戏币明细为准'),
      };
      try {
        const response =
          body === undefined
            ? await api.get(url, config)
            : await api.post(url, body, config);
        if (!live()) return expired;
        const envelope = response.data;
        if (envelope?.success === true) return { data: envelope.data };
        if (
          envelope?.success === false &&
          typeof envelope.message === 'string' &&
          envelope.message
        )
          return { error: envelope.message };
        return uncertain;
      } catch (error) {
        if (!live()) return expired;
        const status = error?.response?.status;
        if (status === 401) {
          onUnauthorized(error);
          return expired;
        }
        if (status === 429)
          return { limited: true, error: t('操作太快了，请稍后再试') };
        const message = error?.response?.data?.message;
        if (!status || typeof message !== 'string' || !message)
          return uncertain;
        return { error: message, network: status >= 500 };
      }
    },
    [api, onUnauthorized, owner, t, userId],
  );
}

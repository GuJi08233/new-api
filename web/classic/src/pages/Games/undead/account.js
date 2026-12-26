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

import { CanceledError } from 'axios';
import { useCallback, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { accountId, USER_DATA_EVENT } from '../../../helpers/data';

export { accountId };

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

const subscribers = new Set();
// Same-tab writes do not dispatch a storage event. Recheck on interaction
// even when previewing a clue or changing tools won't save a draft.
const accountEvents = [
  USER_DATA_EVENT,
  'pageshow',
  'focus',
  'pointerdown',
  'keydown',
  'click',
  'contextmenu',
];

export function subscribeAccount(notify) {
  const sync = (event) => {
    if (event.key === 'user' || event.key === null) notify();
  };
  subscribers.add(notify);
  const events = globalThis.window;
  events?.addEventListener('storage', sync);
  for (const type of accountEvents)
    events?.addEventListener(type, notify, true);
  return () => {
    subscribers.delete(notify);
    events?.removeEventListener('storage', sync);
    for (const type of accountEvents)
      events?.removeEventListener(type, notify, true);
  };
}

export function ownsAccount(userId) {
  if (userId != null && storedUserId() === userId) return true;
  // Storage events may arrive after a response and never fire in the
  // writing tab. Retire the old board as soon as a mismatch is observed.
  for (const notify of subscribers) notify();
  return false;
}

// The shared game client handles a 401 before the caller gets the result.
// Only this page's live owner may trigger that logout, including on POST.
export function useUndeadRequest(userId, api, showError) {
  const { t } = useTranslation();
  const lifetime = useRef(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller.signal;
    return () => controller.abort();
  }, [userId]);

  return useCallback(
    async (url, body, signal = lifetime.current) => {
      const owner = lifetime.current;
      const current = () =>
        !owner.aborted && !signal.aborted && ownsAccount(userId);
      const changed = { error: t('games.undead.changed'), network: true };
      if (!current()) return changed;
      try {
        const { data } = await api.request({
          url,
          method: body === undefined ? 'get' : 'post',
          data: body,
          signal,
          skipErrorHandler: true,
          // Axios injects the current account asynchronously. Recheck the
          // actual header after interceptors, including verification retries.
          transformRequest: [
            ...api.defaults.transformRequest,
            function checkOwner(data, headers) {
              if (!current() || headers.get('New-API-User') !== String(userId))
                throw new CanceledError(null, this);
              return data;
            },
          ],
        });
        if (!current()) return changed;
        if (data?.success === true) return { data: data.data };
        if (
          data?.success === false &&
          typeof data.message === 'string' &&
          data.message
        )
          return { error: data.message };
        return { error: t('games.undead.invalid'), network: true };
      } catch (error) {
        if (!current()) return changed;
        const status = error?.response?.status;
        if (status === 401) {
          showError(error);
          return { error: t('登录已过期，请重新登录'), auth: true };
        }
        if (status === 429)
          return { error: t('操作太快了，请稍后再试'), limited: true };
        const message = error?.response?.data?.message;
        const hasMessage = typeof message === 'string' && message.length > 0;
        return {
          error: hasMessage ? message : t('网络异常，本次结果以游戏币明细为准'),
          network: !hasMessage || !status || status === 408 || status >= 500,
        };
      }
    },
    [api, showError, t, userId],
  );
}

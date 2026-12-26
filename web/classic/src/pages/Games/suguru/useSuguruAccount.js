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
import { readGameStorage } from '../common/gameStorage';

// The HTTP interceptor reads this account independently of UserContext.
// An invalid object must also yield a stable primitive snapshot for React.
export function useSuguruAccount(userId, events = globalThis.window, storage) {
  const snapshot = useCallback(() => {
    const id = readGameStorage('user', storage).value?.id;
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }, [storage]);
  const notify = useRef(null);
  const subscribe = useCallback(
    (update) => {
      notify.current = update;
      const sync = (event) => {
        if (
          event.type !== 'storage' ||
          event.key === 'user' ||
          event.key === null
        )
          update();
      };
      const types = ['storage', 'focus', 'pageshow', 'visibilitychange'];
      for (const type of types) events?.addEventListener(type, sync);
      return () => {
        notify.current = null;
        for (const type of types) events?.removeEventListener(type, sync);
      };
    },
    [events],
  );
  const owner = useSyncExternalStore(subscribe, snapshot, () => null);

  // A same-tab write emits no storage event. Retire the board as soon as
  // an interaction, queued storage operation or HTTP callback detects it.
  const getUserId = useCallback(() => {
    const id = snapshot();
    if (id !== userId) notify.current?.();
    return id;
  }, [snapshot, userId]);
  return { owner, getUserId };
}

// A shared 401 handler logs out the current browser account immediately.
// Check ownership before dispatch (including interceptor retries) and again
// before handling a response. Retire all action requests with this panel.
export function useSuguruRequest(userId, getUserId, api, showError) {
  const { t } = useTranslation();
  const lifetime = useRef(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, [userId]);

  return useCallback(
    async (url, body, signal = lifetime.current.signal) => {
      const lifetimeSignal = lifetime.current.signal;
      const current = () =>
        !signal.aborted && !lifetimeSignal.aborted && getUserId() === userId;
      const stale = { error: t('games.suguru.changed'), network: true };
      if (!current()) return stale;
      try {
        const { data } = await api.request({
          method: body === undefined ? 'get' : 'post',
          url,
          data: body,
          signal,
          skipErrorHandler: true,
          transformRequest: [
            (value) => {
              if (!current()) throw new Error('Account changed');
              return value;
            },
            ...api.defaults.transformRequest,
          ],
        });
        if (!current()) return stale;
        if (data?.success === true) return { data: data.data };
        if (
          data?.success === false &&
          typeof data.message === 'string' &&
          data.message
        )
          return { error: data.message };
        return { error: t('games.suguru.invalid'), network: true };
      } catch (error) {
        if (!current()) return stale;
        const status = error?.response?.status;
        if (status === 401) {
          showError(error);
          return { error: t('登录已过期，请重新登录'), auth: true };
        }
        if (status === 429)
          return { error: t('操作太快了，请稍后再试'), limited: true };
        const message = error?.response?.data?.message;
        return {
          error:
            typeof message === 'string' && message
              ? message
              : t('网络异常，本次结果以游戏币明细为准'),
          network:
            !status || status >= 500 || typeof message !== 'string' || !message,
        };
      }
    },
    [t, userId, getUserId, api, showError],
  );
}

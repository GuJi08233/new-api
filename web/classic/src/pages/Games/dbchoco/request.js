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
import { CanceledError } from 'axios';
import { USER_DATA_EVENT } from '../../../helpers/data';
import { storedUserId } from '../common/usePuzzleRequest';

// Invalidate old callbacks synchronously. React may batch A -> B -> A
// into one render and a pending Web Lock can run before that render.
export function useGameAccount(userId) {
  const notify = useRef(null);
  const login = useRef({ id: null, epoch: 0 });
  const retire = useCallback(() => {
    login.current = { id: null, epoch: login.current.epoch + 1 };
    notify.current?.();
  }, []);
  const snapshot = useCallback(() => {
    const id = storedUserId() === userId ? userId : null;
    if (id !== login.current.id)
      login.current = { id, epoch: login.current.epoch + 1 };
    return login.current;
  }, [userId]);
  const subscribe = useCallback(
    (onChange) => {
      notify.current = onChange;
      const sync = (event) => {
        try {
          if (event.storageArea && event.storageArea !== window.localStorage)
            return;
          if (
            event.key === null ||
            (event.key === 'user' &&
              'newValue' in event &&
              storedUserId({ getItem: () => event.newValue }) !==
                login.current.id)
          )
            retire();
          else if (event.key === 'user') onChange();
        } catch {
          retire();
        }
      };
      window.addEventListener('storage', sync);
      window.addEventListener(USER_DATA_EVENT, retire);
      window.addEventListener('focus', onChange);
      window.addEventListener('pageshow', onChange);
      globalThis.document?.addEventListener('visibilitychange', onChange);
      return () => {
        notify.current = null;
        window.removeEventListener('storage', sync);
        window.removeEventListener(USER_DATA_EVENT, retire);
        window.removeEventListener('focus', onChange);
        window.removeEventListener('pageshow', onChange);
        globalThis.document?.removeEventListener('visibilitychange', onChange);
      };
    },
    [retire],
  );
  const current = useSyncExternalStore(subscribe, snapshot, () => null);
  const getUserId = useCallback(
    (mismatch = false) => {
      if (!current || current !== login.current) return null;
      if (mismatch || storedUserId() !== userId) {
        retire();
        return null;
      }
      return current.id;
    },
    [current, retire, userId],
  );
  return { owner: current?.id, epoch: current?.epoch, getUserId };
}

export async function requestGame(
  api,
  userId,
  t,
  url,
  { body, signal, getUserId = () => storedUserId() } = {},
) {
  let retired = false;
  const current = (mismatch = false) => {
    if (
      retired ||
      signal?.aborted ||
      !Number.isSafeInteger(userId) ||
      userId <= 0
    )
      return false;
    try {
      const owner = mismatch ? getUserId(true) : getUserId();
      retired = mismatch || owner !== userId;
    } catch {
      retired = true;
    }
    return !retired;
  };
  const changed = () => ({ error: t('games.dbchoco.changed'), network: true });
  if (!current()) return changed();
  try {
    const { data } = await api.request({
      method: body === undefined ? 'GET' : 'POST',
      url,
      data: body,
      signal,
      skipErrorHandler: true,
      disableDuplicate: true,
      transformRequest: [
        ...[].concat(api.defaults?.transformRequest ?? []),
        function checkOwner(data, headers) {
          // The shared asynchronous interceptor supplies this header.
          // A transient mismatch retires the login even on a later retry.
          let match = false;
          try {
            match = headers.get('New-API-User') === String(userId);
          } catch {
            /* fail closed */
          }
          if (!current(!match))
            throw new CanceledError('Account changed', this);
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
    return { error: t('games.dbchoco.invalid'), network: true };
  } catch (error) {
    if (!current()) return changed();
    const status = error?.response?.status;
    if (status === 401)
      return { error: t('登录已过期，请重新登录'), auth: true };
    if (status === 429)
      return { error: t('操作太快了，请稍后再试'), limited: true };
    const message = error?.response?.data?.message;
    const reason = typeof message === 'string' ? message.trim() : '';
    return {
      error: reason || t('网络异常，本次结果以游戏币明细为准'),
      network: !reason || !status || status === 408 || status >= 500,
    };
  }
}

export const createDbchocoClient =
  (api, userId, t, getUserId) =>
  (path = '', options = {}) =>
    requestGame(api, userId, t, '/api/game/dbchoco' + path, {
      ...options,
      getUserId,
    });

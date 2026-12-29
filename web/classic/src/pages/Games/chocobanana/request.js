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

import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { USER_DATA_EVENT } from '../../../helpers/data';
import { storedUserId } from '../common/usePuzzleRequest';

// The browser only emits storage events in *other* tabs. Also notify React
// when an interaction, request or queued storage operation sees a new owner.
export function useGameAccount(userId) {
  const notify = useRef(null);
  // Two account changes can be batched into a single React render. Keep a
  // different snapshot after A → B → A so A's old work stays retired.
  const [readAccount] = useState(() => {
    let snapshot = { owner: null, revision: 0 };
    return (storage) => {
      const owner = storedUserId(storage);
      if (owner !== snapshot.owner)
        snapshot = { owner, revision: snapshot.revision + 1 };
      return snapshot;
    };
  });
  const subscribe = useCallback(
    (onChange) => {
      notify.current = onChange;
      const sync = (event) => {
        if (event.key !== 'user' && event.key !== null) return;
        // The live value can already be newer than this queued storage event.
        if (event.newValue !== undefined)
          readAccount({ getItem: () => event.newValue });
        onChange();
      };
      window.addEventListener('storage', sync);
      window.addEventListener('focus', onChange);
      window.addEventListener(USER_DATA_EVENT, onChange);
      window.addEventListener('pageshow', onChange);
      document.addEventListener('visibilitychange', onChange);
      return () => {
        notify.current = null;
        window.removeEventListener('storage', sync);
        window.removeEventListener('focus', onChange);
        window.removeEventListener(USER_DATA_EVENT, onChange);
        window.removeEventListener('pageshow', onChange);
        document.removeEventListener('visibilitychange', onChange);
      };
    },
    [readAccount],
  );
  const account = useSyncExternalStore(subscribe, readAccount, () => null);
  const getUserId = useCallback(() => {
    const current = readAccount();
    if (current === account && current.owner === userId) return userId;
    notify.current?.();
    return null;
  }, [account, readAccount, userId]);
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
  const current = () =>
    !signal?.aborted &&
    Number.isSafeInteger(userId) &&
    userId > 0 &&
    getUserId() === userId;
  const changed = () => ({
    error: t('games.chocobanana.changed'),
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
      transformRequest: [
        ...api.defaults.transformRequest,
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
    return { error: t('games.chocobanana.invalid'), network: true };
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

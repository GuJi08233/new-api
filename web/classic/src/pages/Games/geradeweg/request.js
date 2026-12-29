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
import { accountId, storedUserId } from '../common/usePuzzleRequest';
export { accountId, storedUserId };

export function contextUserId(context) {
  try {
    const state = Object.getOwnPropertyDescriptor(context, '0')?.value;
    if (!state) return null;
    const user = Object.getOwnPropertyDescriptor(state, 'user')?.value;
    if (!user) return null;
    return context[0] === state && state.user === user ? accountId(user) : null;
  } catch {
    return null;
  }
}

// The browser only emits storage events in *other* tabs. Also notify React
// when an interaction, request or queued storage operation sees a new owner.
export function useGameAccount(userId) {
  // An A → B → A change can be batched into one render. Keep the
  // generation in the snapshot so that old requests and locks stay retired.
  const latest = useRef(null);
  const snapshot = useCallback(() => {
    const owner = storedUserId();
    if (latest.current?.owner !== owner)
      latest.current = {
        owner,
        revision: (latest.current?.revision ?? -1) + 1,
      };
    return latest.current;
  }, []);
  const notify = useRef(null);
  const subscribe = useCallback(
    (onChange) => {
      notify.current = onChange;
      const sync = (event) => {
        if (event.key !== 'user' && event.key !== null) return;
        // By delivery time storage may already be back to A. Preserve
        // evidence of the intermediate owner from the event itself.
        if (
          event.key === null ||
          ('newValue' in event &&
            storedUserId({ getItem: () => event.newValue }) !==
              latest.current?.owner)
        ) {
          const current = snapshot();
          latest.current = { ...current, revision: current.revision + 1 };
        }
        onChange();
      };
      window.addEventListener('storage', sync);
      window.addEventListener(USER_DATA_EVENT, onChange);
      window.addEventListener('focus', onChange);
      window.addEventListener('pageshow', onChange);
      document.addEventListener('visibilitychange', onChange);
      // A same-origin about:blank document also receives storage events
      // from this tab, including while the player is idle. If frames are
      // blocked the input, request and lock checks still protect every edit.
      let frame, observer;
      try {
        frame = window.document?.createElement('iframe');
        if (frame) {
          frame.hidden = true;
          frame.setAttribute('aria-hidden', 'true');
          document.body.append(frame);
          observer = frame.contentWindow;
          observer?.addEventListener('storage', sync);
        }
      } catch {
        frame?.remove();
        observer = null;
      }
      return () => {
        notify.current = null;
        observer?.removeEventListener('storage', sync);
        frame?.remove();
        window.removeEventListener('storage', sync);
        window.removeEventListener(USER_DATA_EVENT, onChange);
        window.removeEventListener('focus', onChange);
        window.removeEventListener('pageshow', onChange);
        document.removeEventListener('visibilitychange', onChange);
      };
    },
    [snapshot],
  );
  const account = useSyncExternalStore(subscribe, snapshot, () => null);
  const getUserId = useCallback(() => {
    if (snapshot() !== account || account?.owner !== userId) {
      notify.current?.();
      return null;
    }
    return userId;
  }, [userId, account, snapshot]);
  return { owner: account?.owner, revision: account?.revision, getUserId };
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
    error: t('games.geradeweg.changed'),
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
        function checkOwner(data, headers) {
          if (
            !current() ||
            String(headers.get('New-API-User')) !== String(userId)
          )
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
    return { error: t('games.geradeweg.invalid'), network: true };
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

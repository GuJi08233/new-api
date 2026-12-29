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
    return accountId(context?.[0]?.user);
  } catch {
    return null;
  }
}

// The browser only emits storage events in *other* tabs. Also notify React
// when an interaction, request or queued storage operation sees a new owner.
export function useGameAccount(userId) {
  // An observed A → B → A transition retires A's old callbacks even
  // when React batches both changes into a single render.
  const generation = useRef(0);
  const notify = useRef(null);
  const subscribe = useCallback(
    (onChange) => {
      const refresh = (event) => {
        if (
          storedUserId() !== userId ||
          event?.key === null ||
          (event?.key === 'user' &&
            event.newValue !== undefined &&
            storedUserId({ getItem: () => event.newValue }) !== userId)
        )
          generation.current++;
        onChange();
      };
      notify.current = onChange;
      const sync = (event) => {
        if (event.key === 'user' || event.key === null) refresh(event);
      };
      window.addEventListener('storage', sync);
      window.addEventListener(USER_DATA_EVENT, refresh);
      window.addEventListener('focus', refresh);
      window.addEventListener('pageshow', refresh);
      document.addEventListener('visibilitychange', refresh);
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
        window.removeEventListener(USER_DATA_EVENT, refresh);
        window.removeEventListener('focus', refresh);
        window.removeEventListener('pageshow', refresh);
        document.removeEventListener('visibilitychange', refresh);
      };
    },
    [userId],
  );
  const snapshot = useCallback(
    () => generation.current + '/' + (storedUserId() ?? ''),
    [],
  );
  const current = useSyncExternalStore(subscribe, snapshot, () => '0/');
  const [version, id] = current.split('/');
  const getUserId = useCallback(() => {
    if (generation.current !== Number(version)) return null;
    const owner = storedUserId();
    if (owner !== userId) {
      // Retire this round on the first mismatch. A second storage read
      // may already see the original account again.
      generation.current++;
      notify.current?.();
    }
    return owner;
  }, [userId, version]);
  return { owner: id ? Number(id) : null, getUserId, version };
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
    error: t('games.hotaru.changed'),
    network: true,
  });
  if (!current()) return changed();
  try {
    const { data } = await api.request({
      method: body === undefined ? 'GET' : 'POST',
      url,
      data: body,
      signal,
      skipErrorHandler: true,
      transformRequest: [
        ...[].concat(api.defaults?.transformRequest ?? []),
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
    return { error: t('games.hotaru.invalid'), network: true };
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

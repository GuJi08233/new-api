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
  const notify = useRef(null);
  // A -> B -> A may be batched into one React render. Retire the first
  // login immediately, even when the final numeric ID is unchanged.
  const account = useRef({ id: null, epoch: 0 });
  const snapshot = useCallback(() => {
    // A context switch can precede its storage event. Both sources must
    // agree throughout the lifetime of a login.
    const id = storedUserId() === userId ? userId : null;
    if (id !== account.current.id) {
      account.current = { id, epoch: account.current.epoch + 1 };
    }
    return account.current;
  }, [userId]);
  const subscribe = useCallback((onChange) => {
    notify.current = onChange;
    const retire = () => {
      account.current = { id: null, epoch: account.current.epoch + 1 };
    };
    const sync = (event) => {
      if (event.key !== 'user' && event.key !== null) return;
      // The observing frame receives sessionStorage events too. Compare
      // against its own localStorage wrapper, which differs from the parent's.
      try {
        if (
          event.storageArea &&
          event.storageArea !==
            (event.currentTarget?.localStorage ?? globalThis.localStorage)
        )
          return;
      } catch {
        // Storage access may have been revoked. Recheck the owner below.
      }
      // The storage event can arrive after another write restored A.
      if (
        event.key === null ||
        ('newValue' in event &&
          storedUserId({ getItem: () => event.newValue }) !==
            account.current.id)
      ) {
        retire();
      }
      onChange();
    };
    const sameTabSync = () => {
      // Every login event ends the previous epoch, even when React
      // batches a switch away and back into a single render.
      retire();
      onChange();
    };
    window.addEventListener('storage', sync);
    window.addEventListener(USER_DATA_EVENT, sameTabSync);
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
      window.removeEventListener(USER_DATA_EVENT, sameTabSync);
      window.removeEventListener('focus', onChange);
      window.removeEventListener('pageshow', onChange);
      document.removeEventListener('visibilitychange', onChange);
    };
  }, []);
  const login = useSyncExternalStore(subscribe, snapshot, () => null);
  const getUserId = useCallback(
    (retire = false) => {
      if (!login || account.current !== login) return null;
      // The interceptor may be the only observer of an A -> B -> A switch.
      if (retire) {
        account.current = { id: null, epoch: login.epoch + 1 };
      }
      if (snapshot() !== login || login.id !== userId) {
        notify.current?.();
        return null;
      }
      return login.id;
    },
    [userId, login, snapshot],
  );
  return { owner: login?.id, epoch: login?.epoch, getUserId };
}

// A late 401 must never run the shared logout handler for another account.
// Check ownership after Axios's request interceptor too, since it obtains
// the user header asynchronously and may retry a security challenge.
export async function requestGame(
  api,
  userId,
  t,
  url,
  { body, signal, getUserId = () => storedUserId() } = {},
) {
  let retired = false;
  const current = (requestOwner) => {
    if (
      retired ||
      signal?.aborted ||
      !Number.isSafeInteger(userId) ||
      userId <= 0
    )
      return false;
    try {
      const mismatch =
        requestOwner !== undefined && requestOwner !== String(userId);
      // Notify the login even if storage has already switched back.
      const owner = mismatch ? getUserId(true) : getUserId();
      retired = mismatch || owner !== userId;
    } catch {
      retired = true;
    }
    return !retired;
  };
  const changed = () => ({
    error: t('games.herugolf.changed'),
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
      disableDuplicate: true,
      // Only the interceptor's current read may supply the owner, even
      // when a security challenge retries a previously authorized request.
      requireFreshUserHeader: true,
      transformRequest: [
        ...[].concat(api.defaults?.transformRequest ?? []),
        function checkOwner(data, headers) {
          if (!current(headers.get('New-API-User') ?? null))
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
    return { error: t('games.herugolf.invalid'), network: true };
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

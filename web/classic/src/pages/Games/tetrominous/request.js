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

import { readGameStorage } from '../common/gameStorage';
import { accountId } from './engine';

// One subscription per page. A same-tab write has no storage event, so
// request and draft guards also notify React when they detect a switch.
// The snapshot itself must remain side-effect free.
export function createPuzzleAccount(
  userId,
  events = globalThis.window,
  storage,
) {
  const snapshot = () => accountId(readGameStorage('user', storage).value);
  let onChange;
  return {
    userId,
    snapshot,
    subscribe(notify) {
      onChange = notify;
      const sync = (event) => {
        if (event.key === 'user' || event.key === null) notify();
      };
      events.addEventListener('storage', sync);
      return () => {
        events.removeEventListener('storage', sync);
        onChange = null;
      };
    },
    storedUserId() {
      const owner = snapshot();
      if (owner !== userId) onChange?.();
      return owner;
    },
  };
}

// Common game requests handle a 401 by logging out the current browser
// account. Keep authentication errors local to the originating puzzle.
export async function requestPuzzle(
  client,
  userId,
  getUserId,
  signal,
  t,
  path,
  body,
) {
  const active = () => !signal.aborted && getUserId() === userId;
  const stale = { network: true, error: t('games.tetrominous.changed') };
  if (!active()) return stale;
  try {
    const { data } = await client.request({
      url: '/api/game/tetrominous' + path,
      method: body === undefined ? 'get' : 'post',
      data: body,
      signal,
      skipErrorHandler: true,
      // Axios reads the user in its request interceptor. Recheck after
      // that async step and on any security-challenge replay.
      transformRequest: [
        (value, headers) => {
          if (
            !active() ||
            String(headers.get('New-API-User')) !== String(userId)
          )
            throw new Error('Account changed');
          return value;
        },
        ...client.defaults.transformRequest,
      ],
    });
    if (!active()) return stale;
    if (data?.success === true) return { data: data.data };
    if (
      data?.success === false &&
      typeof data.message === 'string' &&
      data.message
    )
      return { error: data.message };
    return { network: true, error: t('games.tetrominous.invalid') };
  } catch (error) {
    if (!active()) return stale;
    const status = error?.response?.status;
    if (status === 401)
      return { auth: true, error: t('登录已过期，请重新登录') };
    if (status === 429)
      return { limited: true, error: t('操作太快了，请稍后再试') };
    const message = error?.response?.data?.message;
    return {
      network: true,
      error:
        typeof message === 'string' && message
          ? message
          : t('网络异常，本次结果以游戏币明细为准'),
    };
  }
}

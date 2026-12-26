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
import { storedUserId } from './draft';

// The shared game client handles a 401 before the component sees it. Here
// even that side effect must belong to the account that issued the request.
export function createTracksClient(
  api,
  userId,
  t,
  onUnauthorized,
  getUserId = storedUserId,
) {
  return async (path, signal, data) => {
    const current = () => !signal.aborted && getUserId() === userId;
    const stale = { error: t('games.tracks.changed'), network: true };
    try {
      const response = await api.request({
        url: '/api/game/tracks' + path,
        method: data === undefined ? 'get' : 'post',
        data,
        signal,
        skipErrorHandler: true,
        // The global interceptor reads the active login asynchronously.
        // Check its final header before sending even a start request.
        transformRequest: [
          function (body, headers) {
            if (!current() || headers.get('New-API-User') !== String(userId))
              throw new CanceledError('Tracks account changed', this);
            return body;
          },
          ...api.defaults.transformRequest,
        ],
      });
      if (!current()) return stale;
      const envelope = response.data;
      if (envelope?.success === true) return { data: envelope.data };
      if (envelope?.success === false && typeof envelope.message === 'string')
        return { error: envelope.message };
      return { error: t('games.tracks.invalid'), network: true };
    } catch (error) {
      if (!current()) return stale;
      const status = error.response?.status;
      if (status === 401) {
        onUnauthorized(error);
        return { error: t('登录已过期，请重新登录'), auth: true };
      }
      if (status === 429)
        return { error: t('操作太快了，请稍后再试'), limited: true };
      const message = error.response?.data?.message;
      if (typeof message === 'string' && message && status < 500)
        return { error: message };
      return {
        error: t('网络异常，本次结果以游戏币明细为准'),
        network: true,
      };
    }
  };
}

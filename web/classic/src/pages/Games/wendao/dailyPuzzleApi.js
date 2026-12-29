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

import { API as gameClient } from '../../../helpers';
import { isSealUnauthorized, sealField } from './journey/seal_view';

function dailyReply(response) {
  const data = sealField(response, 'data');
  if (sealField(data, 'success') === true)
    return { __proto__: null, data: sealField(data, 'data') };
  return { __proto__: null, error: sealField(data, 'message') };
}

// 每日解谜读写都转发取消信号，换日、换号或卸载即可中止。
export const dailyPuzzleApi = {
  async get(url, t, config) {
    // gameGet 会在调用方检查账号前处理 401，旧请求可能登出刚切换的账号。
    try {
      const response = await gameClient.get(url, {
        ...config,
        skipErrorHandler: true,
      });
      return dailyReply(response);
    } catch (error) {
      if (isSealUnauthorized(error)) return { __proto__: null, auth: true };
      return {
        __proto__: null,
        network: true,
        error: t('加载失败，请刷新重试'),
      };
    }
  },
  async post(url, body, config) {
    const response = await gameClient.post(url, body, {
      ...config,
      skipErrorHandler: true,
    });
    return dailyReply(response);
  },
};

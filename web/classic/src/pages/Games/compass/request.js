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

export function accountId(user) {
  try {
    return user &&
      typeof user === 'object' &&
      !Array.isArray(user) &&
      Object.hasOwn(user, 'id') &&
      Number.isSafeInteger(user.id) &&
      user.id > 0
      ? user.id
      : null;
  } catch {
    // A damaged object or Proxy must fail closed. Account ownership is a
    // security boundary, so a throwing getter cannot be allowed to dispatch.
    return null;
  }
}

export function storedUserId() {
  return accountId(readGameStorage('user').value);
}

// The shared API interceptor reads storage at dispatch time. Scope both
// reads and writes to this account and handle 401 locally so a late error
// can never sign out the next user.
export async function requestCompass(api, userId, signal, t, url, body) {
  const current = () =>
    !signal.aborted && userId > 0 && storedUserId() === userId;
  const changed = { error: t('games.compass.changed'), network: true };
  if (!current()) return changed;
  const config = { signal, skipErrorHandler: true, disableDuplicate: true };
  try {
    const { data } =
      body === undefined
        ? await api.get(url, config)
        : await api.post(url, body, config);
    if (!current()) return changed;
    if (data?.success === true) return { data: data.data };
    if (
      data?.success === false &&
      typeof data.message === 'string' &&
      data.message
    )
      return { error: data.message };
  } catch (error) {
    if (!current()) return changed;
    const status = error?.response?.status;
    if (status === 401)
      return { auth: true, error: t('登录已过期，请重新登录') };
    if (status === 429)
      return { limited: true, error: t('操作太快了，请稍后再试') };
    const message = error?.response?.data?.message;
    if (status && status < 500 && typeof message === 'string' && message)
      return { error: message };
  }
  return { network: true, error: t('网络异常，本次结果以游戏币明细为准') };
}

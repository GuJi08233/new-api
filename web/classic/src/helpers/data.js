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

export function setStatusData(data) {
  localStorage.setItem('status', JSON.stringify(data));
  localStorage.setItem('system_name', data.system_name);
  localStorage.setItem('logo', data.logo);
  localStorage.setItem('footer_html', data.footer_html);
  localStorage.setItem('quota_per_unit', data.quota_per_unit);
  // 兼容：保留旧字段，同时写入新的额度展示类型
  localStorage.setItem('display_in_currency', data.display_in_currency);
  localStorage.setItem('quota_display_type', data.quota_display_type || 'USD');
  localStorage.setItem('enable_drawing', data.enable_drawing);
  localStorage.setItem('enable_task', data.enable_task);
  localStorage.setItem('enable_data_export', data.enable_data_export);
  localStorage.setItem('chats', JSON.stringify(data.chats));
  localStorage.setItem(
    'data_export_default_time',
    data.data_export_default_time,
  );
  localStorage.setItem(
    'default_collapse_sidebar',
    data.default_collapse_sidebar,
  );
  localStorage.setItem('mj_notify_enabled', data.mj_notify_enabled);
  if (data.chat_link) {
    // localStorage.setItem('chat_link', data.chat_link);
  } else {
    localStorage.removeItem('chat_link');
  }
  if (data.chat_link2) {
    // localStorage.setItem('chat_link2', data.chat_link2);
  } else {
    localStorage.removeItem('chat_link2');
  }
  if (data.docs_link) {
    localStorage.setItem('docs_link', data.docs_link);
  } else {
    localStorage.removeItem('docs_link');
  }
}

export const USER_DATA_EVENT = 'user-data-change';

export function setUserData(data) {
  localStorage.setItem('user', JSON.stringify(data));
  // Browsers only send the storage event to other documents.
  globalThis.window?.dispatchEvent?.(new Event(USER_DATA_EVENT));
}

// Only an own data property can identify an account. Context objects may
// expose accessors or revoked proxies instead of JSON data.
export function accountId(user) {
  try {
    if (!user || typeof user !== 'object' || Array.isArray(user)) return null;
    const id = Object.getOwnPropertyDescriptor(user, 'id')?.value;
    return Number.isSafeInteger(id) && id > 0 && user.id === id ? id : null;
  } catch {
    return null;
  }
}

// A damaged login must not crash the layout before a game can mount.
// Never remove a replacement written by another tab during recovery.
export function readStoredUser(storage) {
  let raw;
  try {
    storage ??= globalThis.localStorage;
    raw = storage.getItem('user');
    if (typeof raw !== 'string') return null;
    const user = JSON.parse(raw);
    if (accountId(user) !== null) return user;
  } catch (error) {
    if (raw === undefined || !(error instanceof SyntaxError)) return null;
  }
  try {
    if (storage.getItem('user') === raw) storage.removeItem('user');
  } catch {
    // Storage can be read-only in private browsing.
  }
  return null;
}

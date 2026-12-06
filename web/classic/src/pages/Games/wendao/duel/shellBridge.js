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

// 轻量桥接层：避免 DuelRun 在无完整 Semi 环境的隔离单测里静态拉起 store / confirm 模块，
// 在问道主壳加载时由 World.jsx 同步注册 PhoneOverlay、useWendao 与 useWendaoConfirm，确保首帧直挂手机壳浮层与确认框。
let registered = null;
let pendingLoad = null;

export const registerDuelShell = (api) => {
  if (api?.PhoneOverlay && api?.useWendao && api?.useWendaoConfirm) {
    registered = api;
  }
};

export const getDuelShell = () => registered;

export const loadDuelShell = () => {
  if (registered) return Promise.resolve(registered);
  if (
    typeof document === 'undefined' ||
    typeof document.querySelector !== 'function' ||
    !document.querySelector('.wd-phone')
  ) {
    return Promise.resolve(null);
  }
  if (!pendingLoad) {
    pendingLoad = Promise.all([
      import('../Sheet'),
      import('../store'),
      import('../confirm'),
    ])
      .then(([sheet, store, confirmMod]) => {
        if (
          sheet?.PhoneOverlay &&
          store?.useWendao &&
          confirmMod?.useWendaoConfirm
        ) {
          registered = {
            PhoneOverlay: sheet.PhoneOverlay,
            useWendao: store.useWendao,
            useWendaoConfirm: confirmMod.useWendaoConfirm,
          };
        }
        return registered;
      })
      .catch(() => null);
  }
  return pendingLoad;
};

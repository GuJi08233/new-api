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

// 抽屉和确认框打开时，焦点仍可能在棋盘或打开弹层的按钮上。
export function isGameOverlayOpen() {
  return !!globalThis.document?.querySelector?.(
    '.game-drawer-panel[aria-modal="true"], .semi-modal-wrap:not(.semi-modal-displayNone *)',
  );
}

export function shouldIgnoreGameKey(event) {
  if (event.defaultPrevented || event.isComposing) return true;
  if (
    event.target?.closest?.(
      'input, textarea, select, [contenteditable], [role="textbox"], [role="combobox"], [role="slider"], [role="dialog"], .semi-modal',
    )
  )
    return true;

  const activation =
    event.code === 'Space' ||
    event.key === ' ' ||
    event.key === 'Enter' ||
    event.code === 'Enter';
  if (activation && event.target?.closest?.('button, a[href], [role="button"]'))
    return true;

  return isGameOverlayOpen();
}

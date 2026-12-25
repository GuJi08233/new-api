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

import { useEffect, useRef } from 'react';
import { beginSwipe, swipeDelta } from './pointer';

const SWIPE_PX = 24;

// 格子用原生 click，只有越过阈值的拖动才交给棋盘。
export function useBoardSwipe(sessionId, onSwipe) {
  const swipe = useRef(null);
  const pendingClick = useRef(null);

  useEffect(() => {
    swipe.current = null;
    pendingClick.current = null;
  }, [sessionId]);

  const cancel = (event) => {
    if (swipe.current?.id === event.pointerId) swipe.current = null;
  };

  return {
    onPointerDown(event) {
      if (!sessionId || event.button !== 0 || swipe.current) return;
      swipe.current = beginSwipe(null, event);
      if (swipe.current) pendingClick.current = null;
    },
    onPointerMove(event) {
      const start = swipe.current;
      if (!start || start.id !== event.pointerId || start.dragging) return;
      if (!swipeDelta(start, event, SWIPE_PX)) return;
      start.dragging = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerUp(event) {
      const start = swipe.current;
      if (!start || start.id !== event.pointerId) return;
      swipe.current = null;
      const delta = swipeDelta(start, event, SWIPE_PX);
      if (start.dragging || delta) pendingClick.current = event.pointerId;
      if (delta) onSwipe(delta);
    },
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onLostPointerCapture(event) {
      // 触屏的隐式捕获从格子转给棋盘时，格子也会冒泡这个事件。
      if (!event.currentTarget.hasPointerCapture?.(event.pointerId))
        cancel(event);
    },
    onClickCapture(event) {
      if (pendingClick.current === null || event.detail === 0) return;
      const id = event.nativeEvent.pointerId;
      if (id != null && id !== pendingClick.current) return;
      pendingClick.current = null;
      event.stopPropagation();
    },
  };
}

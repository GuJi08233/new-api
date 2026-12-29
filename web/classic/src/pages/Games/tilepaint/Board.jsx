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

import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const directions = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  a: [0, -1],
  d: [0, 1],
  w: [-1, 0],
  s: [1, 0],
};

export function isComposing(event) {
  return (
    event.isComposing ||
    event.nativeEvent?.isComposing ||
    event.keyCode === 229 ||
    event.nativeEvent?.keyCode === 229
  );
}

// Interpolate skipped cells, including the final pointerup coordinates.
// Each stroke paints a fixed value even when it crosses its own path.
function segment([r, c], [y, x]) {
  const steps = Math.max(Math.abs(y - r), Math.abs(x - c));
  const points = [];
  for (let i = 1; i <= steps; i++) {
    points.push([
      r + Math.round(((y - r) * i) / steps),
      c + Math.round(((x - c) * i) / steps),
    ]);
  }
  return points;
}

export default function Board({
  puzzle,
  grid,
  stroke,
  analysis,
  disabled,
  onEdit,
  onPainting,
}) {
  const { t } = useTranslation();
  const { size: n, regions } = puzzle;
  const [brush, setBrush] = useState(1);
  const [cursor, setCursor] = useState(0);
  const board = useRef(null);
  const active = useRef(null);
  const rightPointer = useRef(null);
  const labels = analysis.lines.map(({ clue, black }) =>
    clue < 0
      ? t('games.tilepaint.unclued')
      : t('games.tilepaint.count', { black, clue }),
  );
  const clues = analysis.lines.map(({ clue, black, bad }, i) => {
    const label = labels[i];
    return (
      <span
        key={i}
        data-line={i}
        className='tilepaint-clue'
        title={label}
        aria-label={label}
        data-state={
          bad ? 'bad' : clue === black ? 'good' : clue < 0 ? 'none' : 'open'
        }
      >
        {clue < 0 ? '–' : clue}
      </span>
    );
  });
  const tools = [
    [1, '■', t('games.tilepaint.black')],
    [2, '×', t('games.tilepaint.white')],
    [0, '◇', t('games.tilepaint.erase')],
  ];
  const names = [t('games.tilepaint.empty'), tools[0][2], tools[1][2]];
  const release = useCallback(() => {
    const current = active.current;
    if (!current) return;
    active.current = null;
    onPainting(false);
    try {
      current.element.releasePointerCapture?.(current.id);
    } catch {
      // The browser may already have cancelled a touch.
    }
  }, [onPainting]);
  // Undo, redo and reset replace the grid independently of pointer events.
  // Retire the brush before a late pointerup can append to the old stroke.
  useLayoutEffect(() => {
    if (active.current && active.current.key !== stroke) release();
  }, [grid, stroke, release]);
  useLayoutEffect(() => {
    if (disabled) release();
    const element = board.current;
    const events = globalThis.window;
    const observer =
      element &&
      typeof ResizeObserver !== 'undefined' &&
      new ResizeObserver(() => {
        const rect = active.current?.rect;
        if (!rect) return;
        const current = element.getBoundingClientRect();
        if (current.width !== rect.width || current.height !== rect.height)
          release();
      });
    observer?.observe?.(element);
    events?.addEventListener('resize', release);
    events?.addEventListener('blur', release);
    return () => {
      observer?.disconnect?.();
      events?.removeEventListener('resize', release);
      events?.removeEventListener('blur', release);
      release();
    };
  }, [release, disabled, n]);

  const select = (r, c, reveal = false) => {
    const cell = r * n + c;
    setCursor(cell);
    const target = board.current?.querySelector?.(`[data-cell="${cell}"]`);
    target?.focus({ preventScroll: true });
    if (reveal)
      target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };
  const next = (r, c, white) => {
    const value = white ? 2 : brush;
    return grid[r][c] === value ? 0 : value;
  };
  const single = (r, c, value) => {
    if (disabled || active.current) return;
    select(r, c);
    onEdit({ points: [[r, c]], value });
  };
  const begin = (e, r, c) => {
    if (
      disabled ||
      !board.current ||
      active.current ||
      e.isPrimary === false ||
      (e.button !== 0 && e.button !== 2)
    )
      return;
    e.preventDefault();
    select(r, c);
    const element = board.current;
    const rect = element.getBoundingClientRect();
    const value = next(r, c, e.button === 2);
    const stroke = {
      key: {},
      id: e.pointerId,
      buttonMask: e.button === 2 ? 2 : 1,
      element,
      rect,
      last: [r, c],
      value,
    };
    active.current = stroke;
    onPainting(true);
    rightPointer.current = e.button === 2 ? e.pointerId : null;
    try {
      if (element.setPointerCapture) element.setPointerCapture(e.pointerId);
      else release();
    } catch {
      // Keep a tap usable if the pointer ended before capture.
      release();
    }
    onEdit({ points: [[r, c]], value, stroke: stroke.key });
  };
  const move = (event) => {
    const stroke = active.current;
    if (!stroke || event.pointerId !== stroke.id || disabled) return;
    // Releasing one button while another is held sends a move, not an up.
    if (event.type === 'pointermove' && !(event.buttons & stroke.buttonMask)) {
      release();
      return;
    }
    const rect = stroke.element.getBoundingClientRect();
    if (
      rect.width !== stroke.rect.width ||
      rect.height !== stroke.rect.height
    ) {
      release();
      return;
    }
    const y = ((event.clientY - rect.top) * n) / rect.height;
    const x = ((event.clientX - rect.left) * n) / rect.width;
    if (!Number.isFinite(y) || !Number.isFinite(x)) return;
    const outside = y < 0 || y >= n || x < 0 || x >= n;
    if (outside && stroke.outside) return;
    let r = Math.floor(y);
    let c = Math.floor(x);
    if (outside) {
      // Clip a fast exit at the first edge crossed. Motion outside the
      // board must not paint the perimeter or bridge a later re-entry.
      const y0 = stroke.last[0] + 0.5;
      const x0 = stroke.last[1] + 0.5;
      const dy = y - y0;
      const dx = x - x0;
      const fraction = Math.min(
        dy ? ((dy > 0 ? n : 0) - y0) / dy : Infinity,
        dx ? ((dx > 0 ? n : 0) - x0) / dx : Infinity,
      );
      r = Math.max(0, Math.min(n - 1, Math.floor(y0 + dy * fraction)));
      c = Math.max(0, Math.min(n - 1, Math.floor(x0 + dx * fraction)));
    }
    const points = stroke.outside ? [[r, c]] : segment(stroke.last, [r, c]);
    stroke.outside = outside;
    stroke.last = [r, c];
    if (points.length) {
      setCursor(r * n + c);
      onEdit({ points, value: stroke.value, stroke: stroke.key });
    }
  };
  const cancel = (event) => {
    if (event.pointerId === active.current?.id) release();
  };
  const keyboard = (e, r, c) => {
    if (
      disabled ||
      active.current ||
      isComposing(e) ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey
    )
      return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const direction = directions[key];
    if (direction) {
      e.preventDefault();
      const y = r + direction[0],
        x = c + direction[1];
      if (y >= 0 && y < n && x >= 0 && x < n) select(y, x, true);
      return;
    }
    if (!['0', '1', '2', 'Delete', 'Backspace', ' ', 'Enter'].includes(key))
      return;
    e.preventDefault();
    if (e.repeat) return;
    const value =
      key === ' ' || key === 'Enter'
        ? next(r, c, e.shiftKey)
        : Number(key) || 0;
    single(r, c, value);
  };
  return (
    <>
      <div
        className='tilepaint-brush'
        role='group'
        aria-label={t('games.tilepaint.brush')}
      >
        {tools.map(([value, symbol, label]) => (
          <button
            type='button'
            key={symbol}
            disabled={disabled}
            aria-pressed={brush === value}
            onClick={() => {
              release();
              setBrush(value);
            }}
          >
            <span aria-hidden='true'>{symbol}</span>
            {label}
          </button>
        ))}
      </div>
      <div className='tilepaint-sheet' style={{ '--n': n }}>
        <div className='tilepaint-cols'>{clues.slice(n)}</div>
        <div className='tilepaint-rows'>{clues.slice(0, n)}</div>
        <div
          ref={board}
          role='grid'
          className='tilepaint-board'
          aria-label={t('games.tilepaint.board', { size: n })}
          onPointerMove={move}
          onPointerUp={(e) => {
            move(e);
            const last = active.current?.last;
            if (last && active.current.id === e.pointerId) select(...last);
            cancel(e);
          }}
          onPointerCancel={cancel}
          onLostPointerCapture={cancel}
          onContextMenu={(e) => e.preventDefault()}
        >
          {regions.map((row, r) => (
            <div role='row' key={r}>
              {row.map((id, c) => {
                const v = r * n + c,
                  mark = grid[r][c];
                const bad = analysis.conflicts.has(v);
                const label = t('games.tilepaint.cell', {
                  row: r + 1,
                  col: c + 1,
                  id: id + 1,
                  state: names[mark],
                  rowClue: labels[r],
                  colClue: labels[n + c],
                });
                return (
                  <div
                    role='gridcell'
                    key={c}
                    data-cell={v}
                    className='tilepaint-cell'
                    tabIndex={!disabled && cursor === v ? 0 : -1}
                    aria-disabled={disabled}
                    aria-label={label}
                    aria-invalid={bad}
                    data-mark={mark}
                    data-region={id}
                    data-right={(c + 1 < n && row[c + 1] !== id) || undefined}
                    data-bottom={
                      (r + 1 < n && regions[r + 1][c] !== id) || undefined
                    }
                    data-top={(r > 0 && regions[r - 1][c] !== id) || undefined}
                    data-left={(c > 0 && row[c - 1] !== id) || undefined}
                    onFocus={() => setCursor(v)}
                    onKeyDown={(e) => keyboard(e, r, c)}
                    onPointerDown={(e) => begin(e, r, c)}
                    onClick={(e) => {
                      // Native pointer clicks already painted on pointerdown.
                      // Keep keyboard and assistive-technology activation.
                      if (e.detail > 0 || e.nativeEvent?.pointerType) return;
                      single(r, c, next(r, c, false));
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (e.nativeEvent?.pointerType === 'touch') return;
                      // A right drag may open the menu over a different tile.
                      const id = e.nativeEvent?.pointerId;
                      if (
                        rightPointer.current !== null &&
                        (id === undefined || id === rightPointer.current)
                      ) {
                        rightPointer.current = null;
                        return;
                      }
                      single(r, c, next(r, c, true));
                    }}
                  >
                    {mark === 2 && <span aria-hidden='true'>×</span>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

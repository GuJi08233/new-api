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

import { landings } from './engine';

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
  const { size: n, clues } = puzzle;
  const [brush, setBrush] = useState(1);
  const [cursor, setCursor] = useState(() =>
    clues.flat().findIndex((value) => !value),
  );
  const board = useRef(null);
  const active = useRef(null);
  const suppressMenu = useRef(false);
  const distance = clues[Math.floor(cursor / n)][cursor % n];
  const targets = distance ? landings(cursor, n, distance) : [];
  const tools = [
    [1, '■', t('games.kuroshuto.black')],
    [2, '•', t('games.kuroshuto.dot')],
    [0, '×', t('games.kuroshuto.erase')],
  ];
  const names = [t('games.kuroshuto.empty'), tools[0][2], tools[1][2]];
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
    events?.addEventListener('pagehide', release);
    return () => {
      observer?.disconnect?.();
      events?.removeEventListener('resize', release);
      events?.removeEventListener('blur', release);
      events?.removeEventListener('pagehide', release);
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
  const next = (r, c, right) => {
    const value = right ? 2 : brush;
    return grid[r][c] === value ? 0 : value;
  };
  const single = (r, c, value) => {
    if (disabled || active.current) return;
    select(r, c);
    if (clues[r][c]) return;
    onEdit({ points: [[r, c]], value });
  };
  const begin = (e, r, c) => {
    // A secondary press can produce a menu even when another device owns
    // the stroke. Its menu may arrive after subsequent strokes have ended.
    if (e.button === 2 || e.buttons & 2) suppressMenu.current = true;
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
    if (clues[r][c]) return;
    const element = board.current;
    const rect = element.getBoundingClientRect();
    const value = next(r, c, e.button === 2);
    const stroke = {
      key: {},
      id: e.pointerId,
      button: e.button,
      element,
      rect,
      last: [r, c],
      value,
    };
    active.current = stroke;
    onPainting(true);
    try {
      if (element.setPointerCapture) element.setPointerCapture(e.pointerId);
      else release();
    } catch {
      // Keep a tap usable if the pointer ended before capture.
      release();
    }
    onEdit({ points: [[r, c]], value, stroke: stroke.key });
  };
  const move = (event, ending = false) => {
    // Chording sends pointermove for intermediate presses and releases.
    // A menu can follow the last button up, even for a left-button stroke.
    if (event.buttons & 2 || event.button === 2) suppressMenu.current = true;
    const stroke = active.current;
    if (!stroke || event.pointerId !== stroke.id || disabled) return;
    const mask = stroke.button === 2 ? 2 : 1;
    if (
      ending
        ? event.button !== undefined && event.button !== stroke.button
        : event.buttons !== undefined && !(event.buttons & mask)
    ) {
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
    const path = stroke.outside ? [[r, c]] : segment(stroke.last, [r, c]);
    const points = path.filter(([y, x]) => !clues[y][x]);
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
    if (key === 'ContextMenu' || (e.shiftKey && key === 'F10')) {
      // Handle the focused cell directly. A late pointer menu can arrive
      // before the keyboard's menu, and either can lack a pointer ID.
      e.preventDefault?.();
      suppressMenu.current = true;
      if (!e.repeat) single(r, c, next(r, c, true));
      return;
    }
    const direction = directions[key];
    if (Array.isArray(direction)) {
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
        className='kuroshuto-brush'
        role='group'
        aria-label={t('games.kuroshuto.brush')}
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
      <div
        ref={board}
        role='grid'
        className='kuroshuto-board'
        aria-label={t('games.kuroshuto.board', { size: n })}
        style={{ '--n': n }}
        onPointerMove={move}
        onPointerUp={(e) => {
          move(e, true);
          const last = active.current?.last;
          if (last && active.current.id === e.pointerId) select(...last);
          cancel(e);
        }}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onContextMenu={(e) => e.preventDefault()}
      >
        {clues.map((row, r) => (
          <div role='row' key={r}>
            {row.map((clue, c) => {
              const v = r * n + c;
              const mark = grid[r][c];
              const hits = analysis.hits.get(v);
              const state = clue
                ? t('games.kuroshuto.clue', { clue, hits })
                : names[mark];
              return (
                <div
                  role='gridcell'
                  key={c}
                  data-cell={v}
                  className='kuroshuto-cell'
                  tabIndex={!disabled && cursor === v ? 0 : -1}
                  aria-disabled={disabled}
                  aria-readonly={!!clue}
                  aria-selected={!!clue && v === cursor}
                  data-target={targets.includes(v) || undefined}
                  aria-label={t('games.kuroshuto.cell', {
                    row: r + 1,
                    col: c + 1,
                    state,
                  })}
                  aria-invalid={analysis.conflicts.has(v)}
                  title={clue ? state : undefined}
                  data-clue={clue || undefined}
                  data-mark={mark}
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
                    if (
                      suppressMenu.current ||
                      e.nativeEvent?.pointerType === 'touch' ||
                      e.nativeEvent?.sourceCapabilities?.firesTouchEvents
                    )
                      return;
                    single(r, c, next(r, c, true));
                  }}
                >
                  {clue > 0 && (
                    <>
                      <span aria-hidden='true'>{clue}</span>
                      <b aria-hidden='true'>
                        {hits === 1 ? '✓' : hits > 1 ? '+' : '−'}
                      </b>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
}

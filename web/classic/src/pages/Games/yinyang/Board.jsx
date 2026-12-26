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

import React, { useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, LockKeyhole } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export default function Board({
  puzzle,
  marks,
  result,
  change,
  locked,
  brush,
}) {
  const { t } = useTranslation();
  const { size: n, clues } = puzzle;
  const [cursor, setCursor] = useState(0);
  const frame = useRef(null);
  const cells = useRef([]);
  const stroke = useRef(null);
  const [capacity, setCapacity] = useState(n);
  const [offset, setOffset] = useState(0);
  const shown = Math.min(n, capacity);
  const left = Math.max(
    (cursor % n) - shown + 1,
    Math.min(offset, cursor % n, n - shown),
  );

  useLayoutEffect(() => {
    const node = frame.current;
    if (!node) return;
    const measure = () =>
      setCapacity(Math.max(1, Math.floor(node.clientWidth / 44)));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const select = (index) => {
    setOffset(left);
    setCursor(index);
  };
  const move = (index) => {
    select(index);
    // The destination may be just beyond the mounted columns.
    cells.current[index]?.focus({ preventScroll: true });
  };
  const focusAfterShift = useRef(true);
  useLayoutEffect(() => {
    if (focusAfterShift.current)
      cells.current[cursor]?.focus({ preventScroll: true });
    focusAfterShift.current = false;
  }, [cursor, left]);

  const paint = (i, value) => {
    select(i);
    if (
      locked ||
      clues[Math.floor(i / n)][i % n] ||
      marks[Math.floor(i / n)][i % n] === value
    )
      return;
    change({ type: 'paint', cells: [i], value });
    if (stroke.current) stroke.current.painted = true;
  };
  const press = (event, i, value) => {
    if (event.button !== 0 || event.isPrimary === false || stroke.current)
      return;
    move(i);
    if (locked || clues[Math.floor(i / n)][i % n]) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    stroke.current = { id: event.pointerId, value, last: i, painted: false };
    paint(i, value);
  };
  const drag = (event) => {
    const active = stroke.current;
    if (!active || active.id !== event.pointerId || locked) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.floor(((event.clientX - rect.left) * shown) / rect.width);
    const y = Math.floor(((event.clientY - rect.top) * n) / rect.height);
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      x < 0 ||
      x >= shown ||
      y < 0 ||
      y >= n
    )
      return;
    const end = y * n + left + x;
    if (active.last === end) return;
    // Fill skipped cells on fast swipes. The brush stays the same across
    // locked pearls and backtracking over a painted cell is harmless.
    const r = Math.floor(active.last / n),
      c = active.last % n;
    const dy = y - r,
      dx = left + x - c;
    const distance = Math.max(Math.abs(dx), Math.abs(dy));
    const path = [];
    for (let step = 1; step <= distance; step++) {
      const rr = r + Math.round((dy * step) / distance),
        cc = c + Math.round((dx * step) / distance);
      if (!clues[rr][cc] && marks[rr][cc] !== active.value)
        path.push(rr * n + cc);
    }
    active.last = end;
    if (!clues[y][x]) setCursor(end);
    if (path.length) {
      change({
        type: 'paint',
        cells: path,
        value: active.value,
        continueStroke: active.painted,
      });
      active.painted = true;
    }
  };
  const release = (event) => {
    if (!stroke.current || stroke.current.id !== event.pointerId) return;
    stroke.current = null;
    cells.current[cursor]?.focus({ preventScroll: true });
  };
  const keyDown = (event, i, value) => {
    if (
      event.altKey ||
      event.isComposing ||
      event.nativeEvent?.isComposing ||
      stroke.current
    )
      return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      if (!event.repeat)
        change({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      return;
    }
    const r = Math.floor(i / n),
      c = i % n;
    let next = i;
    switch (key) {
      case 'arrowleft':
        if (c > 0) next--;
        break;
      case 'arrowright':
        if (c < n - 1) next++;
        break;
      case 'arrowup':
        if (r > 0) next -= n;
        break;
      case 'arrowdown':
        if (r < n - 1) next += n;
        break;
      case ' ':
      case 'enter':
        if (!event.repeat) paint(i, (value + 1) % 3);
        break;
      case '1':
      case '2':
        if (!event.repeat) paint(i, Number(key));
        break;
      case '0':
      case 'delete':
      case 'backspace':
        paint(i, 0);
        break;
      default:
        return;
    }
    event.preventDefault();
    if (next !== i) {
      focusAfterShift.current = !cells.current[next];
      move(next);
    }
  };
  const shift = (direction) => {
    const start = Math.max(
      0,
      Math.min(n - shown, left + direction * Math.max(shown - 1, 1)),
    );
    const next = cursor + start - left;
    select(next);
    setOffset(start);
  };

  return (
    <>
      {shown < n && (
        <div className='yinyang-nav'>
          <button
            type='button'
            aria-label={t('games.yinyang.previous')}
            disabled={left === 0}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          <svg
            className='yinyang-map'
            aria-hidden='true'
            viewBox={`0 0 ${n} ${n}`}
          >
            <rect width={n} height={n} fill='#bdc9bb' />
            {marks.map((row, r) =>
              row.map((v, c) =>
                v ? (
                  <circle
                    key={r * n + c}
                    cx={c + 0.5}
                    cy={r + 0.5}
                    r='.4'
                    fill={v === 1 ? '#fffef6' : '#10262a'}
                  />
                ) : null,
              ),
            )}
            <rect
              x={left + 0.08}
              y='.08'
              width={shown - 0.16}
              height={n - 0.16}
              stroke='#b75524'
              strokeWidth='.16'
              fill='none'
            />
          </svg>
          <span aria-live='polite'>
            {t('games.yinyang.range', {
              first: left + 1,
              last: left + shown,
              total: n,
            })}
          </span>
          <button
            type='button'
            aria-label={t('games.yinyang.next')}
            disabled={left + shown === n}
            onClick={() => shift(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      <div className='yinyang-frame' ref={frame}>
        <div
          className='yinyang-board'
          style={{ '--cols': shown }}
          onPointerMove={drag}
          onPointerUp={release}
          onLostPointerCapture={release}
          onPointerCancel={release}
        >
          {marks.map((line, r) =>
            line.map((value, c) => {
              if (c < left || c >= left + shown) return null;
              const i = r * n + c;
              const clue = clues[r][c];
              const island =
                result.whiteIslands.has(i) || result.blackIslands.has(i);
              const block = result.blocks.has(i);
              const pearl =
                value === 1
                  ? t('games.yinyang.white')
                  : value === 2
                    ? t('games.yinyang.black')
                    : t('games.yinyang.empty');
              const label = clue
                ? t('games.yinyang.clue', { value: pearl })
                : pearl;
              const next = brush ?? (value + 1) % 3;
              return (
                <button
                  type='button'
                  key={i}
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  className='yinyang-cell'
                  data-value={value}
                  data-fixed={!!clue}
                  data-island={island}
                  data-block={block}
                  tabIndex={cursor === i ? 0 : -1}
                  aria-invalid={island || block}
                  aria-label={t('games.yinyang.cell', {
                    row: r + 1,
                    col: c + 1,
                    value: label,
                  })}
                  aria-disabled={locked || !!clue}
                  onFocus={() => select(i)}
                  onKeyDown={(event) => keyDown(event, i, value)}
                  onPointerDown={(event) => press(event, i, next)}
                  onClick={(event) => {
                    // Pointer presses already painted. Keep keyboard/assistive clicks.
                    if (!event.detail || typeof PointerEvent === 'undefined')
                      paint(i, next);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (!stroke.current) paint(i, 2);
                  }}
                >
                  {value !== 0 && (
                    <i className='yinyang-pearl' aria-hidden='true' />
                  )}
                  {!!clue && (
                    <LockKeyhole
                      className='yinyang-lock'
                      aria-hidden='true'
                      strokeWidth={2.6}
                    />
                  )}
                </button>
              );
            }),
          )}
        </div>
      </div>
    </>
  );
}

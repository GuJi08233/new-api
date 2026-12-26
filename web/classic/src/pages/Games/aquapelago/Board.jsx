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
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

// 0 unknown, 2 reef, 1 sea. Fixed brushes keep their color across a stroke.
const cycle = [2, 0, 1];
const overviewColors = ['#fffefa', '#a5e1dc', '#163649'];

export default function Board({
  puzzle,
  marks,
  result,
  change,
  locked,
  tool,
  focusCell,
}) {
  const { t } = useTranslation();
  const { size: n, clues } = puzzle;
  const labels = [
    t('games.aquapelago.empty'),
    t('games.aquapelago.white'),
    t('games.aquapelago.black'),
  ];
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
    if (focusCell) focusCell.current = cells.current[cursor];
    if (focusAfterShift.current)
      cells.current[cursor]?.focus({ preventScroll: true });
    focusAfterShift.current = false;
  }, [cursor, left, focusCell]);

  const paint = (i, value) => {
    select(i);
    if (
      locked ||
      clues[Math.floor(i / n)][i % n] ||
      marks[Math.floor(i / n)][i % n] === value
    )
      return;
    change({ type: 'paint', cells: [i], value });
  };
  const press = (event, i, value) => {
    if (event.button !== 0 || event.isPrimary === false || stroke.current)
      return;
    move(i);
    if (locked || clues[Math.floor(i / n)][i % n]) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    stroke.current = {
      id: event.pointerId,
      value,
      last: i,
      edited: marks[Math.floor(i / n)][i % n] !== value,
    };
    paint(i, value);
  };
  const drag = (event) => {
    const active = stroke.current;
    if (!active || active.id !== event.pointerId || locked) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.floor(((event.clientX - rect.left) * shown) / rect.width);
    const y = Math.floor(((event.clientY - rect.top) * n) / rect.height);
    if (x < 0 || x >= shown || y < 0 || y >= n) return;
    const end = y * n + left + x;
    if (active.last === end) return;
    // Fill skipped cells on fast swipes. The brush stays the same across
    // clues and backtracking over a painted cell is harmless.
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
        continueStroke: active.edited,
      });
      active.edited = true;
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
      event.keyCode === 229 ||
      event.nativeEvent?.keyCode === 229 ||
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
      case 'space':
      case 'enter':
        if (!event.repeat) paint(i, cycle[value]);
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
        <div className='aquapelago-nav'>
          <button
            type='button'
            aria-label={t('games.aquapelago.previous')}
            disabled={left === 0}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          {/* Keep the whole sea visible when only a few columns fit. */}
          <svg
            className='aquapelago-overview'
            aria-hidden='true'
            viewBox={`0 0 ${n * 8} ${n * 8}`}
          >
            {marks.map((row, r) =>
              row.map((v, c) => {
                const i = r * n + c;
                return (
                  <g key={i} transform={`translate(${8 * c} ${8 * r})`}>
                    <rect
                      width='8'
                      height='8'
                      fill={
                        result.invalid.has(i) ? '#d45643' : overviewColors[v]
                      }
                    />
                    {!!clues[r][c] && (
                      <circle
                        cx='4'
                        cy='4'
                        r='2.5'
                        fill='white'
                        stroke='currentColor'
                      />
                    )}
                  </g>
                );
              }),
            )}
            <rect
              x={left * 8 + 1}
              y='1'
              width={shown * 8 - 2}
              height={n * 8 - 2}
              fill='none'
              stroke='#df8626'
              strokeWidth='2'
            />
          </svg>
          <span aria-live='polite'>
            {t('games.aquapelago.range', {
              first: left + 1,
              last: left + shown,
              total: n,
            })}
          </span>
          <button
            type='button'
            aria-label={t('games.aquapelago.next')}
            disabled={left + shown === n}
            onClick={() => shift(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      <div className='aquapelago-frame' ref={frame}>
        <div
          className='aquapelago-board'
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
              const chain = result.chains.get(i);
              const paintValue = tool ?? cycle[value];
              const label = clue
                ? t('games.aquapelago.clue', { value: clue })
                : labels[value];
              return (
                <button
                  type='button'
                  key={i}
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  className='aquapelago-cell'
                  data-value={value}
                  data-clue={clue || undefined}
                  data-chain={chain}
                  data-island={result.islands.has(i)}
                  tabIndex={cursor === i ? 0 : -1}
                  aria-invalid={result.invalid.has(i)}
                  aria-label={t('games.aquapelago.cell', {
                    row: r + 1,
                    col: c + 1,
                    value: label,
                  })}
                  aria-disabled={locked || !!clue}
                  onFocus={() => select(i)}
                  onKeyDown={(event) => keyDown(event, i, value)}
                  onPointerDown={(event) => press(event, i, paintValue)}
                  onClick={(event) => {
                    // Pointer presses already painted. Keep keyboard/assistive clicks.
                    if (
                      stroke.current ||
                      event.nativeEvent?.pointerType === 'touch'
                    )
                      return;
                    if (!event.detail || typeof PointerEvent === 'undefined')
                      paint(i, paintValue);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (
                      !stroke.current &&
                      event.nativeEvent?.pointerType !== 'touch'
                    ) {
                      move(i);
                      paint(i, value === 1 ? 0 : 1);
                    }
                  }}
                >
                  {value === 2 && <i aria-hidden='true' />}
                  {clue > 0 && <b aria-hidden='true'>{clue}</b>}
                  {value === 1 && (
                    <svg
                      className='aquapelago-wave'
                      viewBox='0 0 32 20'
                      aria-hidden='true'
                    >
                      <path d='M2 6q3.5-4 7 0t7 0 7 0 7 0M2 13q3.5-4 7 0t7 0 7 0 7 0' />
                    </svg>
                  )}
                </button>
              );
            }),
          )}
          <svg
            className='aquapelago-bridges'
            aria-hidden='true'
            viewBox={`0 0 ${shown * 100} ${n * 100}`}
            preserveAspectRatio='none'
          >
            {marks.map((row, r) =>
              row.map((v, c) => {
                if (v !== 2 || r === 0 || c < left || c >= left + shown)
                  return null;
                return [-1, 1].map((dx) => {
                  if (
                    c + dx < left ||
                    c + dx >= left + shown ||
                    marks[r - 1][c + dx] !== 2
                  )
                    return null;
                  const x = (c - left + (dx > 0 ? 1 : 0)) * 100;
                  return (
                    <g
                      key={dx}
                      transform={`translate(${x} ${r * 100}) rotate(${-45 * dx})`}
                    >
                      <path d='M-22 0H22' stroke='#0a293e' strokeWidth='14' />
                      <path
                        d='M-14 0H14'
                        stroke='#f7d081'
                        strokeWidth='7'
                        strokeDasharray='4 2'
                      />
                    </g>
                  );
                });
              }),
            )}
          </svg>
        </div>
      </div>
    </>
  );
}

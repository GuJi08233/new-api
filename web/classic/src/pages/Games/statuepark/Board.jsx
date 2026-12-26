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

// 0 unknown, 1 statue, 2 path. Fixed brushes keep their color across a stroke.
const cycle = [1, 2, 0];
const overviewColors = ['#faf4dd', '#424752', '#b1d0b7'];

export default function Board({
  puzzle,
  marks,
  result,
  change,
  locked,
  tool,
  focusCell,
  stroke,
}) {
  const { t } = useTranslation();
  const { size: n, clues } = puzzle;
  const labels = [
    t('games.statuepark.empty'),
    t('games.statuepark.black'),
    t('games.statuepark.white'),
  ];
  const [cursor, setCursor] = useState(0);
  const frame = useRef(null);
  const cells = useRef([]);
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
    // Keep capture on the board even if a resize unmounts the first cell.
    event.currentTarget.parentElement?.setPointerCapture?.(event.pointerId);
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
    setCursor(end);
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
    const last = stroke.current.last;
    stroke.current = null;
    cells.current[last]?.focus({ preventScroll: true });
  };
  const keyDown = (event, i, value) => {
    if (
      event.altKey ||
      event.isComposing ||
      event.nativeEvent?.isComposing ||
      event.keyCode === 229 ||
      event.nativeEvent?.keyCode === 229 ||
      stroke.current
    ) {
      // Returning alone still lets Enter/Space activate the native button.
      if (event.key === 'Enter' || event.key === ' ') event.preventDefault();
      return;
    }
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
      case 'b':
      case 'w':
        if (!event.repeat) paint(i, key === 'b' ? 1 : 2);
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
    if (stroke.current) return;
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
        <div className='statuepark-nav'>
          <button
            type='button'
            aria-label={t('games.statuepark.previous')}
            disabled={left === 0}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          {/* Keep the whole park visible when only a few columns fit. */}
          <svg
            className='statuepark-overview'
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
                        fill={v === 1 ? '#111' : 'white'}
                        stroke={v === 1 ? 'white' : '#111'}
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
            {t('games.statuepark.range', {
              first: left + 1,
              last: left + shown,
              total: n,
            })}
          </span>
          <button
            type='button'
            aria-label={t('games.statuepark.next')}
            disabled={left + shown === n}
            onClick={() => shift(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      <div className='statuepark-frame' ref={frame}>
        <div
          className='statuepark-board'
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
              const paintValue = tool ?? cycle[value];
              const label = clue
                ? clue === 1
                  ? t('games.statuepark.blackDot')
                  : t('games.statuepark.whiteDot')
                : labels[value];
              return (
                <button
                  type='button'
                  key={i}
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  className='statuepark-cell'
                  data-value={value}
                  data-clue={clue || undefined}
                  data-isolated={result.isolated.has(i)}
                  tabIndex={cursor === i ? 0 : -1}
                  aria-invalid={result.invalid.has(i)}
                  aria-label={t('games.statuepark.cell', {
                    row: r + 1,
                    col: c + 1,
                    value: label,
                  })}
                  aria-disabled={locked || !!clue}
                  onFocus={() => {
                    if (!stroke.current && cursor !== i) select(i);
                  }}
                  onKeyDown={(event) => keyDown(event, i, value)}
                  onPointerDown={(event) => press(event, i, paintValue)}
                  onClick={(event) => {
                    // Pointer presses already painted. Keep keyboard/assistive clicks.
                    if (
                      stroke.current ||
                      event.nativeEvent?.pointerType ||
                      event.nativeEvent?.sourceCapabilities?.firesTouchEvents
                    )
                      return;
                    if (!event.detail || typeof PointerEvent === 'undefined')
                      paint(i, paintValue);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (
                      !stroke.current &&
                      event.nativeEvent?.pointerType !== 'touch' &&
                      !event.nativeEvent?.sourceCapabilities?.firesTouchEvents
                    ) {
                      move(i);
                      paint(i, value === 2 ? 0 : 2);
                    }
                  }}
                >
                  {clue ? (
                    <i className='statuepark-dot' aria-hidden='true' />
                  ) : value === 2 ? (
                    <svg
                      aria-hidden='true'
                      className='statuepark-path'
                      viewBox='0 0 24 24'
                    >
                      <path d='M4 4l16 16M20 4 4 20' />
                    </svg>
                  ) : null}
                </button>
              );
            }),
          )}
        </div>
      </div>
    </>
  );
}

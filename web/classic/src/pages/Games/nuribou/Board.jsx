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

import { BLACK, DOT } from './engine';

const cycle = [BLACK, DOT, 0];
const overviewColors = ['#fffdf1', '#101a19', '#98bcad'];

export default function Board({ puzzle, marks, result, change, locked, tool }) {
  const { t } = useTranslation();
  const { size: n, clues } = puzzle;
  const labels = [
    t('games.nuribou.empty'),
    t('games.nuribou.black'),
    t('games.nuribou.white'),
  ];
  const [cursor, setCursor] = useState(0);
  const frame = useRef(null);
  const board = useRef(null);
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
    let width;
    const measure = () => {
      const next = node.clientWidth;
      if (next === width) return;
      width = next;
      // A narrower page can unmount the capturing button before it can
      // deliver pointerup or lostpointercapture to this board.
      const active = stroke.current;
      stroke.current = null;
      if (active?.target.hasPointerCapture?.(active.id))
        active.target.releasePointerCapture(active.id);
      setCapacity(Math.max(1, Math.floor(width / 44)));
    };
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
      clues[Math.floor(i / n)][i % n] > 0 ||
      marks[Math.floor(i / n)][i % n] === value
    )
      return;
    change({ type: 'paint', cells: [i], value });
  };
  const press = (event, i, value) => {
    if (event.isPrimary === false || stroke.current) {
      event.preventDefault?.();
      return;
    }
    if (event.button !== 0) return;
    move(i);
    if (locked || clues[Math.floor(i / n)][i % n]) return;
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // The pointer already ended. Treat the press as a single tap.
      paint(i, value);
      return;
    }
    stroke.current = {
      id: event.pointerId,
      target: event.currentTarget,
      rect: board.current.getBoundingClientRect(),
      left,
      shown,
      value,
      last: i,
      edited: marks[Math.floor(i / n)][i % n] !== value,
    };
    paint(i, value);
  };
  const drag = (event) => {
    const active = stroke.current;
    if (!active || active.id !== event.pointerId || locked) return;
    // A status message or focus change can move the board during a swipe.
    const { rect, left, shown } = active;
    if (!rect.width || !rect.height) return;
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
    const active = stroke.current;
    if (!active || active.id !== event.pointerId) return;
    stroke.current = null;
    cells.current[active.last]?.focus({ preventScroll: true });
  };
  const keyDown = (event, i, value) => {
    if (
      event.altKey ||
      event.keyCode === 229 ||
      event.nativeEvent?.keyCode === 229 ||
      event.isComposing ||
      event.nativeEvent?.isComposing ||
      stroke.current
    ) {
      // These keys can also activate a native button through a synthetic
      // click, even if the key handler itself never paints a cell.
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
      case 'x':
        if (!event.repeat) paint(i, key === 'b' ? BLACK : DOT);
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
        <div className='nuribou-nav'>
          <button
            type='button'
            aria-label={t('games.nuribou.previous')}
            disabled={left === 0}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          {/* Keep the whole board visible when only a few columns fit. */}
          <svg
            className='nuribou-overview'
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
                        result.invalid.has(i) ? '#da413b' : overviewColors[v]
                      }
                    />
                    {clues[r][c] > 0 && (
                      <circle cx='4' cy='4' r='2.5' fill='#b16d12' />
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
            {t('games.nuribou.range', {
              first: left + 1,
              last: left + shown,
              total: n,
            })}
          </span>
          <button
            type='button'
            aria-label={t('games.nuribou.next')}
            disabled={left + shown === n}
            onClick={() => shift(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      <div className='nuribou-frame' ref={frame}>
        <div
          className='nuribou-board'
          ref={board}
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
              const group = result.groups[result.ids[r][c]];
              const bar = group.black && group.straight;
              const before =
                bar &&
                (group.vertical ? marks[r - 1]?.[c] : line[c - 1]) === BLACK;
              const after =
                bar &&
                (group.vertical ? marks[r + 1]?.[c] : line[c + 1]) === BLACK;
              const badge = bar && (!before || (!group.vertical && c === left));
              const paintValue = tool ?? cycle[value];
              const label = clue
                ? t('games.nuribou.clue', { target: clue })
                : bar
                  ? t('games.nuribou.length', { length: group.cells.length })
                  : labels[value];
              return (
                <button
                  type='button'
                  key={i}
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  className='nuribou-cell'
                  data-value={value}
                  data-clue={clue || undefined}
                  data-axis={bar ? (group.vertical ? 'v' : 'h') : undefined}
                  data-before={before}
                  data-after={after}
                  tabIndex={cursor === i ? 0 : -1}
                  aria-invalid={result.invalid.has(i)}
                  aria-label={t('games.nuribou.cell', {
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
                    if (stroke.current || event.nativeEvent?.pointerType)
                      return;
                    if (
                      event.detail === 0 ||
                      event.detail === undefined ||
                      typeof PointerEvent === 'undefined'
                    )
                      paint(i, paintValue);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (
                      !stroke.current &&
                      event.nativeEvent?.pointerType !== 'touch' &&
                      !event.nativeEvent?.sourceCapabilities?.firesTouchEvents
                    )
                      paint(i, value === DOT ? 0 : DOT);
                  }}
                >
                  {clue ? (
                    <b aria-hidden='true'>{clue}</b>
                  ) : (
                    <i aria-hidden='true'>
                      {badge && <span>{group.cells.length}</span>}
                    </i>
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

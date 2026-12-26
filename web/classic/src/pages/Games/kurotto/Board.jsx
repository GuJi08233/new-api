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
    t('games.kurotto.empty'),
    t('games.kurotto.black'),
    t('games.kurotto.white'),
  ];
  const [cursor, setCursor] = useState(0);
  const [hover, setHover] = useState(null);
  const [pinned, setPinned] = useState(null);
  const activeIndex = hover ?? pinned;
  const circle = result.circles.get(activeIndex);
  const highlighted = (r, c) => circle?.islands.has(result.ids[r][c]) || false;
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
    if (result.circles.has(index)) setPinned(index);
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
      clues[Math.floor(i / n)][i % n] >= 0 ||
      marks[Math.floor(i / n)][i % n] === value
    )
      return;
    change({ type: 'paint', cells: [i], value });
  };
  const press = (event, i, value) => {
    if (event.button !== 0 || event.isPrimary === false || stroke.current)
      return;
    move(i);
    if (locked || result.circles.has(i)) return;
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
    // circles and backtracking over a painted cell is harmless.
    const r = Math.floor(active.last / n),
      c = active.last % n;
    const dy = y - r,
      dx = left + x - c;
    const distance = Math.max(Math.abs(dx), Math.abs(dy));
    const path = [];
    for (let step = 1; step <= distance; step++) {
      const rr = r + Math.round((dy * step) / distance),
        cc = c + Math.round((dx * step) / distance);
      if (clues[rr][cc] === -1 && marks[rr][cc] !== active.value)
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
    stroke.current = null;
    cells.current[cursor]?.focus({ preventScroll: true });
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
    setHover(null);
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
    setHover(null);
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
        <div className='kurotto-nav'>
          <button
            type='button'
            aria-label={t('games.kurotto.previous')}
            disabled={left === 0}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          {/* Keep the whole board visible when only a few columns fit. */}
          <svg
            className='kurotto-overview'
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
                      fill={highlighted(r, c) ? '#19a583' : overviewColors[v]}
                    />
                    {clues[r][c] >= 0 && (
                      <circle
                        cx='4'
                        cy='4'
                        r='2.5'
                        fill={
                          result.circles.get(i).status === 'over'
                            ? '#fc8681'
                            : 'white'
                        }
                        stroke={i === activeIndex ? '#078b71' : '#ac8030'}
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
            {t('games.kurotto.range', {
              first: left + 1,
              last: left + shown,
              total: n,
            })}
          </span>
          <button
            type='button'
            aria-label={t('games.kurotto.next')}
            disabled={left + shown === n}
            onClick={() => shift(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      <div
        className='kurotto-inspector'
        role='status'
        data-status={circle?.status}
      >
        {circle ? (
          <>
            <span>{t('games.kurotto.connected')}</span>
            <b>
              {circle.sum} / {circle.target}
            </b>
            <span>
              {circle.status === 'met'
                ? t('games.kurotto.met')
                : circle.status === 'over'
                  ? t('games.kurotto.over')
                  : t('games.kurotto.under')}
            </span>
          </>
        ) : (
          t('games.kurotto.inspect')
        )}
      </div>
      <div className='kurotto-frame' ref={frame}>
        <div
          className='kurotto-board'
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
              const info = result.circles.get(i);
              const paintValue = tool ?? cycle[value];
              const label = info
                ? t('games.kurotto.clue', { sum: info.sum, target: clue })
                : labels[value];
              return (
                <button
                  type='button'
                  key={i}
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  className='kurotto-cell'
                  data-value={value}
                  data-clue={info ? clue : undefined}
                  data-status={info?.status}
                  data-active={activeIndex === i}
                  data-highlight={highlighted(r, c)}
                  onPointerEnter={(event) => {
                    if (
                      info &&
                      !stroke.current &&
                      event.pointerType !== 'touch'
                    )
                      setHover(i);
                  }}
                  onPointerLeave={() => {
                    if (info) setHover(null);
                  }}
                  tabIndex={cursor === i ? 0 : -1}
                  aria-invalid={info?.status === 'over'}
                  aria-label={t('games.kurotto.cell', {
                    row: r + 1,
                    col: c + 1,
                    value: label,
                  })}
                  aria-disabled={locked && !info}
                  aria-pressed={info ? pinned === i : undefined}
                  onFocus={() => select(i)}
                  onKeyDown={(event) => keyDown(event, i, value)}
                  onPointerDown={(event) => press(event, i, paintValue)}
                  onClick={(event) => {
                    if (stroke.current) return;
                    // Pointer presses already painted. Keep keyboard/assistive clicks.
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
                      event.nativeEvent?.pointerType !== 'touch'
                    )
                      paint(i, value === DOT ? 0 : DOT);
                  }}
                >
                  {info ? (
                    <b aria-hidden='true'>{clue}</b>
                  ) : (
                    <i aria-hidden='true' />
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

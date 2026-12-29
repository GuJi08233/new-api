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

import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { BLACK, DOT } from './engine';

const cycle = [BLACK, DOT, 0];
const glyphs = { S: 'S', G: 'G', O: '○', T: '△', '.': '' };

function releaseCapture(stroke) {
  const pointer = stroke.current;
  if (!pointer) return;
  stroke.current = null;
  if (pointer.board?.hasPointerCapture?.(pointer.id))
    pointer.board.releasePointerCapture(pointer.id);
}

export default function Board({ puzzle, marks, result, change, locked, tool }) {
  const { t } = useTranslation();
  const { size: n, regions, symbols } = puzzle;
  // Geometry and localized descriptions are independent of the pointer.
  // Prepare them once so dragging never translates an entire board per move.
  const cellsByRow = useMemo(() => {
    const descriptions = [
      t('games.nurimaze.empty'),
      t('games.nurimaze.black'),
      t('games.nurimaze.white'),
      t('games.nurimaze.fixed'),
    ];
    return regions.map((row, r) =>
      row.map((id, c) => {
        const walls = [
          regions[r - 1]?.[c] !== id,
          row[c + 1] !== id,
          regions[r + 1]?.[c] !== id,
          row[c - 1] !== id,
        ]
          .map((edge, side) =>
            edge ? (side === 0 || side === 3 ? '2px' : '1px') : '0',
          )
          .join(' ');
        const labels = descriptions.map((description) =>
          t('games.nurimaze.cell', {
            row: r + 1,
            col: c + 1,
            value: (description + ' ' + glyphs[symbols[r][c]]).trim(),
          }),
        );
        return { walls, labels };
      }),
    );
  }, [regions, symbols, t]);
  const [cursor, setCursor] = useState(0);
  const [hover, setHover] = useState(null);
  const activeIndex = hover ?? cursor;
  const activeId = regions[Math.floor(activeIndex / n)][activeIndex % n];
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
  const edited = marks.some((row) => row.some(Boolean));
  const preview = edited ? result.path : [];

  useLayoutEffect(() => {
    const node = frame.current;
    if (!node) return;
    let width;
    const measure = () => {
      const next = node.clientWidth;
      if (width === next) return;
      width = next;
      releaseCapture(stroke);
      setHover(null);
      setCapacity(Math.max(1, Math.floor(next / 44)));
    };
    measure();
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(measure);
    if (observer) observer.observe(node);
    else globalThis.window?.addEventListener('resize', measure);
    return () => {
      releaseCapture(stroke);
      observer?.disconnect();
      globalThis.window?.removeEventListener('resize', measure);
    };
  }, []);
  useLayoutEffect(() => {
    if (locked) releaseCapture(stroke);
  }, [locked]);

  const select = (i) => {
    setOffset(left);
    setCursor(i);
  };
  const focusAfterShift = useRef('initial');
  useLayoutEffect(() => {
    if (!focusAfterShift.current) return;
    const cell = cells.current[cursor];
    cell?.focus({ preventScroll: true });
    if (focusAfterShift.current === 'keyboard')
      cell?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    focusAfterShift.current = null;
  }, [cursor, left]);

  // Never split a region, even where the visible window clips its other cells.
  const paint = (path, value, active) => {
    if (locked) return;
    const targets = [];
    const seen = active?.seen ?? new Set();
    for (const i of path) {
      const r = Math.floor(i / n),
        c = i % n,
        id = regions[r][c];
      if (seen.has(id)) continue;
      seen.add(id);
      const area = result.areas[id];
      if (area.locked || marks[r][c] === value) continue;
      targets.push(...area.cells);
    }
    if (!targets.length) return;
    change({
      type: 'paint',
      cells: targets,
      value,
      continueStroke: !!active?.edited,
    });
    if (active) active.edited = true;
  };
  const press = (event, i, value) => {
    if (event.isPrimary === false || stroke.current) {
      event.preventDefault?.();
      return;
    }
    if (locked || event.button !== 0) return;
    const board = event.currentTarget.parentElement;
    const rect = board?.getBoundingClientRect();
    cells.current[i]?.focus({ preventScroll: true });
    select(i);
    setHover(null);
    try {
      board?.setPointerCapture?.(event.pointerId);
    } catch {
      paint([i], value);
      return;
    }
    // Lock the coordinate system, viewport and brush for this entire stroke.
    stroke.current = {
      id: event.pointerId,
      board,
      rect,
      shown,
      left,
      last: i,
      value,
      seen: new Set(),
      edited: false,
    };
    paint([i], value, stroke.current);
  };
  const drag = (event) => {
    const active = stroke.current;
    if (!active || active.id !== event.pointerId || locked) return;
    const { rect, shown, left, last } = active;
    if (!rect?.width || !rect.height) return;
    const x = Math.floor(((event.clientX - rect.left) * shown) / rect.width);
    const y = Math.floor(((event.clientY - rect.top) * n) / rect.height);
    if (x < 0 || x >= shown || y < 0 || y >= n) return;
    const end = y * n + left + x;
    if (last === end) return;
    const r = Math.floor(last / n),
      c = last % n;
    const dy = y - r,
      dx = left + x - c;
    const distance = Math.max(Math.abs(dx), Math.abs(dy));
    const path = [];
    for (let step = 1; step <= distance; step++) {
      const rr = r + Math.round((dy * step) / distance),
        cc = c + Math.round((dx * step) / distance);
      path.push(rr * n + cc);
    }
    active.last = end;
    setCursor(end);
    paint(path, active.value, active);
  };
  const release = (event) => {
    const active = stroke.current;
    if (!active || active.id !== event.pointerId) return;
    // A quick stroke may end in another cell before the next pointermove.
    if (event.type === 'pointerup') drag(event);
    releaseCapture(stroke);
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
    setHover(null);
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      if (!event.repeat && !locked)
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
        if (!event.repeat) paint([i], tool ?? cycle[value]);
        break;
      case 'b':
      case 'x':
        if (!event.repeat) paint([i], key === 'b' ? BLACK : DOT);
        break;
      case '0':
      case 'delete':
      case 'backspace':
        paint([i], 0);
        break;
      default:
        return;
    }
    event.preventDefault();
    if (next !== i) {
      focusAfterShift.current = 'keyboard';
      select(next);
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
        <div className='nurimaze-nav'>
          <button
            type='button'
            aria-label={t('games.nurimaze.previous')}
            disabled={!left}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          <svg
            className='nurimaze-overview'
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
                        v === BLACK
                          ? '#173135'
                          : edited && result.route.has(i)
                            ? '#71d6b2'
                            : '#edf4da'
                      }
                    />
                    {regions[r - 1]?.[c] !== regions[r][c] && (
                      <path d='M0 0H8' stroke='#455853' />
                    )}
                    {regions[r][c - 1] !== regions[r][c] && (
                      <path d='M0 0V8' stroke='#455853' />
                    )}
                    {symbols[r][c] !== '.' && (
                      <circle
                        cx='4'
                        cy='4'
                        r='2.2'
                        fill={symbols[r][c] === 'T' ? '#a33818' : '#005645'}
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
              stroke='#c85012'
              strokeWidth='2'
            />
          </svg>
          <span aria-live='polite'>
            {t('games.nurimaze.range', {
              first: left + 1,
              last: left + shown,
              total: n,
            })}
          </span>
          <button
            type='button'
            aria-label={t('games.nurimaze.next')}
            disabled={left + shown === n}
            onClick={() => shift(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      <div className='nurimaze-frame' ref={frame}>
        <div
          className='nurimaze-board'
          style={{ '--cols': shown }}
          onPointerMove={drag}
          onPointerUp={release}
          onLostPointerCapture={release}
          onPointerCancel={release}
        >
          {marks.map((line, r) =>
            line.map((value, c) => {
              if (c < left || c >= left + shown) return null;
              const i = r * n + c,
                id = regions[r][c],
                fixed = result.areas[id].locked;
              const symbol = symbols[r][c],
                index = preview.indexOf(i);
              const paintValue = tool ?? cycle[value];
              const invalid = edited && result.invalid.has(i);
              const warning =
                edited &&
                (result.missed.has(i) ||
                  result.forbidden.has(i) ||
                  result.detached.has(i));
              const { walls, labels } = cellsByRow[r][c];
              // A dot already identifies each 2×2 loop. Outline other cycles.
              const loop =
                edited && result.loops.has(i) && !result.blockCells.has(i);
              return (
                <button
                  key={i}
                  type='button'
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  className='nurimaze-cell'
                  style={{ '--walls': walls }}
                  data-value={value}
                  data-symbol={symbol}
                  data-fixed={fixed}
                  data-active={activeId === id}
                  data-warning={warning}
                  data-loop={loop}
                  data-route={index >= 0}
                  onPointerEnter={(event) => {
                    if (!stroke.current && event.pointerType !== 'touch')
                      setHover(i);
                  }}
                  onPointerLeave={() => setHover(null)}
                  tabIndex={cursor === i ? 0 : -1}
                  aria-invalid={invalid}
                  aria-label={labels[fixed ? 3 : value]}
                  aria-disabled={locked || fixed}
                  aria-pressed={value === BLACK}
                  onFocus={() => {
                    if (!stroke.current && cursor !== i) select(i);
                  }}
                  onKeyDown={(event) => keyDown(event, i, value)}
                  onPointerDown={(event) => press(event, i, paintValue)}
                  onClick={(event) => {
                    if (
                      !stroke.current &&
                      !event.nativeEvent?.pointerType &&
                      (!event.detail || typeof PointerEvent === 'undefined')
                    )
                      paint([i], paintValue);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (
                      !stroke.current &&
                      event.nativeEvent?.pointerType !== 'touch' &&
                      !event.nativeEvent?.sourceCapabilities?.firesTouchEvents
                    )
                      paint([i], value === DOT ? 0 : DOT);
                  }}
                >
                  <i aria-hidden='true' />
                  {index >= 0 && (
                    <svg
                      className='nurimaze-trail'
                      aria-hidden='true'
                      viewBox='0 0 10 10'
                    >
                      {[preview[index - 1], preview[index + 1]].map(
                        (j) =>
                          j !== undefined && (
                            <line
                              key={j}
                              x1='5'
                              y1='5'
                              x2={5 + 5 * ((j % n) - c)}
                              y2={5 + 5 * (Math.floor(j / n) - r)}
                            />
                          ),
                      )}
                    </svg>
                  )}
                  {symbol !== '.' && <b aria-hidden='true'>{glyphs[symbol]}</b>}
                  {edited && result.blocks.has(i) && (
                    <span className='nurimaze-block' aria-hidden='true' />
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

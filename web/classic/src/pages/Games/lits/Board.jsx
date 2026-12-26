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

// Remove the least-connected region first, then color in reverse order.
// A planar map always has a region of degree <= 5, so six tints suffice.
function regionColors(regions) {
  const remaining = new Set(regions.flat());
  const links = Array.from(remaining, () => new Set());
  for (const [r, row] of regions.entries()) {
    for (const [c, id] of row.entries()) {
      for (const other of [regions[r - 1]?.[c], row[c - 1]]) {
        if (other === undefined || other === id) continue;
        links[id].add(other);
        links[other].add(id);
      }
    }
  }
  const order = [];
  while (remaining.size) {
    let least,
      degree = Infinity;
    for (const id of remaining) {
      let count = 0;
      for (const other of links[id]) if (remaining.has(other)) count++;
      if (count < degree) {
        least = id;
        degree = count;
      }
    }
    remaining.delete(least);
    order.push(least);
  }
  const colors = [];
  for (const id of order.reverse()) {
    const used = new Set([...links[id]].map((other) => colors[other]));
    let color = 0;
    while (used.has(color)) color++;
    colors[id] = color;
  }
  return colors;
}

// Put the letter on the most central of the four black squares. This
// keeps it inside concave pieces even on the compact board.
function badgeCell(cells, n) {
  let best,
    cost = Infinity;
  for (const i of cells) {
    let distance = 0;
    for (const j of cells)
      distance +=
        (Math.floor(i / n) - Math.floor(j / n)) ** 2 + ((i % n) - (j % n)) ** 2;
    if (distance < cost) {
      cost = distance;
      best = i;
    }
  }
  return best;
}

export default function Board({ puzzle, marks, result, change, locked }) {
  const { t } = useTranslation();
  const { size: n, regions } = puzzle;
  const [cursor, setCursor] = useState(0);
  const activeRegion = regions[Math.floor(cursor / n)][cursor % n];
  const colors = useMemo(() => regionColors(regions), [regions]);
  const badges = useMemo(
    () =>
      result.pieces.map((cells, id) =>
        result.shapes[id] ? badgeCell(cells, n) : -1,
      ),
    [result, n],
  );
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
  // A keyboard move can mount a new column or reach a row below the
  // viewport. Let the browser scroll to it after the new cells mount.
  const focusAfterShift = useRef(true);
  useLayoutEffect(() => {
    if (focusAfterShift.current) cells.current[cursor]?.focus();
    focusAfterShift.current = false;
  }, [cursor, left]);

  const paint = (i, value) => {
    select(i);
    if (locked || marks[Math.floor(i / n)][i % n] === value) return;
    change({ type: 'paint', cells: [i], value });
  };
  const press = (event, i, value) => {
    if (event.button !== 0 || event.isPrimary === false || stroke.current)
      return;
    cells.current[i]?.focus({ preventScroll: true });
    if (locked) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    stroke.current = { id: event.pointerId, value, last: i };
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
    // A fast stroke can skip multiple cells between pointer events.
    const r = Math.floor(active.last / n),
      c = active.last % n;
    const dy = y - r,
      dx = left + x - c;
    const distance = Math.max(Math.abs(dx), Math.abs(dy));
    const path = [];
    for (let step = 1; step <= distance; step++) {
      const rr = r + Math.round((dy * step) / distance),
        cc = c + Math.round((dx * step) / distance);
      if (marks[rr][cc] !== active.value) path.push(rr * n + cc);
    }
    active.last = end;
    setCursor(end);
    if (path.length)
      change({
        type: 'paint',
        cells: path,
        value: active.value,
        continueStroke: true,
      });
  };
  const release = (event) => {
    const active = stroke.current;
    if (!active || active.id !== event.pointerId) return;
    // A quick swipe can end one or more cells beyond the last move.
    if (event.type === 'pointerup') drag(event);
    stroke.current = null;
    cells.current[active.last]?.focus({ preventScroll: true });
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
      case 'x':
        if (!event.repeat) paint(i, value === 2 ? 0 : 2);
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
      focusAfterShift.current = true;
      select(next);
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
      <div
        className='lits-count'
        aria-live='polite'
        data-invalid={
          result.invalidRegions.has(activeRegion) ||
          result.incomplete.has(activeRegion)
        }
      >
        {t('games.lits.count', {
          region: activeRegion + 1,
          filled: result.pieces[activeRegion].length,
        })}
        {result.shapes[activeRegion] && <b>{result.shapes[activeRegion]}</b>}
      </div>
      {shown < n && (
        <div className='lits-nav'>
          <button
            type='button'
            aria-label={t('games.lits.previous')}
            disabled={left === 0}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          <svg
            className='lits-overview'
            viewBox={`0 0 ${n} ${n}`}
            aria-hidden='true'
          >
            {marks.flat().map((v, i) => (
              <rect
                key={i}
                x={i % n}
                y={Math.floor(i / n)}
                width='1'
                height='1'
                fill={
                  v === 1
                    ? 'var(--ink)'
                    : `var(--tint-${colors[regions[Math.floor(i / n)][i % n]]})`
                }
              />
            ))}
            <rect
              x={left}
              width={shown}
              height={n}
              stroke='var(--seal)'
              strokeWidth='.28'
              fill='none'
            />
          </svg>
          <span aria-live='polite'>
            {t('games.lits.range', {
              first: left + 1,
              last: left + shown,
              total: n,
            })}
          </span>
          <button
            type='button'
            aria-label={t('games.lits.next')}
            disabled={left + shown === n}
            onClick={() => shift(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      <div className='lits-frame' ref={frame}>
        <div
          className='lits-board'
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
              const id = regions[r][c];
              const shape = result.shapes[id];
              const invalid =
                result.invalidRegions.has(id) ||
                result.same.has(i) ||
                result.squares.has(i) ||
                result.islands.has(i);
              const label =
                value === 1
                  ? t('games.lits.black')
                  : value === 2
                    ? t('games.lits.dot')
                    : t('games.lits.empty');
              return (
                <button
                  type='button'
                  key={i}
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  className='lits-cell'
                  data-value={value}
                  data-active={activeRegion === id}
                  data-incomplete={result.incomplete.has(id)}
                  data-shape={shape}
                  style={{
                    '--tint': `var(--tint-${colors[id]})`,
                    borderTopWidth: regions[r - 1]?.[c] === id ? 0 : 2,
                    borderLeftWidth: regions[r][c - 1] === id ? 0 : 2,
                    borderBottomWidth: regions[r + 1]?.[c] === id ? 0 : 1,
                    borderRightWidth: regions[r][c + 1] === id ? 0 : 1,
                  }}
                  tabIndex={cursor === i ? 0 : -1}
                  aria-invalid={invalid}
                  aria-label={t('games.lits.cell', {
                    row: r + 1,
                    col: c + 1,
                    region: id + 1,
                    value: shape && value === 1 ? label + ' · ' + shape : label,
                  })}
                  aria-disabled={locked}
                  onFocus={() => select(i)}
                  onKeyDown={(event) => keyDown(event, i, value)}
                  onPointerDown={(event) => press(event, i, (value + 1) % 3)}
                  onClick={(event) => {
                    // Pointer presses already painted. Keep keyboard/assistive clicks.
                    if (!event.detail || typeof PointerEvent === 'undefined')
                      paint(i, (value + 1) % 3);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (!stroke.current) paint(i, value === 2 ? 0 : 2);
                  }}
                >
                  <i aria-hidden='true' />
                  <b aria-hidden='true'>{badges[id] === i ? shape : null}</b>
                </button>
              );
            }),
          )}
        </div>
      </div>
    </>
  );
}

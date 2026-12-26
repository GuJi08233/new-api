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
import { ChevronLeft, ChevronRight, Eye } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { sight } from './engine';

export default function Board({ puzzle, marks, result, change, locked }) {
  const { t } = useTranslation();
  const { size: n, clues } = puzzle;
  const [cursor, setCursor] = useState(() => clues.flat().findIndex(Boolean));
  // Keep the chosen sight line while placing and removing its blockers.
  const [source, setSource] = useState(cursor);
  const row = Math.floor(source / n),
    col = source % n;
  const visible = new Set(sight(marks, row, col));
  const target = clues[row][col];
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
    if (clues[Math.floor(index / n)][index % n]) setSource(index);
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
  };
  const press = (event, i, value) => {
    if (event.button !== 0 || event.isPrimary === false || stroke.current)
      return;
    move(i);
    if (locked || clues[Math.floor(i / n)][i % n]) return;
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
    // Fill skipped cells on fast swipes. The brush stays the same across
    // numbered squares and backtracking over a painted cell is harmless.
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
    if (path.length)
      change({
        type: 'paint',
        cells: path,
        value: active.value,
        continueStroke: true,
      });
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
      <div
        className='kurodoko-sight'
        aria-live='polite'
        data-match={visible.size === target}
      >
        <Eye size={18} />
        {t('games.kurodoko.sight')}
        <strong>
          {visible.size} / {target}
        </strong>
      </div>
      {shown < n && (
        <div className='kurodoko-nav'>
          <button
            type='button'
            aria-label={t('games.kurodoko.previous')}
            disabled={left === 0}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          <span aria-live='polite'>
            {t('games.kurodoko.range', {
              first: left + 1,
              last: left + shown,
              total: n,
            })}
          </span>
          <button
            type='button'
            aria-label={t('games.kurodoko.next')}
            disabled={left + shown === n}
            onClick={() => shift(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      <div className='kurodoko-frame' ref={frame}>
        <div
          className='kurodoko-board'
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
              const count = result.counts[r][c];
              const mismatch = clue !== count;
              const invalid =
                mismatch || result.adjacent.has(i) || result.islands.has(i);
              const label = clue
                ? t('games.kurodoko.clue', { value: clue, count })
                : value === 1
                  ? t('games.kurodoko.black')
                  : value === 2
                    ? t('games.kurodoko.dot')
                    : t('games.kurodoko.empty');
              return (
                <button
                  type='button'
                  key={i}
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  className='kurodoko-cell'
                  data-value={value}
                  data-selected={source === i}
                  data-ray={
                    visible.has(i) ? (r === row ? 'row' : 'col') : undefined
                  }
                  data-state={
                    clue
                      ? mismatch
                        ? count > clue
                          ? 'over'
                          : 'under'
                        : 'met'
                      : undefined
                  }
                  data-island={result.islands.has(i)}
                  tabIndex={cursor === i ? 0 : -1}
                  aria-invalid={invalid}
                  aria-label={t('games.kurodoko.cell', {
                    row: r + 1,
                    col: c + 1,
                    value: label,
                  })}
                  aria-disabled={locked && !clue}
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
                  {clue ? <b>{clue}</b> : <i aria-hidden='true' />}
                </button>
              );
            }),
          )}
        </div>
      </div>
    </>
  );
}

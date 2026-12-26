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
import { ChevronLeft, ChevronRight, Eraser, LockKeyhole } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LETTERS } from './engine';

const paths = {
  I: 'M0 1H4V2H0Z',
  O: 'M1 .5H3V2.5H1Z',
  T: 'M.5 .5H3.5V1.5H2.5V2.5H1.5V1.5H.5Z',
  L: 'M.5 .5H1.5V1.5H3.5V2.5H.5Z',
  S: 'M1.5 .5H3.5V1.5H2.5V2.5H.5V1.5H1.5Z',
};

export function Piece({ letter }) {
  return (
    <svg viewBox='-.2 0 4.4 3' aria-hidden='true'>
      <path
        d={paths[letter]}
        fill='currentColor'
        stroke='currentColor'
        strokeWidth='.15'
        strokeLinejoin='round'
      />
    </svg>
  );
}

const arrows = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};

export default function Board({ puzzle, marks, result, change, locked }) {
  const { t } = useTranslation();
  const { size: n, clues } = puzzle;
  const [brush, setBrush] = useState(1);
  const [cursor, setCursor] = useState(0);
  const [capacity, setCapacity] = useState(n);
  const [offset, setOffset] = useState(0);
  const shown = Math.min(n, capacity);
  const left = Math.max(
    (cursor % n) - shown + 1,
    Math.min(offset, cursor % n, n - shown),
  );
  const frame = useRef(null);
  const stroke = useRef(null);
  const cells = useRef([]);

  useLayoutEffect(() => {
    const node = frame.current;
    if (!node?.clientWidth) return;
    const measure = () =>
      setCapacity(Math.max(1, Math.floor(node.clientWidth / 44)));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    cells.current[cursor]?.focus({ preventScroll: true });
  }, [cursor, left, marks]);
  useLayoutEffect(() => {
    // Resizing can replace the captured cell and change the pointer's
    // board coordinates without delivering a release to this element.
    stroke.current = null;
  }, [locked, left, shown]);

  const select = (i) => {
    setOffset(left);
    setCursor(i);
  };
  const shift = (direction) => {
    if (stroke.current) return;
    const start = Math.max(
      0,
      Math.min(n - shown, left + direction * Math.max(1, shown - 1)),
    );
    setCursor(cursor + start - left);
    setOffset(start);
  };
  const paint = (i, value, active) => {
    if (locked) return;
    select(i);
    const r = Math.floor(i / n),
      c = i % n;
    if (clues[r][c] || marks[r][c] === value) return;
    change({ type: 'paint', r, c, value, stroke: active?.token });
  };
  const press = (event, i) => {
    if (
      locked ||
      stroke.current ||
      event.isPrimary === false ||
      event.button !== 0
    )
      return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    stroke.current = { id: event.pointerId, last: i, value: brush, token: {} };
    cells.current[i]?.focus({ preventScroll: true });
    paint(i, brush, stroke.current);
  };
  const drag = (event) => {
    const active = stroke.current;
    if (!active || active.id !== event.pointerId || locked) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.floor(((event.clientX - rect.left) * shown) / rect.width);
    const y = Math.floor(((event.clientY - rect.top) * n) / rect.height);
    if (!(x >= 0 && y >= 0 && x < shown && y < n)) return;
    const end = y * n + left + x;
    if (active.last === end) return;
    const r = Math.floor(active.last / n),
      c = active.last % n;
    const dx = x + left - c,
      dy = y - r;
    const distance = Math.max(Math.abs(dx), Math.abs(dy));
    // Sample skipped cells too, keeping the entire stroke one undo step.
    for (let k = 1; k <= distance; k++) {
      const row = r + Math.round((dy * k) / distance),
        col = c + Math.round((dx * k) / distance);
      paint(row * n + col, active.value, active);
    }
    active.last = end;
  };
  const release = (event) => {
    const active = stroke.current;
    if (!active || active.id !== event.pointerId) return;
    if (event.type === 'pointerup') drag(event);
    stroke.current = null;
    cells.current[active.last]?.focus({ preventScroll: true });
  };
  const keyDown = (event, i) => {
    const { key } = event;
    const shortcut = event.metaKey || event.ctrlKey;
    if (
      locked ||
      stroke.current ||
      event.defaultPrevented ||
      event.altKey ||
      (shortcut && !/^[zy]$/i.test(key)) ||
      event.isComposing ||
      event.nativeEvent?.isComposing ||
      event.keyCode === 229 ||
      event.nativeEvent?.keyCode === 229
    ) {
      // A focused button can still emit a detail-zero click for an
      // ignored activation key, including the Ctrl+Space IME shortcut.
      if (key === 'Enter' || key === ' ') event.preventDefault();
      return;
    }
    if (shortcut) {
      event.preventDefault();
      if (!event.repeat)
        change({
          type: event.shiftKey || key.toLowerCase() === 'y' ? 'redo' : 'undo',
        });
      return;
    }
    if (Object.hasOwn(arrows, key)) {
      event.preventDefault();
      const [dr, dc] = arrows[key];
      const r = Math.floor(i / n) + dr,
        c = (i % n) + dc;
      if (r >= 0 && r < n && c >= 0 && c < n) {
        select(r * n + c);
        cells.current[r * n + c]?.focus();
      }
      return;
    }
    let v;
    if (key === 'Backspace' || key === 'Delete') v = 0;
    else if (/^[1-5]$/.test(key)) v = Number(key);
    else if (/^[iotls]$/i.test(key)) v = LETTERS.indexOf(key.toUpperCase()) + 1;
    else if (key === 'Enter' || key === ' ') v = brush;
    else return;
    event.preventDefault();
    if (!event.repeat) paint(i, v);
  };
  const choose = (value) => {
    if (locked || stroke.current) return;
    setBrush(value);
    cells.current[cursor]?.focus({ preventScroll: true });
  };

  return (
    <>
      {!locked && (
        <div
          className='tetrominous-pad'
          role='group'
          aria-label={t('games.tetrominous.pad')}
        >
          {[...LETTERS].map((letter, i) => (
            <button
              type='button'
              key={letter}
              data-value={i + 1}
              aria-pressed={brush === i + 1}
              onClick={() => choose(i + 1)}
            >
              <Piece letter={letter} />
              {letter}
            </button>
          ))}
          <button
            type='button'
            aria-label={t('games.tetrominous.clear')}
            title={t('games.tetrominous.clear')}
            aria-pressed={!brush}
            onClick={() => choose(0)}
          >
            <Eraser size={19} />
          </button>
        </div>
      )}
      {shown < n && (
        <div className='tetrominous-nav'>
          <button
            type='button'
            aria-label={t('games.tetrominous.left')}
            disabled={!left}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          <div>
            <div
              className='tetrominous-map'
              style={{ '--cols': n }}
              aria-hidden='true'
            >
              {marks.map((row, r) =>
                row.map((v, c) => (
                  <i
                    key={r * n + c}
                    data-value={v}
                    data-visible={c >= left && c < left + shown}
                  />
                )),
              )}
            </div>
            {t('games.tetrominous.range', {
              first: left + 1,
              last: left + shown,
            })}
          </div>
          <button
            type='button'
            aria-label={t('games.tetrominous.right')}
            disabled={left + shown === n}
            onClick={() => shift(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      <div ref={frame} className='tetrominous-frame'>
        <div
          className='tetrominous-board'
          style={{ '--cols': shown }}
          role='group'
          aria-label={t('games.tetrominous.board')}
          onPointerMove={drag}
          onPointerUp={release}
          onPointerCancel={release}
          onLostPointerCapture={release}
        >
          {marks.map((row, r) =>
            row.map((v, c) => {
              if (c < left || c >= left + shown) return null;
              const i = r * n + c,
                given = !!clues[r][c],
                letter = LETTERS[v - 1];
              const value = given
                ? t('games.tetrominous.given', { letter })
                : letter || t('games.tetrominous.unknown');
              // Adjacent halves meet to form the thick seam. Empty neighbors
              // retain a fine grid and equal letters share an unbroken surface.
              const edge = (other) =>
                v ? (v === other ? 0 : 2) : other ? 1 : 0.5;
              return (
                <button
                  type='button'
                  key={i}
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  className='tetrominous-cell'
                  data-value={v}
                  data-given={given}
                  aria-label={t('games.tetrominous.cell', {
                    row: r + 1,
                    col: c + 1,
                    value,
                  })}
                  aria-disabled={locked || given}
                  aria-invalid={result.conflicts.has(i)}
                  tabIndex={cursor === i ? 0 : -1}
                  style={{
                    borderTopWidth: edge(marks[r - 1]?.[c]),
                    borderBottomWidth: edge(marks[r + 1]?.[c]),
                    borderLeftWidth: edge(row[c - 1]),
                    borderRightWidth: edge(row[c + 1]),
                  }}
                  onFocus={() => select(i)}
                  onPointerDown={(event) => press(event, i)}
                  onClick={(event) => {
                    if (!stroke.current && !event.detail) paint(i, brush);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (!stroke.current) paint(i, 0);
                  }}
                  onKeyDown={(event) => keyDown(event, i)}
                >
                  {given && <LockKeyhole aria-hidden='true' size={12} />}
                  {letter}
                </button>
              );
            }),
          )}
        </div>
      </div>
    </>
  );
}

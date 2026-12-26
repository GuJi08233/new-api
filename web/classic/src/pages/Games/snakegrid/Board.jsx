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

const cycle = [0, BLACK, DOT];

export default function Board({ puzzle, marks, result, change, locked, tool }) {
  const { t } = useTranslation();
  const n = puzzle.size;
  const clueLabels = {
    met: t('games.snakegrid.met'),
    over: t('games.snakegrid.over'),
    under: t('games.snakegrid.under'),
  };
  const obstacles = new Set(
    [...(puzzle.obstacles ?? []), ...(puzzle.blocked ?? [])].map(
      ({ row, col }) => row * n + col,
    ),
  );
  const headIndex = puzzle.head.row * n + puzzle.head.col;
  const tailIndex = puzzle.tail.row * n + puzzle.tail.col;
  const fixed = (index) =>
    index === headIndex || index === tailIndex || obstacles.has(index);
  const board = useRef(null);
  const stroke = useRef(null);
  const buttons = useRef([]);
  const pendingFocus = useRef(null);
  const [capacity, setCapacity] = useState(n);
  const [offset, setOffset] = useState(0);
  const shown = Math.min(n, capacity);
  const first = Math.min(offset, n - shown);
  const columns = Array.from({ length: shown }, (_, i) => first + i);

  useLayoutEffect(() => {
    const node = board.current;
    if (!node) return;
    const measure = () => {
      const space = node.clientWidth - node.firstElementChild.offsetWidth;
      setCapacity(Math.max(1, Math.floor(space / 44)));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    stroke.current = null;
    if (pendingFocus.current === null) return;
    buttons.current[pendingFocus.current]?.focus({ preventScroll: true });
    pendingFocus.current = null;
  }, [first, shown, locked]);

  const paint = (index, value) => {
    const r = Math.floor(index / n);
    const c = index % n;
    if (locked || fixed(index) || marks[r][c] === value) return false;
    change({ type: 'paint', cells: [index], value });
    return true;
  };
  const choose = (event, index) => {
    if (
      locked ||
      event.button !== 0 ||
      event.isPrimary === false ||
      stroke.current ||
      obstacles.has(index)
    )
      return;
    const r = Math.floor(index / n);
    const c = index % n;
    const value = tool ?? cycle[(marks[r][c] + 1) % cycle.length];
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Capture may already be lost when a touch ends before dispatch.
      return;
    }
    const changed = paint(index, value);
    stroke.current = { id: event.pointerId, value, last: index, changed };
  };
  const drag = (event) => {
    const active = stroke.current;
    if (!active || active.id !== event.pointerId || locked) return;
    // The row and column clues sit outside the playable cells.
    const rect = buttons.current[first]?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return;
    const c = first + Math.floor((event.clientX - rect.left) / rect.width);
    const r = Math.floor((event.clientY - rect.top) / rect.height);
    if (r < 0 || r >= n || c < first || c >= first + shown) return;
    const index = r * n + c;
    if (index === active.last) return;
    const fromR = Math.floor(active.last / n);
    const fromC = active.last % n;
    const distance = Math.max(Math.abs(r - fromR), Math.abs(c - fromC));
    const cells = [];
    for (let step = 1; step <= distance; step++) {
      const rr = fromR + Math.round(((r - fromR) * step) / distance);
      const cc = fromC + Math.round(((c - fromC) * step) / distance);
      if (!fixed(rr * n + cc) && marks[rr][cc] !== active.value)
        cells.push(rr * n + cc);
    }
    active.last = index;
    if (cells.length) {
      change({
        type: 'paint',
        cells,
        value: active.value,
        continueStroke: active.changed,
      });
      active.changed = true;
    }
  };
  const release = (event) => {
    if (stroke.current?.id === event.pointerId) stroke.current = null;
  };
  const keyDown = (event, index) => {
    if (
      locked ||
      stroke.current ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.isComposing ||
      event.nativeEvent?.isComposing ||
      event.keyCode === 229 ||
      event.nativeEvent?.keyCode === 229
    )
      return;
    const r = Math.floor(index / n);
    const c = index % n;
    let next = index;
    if (event.key === 'ArrowLeft') next = r * n + Math.max(0, c - 1);
    else if (event.key === 'ArrowRight') next = r * n + Math.min(n - 1, c + 1);
    else if (event.key === 'ArrowUp') next = Math.max(0, r - 1) * n + c;
    else if (event.key === 'ArrowDown') next = Math.min(n - 1, r + 1) * n + c;
    else if (!event.repeat && [' ', 'Spacebar', 'Enter'].includes(event.key)) {
      event.preventDefault();
      paint(index, cycle[(marks[r][c] + 1) % cycle.length]);
      return;
    } else if (!event.repeat && ['s', 'x'].includes(event.key.toLowerCase())) {
      event.preventDefault();
      paint(index, event.key.toLowerCase() === 's' ? BLACK : DOT);
      return;
    } else if (!event.repeat && ['Backspace', 'Delete'].includes(event.key)) {
      event.preventDefault();
      paint(index, 0);
      return;
    } else return;
    event.preventDefault();
    if (buttons.current[next]) {
      buttons.current[next].focus();
    } else {
      pendingFocus.current = next;
      setOffset(next % n < first ? first - 1 : first + 1);
    }
  };

  return (
    <div className='snakegrid-board-shell'>
      {shown < n && (
        <div className='snakegrid-nav'>
          <button
            type='button'
            aria-label={t('左移')}
            disabled={first === 0}
            onClick={() => !stroke.current && setOffset(first - 1)}
          >
            <ChevronLeft size={20} />
          </button>
          <svg
            aria-hidden='true'
            viewBox={`0 0 ${n} ${n}`}
            width='60'
            height='60'
          >
            <rect width={n} height={n} fill='#dce9ca' />
            {marks.map((row, r) =>
              row.map((value, c) =>
                value === DOT ? (
                  <circle
                    key={r * n + c}
                    cx={c + 0.5}
                    cy={r + 0.5}
                    r='0.18'
                    fill='#6c9273'
                  />
                ) : value === BLACK || obstacles.has(r * n + c) ? (
                  <rect
                    key={r * n + c}
                    x={c}
                    y={r}
                    width='1'
                    height='1'
                    fill={
                      result.violations.has(r * n + c)
                        ? '#c23b3b'
                        : value === BLACK
                          ? '#14634d'
                          : '#988e65'
                    }
                  />
                ) : null,
              ),
            )}
            {[puzzle.head, puzzle.tail].map(({ row, col }) => (
              <circle
                key={row * n + col}
                cx={col + 0.5}
                cy={row + 0.5}
                r='0.4'
                fill='#f6d676'
              />
            ))}
            <rect
              x={first + 0.15}
              y='0.15'
              width={shown - 0.3}
              height={n - 0.3}
              fill='none'
              stroke='#dc7614'
              strokeWidth='0.3'
            />
          </svg>
          <span aria-live='polite'>
            {t('games.snakegrid.column')} {first + 1}–{first + shown} / {n}
          </span>
          <button
            type='button'
            aria-label={t('右移')}
            disabled={first + shown === n}
            onClick={() => !stroke.current && setOffset(first + 1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      <div
        ref={board}
        className='snakegrid-board'
        style={{ '--snakegrid-columns': shown }}
        onPointerMove={drag}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
      >
        <div className='snakegrid-corner' aria-hidden='true' />
        {columns.map((c) => (
          <div
            key={`col-${c}`}
            className={`snakegrid-clue ${result.colStatus[c]}`}
            aria-label={`${t('games.snakegrid.column')} ${c + 1} ${puzzle.col_clues[c]} ${clueLabels[result.colStatus[c]]}`}
          >
            {puzzle.col_clues[c]}
          </div>
        ))}
        {puzzle.row_clues.map((clue, r) => (
          <React.Fragment key={`row-${r}`}>
            <div
              className={`snakegrid-clue ${result.rowStatus[r]}`}
              aria-label={`${t('games.snakegrid.row')} ${r + 1} ${clue} ${clueLabels[result.rowStatus[r]]}`}
            >
              {clue}
            </div>
            {columns.map((c) => {
              const value = marks[r][c];
              const index = r * n + c;
              const head = index === headIndex;
              const tail = index === tailIndex;
              const obstacle = obstacles.has(index);
              return (
                <button
                  key={index}
                  ref={(node) => {
                    buttons.current[index] = node;
                  }}
                  type='button'
                  className={`snakegrid-cell ${value === BLACK ? 'is-black' : value === DOT ? 'is-dot' : ''} ${head ? 'is-head' : ''} ${tail ? 'is-tail' : ''} ${obstacle ? 'is-fixed' : ''} ${result.violations.has(index) ? 'is-invalid' : ''}`}
                  aria-label={
                    head
                      ? t('games.snakegrid.head')
                      : tail
                        ? t('games.snakegrid.tail')
                        : `${r + 1}, ${c + 1} ${obstacle ? t('games.snakegrid.obstacle') : value === BLACK ? t('games.snakegrid.black') : value === DOT ? t('games.snakegrid.dot') : t('games.snakegrid.empty')}`
                  }
                  aria-pressed={value === BLACK}
                  aria-invalid={result.violations.has(index)}
                  aria-disabled={locked || fixed(index)}
                  disabled={locked}
                  onPointerDown={(event) => choose(event, index)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (
                      stroke.current ||
                      event.nativeEvent?.pointerType === 'touch' ||
                      event.pointerType === 'touch'
                    )
                      return;
                    paint(index, value === DOT ? 0 : DOT);
                  }}
                  onKeyDown={(event) => keyDown(event, index)}
                >
                  {head ? (
                    <span className='snakegrid-marker'>H</span>
                  ) : tail ? (
                    <span className='snakegrid-marker'>T</span>
                  ) : obstacle ? (
                    <span aria-hidden='true'>×</span>
                  ) : null}
                </button>
              );
            })}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

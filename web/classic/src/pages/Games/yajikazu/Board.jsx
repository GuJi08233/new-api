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
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Eraser,
  Circle,
  Square,
  Repeat2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BLANK, WHITE, BLACK, ray } from './engine';

// The local mark codes are also the wire colors. Only BLANK is draft-only.
const cycle = [BLACK, BLANK, WHITE];
const overviewColors = ['#fff3d5', '#83ccb5', '#1a322f'];

export default function Board({ puzzle, marks, result, change, locked }) {
  const { t } = useTranslation();
  const { size: n, clues } = puzzle;
  const [cursor, setCursor] = useState(0);
  const [tool, setTool] = useState(null);
  const [capacity, setCapacity] = useState(n);
  const [offset, setOffset] = useState(0);
  const frame = useRef(null);
  const cells = useRef([]);
  const stroke = useRef(null);
  const keyboardMove = useRef(false);
  const shown = Math.min(n, capacity);
  const left = Math.max(
    (cursor % n) - shown + 1,
    Math.min(cursor % n, offset, n - shown),
  );
  const r = Math.floor(cursor / n),
    c = cursor % n;
  const visible = new Set(ray(puzzle, r, c));
  const invalid = new Set([
    ...result.adjacent,
    ...result.islands,
    ...result.conflicts,
  ]);
  const labels = [
    t('games.yajikazu.empty'),
    t('games.yajikazu.white'),
    t('games.yajikazu.black'),
  ];
  const tools = [
    [null, Repeat2, t('games.yajikazu.toggle')],
    [BLACK, Square, t('games.yajikazu.shade')],
    [WHITE, Circle, t('games.yajikazu.keep')],
    [BLANK, Eraser, t('games.yajikazu.erase')],
  ];
  const directions = [
    t('games.yajikazu.up'),
    t('games.yajikazu.right'),
    t('games.yajikazu.down'),
    t('games.yajikazu.left'),
  ];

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

  useLayoutEffect(() => {
    const cell = cells.current[cursor];
    cell?.focus({ preventScroll: true });
    if (keyboardMove.current) {
      cell?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      keyboardMove.current = false;
    }
  }, [cursor, left, marks, tool]);

  const select = (i, keyboard = false) => {
    keyboardMove.current = keyboard;
    setOffset(left);
    setCursor(i);
  };
  const paint = (i, value) => {
    if (locked) return;
    select(i);
    if (marks[Math.floor(i / n)][i % n] !== value)
      change({ type: 'paint', cells: [i], value });
  };
  const press = (event, i, value) => {
    if (event.isPrimary === false || stroke.current) {
      event.preventDefault();
      return;
    }
    if (locked || event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    stroke.current = {
      id: event.pointerId,
      value,
      last: i,
      painted: marks[Math.floor(i / n)][i % n] !== value,
    };
    paint(i, value);
  };
  const drag = (event) => {
    const active = stroke.current;
    if (!active || active.id !== event.pointerId || locked) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.floor(((event.clientX - rect.left) * shown) / rect.width);
    const y = Math.floor(((event.clientY - rect.top) * n) / rect.height);
    if (x < 0 || x >= shown || y < 0 || y >= n) return;
    const end = y * n + left + x;
    if (active.last === end) return;
    const row = Math.floor(active.last / n),
      col = active.last % n;
    const dy = y - row,
      dx = left + x - col;
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    const path = [];
    for (let step = 1; step <= steps; step++) {
      const rr = row + Math.round((dy * step) / steps),
        cc = col + Math.round((dx * step) / steps);
      if (marks[rr][cc] !== active.value) path.push(rr * n + cc);
    }
    active.last = end;
    select(end);
    if (!path.length) return;
    // A stroke may start on an already painted cell. Its first real
    // change still needs its own undo entry.
    change({
      type: 'paint',
      cells: path,
      value: active.value,
      continueStroke: active.painted,
    });
    active.painted = true;
  };
  const release = (event) => {
    if (stroke.current?.id !== event.pointerId) return;
    stroke.current = null;
  };
  const keyDown = (event, i, value) => {
    if (
      stroke.current ||
      event.isComposing ||
      event.nativeEvent?.isComposing ||
      event.keyCode === 229 ||
      event.nativeEvent?.keyCode === 229
    ) {
      // Enter and Space can also activate a native button via click.
      if (event.key === 'Enter' || event.key === ' ') event.preventDefault();
      return;
    }
    if (event.altKey) return;
    const key = event.key.toLowerCase();
    if (event.metaKey || event.ctrlKey) {
      if (key !== 'y' && key !== 'z') return;
      event.preventDefault();
      if (!event.repeat)
        change({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      return;
    }
    switch (key) {
      case 'arrowleft':
        if (i % n > 0) select(i - 1, true);
        break;
      case 'arrowright':
        if (i % n < n - 1) select(i + 1, true);
        break;
      case 'arrowup':
        if (i >= n) select(i - n, true);
        break;
      case 'arrowdown':
        if (i < n * (n - 1)) select(i + n, true);
        break;
      case ' ':
      case 'enter':
        if (!event.repeat) paint(i, cycle[value]);
        break;
      case 'b':
        paint(i, BLACK);
        break;
      case 'w':
      case 'o':
        paint(i, WHITE);
        break;
      case 'delete':
      case 'backspace':
      case '0':
        paint(i, BLANK);
        break;
      default:
        return;
    }
    event.preventDefault();
  };
  const shift = (delta) => {
    const start = Math.max(
      0,
      Math.min(n - shown, left + delta * Math.max(shown - 1, 1)),
    );
    setOffset(start);
    setCursor(cursor + start - left);
  };
  return (
    <>
      {!locked && (
        <div
          className='yajikazu-tools'
          role='group'
          aria-label={t('games.yajikazu.tools')}
        >
          {tools.map(([value, Icon, label]) => (
            <button
              key={value ?? 'cycle'}
              type='button'
              aria-pressed={tool === value}
              onClick={() => setTool(value)}
            >
              <Icon
                size={16}
                fill={value === BLACK ? 'currentColor' : 'none'}
              />
              {label}
            </button>
          ))}
        </div>
      )}
      <div className='yajikazu-sight' aria-live='polite'>
        <Crosshair size={17} />
        {marks[r][c] === BLACK
          ? t('games.yajikazu.ignored')
          : t('games.yajikazu.sight', {
              dir: directions[clues[r][c].dir - 1],
              seen: result.counts[r][c],
              count: clues[r][c].count,
            })}
      </div>
      {shown < n && (
        <div className='yajikazu-nav'>
          <button
            type='button'
            disabled={!left}
            aria-label={t('games.yajikazu.previous')}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          {/* Even an off-screen black cell is part of the selected ray. */}
          <svg
            className='yajikazu-overview'
            aria-hidden='true'
            viewBox={`0 0 ${n * 8} ${n * 8}`}
          >
            {marks.map((line, row) =>
              line.map((value, col) => {
                const i = row * n + col;
                return (
                  <rect
                    key={i}
                    x={col * 8}
                    y={row * 8}
                    width='8'
                    height='8'
                    fill={invalid.has(i) ? '#c74332' : overviewColors[value]}
                    stroke={
                      i === cursor || visible.has(i) ? '#159b73' : '#d4b88a'
                    }
                    strokeWidth={
                      i === cursor ? 2.6 : visible.has(i) ? 1.5 : 0.4
                    }
                  />
                );
              }),
            )}
            <rect
              x={left * 8 + 1}
              y='1'
              width={shown * 8 - 2}
              height={n * 8 - 2}
              fill='none'
              stroke='#b36619'
              strokeWidth='2'
            />
          </svg>
          <span aria-live='polite'>
            {t('games.yajikazu.range', {
              first: left + 1,
              last: left + shown,
              total: n,
            })}
          </span>
          <button
            type='button'
            disabled={left + shown === n}
            aria-label={t('games.yajikazu.next')}
            onClick={() => shift(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      <div ref={frame} className='yajikazu-frame'>
        <div
          className='yajikazu-board'
          style={{ '--cols': shown }}
          onPointerMove={drag}
          onPointerUp={release}
          onPointerCancel={release}
          onLostPointerCapture={release}
        >
          {marks.map((line, row) =>
            line.map((value, col) => {
              if (col < left || col >= left + shown) return null;
              const i = row * n + col;
              const { dir, count } = clues[row][col];
              const next = tool ?? cycle[value];
              return (
                <button
                  key={i}
                  type='button'
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  className='yajikazu-cell'
                  data-value={value}
                  data-selected={i === cursor}
                  data-ray={visible.has(i) || undefined}
                  tabIndex={cursor === i ? 0 : -1}
                  aria-invalid={invalid.has(i)}
                  aria-disabled={locked}
                  aria-label={t('games.yajikazu.cell', {
                    row: row + 1,
                    col: col + 1,
                    dir: directions[dir - 1],
                    count,
                    state: labels[value],
                  })}
                  onFocus={() => {
                    if (!stroke.current && cursor !== i) select(i);
                  }}
                  onKeyDown={(event) => keyDown(event, i, value)}
                  onPointerDown={(event) => press(event, i, next)}
                  onClick={(event) => {
                    // Physical pointer presses paint on down. A synthesized click
                    // from a keyboard or assistive device has no click count.
                    if (
                      !stroke.current &&
                      !event.nativeEvent?.pointerType &&
                      (!event.detail || typeof PointerEvent === 'undefined')
                    )
                      paint(i, next);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (
                      !stroke.current &&
                      event.nativeEvent?.pointerType !== 'touch' &&
                      !event.nativeEvent?.sourceCapabilities?.firesTouchEvents
                    )
                      paint(i, value === WHITE ? BLANK : WHITE);
                  }}
                >
                  <svg
                    viewBox='0 0 20 20'
                    aria-hidden='true'
                    style={{ transform: 'rotate(' + (dir - 1) * 90 + 'deg)' }}
                  >
                    <path
                      d='M10 17V3M5 8l5-5 5 5M6.5 13l3.5 3 3.5-3'
                      fill='none'
                      stroke='currentColor'
                      strokeWidth='2.1'
                      strokeLinecap='round'
                      strokeLinejoin='round'
                    />
                  </svg>
                  <b aria-hidden='true'>{count}</b>
                </button>
              );
            }),
          )}
        </div>
      </div>
    </>
  );
}

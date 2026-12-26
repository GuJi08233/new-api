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

import React, { useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const STEP = 48;
const fields = ['#fff4ce', '#e1efc9', '#ffe7c9', '#d5ece0', '#edf1d1'];

function terrain(puzzle) {
  const { regions, size: n, clues } = puzzle;
  const seen = new Set(),
    cells = [],
    labels = [],
    edges = [];
  let border = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const id = regions[r][c],
        i = r * n + c,
        x = c * STEP,
        y = r * STEP;
      cells.push({ i, id, x, y });
      if (!seen.has(id) && clues[id]) labels.push({ id, x, y });
      seen.add(id);
      if (r && regions[r - 1][c] !== id) border += 'M' + x + ' ' + y + 'h48';
      if (c && regions[r][c - 1] !== id) border += 'M' + x + ' ' + y + 'v48';
      if (c + 1 < n)
        edges.push({ a: i, b: i + 1, r, c, x: x + 48, y: y + 24, h: true });
      if (r + 1 < n)
        edges.push({ a: i, b: i + n, r, c, x: x + 24, y: y + 48, h: false });
    }
  }
  return { cells, labels, border, edges };
}

// Resolve against the rendered bounds, including horizontal scrolling or zoom.
function hit(event, n) {
  const bounds = event.currentTarget.getBoundingClientRect();
  const x = ((event.clientX - bounds.left) * n) / bounds.width;
  const y = ((event.clientY - bounds.top) * n) / bounds.height;
  if (!(x >= 0 && y >= 0 && x < n && y < n)) return null;
  const c = Math.floor(x),
    r = Math.floor(y),
    i = r * n + c;
  const dx = x - c - 0.5,
    dy = y - r - 0.5;
  let edge = null;
  if (
    Math.abs(dx) > 0.26 &&
    Math.abs(dy) < 0.35 &&
    c + Math.sign(dx) >= 0 &&
    c + Math.sign(dx) < n
  )
    edge = [i, i + Math.sign(dx)];
  else if (
    Math.abs(dy) > 0.26 &&
    Math.abs(dx) < 0.35 &&
    r + Math.sign(dy) >= 0 &&
    r + Math.sign(dy) < n
  )
    edge = [i, i + n * Math.sign(dy)];
  return { i, edge };
}

export default function Board({
  boardRef,
  puzzle,
  marks,
  analysis,
  disabled,
  cross,
  preview,
  onEdit,
}) {
  const { t } = useTranslation();
  const { size: n, clues } = puzzle;
  const { cells, labels, border, edges } = useMemo(
    () => terrain(puzzle),
    [puzzle],
  );
  const { conflicts, badRooms, visits } = analysis;
  const [cursor, setCursor] = useState(0);
  const [anchor, setAnchor] = useState(null);
  const drag = useRef(null);
  const scroll = useRef(null);
  const mode = cross ? 2 : 1;
  const active = cells[cursor];

  const start = (event) => {
    if (disabled || event.button !== 0 || drag.current) return;
    const spot = hit(event, n);
    if (!spot) return;
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = {
      id: event.pointerId,
      last: spot.i,
      stroke: new Set(),
      edge: spot.edge,
    };
    setCursor(spot.i);
    setAnchor(null);
  };
  const extend = (event) => {
    const line = drag.current;
    if (!line || disabled || event.pointerId !== line.id) return;
    const spot = hit(event, n);
    if (!spot || spot.i === line.last) return;
    const diff = spot.i - line.last;
    // Interpolate missed cells on fast horizontal and vertical swipes.
    if (diff % n !== 0 && Math.floor(spot.i / n) !== Math.floor(line.last / n))
      return;
    const step = Math.sign(diff) * (diff % n === 0 ? n : 1);
    while (line.last !== spot.i) {
      const a = line.last,
        b = a + step,
        key = Math.min(a, b) * n * n + Math.max(a, b);
      if (!line.stroke.has(key)) {
        line.stroke.add(key);
        onEdit({ a, b, mode, stroke: line.stroke });
      }
      line.last = b;
    }
    setCursor(spot.i);
  };
  const end = (event) => {
    const line = drag.current;
    if (!line || event.pointerId !== line.id) return;
    extend(event);
    drag.current = null;
    if (disabled || line.stroke.size || !line.edge || !hit(event, n)) return;
    onEdit({ a: line.edge[0], b: line.edge[1], mode });
  };
  const cancel = (event) => {
    if (drag.current?.id === event.pointerId) drag.current = null;
  };
  const keyDown = (event) => {
    if (disabled || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key;
    if (['Enter', ' ', 'x', 'X', 'Escape'].includes(key)) {
      event.preventDefault();
      setAnchor(
        key === 'Escape' || anchor
          ? null
          : key.toLowerCase() === 'x'
            ? 2
            : mode,
      );
      return;
    }
    const dirs = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -n, ArrowDown: n };
    if (!Object.hasOwn(dirs, key)) return;
    event.preventDefault();
    const next = cursor + dirs[key];
    if (
      next < 0 ||
      next >= n * n ||
      (key === 'ArrowLeft' && cursor % n === 0) ||
      (key === 'ArrowRight' && cursor % n === n - 1)
    )
      return;
    if (event.shiftKey || anchor)
      onEdit({ a: cursor, b: next, mode: anchor || mode });
    setAnchor(null);
    setCursor(next);
    event.currentTarget
      .querySelector?.('[data-cell="' + next + '"]')
      ?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
  };

  const roads = [],
    alerts = [],
    crosses = [];
  for (const { a, b, r, c, x, y, h } of edges) {
    const value = (h ? marks.hLinks : marks.vLinks)[r][c];
    if (value === 2)
      crosses.push('M' + (x - 6) + ' ' + (y - 6) + 'l12 12m0 -12l-12 12');
    if (value !== 1) continue;
    const path = h
      ? 'M' + (x - 24) + ' ' + y + 'h48'
      : 'M' + x + ' ' + (y - 24) + 'v48';
    roads.push(path);
    if (conflicts.has(a) || conflicts.has(b)) alerts.push(path);
  }
  const route = roads.join('');
  const label = t('games.countryroad.cell', {
    row: Math.floor(cursor / n) + 1,
    col: (cursor % n) + 1,
    room: active.id + 1,
    count: visits[active.id],
    target: clues[active.id] || '–',
  });
  return (
    <div className='countryroad-map'>
      <div className='countryroad-scroll' ref={scroll}>
        <svg
          ref={boardRef}
          className='countryroad-board'
          role='application'
          tabIndex={disabled ? -1 : 0}
          viewBox={`0 0 ${n * STEP} ${n * STEP}`}
          style={{ minWidth: preview ? 0 : n * 44 }}
          aria-label={t('games.countryroad.board', { size: n }) + ' · ' + label}
          aria-disabled={disabled}
          onPointerDown={start}
          onPointerMove={extend}
          onPointerUp={end}
          onPointerCancel={cancel}
          onLostPointerCapture={cancel}
          onContextMenu={(event) => {
            event.preventDefault();
            if (disabled) return;
            const edge = hit(event, n)?.edge;
            if (edge) onEdit({ a: edge[0], b: edge[1], mode: 2 });
          }}
          onKeyDown={keyDown}
          onBlur={() => setAnchor(null)}
        >
          {cells.map(({ i, id, x, y }) => (
            <rect
              key={i}
              data-cell={i}
              x={x}
              y={y}
              width='48'
              height='48'
              fill={conflicts.has(i) ? '#ffc6ba' : fields[id % fields.length]}
              stroke='#9aaa8c'
              strokeWidth='.85'
              strokeDasharray='3 3'
            />
          ))}
          <path
            d={border}
            fill='none'
            stroke='#39583f'
            strokeWidth='3.5'
            strokeLinecap='square'
          />
          <g fill='none' strokeLinecap='round'>
            <path d={route} stroke='#fffdf0' strokeWidth='11' />
            <path d={route} stroke='#13638b' strokeWidth='7' />
            <path d={alerts.join('')} stroke='#c1332a' strokeWidth='7' />
            <path
              d={route}
              stroke='#ffffffb0'
              strokeWidth='1.4'
              strokeDasharray='4 6'
            />
            <path d={crosses.join('')} stroke='#fffdf2' strokeWidth='6' />
            <path d={crosses.join('')} stroke='#694844' strokeWidth='3' />
          </g>
          {cells.map(({ i, x, y }) => (
            <circle
              key={i}
              cx={x + 24}
              cy={y + 24}
              r={conflicts.has(i) ? 4 : 2.6}
              fill={conflicts.has(i) ? '#b0231a' : '#354c3c'}
              stroke='#fffcf0'
              strokeWidth='1'
            />
          ))}
          {labels.map(({ id, x, y }) => {
            const status = badRooms.has(id)
              ? 'bad'
              : visits[id] === clues[id]
                ? 'good'
                : 'open';
            return (
              <g
                key={id}
                data-clue={id}
                data-state={status}
                transform={`translate(${x + 3} ${y + 3})`}
              >
                <rect
                  width='16'
                  height='16'
                  rx='4'
                  fill={
                    status === 'bad'
                      ? '#b62322'
                      : status === 'good'
                        ? '#098358'
                        : '#fffdf1'
                  }
                />
                <text
                  x='8'
                  y='12.7'
                  textAnchor='middle'
                  fontWeight='800'
                  fontSize={clues[id] > 9 ? 11 : 14}
                  fill={status === 'open' ? '#273e30' : 'white'}
                >
                  {clues[id]}
                </text>
              </g>
            );
          })}
          {!disabled && (
            <rect
              className='countryroad-cursor'
              x={active.x + 3}
              y={active.y + 3}
              width='42'
              height='42'
              rx='4'
              fill='none'
              stroke={anchor ? '#b34c11' : '#1b659a'}
              strokeDasharray={anchor ? undefined : '5 3'}
              strokeWidth='3'
            />
          )}
        </svg>
      </div>
      {!disabled && (
        <div className='countryroad-pan' data-size={n}>
          <button
            type='button'
            onClick={() => scroll.current.scrollBy(-176, 0)}
          >
            <ArrowLeft size={16} />
            {t('games.countryroad.left')}
          </button>
          <button type='button' onClick={() => scroll.current.scrollBy(176, 0)}>
            {t('games.countryroad.right')}
            <ArrowRight size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

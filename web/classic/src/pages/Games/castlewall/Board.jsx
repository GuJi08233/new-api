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

import React, {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const STEP = 48;
function terrain({ size: n, clues }) {
  const walls = new Map(clues.map((w, id) => [w.row * n + w.col, id]));
  const cells = [],
    edges = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * n + c,
        x = c * STEP,
        y = r * STEP;
      cells.push({ i, x, y, id: walls.get(i) });
      if (walls.has(i)) continue;
      if (c + 1 < n && !walls.has(i + 1))
        edges.push({ a: i, b: i + 1, r, c, x: x + 48, y: y + 24, h: true });
      if (r + 1 < n && !walls.has(i + n))
        edges.push({ a: i, b: i + n, r, c, x: x + 24, y: y + 48, h: false });
    }
  }
  return { cells, edges, walls };
}

// Sweep between consecutive rows to tint the whole enclosure, even a
// one-cell-wide corridor with no interior cell centers.
function courtyard(n, vLinks) {
  let path = '';
  for (let r = 0; r < n - 1; r++) {
    let start = -1;
    for (let c = 0; c < n; c++) {
      if (vLinks[r][c] !== 1) continue;
      if (start < 0) start = c;
      else {
        const width = (c - start) * STEP;
        path += `M${start * STEP + 24} ${r * STEP + 24}h${width}v48h-${width}z`;
        start = -1;
      }
    }
  }
  return path;
}

function Tower({ wall, id, uid, state }) {
  const { row, col, color, dir, value } = wall;
  const white = color === 1;
  const ink = white ? '#182a42' : '#fff3c9';
  const rim =
    state === 'bad' ? '#c31d2c' : state === 'good' ? '#18705b' : '#796444';
  return (
    <g
      data-clue={id}
      data-state={state}
      transform={`translate(${col * STEP} ${row * STEP})`}
    >
      <rect
        x='4'
        y='6'
        width='40'
        height='39'
        rx='7'
        fill='#3a2b22'
        opacity='.46'
      />
      <path
        d='M4 16V5h8v5h8V5h8v5h8V5h8v11l-2 3v20l-3 3H9l-3-3V19Z'
        fill={`url(#${uid}${white ? 'jade' : 'onyx'})`}
        stroke={rim}
        strokeWidth={state === 'bad' ? 3.5 : 1.8}
        strokeLinejoin='round'
      />
      <path
        d='M7 15H41M8 37H40M15 37V41M32 37V41'
        stroke={ink}
        strokeOpacity='.32'
        strokeWidth='1.3'
      />
      <path
        d='M8 17H40M9 20V35'
        fill='none'
        stroke='#fff'
        strokeOpacity='.42'
      />
      {dir ? (
        <>
          <path
            d='M16 33V20m-5 5 5-5 5 5'
            fill='none'
            stroke={ink}
            strokeWidth='2.9'
            strokeLinecap='round'
            strokeLinejoin='round'
            transform={`rotate(${90 * (dir - 1)} 16 26.5)`}
          />
          <text
            x='31'
            y='34'
            fontSize='21'
            fontWeight='850'
            textAnchor='middle'
            fill={ink}
          >
            {value}
          </text>
        </>
      ) : (
        <path d='M17 36v-9a7 7 0 0 1 14 0v9Z' fill={ink} />
      )}
      {state === 'bad' && (
        <path
          d='M4 4H44V44H4Z'
          stroke='#cc252d'
          strokeWidth='2.5'
          fill='#f326221c'
        />
      )}
    </g>
  );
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
  const uid = useId();
  const { cells, edges, walls } = useMemo(() => terrain(puzzle), [puzzle]);
  const { conflicts, badWalls, counts, single } = analysis;
  const [cursor, setCursor] = useState(0);
  const [anchor, setAnchor] = useState(null);
  const drag = useRef(null);
  const scroll = useRef(null);
  const cursorRef = useRef(null);
  const navigating = useRef(false);
  const mode = cross ? 2 : 1;
  const active = cells[cursor];

  useLayoutEffect(() => {
    // A second finger can change tools while the drawing finger is down.
    drag.current = null;
    setAnchor(null);
  }, [disabled, mode]);

  useLayoutEffect(() => {
    if (!navigating.current) return;
    navigating.current = false;
    // The dot at a cell center is much smaller than the keyboard cursor.
    cursorRef.current?.scrollIntoView?.({
      inline: 'nearest',
      block: 'nearest',
    });
  }, [cursor]);

  const start = (event) => {
    if (
      disabled ||
      event.button !== 0 ||
      event.isPrimary === false ||
      drag.current
    )
      return;
    const spot = hit(event, n);
    if (!spot || walls.has(spot.i) || spot.edge?.some((i) => walls.has(i)))
      return;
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
      if (walls.has(b)) {
        drag.current = null;
        setCursor(a);
        return;
      }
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
    if (disabled || line.stroke.size || !line.edge) return;
    const release = hit(event, n)?.edge;
    if (
      !release ||
      !release.includes(line.edge[0]) ||
      !release.includes(line.edge[1])
    )
      return;
    onEdit({ a: line.edge[0], b: line.edge[1], mode });
  };
  const cancel = (event) => {
    if (drag.current?.id === event.pointerId) drag.current = null;
  };
  const keyDown = (event) => {
    if (disabled) return;
    drag.current = null;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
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
    if ((event.shiftKey || anchor) && !walls.has(cursor) && !walls.has(next))
      onEdit({ a: cursor, b: next, mode: anchor || mode });
    setAnchor(null);
    navigating.current = true;
    setCursor(next);
  };

  const lines = [],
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
    lines.push(path);
    if (conflicts.has(a) || conflicts.has(b)) alerts.push(path);
  }
  const route = lines.join('');
  const label = t('games.castlewall.cell', {
    row: Math.floor(cursor / n) + 1,
    col: (cursor % n) + 1,
  });
  const wall = clues[active.id];
  const wallLabel = wall
    ? wall.color === 1
      ? t('games.castlewall.white')
      : t('games.castlewall.black')
    : '';
  const hint = wall?.dir
    ? t('games.castlewall.arrow', {
        direction: '↑→↓←'[wall.dir - 1],
        count: counts[active.id],
        target: wall.value,
      })
    : '';
  return (
    <div className='castlewall-map'>
      <div className='castlewall-scroll' ref={scroll}>
        <svg
          ref={boardRef}
          className='castlewall-board'
          role='application'
          tabIndex={disabled ? -1 : 0}
          viewBox={`0 0 ${n * STEP} ${n * STEP}`}
          style={{ minWidth: preview ? 0 : n * 44 }}
          aria-label={[
            t('games.castlewall.board', { size: n }),
            label,
            wallLabel,
            hint,
          ]
            .filter(Boolean)
            .join(' · ')}
          aria-disabled={disabled}
          onPointerDown={start}
          onPointerMove={extend}
          onPointerUp={end}
          onPointerCancel={cancel}
          onLostPointerCapture={cancel}
          onContextMenu={(event) => {
            event.preventDefault();
            if (disabled || drag.current) return;
            const edge = hit(event, n)?.edge;
            if (edge && edge.every((i) => !walls.has(i))) {
              event.currentTarget.focus({ preventScroll: true });
              setCursor(edge[0]);
              setAnchor(null);
              onEdit({ a: edge[0], b: edge[1], mode: 2 });
            }
          }}
          onKeyDown={keyDown}
          onBlur={() => {
            drag.current = null;
            setAnchor(null);
          }}
        >
          <defs>
            <linearGradient id={uid + 'stone'} x2='.25' y2='1'>
              <stop stopColor='#f8f2e6' />
              <stop offset='1' stopColor='#d4c6b1' />
            </linearGradient>
            <linearGradient id={uid + 'jade'} x2='.42' y2='1'>
              <stop stopColor='#fffef7' />
              <stop offset='.62' stopColor='#f3fffb' />
              <stop offset='1' stopColor='#a9c6bd' />
            </linearGradient>
            <linearGradient id={uid + 'onyx'} x2='.38' y2='1'>
              <stop stopColor='#52617b' />
              <stop offset='.46' stopColor='#202e45' />
              <stop offset='1' stopColor='#101725' />
            </linearGradient>
            <pattern
              id={uid + 'paving'}
              width='48'
              height='48'
              patternUnits='userSpaceOnUse'
            >
              <rect width='48' height='48' fill='#a9987d' />
              <rect
                x='1'
                y='1'
                width='46'
                height='46'
                rx='4'
                fill={`url(#${uid}stone)`}
              />
              <path
                d='M3 43V6Q3 3 6 3H42'
                fill='none'
                stroke='#fffdf6'
                strokeWidth='1.5'
              />
              <path
                d='M5 45H42Q45 45 45 42V5M31 2l3 4-2 2M2 36l5-3'
                fill='none'
                stroke='#b4a891'
                opacity='.68'
              />
            </pattern>
          </defs>
          <rect width='100%' height='100%' fill={`url(#${uid}paving)`} />
          {single && (
            <path
              data-courtyard=''
              d={courtyard(n, marks.vLinks)}
              fill='#ffc640'
              fillOpacity='.43'
            />
          )}
          <g fill='none' strokeLinecap='round' strokeLinejoin='round'>
            <path d={route} stroke='#fffaec' strokeWidth='12' />
            <path d={route} stroke='#194967' strokeWidth='8' />
            <path d={route} stroke='#4da5ae' strokeWidth='2' />
            <path d={alerts.join('')} stroke='#bd262b' strokeWidth='7' />
            <path d={crosses.join('')} stroke='#fffdf2' strokeWidth='6' />
            <path d={crosses.join('')} stroke='#714939' strokeWidth='3' />
          </g>
          {cells.map(({ i, id, x, y }) =>
            id === undefined ? (
              <g key={i} data-cell={i}>
                {conflicts.has(i) && (
                  <circle
                    cx={x + 24}
                    cy={y + 24}
                    r='10'
                    fill='#d3373238'
                    stroke='#bb2125'
                    strokeWidth='2'
                  />
                )}
                <circle
                  cx={x + 24}
                  cy={y + 24}
                  r={conflicts.has(i) ? 4.5 : 2.8}
                  fill={conflicts.has(i) ? '#bb2125' : '#364655'}
                  stroke='#fffcf0'
                  strokeWidth='1'
                />
              </g>
            ) : (
              <g key={i} data-cell={i}>
                <Tower
                  wall={clues[id]}
                  id={id}
                  uid={uid}
                  state={badWalls.has(id) ? 'bad' : single ? 'good' : 'open'}
                />
              </g>
            ),
          )}
          {!disabled && (
            <rect
              ref={cursorRef}
              className='castlewall-cursor'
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
        <div className='castlewall-pan' data-size={n}>
          <button
            type='button'
            onClick={() => scroll.current.scrollBy(-176, 0)}
          >
            <ArrowLeft size={16} />
            {t('games.castlewall.left')}
          </button>
          <button type='button' onClick={() => scroll.current.scrollBy(176, 0)}>
            {t('games.castlewall.right')}
            <ArrowRight size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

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

import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Eraser,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DIRECTIONS } from './engine';

const gems = [
  '#32c8bb',
  '#fa9a58',
  '#a48af3',
  '#f27597',
  '#68b3ff',
  '#a3d75e',
  '#ffcd4f',
  '#42d9fc',
  '#eb8ee1',
  '#54d992',
  '#7782ef',
  '#ef7753',
  '#9eb1c9',
  '#c8c85d',
  '#55a5a1',
];
const offsets = [
  [0, -17],
  [0, 17],
  [17, 0],
  [-17, 0],
];
const keys = '1234567890abcde';
const moves = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

function regionState(region) {
  if (region.split || region.excess) return 'bad';
  return region.complete ? 'good' : 'open';
}

function Rose({ anchor, region, selected }) {
  return (
    <g
      transform={`translate(${anchor.col * 60 + 30} ${anchor.row * 60 + 30})`}
      data-state={regionState(region)}
    >
      {selected && (
        <rect
          x='-27'
          y='-27'
          width='54'
          height='54'
          rx='10'
          className='compass-selected'
        />
      )}
      <circle r='25.5' className='compass-disc' />
      <path
        d='M-16 -16L0 -4L16 -16L4 0L16 16L0 4L-16 16L-4 0Z'
        className='compass-rose'
      />
      <path d='M0 -9L2 -2L9 0L2 2L0 9L-2 2L-9 0L-2 -2Z' fill='var(--ink)' />
      <path d='M0 -10L3 -2H-3Z' fill='var(--rose)' />
      {DIRECTIONS.map((key, i) =>
        anchor[key] === -1 ? null : (
          <text
            key={key}
            x={offsets[i][0]}
            y={offsets[i][1]}
            fontSize={anchor[key] > 9 ? 13 : 17}
            className={
              region[key] > anchor[key]
                ? 'over'
                : region[key] === anchor[key]
                  ? 'met'
                  : ''
            }
          >
            {anchor[key]}
          </text>
        ),
      )}
    </g>
  );
}

export default function Board({ puzzle, marks, analysis, disabled, onEdit }) {
  const { t } = useTranslation();
  const { size: n, compasses } = puzzle;
  const { regions } = analysis;
  const [tool, setTool] = useState(0);
  const [cursor, setCursor] = useState({ row: 0, col: 0 });
  const [zoom, setZoom] = useState(false);
  const [origin, setOrigin] = useState({ row: 0, col: 0 });
  const drag = useRef(null);
  const board = useRef(null);
  const choose = (id) => {
    if (disabled || drag.current) return;
    setTool(id);
    board.current?.focus({ preventScroll: true });
  };
  const span = zoom ? 5 : n;
  const top = zoom ? origin.row : 0,
    left = zoom ? origin.col : 0;
  const labels = [
    t('games.compass.north'),
    t('games.compass.south'),
    t('games.compass.east'),
    t('games.compass.west'),
  ];
  const anchorAt = ({ row, col }) =>
    compasses.findIndex((a) => a.row === row && a.col === col);
  const hit = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const row = Math.floor(((event.clientY - rect.top) * span) / rect.height);
    const col = Math.floor(((event.clientX - rect.left) * span) / rect.width);
    return row >= 0 && col >= 0 && row < span && col < span
      ? { row: row + top, col: col + left }
      : null;
  };
  const start = (event) => {
    if (
      disabled ||
      drag.current ||
      event.isPrimary === false ||
      ![0, 2].includes(event.button)
    )
      return;
    const point = hit(event);
    if (!point) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const id = anchorAt(point);
    const paint = event.button === 2 ? -1 : id >= 0 ? id : tool;
    const stroke = {
      pointerId: event.pointerId,
      point,
      paint,
      x: event.clientX,
      y: event.clientY,
    };
    drag.current = stroke;
    setCursor(point);
    if (id >= 0) {
      if (event.button === 0) setTool(id);
      return;
    }
    onEdit({ type: 'paint', tool: paint, points: [point], stroke });
  };
  const move = (event) => {
    const stroke = drag.current;
    if (disabled || !stroke || event.pointerId !== stroke.pointerId) return;
    const point = hit(event);
    if (!point) return;
    // A solved board may scroll to reveal Submit before pointerup.
    if (event.clientX === stroke.x && event.clientY === stroke.y) return;
    stroke.x = event.clientX;
    stroke.y = event.clientY;
    const { row, col } = stroke.point;
    const dy = point.row - row,
      dx = point.col - col;
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    if (!steps) return;
    // Bridge skipped corners so a diagonal swipe paints a four-connected
    // path. Never widen the eraser or paint over a locked compass.
    const points = [];
    let previous = stroke.point;
    for (let i = 1; i <= steps; i++) {
      const next = {
        row: Math.round(row + (i * dy) / steps),
        col: Math.round(col + (i * dx) / steps),
      };
      if (
        stroke.paint >= 0 &&
        previous.row !== next.row &&
        previous.col !== next.col
      ) {
        const across = { row: previous.row, col: next.col };
        const down = { row: next.row, col: previous.col };
        points.push(
          anchorAt(across) >= 0 || marks[down.row][down.col] === stroke.paint
            ? down
            : across,
        );
      }
      points.push(next);
      previous = next;
    }
    stroke.point = point;
    setCursor(point);
    onEdit({ type: 'paint', tool: stroke.paint, points, stroke });
  };
  const cancel = (event) => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  };
  const keyDown = (event) => {
    if (
      disabled ||
      drag.current ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.isComposing ||
      event.nativeEvent?.isComposing ||
      event.keyCode === 229 ||
      event.nativeEvent?.keyCode === 229
    )
      return;
    const { key } = event;
    const selection = key.length === 1 ? keys.indexOf(key.toLowerCase()) : -1;
    if (Object.hasOwn(moves, key)) {
      const [dy, dx] = moves[key];
      const row = Math.min(n - 1, Math.max(0, cursor.row + dy));
      const col = Math.min(n - 1, Math.max(0, cursor.col + dx));
      setCursor({ row, col });
      if (zoom)
        setOrigin({
          row: Math.max(row - span + 1, Math.min(top, row)),
          col: Math.max(col - span + 1, Math.min(left, col)),
        });
    } else if (selection >= 0 && selection < compasses.length)
      setTool(selection);
    else if (key === '[' || key === ']') {
      const count = compasses.length;
      setTool(
        ((tool < 0 && key === '[' ? 0 : tool) +
          count +
          (key === ']' ? 1 : -1)) %
          count,
      );
    } else if (key === 'Delete' || key === 'Backspace') {
      onEdit({ type: 'paint', tool: -1, points: [cursor] });
    } else if (key === 'Enter' || key === ' ') {
      const id = anchorAt(cursor);
      if (id >= 0) setTool(id);
      else onEdit({ type: 'paint', tool, points: [cursor] });
    } else return;
    event.preventDefault();
  };

  const tiles = [];
  let borders = '',
    guide = '';
  for (let r = top; r < top + span; r++)
    for (let c = left; c < left + span; c++) {
      const id = marks[r][c],
        x = c * 60,
        y = r * 60;
      if (id >= 0)
        tiles.push(
          <rect
            key={r * n + c}
            x={x}
            y={y}
            width='60'
            height='60'
            fill={gems[id]}
          />,
        );
      if (r > top) {
        if (id !== marks[r - 1][c]) borders += `M${x} ${y}h60`;
        else if (id === -1) guide += `M${x} ${y}h60`;
      }
      if (c > left) {
        if (id !== marks[r][c - 1]) borders += `M${x} ${y}v60`;
        else if (id === -1) guide += `M${x} ${y}v60`;
      }
    }
  const selected = compasses[tool];
  const active = marks[cursor.row][cursor.col];
  const label =
    active < 0
      ? t('games.compass.blank')
      : t('games.compass.brush', { id: active + 1 });
  return (
    <>
      <div className='compass-readout' role='status'>
        {selected ? (
          <>
            <b style={{ '--gem': gems[tool] }}>#{tool + 1}</b>
            {DIRECTIONS.map((key, i) => {
              const count = regions[tool][key],
                target = selected[key];
              return (
                <span
                  key={key}
                  data-state={
                    target < 0 || count < target
                      ? 'open'
                      : count === target
                        ? 'good'
                        : 'bad'
                  }
                >
                  {labels[i]}{' '}
                  <strong>
                    {count}/{target < 0 ? '–' : target}
                  </strong>
                </span>
              );
            })}
          </>
        ) : (
          t('games.compass.eraser')
        )}
      </div>
      <div className='compass-frame'>
        <svg
          ref={board}
          className='compass-board'
          viewBox={`${left * 60} ${top * 60} ${span * 60} ${span * 60}`}
          role='application'
          tabIndex={disabled ? -1 : 0}
          aria-disabled={disabled}
          aria-label={t('games.compass.board', {
            size: n,
            row: cursor.row + 1,
            col: cursor.col + 1,
            label,
          })}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={(e) => {
            move(e);
            cancel(e);
          }}
          onPointerCancel={cancel}
          onLostPointerCapture={cancel}
          onBlur={() => {
            drag.current = null;
          }}
          onKeyDown={keyDown}
          onContextMenu={(e) => e.preventDefault()}
        >
          <g shapeRendering='crispEdges'>{tiles}</g>
          <path d={guide} stroke='var(--grid)' strokeWidth='1.4' />
          <path
            d={borders}
            stroke='var(--line)'
            strokeWidth='4'
            strokeLinecap='square'
          />
          {compasses.map((a, id) => (
            <Rose
              key={id}
              anchor={a}
              region={regions[id]}
              selected={id === tool}
            />
          ))}
          <rect
            className='compass-cursor'
            x={cursor.col * 60 + 3}
            y={cursor.row * 60 + 3}
            width='54'
            height='54'
            rx='5'
          />
        </svg>
      </div>
      <div
        className='compass-palette'
        role='group'
        aria-label={t('games.compass.palette')}
      >
        {compasses.map((a, id) => (
          <button
            type='button'
            key={id}
            disabled={disabled}
            aria-label={t('games.compass.brush', { id: id + 1 })}
            aria-pressed={id === tool}
            data-state={regionState(regions[id])}
            style={{ '--gem': gems[id] }}
            onClick={() => choose(id)}
          >
            {id + 1}
          </button>
        ))}
        <button
          type='button'
          disabled={disabled}
          aria-label={t('games.compass.eraser')}
          aria-pressed={tool === -1}
          onClick={() => choose(-1)}
        >
          <Eraser size={19} />
        </button>
        <button
          type='button'
          disabled={disabled}
          aria-label={zoom ? t('games.compass.fit') : t('games.compass.zoom')}
          aria-pressed={zoom}
          onClick={() => {
            setZoom(!zoom);
            setOrigin({
              row: Math.min(n - 5, Math.max(0, cursor.row - 2)),
              col: Math.min(n - 5, Math.max(0, cursor.col - 2)),
            });
          }}
        >
          {zoom ? <ZoomOut size={19} /> : <ZoomIn size={19} />}
        </button>
      </div>
      {zoom && (
        <div className='compass-palette'>
          {[ArrowUp, ArrowDown, ArrowRight, ArrowLeft].map((Icon, i) => {
            const [dy, dx] = [
              [-1, 0],
              [1, 0],
              [0, 1],
              [0, -1],
            ][i];
            const row = top + dy,
              col = left + dx;
            return (
              <button
                key={i}
                type='button'
                disabled={
                  disabled ||
                  row < 0 ||
                  col < 0 ||
                  row + span > n ||
                  col + span > n
                }
                aria-label={labels[i]}
                onClick={() => {
                  setOrigin({ row, col });
                  setCursor({
                    row: Math.max(row, Math.min(cursor.row, row + span - 1)),
                    col: Math.max(col, Math.min(cursor.col, col + span - 1)),
                  });
                }}
              >
                <Icon size={18} />
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

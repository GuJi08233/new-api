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

import React, { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const directions = [
  ['ArrowUp', -1, 0, '↑'],
  ['ArrowRight', 0, 1, '→'],
  ['ArrowDown', 1, 0, '↓'],
  ['ArrowLeft', 0, -1, '←'],
];

export default function Board({ puzzle, walls, analysis, locked, onToggle }) {
  const { t } = useTranslation();
  const active = useRef(null);
  const grid = useRef(null);
  const prefix = useId();
  const [selected, select] = useState(0);
  const { rows, cols } = puzzle;
  const row = Math.floor(selected / cols),
    col = selected % cols;
  useEffect(() => {
    active.current = null;
    if (locked) return;
    const release = (event) => {
      if (active.current?.pointerId === event.pointerId) active.current = null;
    };
    const cancel = () => {
      active.current = null;
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', cancel);
    return () => {
      cancel();
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('blur', cancel);
    };
  }, [locked]);

  const paint = (kind, r, c, stroke) => {
    const id = kind + ':' + r + ':' + c;
    if (stroke.seen.has(id)) return;
    stroke.seen.add(id);
    const wall = (kind === 'h' ? walls.hWalls : walls.vWalls)[r][c];
    if (wall === stroke.from) onToggle(kind, r, c, stroke);
  };
  const toggle = (kind, r, c, event) => {
    if (
      locked ||
      ![0, 2].includes(event.button) ||
      event.isPrimary === false ||
      active.current
    )
      return;
    event.preventDefault();
    const stroke = {
      pointerId: event.pointerId,
      seen: new Set(),
      from: (kind === 'h' ? walls.hWalls : walls.vWalls)[r][c],
    };
    active.current = stroke;
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      /* window also handles release */
    }
    grid.current?.focus({ preventScroll: true });
    select(r * cols + c);
    paint(kind, r, c, stroke);
  };
  const move = (event) => {
    const stroke = active.current;
    if (
      locked ||
      !stroke ||
      stroke.pointerId !== event.pointerId ||
      event.isPrimary === false
    )
      return;
    if (event.buttons === 0) {
      active.current = null;
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = ((event.clientX - rect.left) / rect.width) * cols;
    const y = ((event.clientY - rect.top) / rect.height) * rows;
    const c = Math.floor(x),
      r = Math.floor(y);
    if (r < 0 || r >= rows || c < 0 || c >= cols) return;
    const dx = Math.abs(x - Math.round(x)),
      dy = Math.abs(y - Math.round(y));
    const h = Math.round(y) - 1,
      v = Math.round(x) - 1;
    if (
      dy <= 0.2 &&
      h >= 0 &&
      h < rows - 1 &&
      (dy <= dx || v < 0 || v >= cols - 1)
    )
      paint('h', h, c, stroke);
    else if (dx <= 0.2 && v >= 0 && v < cols - 1) paint('v', r, v, stroke);
  };
  const release = (event) => {
    if (active.current?.pointerId === event.pointerId) active.current = null;
  };
  const inside = (r, c) => r >= 0 && r < rows && c >= 0 && c < cols;
  const editEdge = (dr, dc) => {
    if (locked || active.current || !inside(row + dr, col + dc)) return;
    onToggle(dr ? 'h' : 'v', Math.min(row, row + dr), Math.min(col, col + dc));
  };
  const keyDown = (event) => {
    if (
      locked ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.nativeEvent?.isComposing ||
      event.isComposing ||
      event.keyCode === 229
    )
      return;
    const direction = directions.find(([key]) => key === event.key);
    if (!direction) return;
    event.preventDefault();
    const [, dr, dc] = direction;
    if (event.shiftKey) {
      if (!event.repeat) editEdge(dr, dc);
    } else if (inside(row + dr, col + dc)) select(selected + dr * cols + dc);
  };
  const cellLabel = (r, c) => {
    const borders = [
      r === 0 || walls.hWalls[r - 1][c],
      c === cols - 1 || walls.vWalls[r][c],
      r === rows - 1 || walls.hWalls[r][c],
      c === 0 || walls.vWalls[r][c - 1],
    ];
    const sides = directions
      .filter((_, i) => borders[i])
      .map(([key]) => arrows[key]);
    return [
      t('games.dbchoco.cell', { row: r + 1, col: c + 1 }),
      puzzle.colors[r][c] ? t('games.dbchoco.grey') : t('games.dbchoco.white'),
      puzzle.clues[r][c] || '',
      ...sides,
    ]
      .filter(Boolean)
      .join(', ');
  };
  const arrows = {
    ArrowUp: t('games.dbchoco.up'),
    ArrowDown: t('games.dbchoco.down'),
    ArrowLeft: t('games.dbchoco.left'),
    ArrowRight: t('games.dbchoco.right'),
  };
  return (
    <>
      <div
        className='dbchoco-board-wrap'
        style={{ aspectRatio: cols + '/' + rows }}
      >
        <svg
          ref={grid}
          className='dbchoco-board'
          viewBox={'0 0 ' + cols + ' ' + rows}
          role='grid'
          aria-label={t('games.dbchoco.board')}
          tabIndex={0}
          aria-activedescendant={prefix + '-' + selected}
          aria-disabled={locked}
          onKeyDown={keyDown}
          onPointerMove={move}
          onPointerUp={release}
          onPointerCancel={release}
          onLostPointerCapture={release}
          onContextMenu={(event) => event.preventDefault()}
        >
          {puzzle.colors.map((line, r) => (
            <g key={r} role='row'>
              {line.map((color, c) => {
                const i = r * cols + c;
                return (
                  <g
                    key={i}
                    id={prefix + '-' + i}
                    role='gridcell'
                    aria-selected={i === selected}
                    aria-label={cellLabel(r, c)}
                    onClick={() => {
                      if (!locked) {
                        select(i);
                        grid.current?.focus({ preventScroll: true });
                      }
                    }}
                  >
                    <rect
                      x={c + 0.02}
                      y={r + 0.02}
                      width='.96'
                      height='.96'
                      className={
                        'dbchoco-cell ' + (color ? 'is-grey' : 'is-white')
                      }
                    />
                    {puzzle.clues[r][c] > 0 && (
                      <text x={c + 0.5} y={r + 0.64} className='dbchoco-clue'>
                        {puzzle.clues[r][c]}
                      </text>
                    )}
                    {i === selected && (
                      <rect
                        x={c + 0.12}
                        y={r + 0.12}
                        width='.76'
                        height='.76'
                        className='dbchoco-selected'
                      />
                    )}
                  </g>
                );
              })}
            </g>
          ))}
          <rect
            x='0'
            y='0'
            width={cols}
            height={rows}
            className='dbchoco-frame'
          />
          {['h', 'v'].map((kind) =>
            (kind === 'h' ? walls.hWalls : walls.vWalls).map((line, r) =>
              line.map((wall, c) => {
                const id = kind + ':' + r + ':' + c;
                const coords = {
                  x1: kind === 'h' ? c : c + 1,
                  y1: kind === 'h' ? r + 1 : r,
                  x2: c + 1,
                  y2: r + 1,
                };
                return (
                  <g key={id} aria-hidden='true'>
                    {!!wall && (
                      <line
                        {...coords}
                        className={
                          'dbchoco-wall' +
                          (analysis.badEdges.has(id) ? ' is-bad' : '')
                        }
                      />
                    )}
                    <line
                      {...coords}
                      className='dbchoco-hit'
                      onPointerDown={(event) => toggle(kind, r, c, event)}
                    />
                  </g>
                );
              }),
            ),
          )}
        </svg>
      </div>
      <div className='dbchoco-controls dbchoco-directions'>
        {directions.map(([key, dr, dc, arrow]) => (
          <button
            type='button'
            key={key}
            aria-label={arrows[key]}
            aria-pressed={
              !!(dr
                ? walls.hWalls[Math.min(row, row + dr)]?.[col]
                : walls.vWalls[row][Math.min(col, col + dc)])
            }
            disabled={locked || !inside(row + dr, col + dc)}
            onClick={() => editEdge(dr, dc)}
          >
            {arrow}
          </button>
        ))}
      </div>
    </>
  );
}

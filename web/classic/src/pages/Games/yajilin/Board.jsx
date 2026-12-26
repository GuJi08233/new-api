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
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

const moves = {
  ArrowUp: [-1, 0],
  ArrowRight: [0, 1],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  w: [-1, 0],
  d: [0, 1],
  s: [1, 0],
  a: [0, -1],
};
const angles = { N: 0, E: 90, S: 180, W: 270 };
const arrows = { N: '↑', E: '→', S: '↓', W: '←' };

function ArrowClue({ clue }) {
  return (
    <svg viewBox='0 0 48 48' aria-hidden='true'>
      <g
        transform={'rotate(' + angles[clue.dir] + ' 14 24)'}
        fill='currentColor'
      >
        <path d='M14 12 23 23 15.5 20V34H12.5V20L5 23Z' />
        <path d='m7 27 7 4 7-4v4l-7 5-7-5z' />
      </g>
      <text
        x='34'
        y='32'
        textAnchor='middle'
        fontWeight='750'
        fontSize='23'
        fill='currentColor'
      >
        {clue.count}
      </text>
    </svg>
  );
}

export default function Board({
  puzzle,
  marks,
  analysis,
  disabled,
  preview,
  setPreview,
  onEdit,
}) {
  const { t } = useTranslation();
  const n = puzzle.size;
  const { neighbors, conflicts, status, arrows: clues } = analysis;
  const host = useRef(null);
  const drag = useRef(null);
  const focused = useRef(null);
  const focusPending = useRef(false);
  const [span, setSpan] = useState(n);
  const [cursor, setCursor] = useState(0);
  const [origin, setOrigin] = useState([0, 0]);
  const overview = preview && span < n;
  const locked = disabled || overview;
  const width = overview ? n : span;
  const clamp = (x) => Math.max(0, Math.min(n - span, x));
  const top = overview ? 0 : clamp(origin[0]);
  const left = overview ? 0 : clamp(origin[1]);

  useLayoutEffect(() => {
    const node = host.current;
    if (!node) return;
    const measure = () => {
      const next = Math.max(2, Math.min(n, Math.floor(node.clientWidth / 44)));
      if (next === n) setPreview(false);
      setSpan(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [n, setPreview]);
  useLayoutEffect(() => {
    drag.current = null;
    if (locked) return;
    const row = Math.floor(cursor / n),
      col = cursor % n;
    if (row < top || col < left || row >= top + width || col >= left + width) {
      setOrigin([
        Math.min(row, Math.max(top, row - width + 1)),
        Math.min(col, Math.max(left, col - width + 1)),
      ]);
      return;
    }
    if (focusPending.current) {
      focused.current?.focus({ preventScroll: true });
      focusPending.current = false;
    }
  }, [locked, width, n, cursor, top, left]);

  const select = (i) => {
    focusPending.current = true;
    setCursor(i);
  };
  const pan = (dy, dx) => {
    const y = clamp(top + dy * (span - 1)),
      x = clamp(left + dx * (span - 1));
    setOrigin([y, x]);
    select(cursor + (y - top) * n + x - left);
  };
  const blocked = (i) => clues.has(i) || marks.black[Math.floor(i / n)][i % n];
  const shade = (i) => {
    if (locked || clues.has(i) || neighbors[i].length) return;
    select(i);
    onEdit({ type: 'black', row: Math.floor(i / n), col: i % n });
  };
  // Fill skipped cells on fast, straight drags. Never jump an obstruction
  // or guess which way the player intended to turn on a diagonal.
  const connect = (from, to, stroke) => {
    const sameRow = Math.floor(from / n) === Math.floor(to / n);
    if (from === to || (!sameRow && from % n !== to % n) || blocked(from))
      return false;
    const step = Math.sign(to - from) * (sameRow ? 1 : n);
    const segments = [];
    for (let i = from; i !== to; i += step) {
      if (blocked(i + step)) return false;
      const j = Math.min(i, i + step);
      segments.push([sameRow ? 'h' : 'v', Math.floor(j / n), j % n]);
    }
    onEdit({ type: 'line', segments, stroke });
    return true;
  };
  const onKey = (event, i) => {
    if (
      locked ||
      drag.current ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (['x', ' ', 'Enter'].includes(key)) {
      event.preventDefault();
      if (!event.repeat) shade(i);
      return;
    }
    if (!Object.hasOwn(moves, key)) return;
    event.preventDefault();
    const [dy, dx] = moves[key];
    const y = Math.floor(i / n) + dy,
      x = (i % n) + dx;
    if (y < 0 || x < 0 || y >= n || x >= n) return;
    const next = y * n + x;
    if (key.length === 1 || event.shiftKey) connect(i, next);
    select(next);
  };
  const position = (event, rect) => {
    const x = Math.floor(((event.clientX - rect.left) * width) / rect.width);
    const y = Math.floor(((event.clientY - rect.top) * width) / rect.height);
    if (!(x >= 0 && y >= 0 && x < width && y < width)) return null;
    return (top + y) * n + left + x;
  };
  const begin = (event) => {
    if (locked || drag.current || event.button !== 0) return;
    const node = event.currentTarget,
      rect = node.getBoundingClientRect();
    const i = position(event, rect);
    if (i === null || clues.has(i)) return;
    node.setPointerCapture(event.pointerId);
    drag.current = {
      id: event.pointerId,
      rect,
      cell: i,
      stroke: Symbol(),
      moved: false,
    };
  };
  const draw = (event) => {
    const d = drag.current;
    if (locked || !d || d.id !== event.pointerId) return;
    const i = position(event, d.rect);
    if (i === d.cell) return;
    d.moved = true;
    if (i !== null && connect(d.cell, i, d.stroke)) d.cell = i;
  };
  const end = (event) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    draw(event);
    drag.current = null;
    if (!d.moved) shade(d.cell);
    else select(d.cell);
  };
  const cancel = (event) => {
    if (drag.current?.id === event.pointerId) drag.current = null;
  };

  const cells = [];
  for (let y = top; y < top + width; y++)
    for (let x = left; x < left + width; x++) {
      const i = y * n + x;
      const clue = clues.get(i);
      const black = marks.black[y][x];
      const bad = conflicts.has(i);
      const links = neighbors[i];
      const state = clue
        ? arrows[clue.dir] + ' ' + clue.count
        : black
          ? t('games.yajilin.black')
          : links.length
            ? t('games.yajilin.links', { count: links.length })
            : t('games.yajilin.empty');
      const Cell = overview ? 'div' : 'button';
      cells.push(
        <Cell
          key={i}
          className='yajilin-cell'
          data-cell={i}
          data-kind={clue ? 'clue' : black ? 'black' : 'open'}
          data-status={bad ? 'conflict' : status.get(i)}
          {...(!overview && {
            type: 'button',
            tabIndex: cursor === i ? 0 : -1,
            ref: cursor === i ? focused : null,
            disabled,
            'aria-label': t('games.yajilin.cell', {
              row: y + 1,
              col: x + 1,
              state,
            }),
            'aria-invalid': bad,
            onKeyDown: (e) => onKey(e, i),
            onClick: (e) => {
              if (e.detail === 0) shade(i);
            },
            onContextMenu: (e) => {
              e.preventDefault();
              if (!drag.current) shade(i);
            },
          })}
        >
          {clue ? (
            <ArrowClue clue={clue} />
          ) : black ? (
            <span />
          ) : (
            <svg aria-hidden='true' viewBox='0 0 48 48'>
              {links.map((j) => (
                <path
                  key={j}
                  d={
                    'M24 24l' +
                    ((j % n) - x) * 24 +
                    ' ' +
                    (Math.floor(j / n) - y) * 24
                  }
                  fill='none'
                  stroke='currentColor'
                  strokeWidth='5.5'
                  strokeLinecap='round'
                />
              ))}
              <circle
                cx='24'
                cy='24'
                r={links.length ? 4 : 2.2}
                fill='currentColor'
                opacity={links.length ? 1 : 0.32}
              />
            </svg>
          )}
        </Cell>,
      );
    }

  return (
    <div ref={host} className='yajilin-paper'>
      {span < n && (
        <div className='yajilin-nav'>
          {!overview && (
            <>
              <span>
                {t('games.yajilin.range', {
                  rows: [top + 1, top + span].join('–'),
                  cols: [left + 1, left + span].join('–'),
                })}
              </span>
              <button
                type='button'
                aria-label={t('games.yajilin.left')}
                disabled={!left}
                onClick={() => pan(0, -1)}
              >
                <ArrowLeft size={18} />
              </button>
              <button
                type='button'
                aria-label={t('games.yajilin.up')}
                disabled={!top}
                onClick={() => pan(-1, 0)}
              >
                <ArrowUp size={18} />
              </button>
              <button
                type='button'
                aria-label={t('games.yajilin.down')}
                disabled={top + span === n}
                onClick={() => pan(1, 0)}
              >
                <ArrowDown size={18} />
              </button>
              <button
                type='button'
                aria-label={t('games.yajilin.right')}
                disabled={left + span === n}
                onClick={() => pan(0, 1)}
              >
                <ArrowRight size={18} />
              </button>
            </>
          )}
          <button
            type='button'
            onClick={() => {
              focusPending.current = overview;
              setPreview(!overview);
            }}
          >
            {overview ? <ZoomIn size={18} /> : <ZoomOut size={18} />}
            {overview ? t('games.yajilin.back') : t('games.yajilin.overview')}
          </button>
        </div>
      )}
      <div
        className='yajilin-board'
        role='group'
        aria-label={t('games.yajilin.board', { size: n })}
        style={{ '--cells': width }}
        onPointerDown={begin}
        onPointerMove={draw}
        onPointerUp={end}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
      >
        {cells}
      </div>
    </div>
  );
}

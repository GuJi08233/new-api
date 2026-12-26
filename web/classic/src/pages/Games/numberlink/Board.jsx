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

import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { draw } from './engine';

const COLORS = [
  '#50edd1',
  '#ff8196',
  '#ffdb61',
  '#8abaff',
  '#d99aff',
  '#ffab65',
  '#b2ed71',
  '#ff99e0',
  '#94efff',
];
const SYMBOLS = ['●', '◆', '▲', '✚', '★', '■', '▼', '♥', '✦'];

const Pipe = React.memo(function Pipe({ path, slot, complete }) {
  if (path.length < 2) return null;
  const points = path
    .map(([r, c]) => [c * 60 + 30, r * 60 + 30].join(','))
    .join(' ');
  return (
    <g
      fill='none'
      strokeLinecap='round'
      strokeLinejoin='round'
      stroke={COLORS[slot]}
    >
      <polyline
        points={points}
        strokeWidth='29'
        opacity={complete ? 0.16 : 0.07}
      />
      <polyline points={points} strokeWidth='21' stroke='#02071c' />
      <polyline
        points={points}
        strokeWidth='18'
        opacity={complete ? 1 : 0.86}
      />
      <polyline
        points={points}
        strokeWidth='6'
        transform='translate(0 -3)'
        stroke='white'
        opacity='.36'
      />
      {path.slice(1, -1).map(
        ([r, c], i) =>
          i % 3 === 0 && (
            <text
              key={i}
              x={c * 60 + 30}
              y={r * 60 + 35}
              fontSize='14'
              fill='#10172f'
              textAnchor='middle'
              stroke='none'
            >
              {SYMBOLS[slot]}
            </text>
          ),
      )}
    </g>
  );
});

const Endpoint = React.memo(function Endpoint({ x, y, id, complete }) {
  return (
    <g
      transform={`translate(${x} ${y})`}
      fill={COLORS[id - 1]}
      textAnchor='middle'
    >
      {complete && <circle r='28' opacity='.28' />}
      <circle
        r='22'
        stroke={complete ? 'white' : '#0a1027'}
        strokeWidth='2.5'
      />
      <path d='M-16-7Q0-28 16-7Q0-14-16-7Z' fill='white' opacity='.7' />
      <text y='9' fontSize='26' fontWeight='850' fill='#0a1027'>
        {id}
      </text>
      <circle
        cx='16'
        cy='15'
        r='10'
        stroke={COLORS[id - 1]}
        strokeWidth='1.6'
        fill='#0a1027'
      />
      <text x='16' y='20' fontSize='14' fontWeight='700'>
        {SYMBOLS[id - 1]}
      </text>
    </g>
  );
});

// Hand-drawn example for the menu. It shares the board's symbols and palette.
export function Preview() {
  const sample = [
    [
      [0, 1],
      [0, 2],
      [1, 2],
      [1, 3],
      [1, 4],
      [2, 4],
    ],
    [
      [1, 1],
      [1, 0],
      [2, 0],
      [2, 1],
      [2, 2],
      [2, 3],
    ],
    [
      [0, 3],
      [0, 4],
      [0, 5],
      [1, 5],
      [2, 5],
      [2, 6],
    ],
    [
      [0, 6],
      [0, 7],
      [1, 7],
      [2, 7],
    ],
  ];
  return (
    <svg className='nl-preview' viewBox='-10 -12 500 204' aria-hidden='true'>
      {sample.map((path, i) => (
        <g key={i}>
          <Pipe path={path} slot={i} complete />
          {[path[0], path.at(-1)].map(([r, c]) => (
            <Endpoint
              key={r * 8 + c}
              x={c * 60 + 30}
              y={r * 60 + 30}
              id={i + 1}
              complete
            />
          ))}
        </g>
      ))}
    </svg>
  );
}

const arrows = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};

export default function Board({
  puzzle,
  paths,
  stats,
  locked,
  apply,
  travel,
  revision,
}) {
  const { t } = useTranslation();
  const { size: n, clues } = puzzle;
  const board = useRef(null),
    field = useRef(null),
    drag = useRef(null),
    buttons = useRef([]);
  const lastTap = useRef(null);
  const [cursor, setCursor] = useState(0);
  const [active, setActive] = useState(null);
  const [narrow, setNarrow] = useState(false);
  const pattern = useId();
  const dots = clues.flat();

  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    const measure = () => setNarrow(el.clientWidth < n * 44);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      globalThis.window?.addEventListener('resize', measure);
      return () => globalThis.window?.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [n]);

  useLayoutEffect(() => {
    if (locked) drag.current = null;
  }, [locked]);

  useLayoutEffect(() => {
    drag.current = null;
    lastTap.current = null;
    setActive(null);
  }, [revision]);

  const focus = (index, reveal = false) => {
    setCursor(index);
    const button = buttons.current[index];
    button?.focus({ preventScroll: true });
    if (reveal)
      button?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };

  const clear = (i) => {
    const id = dots[i];
    if (locked || !id) return;
    setActive(null);
    if (!paths[id - 1].length) return;
    const next = paths.slice();
    next[id - 1] = [];
    apply(next);
  };

  const tap = (i) => {
    if (locked) return;
    if (active !== null) {
      const next = draw(puzzle, paths, active, i);
      if (next !== paths) {
        apply(next);
        setActive(dots[i] && next[dots[i] - 1].length > 1 ? null : i);
        return;
      }
    }
    setActive(stats.owner[i] ? i : null);
  };

  const begin = (event, i) => {
    if (
      locked ||
      drag.current ||
      event.button !== 0 ||
      event.isPrimary === false
    )
      return;
    event.preventDefault();
    focus(i);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = {
      id: event.pointerId,
      origin: i,
      from: i,
      paths,
      moved: false,
      changed: false,
    };
  };

  const paint = (event) => {
    const stroke = drag.current;
    if (locked || !stroke || event.pointerId !== stroke.id) return;
    const rect = board.current.getBoundingClientRect();
    const unit = rect.width / n;
    const col = Math.floor((event.clientX - rect.left) / unit);
    const row = Math.floor((event.clientY - rect.top) / unit);
    if (
      !(row >= 0 && row < n && col >= 0 && col < n) ||
      row * n + col === stroke.from
    )
      return;
    stroke.moved = true;
    if (!stroke.changed && !stats.owner[stroke.origin]) return;
    let r = Math.floor(stroke.from / n),
      c = stroke.from % n;
    let next = stroke.paths;
    // Interpolate fast movements one orthogonal step at a time. Stop
    // on another terminal, even if the pointer skipped over it.
    while (r !== row || c !== col) {
      if (Math.abs(col - c) > Math.abs(row - r)) c += Math.sign(col - c);
      else r += Math.sign(row - r);
      const i = r * n + c;
      if (stroke.joined) {
        const path = next[dots[stroke.from] - 1];
        const prev = path.at(-2);
        if (!prev || prev[0] * n + prev[1] !== i) break;
      }
      const drawn = draw(puzzle, next, stroke.from, i);
      if (drawn === next) break;
      next = drawn;
      stroke.from = i;
      stroke.joined = !!dots[i] && next[dots[i] - 1].length > 1;
    }
    if (next === stroke.paths) return;
    apply(next, stroke.changed);
    stroke.paths = next;
    stroke.changed = true;
    setActive(stroke.joined ? null : stroke.from);
    if (narrow) {
      const el = field.current;
      const x = (stroke.from % n) * unit;
      if (x < el.scrollLeft) el.scrollLeft = x;
      else if (x + unit > el.scrollLeft + el.clientWidth)
        el.scrollLeft = x + unit - el.clientWidth;
    }
  };

  const end = (event, cancel = false) => {
    const stroke = drag.current;
    if (!stroke || event.pointerId !== stroke.id) return;
    if (!locked && !cancel) paint(event);
    drag.current = null;
    if (locked || cancel) return;
    if (stroke.moved) {
      lastTap.current = null;
      focus(stroke.from);
      return;
    }
    const i = stroke.origin;
    if (
      event.pointerType === 'touch' &&
      dots[i] &&
      lastTap.current?.index === i &&
      event.timeStamp - lastTap.current.time < 350
    ) {
      lastTap.current = null;
      clear(i);
    } else {
      lastTap.current = { index: i, time: event.timeStamp };
      tap(i);
    }
  };

  const keyDown = (event, i) => {
    if (locked || event.altKey || event.isComposing) return;
    const key = event.key;
    if (event.ctrlKey || event.metaKey) {
      if (!['z', 'y'].includes(key.toLowerCase())) return;
      travel(event.shiftKey || key.toLowerCase() === 'y' ? 1 : -1);
    } else if (Object.hasOwn(arrows, key)) {
      const [dr, dc] = arrows[key],
        r = Math.floor(i / n) + dr,
        c = (i % n) + dc;
      if (r >= 0 && r < n && c >= 0 && c < n) {
        focus(r * n + c, true);
      }
    } else if (key === 'Enter' || key === ' ') {
      if (!event.repeat) tap(i);
    } else if (key === 'Backspace') {
      const slot = stats.owner[active ?? i] - 1;
      const line = paths[slot];
      if (line?.length) {
        const next = paths.slice();
        next[slot] = line.slice(0, -1);
        apply(next);
        const last = next[slot].at(-1);
        const at = last ? last[0] * n + last[1] : i;
        focus(at, true);
        setActive(at);
      }
    } else if (key === 'Escape') setActive(null);
    else return;
    event.preventDefault();
    drag.current = null;
  };

  return (
    <>
      {narrow && (
        <div className='nl-nav'>
          <button
            type='button'
            aria-label={t('games.numberlink.prev')}
            onClick={() => (field.current.scrollLeft -= 132)}
          >
            <ChevronLeft size={18} />
          </button>
          <svg
            className='nl-overview'
            viewBox={`0 0 ${n * 60} ${n * 60}`}
            aria-hidden='true'
          >
            <use href={`#${pattern}-lines`} />
          </svg>
          <span>{t('games.numberlink.pan')}</span>
          <button
            type='button'
            aria-label={t('games.numberlink.next')}
            onClick={() => (field.current.scrollLeft += 132)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
      <div className='nl-field' ref={field}>
        <div
          className='nl-board'
          role='group'
          aria-label={t('games.numberlink.board', { size: n })}
          ref={board}
          style={{ '--n': n }}
          onPointerMove={paint}
          onPointerUp={end}
          onPointerCancel={(e) => end(e, true)}
          onLostPointerCapture={(e) => end(e, true)}
          onContextMenu={(e) => e.preventDefault()}
        >
          <svg viewBox={`0 0 ${n * 60} ${n * 60}`} aria-hidden='true'>
            <defs>
              <pattern
                id={pattern}
                width='60'
                height='60'
                patternUnits='userSpaceOnUse'
              >
                <path
                  d='M60 0H0V60'
                  stroke='#465078'
                  strokeWidth='1.8'
                  fill='none'
                />
                <circle cx='30' cy='30' r='2' fill='#505a7b' />
              </pattern>
            </defs>
            <g id={`${pattern}-lines`}>
              <rect width={n * 60} height={n * 60} fill={`url(#${pattern})`} />
              {paths.map((path, i) => (
                <Pipe
                  key={i}
                  path={path}
                  slot={i}
                  complete={stats.complete[i]}
                />
              ))}
              {dots.map(
                (id, i) =>
                  id > 0 && (
                    <Endpoint
                      key={i}
                      id={id}
                      complete={stats.complete[id - 1]}
                      x={(i % n) * 60 + 30}
                      y={Math.floor(i / n) * 60 + 30}
                    />
                  ),
              )}
            </g>
          </svg>
          {stats.owner.map((id, i) => {
            const mark = dots[i]
              ? t('games.numberlink.endpoint', { id })
              : id
                ? t('games.numberlink.line', { id })
                : t('games.numberlink.blank');
            return (
              <button
                key={i}
                ref={(el) => {
                  buttons.current[i] = el;
                }}
                className='nl-cell'
                type='button'
                data-cell={i}
                data-owner={id}
                aria-pressed={!locked && active === i}
                aria-label={t('games.numberlink.cell', {
                  row: Math.floor(i / n) + 1,
                  col: (i % n) + 1,
                  mark,
                })}
                aria-disabled={locked}
                tabIndex={cursor === i ? 0 : -1}
                onFocus={() => setCursor(i)}
                onKeyDown={(e) => keyDown(e, i)}
                onPointerDown={(e) => begin(e, i)}
                onClick={(e) => {
                  if (!e.detail) tap(i);
                }}
                onDoubleClick={() => clear(i)}
              />
            );
          })}
        </div>
      </div>
    </>
  );
}

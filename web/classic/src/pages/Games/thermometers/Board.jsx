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

import React, { memo, useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

function Glass({ id }) {
  return (
    <defs>
      <linearGradient id={id + 'glass'} x2='0' y2='1'>
        <stop stopColor='#7fa5a3' />
        <stop offset='.18' stopColor='#f5ffff' />
        <stop offset='.48' stopColor='#dcefea' />
        <stop offset='.83' stopColor='#b3d1c9' />
        <stop offset='1' stopColor='#689497' />
      </linearGradient>
      <linearGradient id={id + 'liquid'} x2='0' y2='1'>
        <stop stopColor='#ed561f' />
        <stop offset='.24' stopColor='#ffa240' />
        <stop offset='.52' stopColor='#fa5923' />
        <stop offset='1' stopColor='#b72b18' />
      </linearGradient>
      <radialGradient id={id + 'bead'} cx='.36' cy='.28' r='.74'>
        <stop stopColor='#ffbb53' />
        <stop offset='.46' stopColor='#ff5622' />
        <stop offset='.85' stopColor='#ce321b' />
        <stop offset='1' stopColor='#9f2017' />
      </radialGradient>
    </defs>
  );
}

// Draw in bulb-local coordinates, then rotate the entire instrument. A single
// outline joins the glass reservoir and stem, even on an empty tube.
const Tube = memo(function Tube({ id, length, fill, transform }) {
  const tip = (length - 1) * 60;
  const end = (fill - 1) * 60;
  return (
    <g transform={transform}>
      <path
        d={`M17 -12 H${tip} a12 12 0 0 1 0 24 H17 A21 21 0 1 1 17 -12 Z`}
        fill={`url(#${id}glass)`}
        stroke='#355f61'
        strokeWidth='2.4'
      />
      <path
        d={`M16 -8 H${tip} a8 8 0 0 1 0 16 H16`}
        fill='none'
        stroke='#608c89'
        opacity='.63'
        strokeWidth='1.3'
      />
      <circle r='15.5' fill='#91b3af' fillOpacity='.28' stroke='#759d97' />
      {fill > 0 && (
        <>
          <circle r='15.6' fill={`url(#${id}bead)`} />
          {fill > 1 && (
            <path
              d={`M12 -7 H${end} a7 7 0 0 1 0 14 H12 Q18 0 12 -7Z`}
              fill={`url(#${id}liquid)`}
            />
          )}
        </>
      )}
      <g fill='none' strokeLinecap='round'>
        <path
          d='M-12 -6 Q-9 -12 -3 -13'
          stroke='white'
          strokeWidth='3.8'
          opacity='.92'
        />
        <path
          d={`M21 -9 H${tip}`}
          stroke='white'
          strokeWidth='2.1'
          opacity='.9'
        />
        {fill > 1 && (
          <path
            d={`M18 -3 H${end}`}
            stroke='#ffe499'
            strokeWidth='1.5'
            opacity='.8'
          />
        )}
        {Array.from({ length: length - 1 }, (_, i) => (
          <path
            key={i}
            d={`M${i * 60 + 30} -11v5m0 12v5`}
            stroke='#365959'
            strokeWidth='2.4'
          />
        ))}
      </g>
    </g>
  );
});

export function Instruments() {
  const id = useId();
  return (
    <svg
      className='thm-plan'
      viewBox='0 0 390 202'
      aria-hidden='true'
      fill='none'
    >
      <Glass id={id} />
      <g stroke='#e7c17d'>
        <circle cx='195' cy='101' r='96' fill='#0f393a' />
        <circle
          cx='195'
          cy='101'
          r='91'
          strokeWidth='5'
          strokeDasharray='1 5'
        />
        <circle cx='195' cy='101' r='82' strokeOpacity='.4' />
        <path d='M32 101H97m196 0h65M72 93h22m202 0h22M72 109h22m202 0h22' />
        <path
          d='M51 55l3 10 10 3-10 3-3 10-3-10-10-3 10-3Zm281 70 3 10 10 3-10 3-3 10-3-10-10-3 10-3Z'
          fill='#fbd48d'
        />
        <path d='M86 145v16m-8-8h16M305 41v16m-8-8h16' strokeWidth='2' />
      </g>
      <Tube
        id={id}
        length={3}
        fill={2}
        transform='translate(195 161) rotate(-90)'
      />
      <Tube
        id={id}
        length={3}
        fill={3}
        transform='translate(151 143) rotate(-105) scale(.72)'
      />
      <Tube
        id={id}
        length={3}
        fill={1}
        transform='translate(239 143) rotate(-75) scale(.72)'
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

function Clue({ value, count, label }) {
  const status = count === value ? 'met' : count > value ? 'over' : 'open';
  return (
    <span
      className={'thm-clue thm-' + status}
      role='img'
      aria-label={label}
      title={label}
    >
      <b>{value}</b>
    </span>
  );
}

export default function Board({
  puzzle,
  marks,
  stats,
  locked,
  dotMode,
  apply,
  travel,
}) {
  const { t } = useTranslation();
  const { size: n, tubes, rowCounts, colCounts } = puzzle;
  const id = useId();
  const board = useRef(null);
  const buttons = useRef([]);
  const drag = useRef(null);
  const [selected, select] = useState(0);
  useLayoutEffect(() => {
    drag.current = null;
  }, [locked, dotMode]);
  const keyDown = (event, i) => {
    if (locked || event.altKey || event.isComposing) return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (key !== 'z' && key !== 'y') return;
      travel(key === 'y' || event.shiftKey ? 1 : -1);
    } else if (Object.hasOwn(arrows, event.key)) {
      const [dy, dx] = arrows[event.key];
      const r = Math.floor(i / n) + dy,
        c = (i % n) + dx;
      if (r >= 0 && r < n && c >= 0 && c < n) {
        select(r * n + c);
        buttons.current[r * n + c]?.focus();
      }
    } else if ([' ', 'enter', 'x', '0'].includes(key)) {
      if (!event.repeat)
        apply(i, key === '0' ? 'clear' : key === 'x' ? 'dot' : 'tap');
    } else return;
    drag.current = null;
    event.preventDefault();
  };
  const begin = (event, i) => {
    if (locked || event.button !== 0 || event.isPrimary === false) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    if (!dotMode) {
      event.currentTarget.setPointerCapture?.(event.pointerId);
      drag.current = {
        id: event.pointerId,
        last: i,
        path: stats.owner[i],
        base: marks,
        rect: board.current.getBoundingClientRect(),
      };
    }
    apply(i, dotMode ? 'dot' : 'tap');
  };
  const slide = (event) => {
    const stroke = drag.current;
    if (!stroke || locked || stroke.id !== event.pointerId) return;
    const { left, top, width } = stroke.rect;
    const c = Math.floor(((event.clientX - left) * n) / width);
    const r = Math.floor(((event.clientY - top) * n) / width);
    const i = r * n + c;
    if (
      c < 0 ||
      c >= n ||
      r < 0 ||
      r >= n ||
      i === stroke.last ||
      !stroke.path.includes(i)
    )
      return;
    stroke.last = i;
    apply(i, 'slide', stroke.base);
  };
  const stop = (e) => {
    if (e.pointerId === drag.current?.id) drag.current = null;
  };
  const labels = [
    t('games.thermometers.blank'),
    t('games.thermometers.filled'),
    t('games.thermometers.dot'),
  ];
  const rowLabels = rowCounts.map((target, r) =>
    t('games.thermometers.row', {
      line: r + 1,
      count: stats.rows[r],
      target,
    }),
  );
  const colLabels = colCounts.map((target, c) =>
    t('games.thermometers.column', {
      line: c + 1,
      count: stats.cols[c],
      target,
    }),
  );
  return (
    <div className='thm-scroll' data-size={n}>
      <div className='thm-tray' style={{ '--n': n }}>
        <div className='thm-columns'>
          {colCounts.map((value, c) => (
            <Clue
              key={c}
              value={value}
              count={stats.cols[c]}
              label={colLabels[c]}
            />
          ))}
        </div>
        <div className='thm-rows'>
          {rowCounts.map((value, r) => (
            <Clue
              key={r}
              value={value}
              count={stats.rows[r]}
              label={rowLabels[r]}
            />
          ))}
        </div>
        <div
          className='thm-board'
          role='group'
          ref={board}
          aria-label={t('games.thermometers.board', { size: n })}
          onPointerMove={slide}
          onPointerUp={stop}
          onPointerCancel={stop}
          onLostPointerCapture={stop}
        >
          <svg aria-hidden='true' viewBox={`0 0 ${n * 60} ${n * 60}`}>
            <Glass id={id} />
            {tubes.map(({ row, col, length, dr, dc }, j) => {
              const angle = dr ? dr * 90 : dc === 1 ? 0 : 180;
              return (
                <Tube
                  key={j}
                  id={id}
                  length={length}
                  fill={stats.fills[j]}
                  transform={`translate(${col * 60 + 30} ${row * 60 + 30}) rotate(${angle})`}
                />
              );
            })}
          </svg>
          {marks.map((mark, i) => {
            const r = Math.floor(i / n),
              c = i % n;
            const path = stats.owner[i];
            const label = t('games.thermometers.cell', {
              row: r + 1,
              col: c + 1,
              mark: labels[mark],
              index: path.indexOf(i) + 1,
              length: path.length,
            });
            return (
              <button
                type='button'
                key={i}
                ref={(node) => {
                  buttons.current[i] = node;
                }}
                className='thm-cell'
                data-cell={i}
                data-mark={mark}
                tabIndex={selected === i ? 0 : -1}
                aria-label={[label, rowLabels[r], colLabels[c]].join(' · ')}
                aria-disabled={locked}
                onFocus={() => select(i)}
                onKeyDown={(e) => keyDown(e, i)}
                onPointerDown={(e) => begin(e, i)}
                onClick={(e) => {
                  if (!locked && !e.detail) apply(i, dotMode ? 'dot' : 'tap');
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (locked) return;
                  drag.current = null;
                  e.currentTarget.focus({ preventScroll: true });
                  apply(i, 'dot');
                }}
              >
                {mark === 2 && <i aria-hidden='true' />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

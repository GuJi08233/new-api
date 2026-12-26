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
import { Eraser } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GHOST, VAMPIRE, ZOMBIE, M_SLASH } from './engine';

const species = ['', 'ghost', 'vampire', 'zombie'];
const letters = ['', 'G', 'V', 'Z'];
const brushes = [GHOST, VAMPIRE, ZOMBIE, 0];
const symbols = [
  null,
  <path d='M5 34V18C5 0 35 0 35 18V35L28 31 23 36 16 31 10 36Z' />,
  <path d='M1 7L13 12 16 7 20 11 24 7 27 12 39 7 36 23Q29 21 29 29Q24 27 20 36Q16 27 11 29Q11 21 4 23Z' />,
  <path d='M20 2 35 10V27L20 38 5 27V10Z M9 12 20 6 31 12' />,
];

function Badge({ value }) {
  return (
    <svg
      className='undead-badge'
      data-kind={value}
      viewBox='0 0 40 40'
      aria-hidden='true'
    >
      <g
        fill='currentColor'
        stroke='currentColor'
        strokeWidth='2'
        strokeLinejoin='round'
      >
        {symbols[value]}
      </g>
      <text x='20' y='27' textAnchor='middle' fill='#101b30'>
        {letters[value]}
      </text>
    </svg>
  );
}

const glass = (
  <svg className='undead-glass' viewBox='0 0 48 48' aria-hidden='true'>
    <path fill='#526f99' d='M2 40 40 2 46 8 8 46Z' />
    <path fill='#bad6f4' d='M2 40 40 2 43 5 5 43Z' />
    <path fill='#eefdff' d='M3 41 41 3 43 5 5 43Z' />
    <path fill='#87beee' d='M7 43 43 7 44 9 9 44Z' />
    <path
      fill='#fff'
      d='m33 7 1.5 6.5L41 15l-6.5 1.5L33 23l-1.5-6.5L25 15l6.5-1.5Z'
    />
  </svg>
);

// Coordinates use one SVG unit per room. Clamp the two outside ports to
// the edge so that the gold and blue lines meet precisely on the mirror.
function Beam({ ray, n }) {
  const point = ({ r, c }) =>
    [c, r].map((v) => Math.max(0, Math.min(n, v + 0.5))).join(',');
  const turns = ray.steps.filter((s) => s.mirror).map(point);
  const end = point(ray.to);
  return (
    <svg
      className='undead-beam'
      viewBox={'0 0 ' + n + ' ' + n}
      aria-hidden='true'
    >
      <polyline
        className='undead-direct'
        points={[point(ray.from), turns[0] ?? end].join(' ')}
      />
      {turns.length > 0 && (
        <polyline
          className='undead-reflected'
          points={[...turns, end].join(' ')}
        />
      )}
      {ray.steps.map(({ r, c, mirror, visible, reflected }, i) =>
        mirror || visible ? (
          <circle
            key={i}
            cx={c + 0.5}
            cy={r + 0.5}
            r={mirror ? 0.09 : 0.41}
            className={reflected ? 'undead-reflected' : 'undead-direct'}
          />
        ) : null,
      )}
    </svg>
  );
}

export default function Board({
  puzzle,
  marks,
  result,
  change,
  stroke,
  locked,
}) {
  const { t } = useTranslation();
  const n = puzzle.size;
  const uid = useId();
  const [brush, setBrush] = useState(GHOST);
  const [cursor, setCursor] = useState(0);
  const [pinned, setPinned] = useState(null);
  const [hover, setHover] = useState(null);
  const [focused, setFocused] = useState(null);
  const cells = useRef([]);
  const ray = result.rays[hover ?? focused ?? pinned];
  const names = [
    t('games.undead.empty'),
    t('games.undead.ghost'),
    t('games.undead.vampire'),
    t('games.undead.zombie'),
  ];
  const sides = {
    top: t('games.undead.top'),
    bottom: t('games.undead.bottom'),
    left: t('games.undead.left'),
    right: t('games.undead.right'),
  };

  useLayoutEffect(() => {
    if (locked) stroke.current = null;
  }, [locked]);

  const select = (i, keyboard = false) => {
    const target = cells.current[i];
    setCursor(i);
    target?.focus({ preventScroll: true });
    if (keyboard)
      target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };
  const paint = (i, value) => {
    if (locked || marks[Math.floor(i / n)][i % n] < 0) return false;
    select(i);
    if (marks[Math.floor(i / n)][i % n] === value) return false;
    change({ type: 'paint', cells: [i], value });
    return true;
  };
  const press = (event, i) => {
    if (locked || event.button !== 0) return;
    if (stroke.current || event.isPrimary === false) {
      event.preventDefault();
      return;
    }
    event.currentTarget.setPointerCapture?.(event.pointerId);
    stroke.current = {
      id: event.pointerId,
      value: brush,
      last: i,
      painted: paint(i, brush),
    };
  };
  const release = (event) => {
    if (stroke.current?.id === event.pointerId) stroke.current = null;
  };
  const drag = (event) => {
    const active = stroke.current;
    if (!active || event.pointerId !== active.id || locked) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.floor(((event.clientX - rect.left) * n) / rect.width);
    const y = Math.floor(((event.clientY - rect.top) * n) / rect.height);
    if (x < 0 || y < 0 || x >= n || y >= n || active.last === y * n + x) return;
    const row = Math.floor(active.last / n),
      col = active.last % n;
    const dy = y - row,
      dx = x - col,
      steps = Math.max(Math.abs(dx), Math.abs(dy));
    const path = [];
    for (let step = 1; step <= steps; step++) {
      const r = row + Math.round((dy * step) / steps),
        c = col + Math.round((dx * step) / steps);
      if (marks[r][c] >= 0 && marks[r][c] !== active.value)
        path.push(r * n + c);
    }
    active.last = y * n + x;
    if (!path.length) return;
    select(path.at(-1));
    change({
      type: 'paint',
      cells: path,
      value: active.value,
      continueStroke: active.painted,
    });
    active.painted = true;
  };
  const keyDown = (event, i) => {
    if (
      stroke.current ||
      event.isComposing ||
      event.nativeEvent?.isComposing ||
      event.keyCode === 229 ||
      event.nativeEvent?.keyCode === 229
    ) {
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
    const value = {
      g: 1,
      1: 1,
      v: 2,
      2: 2,
      z: 3,
      3: 3,
      backspace: 0,
      delete: 0,
      ' ': brush,
      enter: brush,
    }[key];
    if (Number.isInteger(value)) {
      if (!event.repeat) paint(i, value);
    } else if (key === 'arrowleft') {
      if (i % n) select(i - 1, true);
    } else if (key === 'arrowright') {
      if (i % n < n - 1) select(i + 1, true);
    } else if (key === 'arrowup') {
      if (i >= n) select(i - n, true);
    } else if (key === 'arrowdown') {
      if (i < n * (n - 1)) select(i + n, true);
    } else if (key === 'escape') {
      setPinned(null);
    } else return;
    event.preventDefault();
  };
  const direct = ray?.steps.filter((s) => s.visible && !s.reflected).length;
  return (
    <>
      <div
        className='undead-tools'
        role='group'
        aria-label={t('games.undead.tools')}
      >
        {brushes.map((value) => {
          const kind = species[value],
            placed = result.counts[kind],
            total = puzzle.counts[kind];
          return (
            <button
              type='button'
              key={value}
              data-kind={value}
              disabled={locked}
              data-over={placed > total || undefined}
              aria-pressed={brush === value}
              onClick={() => {
                if (!stroke.current) {
                  setBrush(value);
                  select(cursor);
                }
              }}
            >
              {value ? (
                <>
                  <Badge value={value} />
                  <span>{names[value]}</span>
                  <b>
                    {placed} / {total}
                  </b>
                  <span className='undead-meter'>
                    <i
                      style={{
                        width:
                          Math.min(100, (100 * placed) / Math.max(1, total)) +
                          '%',
                      }}
                    />
                  </span>
                </>
              ) : (
                <>
                  <Eraser size={21} />
                  <span>{t('games.undead.erase')}</span>
                </>
              )}
            </button>
          );
        })}
      </div>
      <div className='undead-frame'>
        <div className='undead-board' data-size={n} style={{ '--n': n }}>
          {result.rays.map(({ side, index, from, seen, target, status }, i) => {
            const horizontal = side === 'left' || side === 'right';
            const label = t('games.undead.clue', {
              side: sides[side],
              index: index + 1,
              seen,
              target,
            });
            const active = ray === result.rays[i];
            const id = uid + '-' + i;
            const preview = (event) => {
              if (event.pointerType !== 'touch' && !stroke.current) setHover(i);
            };
            return (
              <React.Fragment key={i}>
                <button
                  type='button'
                  id={id}
                  className='undead-clue'
                  aria-label={label}
                  title={label}
                  data-side={side}
                  data-status={status}
                  data-active={active || undefined}
                  style={{
                    '--x': from.c + 2,
                    '--y': from.r + 2,
                    '--index': index + 2,
                  }}
                  aria-pressed={pinned === i}
                  onPointerEnter={preview}
                  onPointerLeave={() => setHover(null)}
                  onFocus={(e) => {
                    if (e.currentTarget.matches?.(':focus-visible'))
                      setFocused(i);
                  }}
                  onBlur={() => setFocused(null)}
                  onClick={() => {
                    if (stroke.current) return;
                    setPinned(pinned === i ? null : i);
                    setFocused(null);
                  }}
                >
                  {target}
                </button>
                {horizontal && (
                  <label
                    className='undead-rim'
                    htmlFor={id}
                    aria-hidden='true'
                    data-status={status}
                    data-active={active || undefined}
                    style={{ gridArea: from.r + 2 + ' / ' + (from.c + 2) }}
                    onPointerEnter={preview}
                    onPointerLeave={() => setHover(null)}
                  >
                    {target}
                  </label>
                )}
              </React.Fragment>
            );
          })}
          <div
            className='undead-rooms'
            onPointerMove={drag}
            onPointerUp={release}
            onPointerCancel={release}
            onLostPointerCapture={release}
          >
            {marks.map((row, r) =>
              row.map((value, c) => {
                const i = r * n + c;
                const label =
                  value === M_SLASH
                    ? t('games.undead.slash')
                    : value < 0
                      ? t('games.undead.back')
                      : names[value];
                return (
                  <button
                    type='button'
                    key={i}
                    className='undead-cell'
                    data-value={value}
                    aria-label={t('games.undead.cell', {
                      row: r + 1,
                      col: c + 1,
                      value: label,
                    })}
                    aria-disabled={locked || value < 0}
                    tabIndex={cursor === i ? 0 : -1}
                    ref={(node) => {
                      cells.current[i] = node;
                    }}
                    onKeyDown={(e) => keyDown(e, i)}
                    onPointerDown={(e) => press(e, i)}
                    onClick={(e) => {
                      if (!e.detail && !stroke.current) paint(i, brush);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (
                        !stroke.current &&
                        e.nativeEvent?.pointerType !== 'touch'
                      )
                        paint(i, 0);
                    }}
                  >
                    {value < 0 ? (
                      glass
                    ) : value > 0 ? (
                      <Badge value={value} />
                    ) : null}
                  </button>
                );
              }),
            )}
            {ray && <Beam ray={ray} n={n} />}
          </div>
        </div>
      </div>
      <div className='undead-sight' aria-live='polite'>
        {ray ? (
          <>
            <b>
              {sides[ray.side]} {ray.index + 1} · {ray.seen} / {ray.target}
            </b>
            <span className='undead-direct'>
              {t('games.undead.direct')} {direct}
            </span>
            <span className='undead-reflected'>
              {t('games.undead.reflected')} {ray.seen - direct}
            </span>
          </>
        ) : (
          t('games.undead.preview')
        )}
      </div>
    </>
  );
}

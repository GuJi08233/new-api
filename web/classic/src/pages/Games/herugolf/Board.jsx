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
import { useTranslation } from 'react-i18next';

const arrows = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};
export function isComposing(event) {
  return (
    event.isComposing ||
    event.nativeEvent?.isComposing ||
    event.keyCode === 229 ||
    event.nativeEvent?.keyCode === 229
  );
}

function Course({ puzzle, paths, analysis, selected }) {
  const { size, water, balls, holes } = puzzle;
  const { finished, targets, owner } = analysis;
  return (
    <svg
      className='herugolf-course'
      viewBox={`0 0 ${size * 100} ${size * 100}`}
      aria-hidden='true'
    >
      {water.flatMap((row, r) =>
        row.map((wet, c) => (
          <g key={r * size + c} transform={`translate(${c * 100} ${r * 100})`}>
            <rect
              width='100'
              height='100'
              className={wet ? 'pool' : 'grass'}
              opacity={wet || !((r + c) % 2) ? 1 : 0.55}
            />
            {wet && (
              <path
                className='ripples'
                d='M12 29q9 -9 19 0t19 0t19 0t19 0M12 72q9 -9 19 0t19 0t19 0t19 0'
              />
            )}
          </g>
        )),
      )}
      {paths.map(
        (path, i) =>
          path.length > 1 && (
            <polyline
              key={i}
              className='flight'
              data-active={selected === i}
              points={path
                .map(([r, c]) => [50 + c * 100, 50 + r * 100].join(','))
                .join(' ')}
            />
          ),
      )}
      {paths.map((path, i) =>
        path.map(([r, c], s) => {
          if (s && s === path.length - 1 && finished.has(i)) return null;
          return (
            <g
              key={i + '-' + s}
              transform={`translate(${50 + c * 100} ${50 + r * 100})`}
              className={s ? 'landing' : 'ball'}
            >
              <circle r={s ? 23 : 34} />
              <text textAnchor='middle' y={s ? 12 : 18}>
                {s || balls[i].value}
              </text>
            </g>
          );
        }),
      )}
      {holes.map(({ r, c }) => {
        const id = r * size + c;
        const full = owner.has(id);
        return (
          <g
            key={id}
            className='cup'
            transform={`translate(${50 + c * 100} ${50 + r * 100})`}
          >
            <ellipse cy='19' rx='28' ry='12' />
            <path
              d='M-3 17V-32'
              stroke='currentColor'
              strokeWidth='6'
              strokeLinecap='round'
            />
            <path className='flag' d='M0 -34L33 -21L0 -8Z' />
            {full && (
              <g className='sunk'>
                <circle cx='-14' cy='7' r='22' />
                <path
                  d='M-25 6l8 9 14 -17'
                  fill='none'
                  stroke='#fff'
                  strokeWidth='6'
                />
              </g>
            )}
          </g>
        );
      })}
      {Array.from(targets[selected]?.keys() ?? [], (id) => (
        <circle
          className='target'
          key={id}
          cx={(id % size) * 100 + 50}
          cy={Math.floor(id / size) * 100 + 50}
          r='41'
        />
      ))}
    </svg>
  );
}

export default function Board({
  puzzle,
  paths,
  analysis,
  selected,
  warning,
  disabled,
  onEdit,
  onSelect,
  onInvalid,
}) {
  const { t } = useTranslation();
  const { size, balls, holes, water } = puzzle;
  const { owner, finished, targets, conflicts } = analysis;
  const grid = useRef(null);
  const pointer = useRef(null);
  const [focus, setFocus] = useState(() => balls[0].r * size + balls[0].c);
  const active = paths[selected];
  const choices = targets[selected];
  const holeIds = new Set(holes.map(({ r, c }) => r * size + c));
  const landings = new Map();
  paths.forEach((path, i) =>
    path.forEach(([r, c], s) => landings.set(r * size + c, { i, s })),
  );

  const moveFocus = (id) => {
    setFocus(id);
    grid.current
      ?.querySelector?.(`[data-cell="${id}"]`)
      ?.focus?.({ preventScroll: true });
  };

  const play = (id, clear = false) => {
    if (disabled) return;
    const index = owner.get(id);
    const previous = active?.at(-2);
    if (clear) {
      if (index !== undefined) onEdit({ type: 'clear', index });
    } else if (choices?.has(id)) {
      onEdit({
        type: 'shot',
        index: selected,
        point: [Math.floor(id / size), id % size],
      });
    } else if (previous && id === previous[0] * size + previous[1]) {
      onEdit({ type: 'back', index: selected });
    } else if (index !== undefined) {
      onSelect(index);
    } else if (active && !finished.has(selected)) {
      onInvalid(id);
    } else onSelect(null);
    moveFocus(id);
  };

  const keyDown = (event, id) => {
    if (
      disabled ||
      isComposing(event) ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    const { key } = event;
    const delta = arrows[key];
    if (delta) {
      event.preventDefault();
      const jumping = active && !finished.has(selected);
      const [r, c] = jumping
        ? active.at(-1)
        : [Math.floor(id / size), id % size];
      const distance = jumping ? balls[selected].value + 1 - active.length : 1;
      const y = r + delta[0] * distance,
        x = c + delta[1] * distance;
      if (y < 0 || y >= size || x < 0 || x >= size) {
        if (jumping) onInvalid(r * size + c);
        return;
      }
      const target = y * size + x;
      if (!jumping) moveFocus(target);
      else if (!choices.has(target)) onInvalid(target);
      else if (!event.repeat) play(target);
      return;
    }
    if (
      !['Enter', ' ', 'Escape', 'Backspace', 'Delete', 'ContextMenu'].includes(
        key,
      ) &&
      !(key === 'F10' && event.shiftKey)
    )
      return;
    event.preventDefault();
    if (event.repeat) return;
    if (key === 'Escape') onSelect(null);
    else if (key === 'Enter' || key === ' ') play(id);
    else if (key === 'Delete' || key === 'Backspace') {
      const index = selected ?? owner.get(id);
      if (paths[index]?.length > 1) {
        const clear = key === 'Delete';
        const [r, c] = paths[index].at(clear ? 0 : -2);
        onEdit({ type: clear ? 'clear' : 'back', index });
        moveFocus(r * size + c);
      }
    } else play(id, true);
  };

  // Commit a tap once on press. Browser click and contextmenu may arrive
  // after another move or undo, sometimes with no pointer ID at all.
  const release = (event) => {
    const current = pointer.current;
    if (!current || (event && event.pointerId !== current.id)) return;
    pointer.current = null;
    try {
      current.board?.releasePointerCapture?.(current.id);
    } catch {
      /* already released */
    }
  };
  useLayoutEffect(() => () => release(), [disabled, puzzle]);
  const press = (event, id) => {
    const right = event.button === 2;
    if (
      disabled ||
      pointer.current ||
      event.isPrimary === false ||
      (!right && event.button !== 0)
    )
      return;
    event.preventDefault();
    const board = grid.current;
    pointer.current = { id: event.pointerId, board };
    try {
      board?.setPointerCapture?.(event.pointerId);
    } catch {
      release(event);
    }
    play(id, right);
  };

  return (
    <div
      className='herugolf-board'
      role='grid'
      ref={grid}
      aria-label={t('games.herugolf.board', { size })}
      style={{ '--size': size }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(event) => event.preventDefault()}
    >
      <Course
        puzzle={puzzle}
        paths={paths}
        analysis={analysis}
        selected={selected}
      />
      {water.map((row, r) => (
        <div role='row' key={r}>
          {row.map((wet, c) => {
            const id = r * size + c;
            const index = owner.get(id),
              landing = landings.get(id);
            let state = wet
              ? t('games.herugolf.water')
              : t('games.herugolf.empty');
            if (holeIds.has(id))
              state =
                index === undefined
                  ? t('games.herugolf.hole')
                  : t('games.herugolf.filled');
            else if (landing)
              state = landing.s
                ? t('games.herugolf.landing', { step: landing.s })
                : t('games.herugolf.ball', { value: balls[index].value });
            else if (index !== undefined)
              state = (wet ? state + ' · ' : '') + t('games.herugolf.flight');
            if (choices?.has(id)) state += ' · ' + t('games.herugolf.target');
            return (
              <div
                key={c}
                role='gridcell'
                data-cell={id}
                data-target={choices?.has(id) || undefined}
                tabIndex={!disabled && focus === id ? 0 : -1}
                aria-disabled={disabled}
                aria-label={t('games.herugolf.cell', {
                  row: r + 1,
                  col: c + 1,
                  state,
                })}
                aria-invalid={conflicts.has(id) || id === warning}
                aria-selected={
                  index !== undefined &&
                  index === selected &&
                  landing?.s === active.length - 1
                }
                onFocus={() => setFocus(id)}
                onKeyDown={(e) => keyDown(e, id)}
                onPointerDown={(e) => press(e, id)}
                onClick={(e) => {
                  if (
                    !pointer.current &&
                    !e.detail &&
                    !e.nativeEvent?.pointerType
                  )
                    play(id);
                }}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

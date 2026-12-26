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
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};

function Target({ sum, target, active, label }) {
  return (
    <span
      className='kakurasu-target'
      role='img'
      aria-label={label}
      title={label}
      data-active={active}
      data-state={sum === target ? 'met' : sum > target ? 'over' : 'open'}
    >
      <b>
        {sum}
        <span> / </span>
        {target}
      </b>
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
  const { size: n, rowTargets, colTargets } = puzzle;
  const board = useRef(null);
  const buttons = useRef([]);
  const drag = useRef(null);
  const [cursor, setCursor] = useState(0);
  const [focused, setFocused] = useState(false);
  const [hover, setHover] = useState(null);
  const active = hover ?? (focused ? cursor : -1);
  const row = Math.floor(active / n),
    col = active % n;
  useLayoutEffect(() => {
    drag.current = null;
  }, [locked, dotMode]);

  const focus = (i) => {
    setCursor(i);
    setFocused(true);
    setHover(null);
    buttons.current[i]?.focus();
  };
  const keyDown = (event, i) => {
    if (
      event.altKey ||
      event.isComposing ||
      event.nativeEvent?.isComposing ||
      drag.current
    )
      return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (locked || !['z', 'y'].includes(key)) return;
      if (!event.repeat) travel(key === 'y' || event.shiftKey ? 1 : -1);
    } else if (Object.hasOwn(arrows, event.key)) {
      const [dy, dx] = arrows[event.key];
      const r = Math.floor(i / n) + dy,
        c = (i % n) + dx;
      if (r >= 0 && r < n && c >= 0 && c < n) focus(r * n + c);
    } else if ([' ', 'enter', 'x', '0', 'delete', 'backspace'].includes(key)) {
      const mark =
        key === ' ' || key === 'enter'
          ? (marks[i] + 1) % 3
          : key === 'x' && marks[i] !== 2
            ? 2
            : 0;
      if (!locked && !event.repeat && mark !== marks[i]) apply([i], mark);
    } else return;
    event.preventDefault();
  };

  const begin = (event, i, mark) => {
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
      last: i,
      mark,
      rect: board.current.getBoundingClientRect(),
    };
    apply([i], mark);
  };
  const slide = (event) => {
    const stroke = drag.current;
    if (!stroke || locked || stroke.id !== event.pointerId) return;
    const { left, top, width } = stroke.rect;
    const c = Math.floor(((event.clientX - left) * n) / width);
    const r = Math.floor(((event.clientY - top) * n) / width);
    const i = r * n + c;
    if (c < 0 || c >= n || r < 0 || r >= n || i === stroke.last) return;
    // Interpolate skipped cells on fast swipes, using the initial brush
    // even when the pointer crosses a previously painted square.
    const y = Math.floor(stroke.last / n),
      x = stroke.last % n;
    const distance = Math.max(Math.abs(r - y), Math.abs(c - x));
    const path = [];
    for (let k = 1; k <= distance; k++) {
      const rr = y + Math.round(((r - y) * k) / distance);
      const cc = x + Math.round(((c - x) * k) / distance);
      path.push(rr * n + cc);
    }
    stroke.last = i;
    setHover(i);
    apply(path, stroke.mark, true);
  };
  const stop = (event) => {
    if (drag.current?.id !== event.pointerId) return;
    const { last } = drag.current;
    drag.current = null;
    focus(last);
  };

  const labels = [
    t('games.kakurasu.blank'),
    t('games.kakurasu.filled'),
    t('games.kakurasu.dot'),
  ];
  const rowLabels = rowTargets.map((target, r) =>
    t('games.kakurasu.row', { line: r + 1, count: stats.rows[r], target }),
  );
  const colLabels = colTargets.map((target, c) =>
    t('games.kakurasu.column', { line: c + 1, count: stats.cols[c], target }),
  );
  return (
    <div className='kakurasu-scroll'>
      <div className='kakurasu-tray' data-size={n} style={{ '--n': n }}>
        <div className='kakurasu-columns' aria-hidden='true'>
          {colTargets.map((_, c) => (
            <span key={c} data-active={col === c}>
              {c + 1}
            </span>
          ))}
        </div>
        <div className='kakurasu-rows' aria-hidden='true'>
          {rowTargets.map((_, r) => (
            <span key={r} data-active={row === r}>
              {r + 1}
            </span>
          ))}
        </div>
        <div
          className='kakurasu-board'
          role='group'
          ref={board}
          aria-label={t('games.kakurasu.board', { size: n })}
          onPointerMove={slide}
          onPointerUp={stop}
          onPointerCancel={stop}
          onLostPointerCapture={stop}
          onPointerLeave={() => setHover(null)}
        >
          {marks.map((mark, i) => {
            const r = Math.floor(i / n),
              c = i % n;
            const dot = mark === 2 ? 0 : 2;
            const next = dotMode ? dot : (mark + 1) % 3;
            const label = t('games.kakurasu.cell', {
              row: r + 1,
              col: c + 1,
              mark: labels[mark],
            });
            return (
              <button
                type='button'
                key={i}
                ref={(node) => {
                  buttons.current[i] = node;
                }}
                className='kakurasu-cell'
                data-cell={i}
                data-mark={mark}
                data-line={row === r || col === c}
                tabIndex={cursor === i ? 0 : -1}
                aria-label={[label, rowLabels[r], colLabels[c]].join(' · ')}
                aria-disabled={locked}
                onFocus={() => {
                  setCursor(i);
                  setFocused(true);
                  setHover(null);
                }}
                onBlur={() => setFocused(false)}
                onPointerEnter={() => {
                  if (!drag.current) setHover(i);
                }}
                onKeyDown={(event) => keyDown(event, i)}
                onPointerDown={(event) => begin(event, i, next)}
                onClick={(event) => {
                  // Native pointer input painted on press. Retain assistive clicks.
                  if (
                    !locked &&
                    (!event.detail || typeof PointerEvent === 'undefined')
                  ) {
                    focus(i);
                    apply([i], next);
                  }
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  if (locked || drag.current) return;
                  focus(i);
                  apply([i], dot);
                }}
              />
            );
          })}
        </div>
        <div className='kakurasu-row-targets'>
          {rowTargets.map((target, r) => (
            <Target
              key={r}
              target={target}
              sum={stats.rows[r]}
              active={row === r}
              label={rowLabels[r]}
            />
          ))}
        </div>
        <div className='kakurasu-col-targets'>
          {colTargets.map((target, c) => (
            <Target
              key={c}
              target={target}
              sum={stats.cols[c]}
              active={col === c}
              label={colLabels[c]}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

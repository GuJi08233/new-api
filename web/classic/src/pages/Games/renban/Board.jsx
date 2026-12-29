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
import { Eraser } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { box } from './engine';

export function isComposing(event) {
  return (
    event.isComposing ||
    event.nativeEvent?.isComposing ||
    event.keyCode === 229 ||
    event.nativeEvent?.keyCode === 229
  );
}

const arrows = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

export default function Board({ puzzle, grid, analysis, disabled, onEdit }) {
  const { t } = useTranslation();
  const { size: n, givens, cages } = puzzle;
  const [selected, select] = useState(() => Math.max(0, givens.indexOf(0)));
  const buttons = useRef([]);
  // Keep the board reachable after the menu disappears or an edit
  // disables the eraser or a history button that had keyboard focus.
  useLayoutEffect(() => {
    buttons.current[selected]?.focus({ preventScroll: true });
  }, [selected, grid]);

  const group = [];
  cages.forEach(({ cells }, id) => {
    for (const i of cells) group[i] = id;
  });

  const enter = (cell, value) => {
    if (disabled || givens[cell] || grid[cell] === value) return;
    onEdit({ type: 'digit', cell, value });
  };

  const keyDown = (event, cell) => {
    if (isComposing(event) || event.ctrlKey || event.metaKey || event.altKey)
      return;
    const { key } = event;
    if (Object.hasOwn(arrows, key)) {
      event.preventDefault();
      const [dr, dc] = arrows[key];
      const r = Math.floor(cell / n) + dr,
        c = (cell % n) + dc;
      if (r < 0 || c < 0 || r >= n || c >= n) return;
      const target = r * n + c;
      select(target);
      buttons.current[target]?.focus();
      return;
    }
    // Read-only grids still have a single tab stop. Keep every cell
    // reachable with the arrow keys while a receipt is pending or visible.
    if (disabled) return;
    const digit = ['Delete', 'Backspace'].includes(key)
      ? 0
      : /^[0-9]$/.test(key)
        ? Number(key)
        : null;
    if (digit === null || digit > n) return;
    event.preventDefault();
    enter(cell, digit);
  };

  return (
    <>
      <div
        className='renban-board'
        style={{ '--n': n }}
        role='grid'
        aria-label={t('games.renban.board', { size: n })}
      >
        {Array.from({ length: n }, (_, r) => (
          <div role='row' key={r}>
            {Array.from({ length: n }, (_, c) => {
              const cell = r * n + c;
              const fixed = !!givens[cell];
              const invalid = analysis.conflicts.has(cell);
              const id = group[cell];
              const region = box(cell, n);
              const count = cages[id].cells.length;
              const state = fixed
                ? t('games.renban.given', { digit: grid[cell] })
                : grid[cell]
                  ? t('games.renban.entered', { digit: grid[cell] })
                  : t('games.renban.empty');
              const label = t('games.renban.cell', {
                row: r + 1,
                col: c + 1,
                box: region + 1,
                state,
              });
              const grouped = count > 1;
              const borders = [
                r === 0 || group[cell - n] !== id,
                c === n - 1 || group[cell + 1] !== id,
                r === n - 1 || group[cell + n] !== id,
                c === 0 || group[cell - 1] !== id,
              ];
              return (
                <button
                  type='button'
                  role='gridcell'
                  key={cell}
                  ref={(node) => {
                    buttons.current[cell] = node;
                  }}
                  className='renban-cell'
                  data-cell={cell}
                  data-fixed={fixed}
                  data-peer={grouped && group[selected] === id}
                  style={{
                    borderTopWidth:
                      r && box(cell - n, n) !== region ? 3 : r ? 1 : 0,
                    borderLeftWidth:
                      c && box(cell - 1, n) !== region ? 3 : c ? 1 : 0,
                  }}
                  aria-label={
                    grouped
                      ? label +
                        ' · ' +
                        t('games.renban.group', { id: id + 1, count })
                      : label
                  }
                  aria-selected={selected === cell}
                  aria-invalid={invalid}
                  aria-readonly={fixed || disabled}
                  tabIndex={cell === selected ? 0 : -1}
                  onFocus={() => select(cell)}
                  onClick={() => select(cell)}
                  onKeyDown={(event) => keyDown(event, cell)}
                  onPointerDown={(event) => {
                    if (
                      event.button !== 2 ||
                      event.isPrimary === false ||
                      event.pointerType === 'touch' ||
                      disabled
                    )
                      return;
                    event.preventDefault();
                    select(cell);
                    buttons.current[cell]?.focus();
                    enter(cell, 0);
                  }}
                  // A delayed context menu may belong to an earlier edit or round.
                  onContextMenu={(event) => event.preventDefault()}
                >
                  {grouped && (
                    <span
                      aria-hidden='true'
                      className='renban-cage'
                      style={{
                        inset: borders
                          .map((edge) => (edge ? '4px' : '-1px'))
                          .join(' '),
                        borderWidth: borders
                          .map((edge) => (edge ? '2px' : '0'))
                          .join(' '),
                      }}
                    />
                  )}
                  {grid[cell] || null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {!disabled && (
        <div
          className='renban-pad'
          role='group'
          aria-label={t('games.renban.pad')}
        >
          {Array.from({ length: n }, (_, i) => (
            <button
              key={i}
              type='button'
              disabled={!!givens[selected]}
              onClick={() => enter(selected, i + 1)}
            >
              {i + 1}
            </button>
          ))}
          <button
            type='button'
            aria-label={t('games.renban.erase')}
            disabled={!!givens[selected] || !grid[selected]}
            onClick={() => enter(selected, 0)}
          >
            <Eraser size={20} />
          </button>
        </div>
      )}
    </>
  );
}

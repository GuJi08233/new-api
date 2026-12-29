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

import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Eraser } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function isComposing(event) {
  return (
    event.isComposing ||
    event.nativeEvent?.isComposing ||
    event.keyCode === 229 ||
    event.nativeEvent?.keyCode === 229
  );
}

// Each shared edge disappears on both sides, even for cages that cross
// a box boundary. Only the first cell in reading order carries the target.
function cageLayout({ size: n, cages }) {
  const layout = [];
  cages.forEach(({ cells, target }, index) => {
    const first = Math.min(...cells);
    for (const cell of cells) {
      const col = cell % n;
      const top = !cells.includes(cell - n);
      const bottom = !cells.includes(cell + n);
      const left = !col || !cells.includes(cell - 1);
      const right = col === n - 1 || !cells.includes(cell + 1);
      layout[cell] = {
        index,
        label: cell === first ? target : null,
        edge: {
          top: top ? '4px' : 0,
          right: right ? '4px' : 0,
          bottom: bottom ? '4px' : 0,
          left: left ? '4px' : 0,
          borderWidth: [top, right, bottom, left]
            .map((side) => (side ? '1.5px' : '0'))
            .join(' '),
        },
      };
    }
  });
  return layout;
}

export default function Board({ puzzle, grid, analysis, disabled, onEdit }) {
  const { t } = useTranslation();
  const { size: n, clues, cages, box_rows, box_cols } = puzzle;
  const layout = useMemo(() => cageLayout(puzzle), [puzzle]);
  const [selected, select] = useState(() =>
    Math.max(0, clues.flat().indexOf(0)),
  );
  const board = useRef(null);
  const activeCell = useRef(null);
  useLayoutEffect(() => {
    activeCell.current?.focus({ preventScroll: true });
  }, []);
  const current = layout[selected].index;
  const fixed = !!clues[Math.floor(selected / n)][selected % n];
  const enter = (cell, digit) => {
    const r = Math.floor(cell / n),
      c = cell % n;
    if (disabled || clues[r][c] || grid[r][c] === digit) return;
    onEdit({ type: 'enter', cell, digit });
  };
  const keyDown = (event, cell) => {
    if (isComposing(event) || event.altKey || event.metaKey || event.ctrlKey)
      return;
    const { key } = event;
    const col = cell % n;
    let next = cell;
    if (key === 'ArrowUp') next = cell >= n ? cell - n : cell;
    else if (key === 'ArrowDown') next = cell + n < n * n ? cell + n : cell;
    else if (key === 'ArrowLeft') next = col ? cell - 1 : cell;
    else if (key === 'ArrowRight') next = col < n - 1 ? cell + 1 : cell;
    else if (key === 'Home') next = cell - col;
    else if (key === 'End') next = cell - col + n - 1;
    else if (key === 'Backspace' || key === 'Delete' || key === '0')
      enter(cell, 0);
    else if (/^[1-6]$/.test(key) && Number(key) <= n) enter(cell, Number(key));
    else return;
    event.preventDefault();
    if (next !== cell) {
      select(next);
      board.current?.querySelector(`[data-cell="${next}"]`)?.focus();
    }
  };

  return (
    <>
      <div
        className='killer-board'
        role='grid'
        ref={board}
        aria-label={t('games.killer.board', { size: n })}
        style={{ '--n': n }}
      >
        {grid.map((row, r) => (
          <div role='row' key={r}>
            {row.map((digit, c) => {
              const cell = r * n + c;
              const { index, label, edge } = layout[cell];
              const given = !!clues[r][c];
              const state = given
                ? t('games.killer.given', { digit })
                : digit || t('games.killer.empty');
              return (
                <div
                  key={cell}
                  role='gridcell'
                  ref={selected === cell ? activeCell : null}
                  className='killer-cell'
                  data-cell={cell}
                  data-cage={index === current}
                  data-box-row={r > 0 && r % box_rows === 0}
                  data-box-col={c > 0 && c % box_cols === 0}
                  tabIndex={selected === cell ? 0 : -1}
                  aria-label={t('games.killer.cell', {
                    row: r + 1,
                    col: c + 1,
                    state,
                    cage: index + 1,
                    length: cages[index].cells.length,
                    target: cages[index].target,
                    sum: analysis.sums[index],
                  })}
                  aria-selected={selected === cell}
                  aria-readonly={given}
                  aria-disabled={disabled}
                  aria-invalid={analysis.conflicts.has(cell)}
                  onFocus={() => select(cell)}
                  onClick={() => select(cell)}
                  onKeyDown={(event) => keyDown(event, cell)}
                  onPointerDown={(event) => {
                    if (
                      event.button !== 2 ||
                      event.isPrimary === false ||
                      event.pointerType === 'touch'
                    )
                      return;
                    event.preventDefault();
                    event.currentTarget?.focus();
                    select(cell);
                    enter(cell, 0);
                  }}
                  // Native contextmenu may arrive after a new edit or a touch
                  // cancellation. It is never an input command.
                  onContextMenu={(event) => event.preventDefault()}
                >
                  <span
                    aria-hidden='true'
                    className='killer-outline'
                    style={edge}
                  />
                  {label !== null && <b aria-hidden='true'>{label}</b>}
                  {digit || null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div
        className='killer-cage'
        aria-live='polite'
        data-invalid={analysis.badSums.has(current)}
      >
        {t('games.killer.sum', {
          sum: analysis.sums[current],
          target: cages[current].target,
        })}
      </div>
      {!disabled && (
        <div
          className='killer-pad'
          role='group'
          aria-label={t('games.killer.keypad')}
          style={{ '--n': n }}
        >
          {grid.map((_, i) => (
            <button
              key={i}
              type='button'
              disabled={fixed}
              onClick={() => enter(selected, i + 1)}
            >
              {i + 1}
            </button>
          ))}
          <button
            type='button'
            disabled={fixed || !grid[Math.floor(selected / n)][selected % n]}
            onClick={() => enter(selected, 0)}
          >
            <Eraser size={16} />
            {t('games.killer.erase')}
          </button>
        </div>
      )}
    </>
  );
}

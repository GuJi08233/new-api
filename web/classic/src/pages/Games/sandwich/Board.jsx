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

import React, { useId, useRef, useState } from 'react';
import { Eraser, Pencil } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const directions = {
  ArrowUp: [-1, 0],
  w: [-1, 0],
  ArrowDown: [1, 0],
  s: [1, 0],
  ArrowLeft: [0, -1],
  a: [0, -1],
  ArrowRight: [0, 1],
  d: [0, 1],
};

export function isComposing(event) {
  return (
    event.isComposing ||
    event.nativeEvent?.isComposing ||
    event.keyCode === 229 ||
    event.nativeEvent?.keyCode === 229
  );
}

export default function Board({
  puzzle,
  grid,
  notes,
  pencil,
  analysis,
  disabled,
  onEdit,
  onPencil,
}) {
  const { t } = useTranslation();
  const { size, clues, rowClues, colClues } = puzzle;
  const boardId = useId();
  const cells = useRef([]);
  const [cursor, setCursor] = useState(() =>
    Math.max(0, grid.flat().indexOf(0)),
  );
  const row = Math.floor(cursor / size),
    col = cursor % size;
  const digits = Array.from({ length: size }, (_, i) => i + 1);
  const write = (r, c, value, asNote = pencil) => {
    if (disabled || clues[r][c] || (asNote && value && grid[r][c])) return;
    onEdit({ type: 'write', r, c, value, pencil: asNote });
  };
  const keyDown = (e, r, c) => {
    if (isComposing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const step = directions[key];
    if (Array.isArray(step)) {
      e.preventDefault();
      const y = r + step[0],
        x = c + step[1];
      if (y >= 0 && y < size && x >= 0 && x < size) {
        const index = y * size + x;
        setCursor(index);
        cells.current[index]?.focus();
      }
      return;
    }
    // A locked answer can still be inspected one cell at a time.
    if (disabled) return;
    const clear =
      ['Backspace', 'Delete', '0', 'ContextMenu'].includes(key) ||
      (key === 'F10' && e.shiftKey);
    if (!clear && key !== 'n' && !digits.includes(Number(key))) return;
    e.preventDefault();
    if (e.repeat) return;
    if (key === 'n') onPencil();
    else write(r, c, clear ? 0 : Number(key));
  };
  const edge = (clue, i, across) => {
    const status = (across ? analysis.rows : analysis.columns)[i];
    const sum = clue === -1 ? t('games.sandwich.noSum') : clue;
    const label = across
      ? t('games.sandwich.row', { index: i + 1, sum })
      : t('games.sandwich.column', { index: i + 1, sum });
    return (
      <div
        key={i}
        id={`${boardId}-${across ? 'row' : 'col'}-${i}`}
        role={across ? 'rowheader' : 'columnheader'}
        className='sandwich-edge'
        aria-label={label}
        title={label}
        data-active={i === (across ? row : col)}
        data-status={status}
      >
        {clue === -1 ? '–' : clue}
      </div>
    );
  };
  return (
    <div className='sandwich-play' style={{ '--size': size }}>
      <div
        className='sandwich-board'
        role='grid'
        aria-label={t('games.sandwich.board', { size })}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className='sandwich-line' role='row'>
          <div role='columnheader' className='sandwich-corner'>
            Σ
          </div>
          {colClues.map((clue, i) => edge(clue, i, false))}
        </div>
        {grid.map((line, r) => (
          <div key={r} role='row' className='sandwich-line'>
            {edge(rowClues[r], r, true)}
            {line.map((v, c) => {
              const index = r * size + c;
              const given = !!clues[r][c];
              const selected = cursor === index;
              const marks = notes[r][c];
              const state = given
                ? t('games.sandwich.given', { digit: v })
                : v ||
                  (marks
                    ? t('games.sandwich.notes', {
                        digits: digits
                          .filter((d) => marks & (1 << (d - 1)))
                          .join(', '),
                      })
                    : t('games.sandwich.empty'));
              return (
                <button
                  key={c}
                  type='button'
                  role='gridcell'
                  className='sandwich-cell'
                  ref={(element) => {
                    cells.current[index] = element;
                  }}
                  data-cell={index}
                  data-given={given}
                  data-peer={row === r || col === c}
                  data-same={!!v && v === grid[row][col]}
                  autoFocus={selected}
                  tabIndex={selected ? 0 : -1}
                  aria-selected={selected}
                  aria-readonly={given || disabled}
                  aria-describedby={`${boardId}-row-${r} ${boardId}-col-${c}`}
                  aria-invalid={analysis.conflicts.has(index)}
                  aria-disabled={disabled}
                  aria-label={t('games.sandwich.cell', {
                    row: r + 1,
                    col: c + 1,
                    state,
                  })}
                  onFocus={() => setCursor(index)}
                  onClick={() => setCursor(index)}
                  onKeyDown={(e) => keyDown(e, r, c)}
                  onPointerDown={(e) => {
                    // Erase once on the secondary press. A browser menu may
                    // arrive after a new edit, undo, focus change or keypress.
                    if (
                      disabled ||
                      e.button !== 2 ||
                      e.pointerType === 'touch' ||
                      e.isPrimary === false
                    )
                      return;
                    e.preventDefault();
                    setCursor(index);
                    e.currentTarget.focus();
                    write(r, c, 0);
                  }}
                >
                  {v ||
                    (marks ? (
                      <span className='sandwich-notes' aria-hidden='true'>
                        {digits.map((d) => (
                          <span key={d}>{marks & (1 << (d - 1)) ? d : ''}</span>
                        ))}
                      </span>
                    ) : null)}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div
        className='sandwich-pad'
        role='group'
        aria-label={t('games.sandwich.pad')}
      >
        {digits.map((d) => (
          <button
            key={d}
            type='button'
            disabled={
              disabled || !!clues[row][col] || (pencil && !!grid[row][col])
            }
            aria-pressed={
              pencil
                ? !!(notes[row][col] & (1 << (d - 1)))
                : grid[row][col] === d
            }
            onClick={() => write(row, col, d)}
          >
            {d}
          </button>
        ))}
      </div>
      <div className='sandwich-tools'>
        <button
          type='button'
          aria-pressed={pencil}
          disabled={disabled}
          onClick={onPencil}
        >
          <Pencil size={17} />
          {t('games.sandwich.pencil')}
        </button>
        <button
          type='button'
          disabled={
            disabled ||
            !!clues[row][col] ||
            !(grid[row][col] || notes[row][col])
          }
          onClick={() => write(row, col, 0)}
        >
          <Eraser size={17} />
          {t('games.sandwich.erase')}
        </button>
      </div>
    </div>
  );
}

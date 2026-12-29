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
import { Eraser, Pencil } from 'lucide-react';
import { relation } from './engine';

const directions = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  a: [0, -1],
  d: [0, 1],
  w: [-1, 0],
  s: [1, 0],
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
  analysis,
  disabled,
  onEdit,
}) {
  const { t } = useTranslation();
  const { size: n, clues } = puzzle;
  const [cursor, setCursor] = useState(() =>
    Math.max(0, clues.flat().indexOf(0)),
  );
  const [pencil, setPencil] = useState(false);
  const activeCell = useRef(null);
  const row = Math.floor(cursor / n);
  const col = cursor % n;
  const fixed = !!clues[row][col];
  const digits = Array.from({ length: n }, (_, i) => i + 1);
  const boxHeight = n / 3;
  const boxIndex = (r, c) =>
    Math.floor(r / boxHeight) * boxHeight + Math.floor(c / 3);
  const activeBox = boxIndex(row, col);
  const { conflicts } = analysis;

  // A compact board reveals the new box only after selection commits.
  // Keep the keyboard and screen reader on the cell that receives digits.
  useLayoutEffect(() => {
    activeCell.current?.focus();
  }, [cursor]);

  const selectCell = (index) => {
    if (cursor === index) activeCell.current?.focus();
    else setCursor(index);
  };

  const write = (value, note = pencil) => {
    if (disabled || fixed) return;
    onEdit({ type: 'write', r: row, c: col, value, note });
  };
  const keyDown = (event) => {
    if (
      disabled ||
      isComposing(event) ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    const key = event.key;
    const step = directions[key.length === 1 ? key.toLowerCase() : key];
    if (step) {
      event.preventDefault();
      const r = row + step[0];
      const c = col + step[1];
      if (r < 0 || r >= n || c < 0 || c >= n) return;
      setCursor(r * n + c);
      return;
    }
    if (key === 'n' || key === 'N') {
      if (!event.repeat) setPencil((was) => !was);
    } else if (key === '0' || key === 'Delete' || key === 'Backspace') {
      write(0);
    } else if (/^[1-9]$/.test(key) && Number(key) <= n) {
      if (!event.repeat) write(Number(key));
    } else return;
    event.preventDefault();
  };

  return (
    <div className='antiknight-editor' data-size={n}>
      {n !== 5 && (
        <div className='antiknight-overview'>
          <p>{t('games.antiknight.zoom')}</p>
          <div className='antiknight-map'>
            {digits.map((digit) => {
              const box = digit - 1;
              const top = Math.floor(box / boxHeight) * boxHeight;
              const left = (box % boxHeight) * 3;
              return (
                <button
                  key={box}
                  type='button'
                  className='antiknight-box'
                  aria-label={t('games.antiknight.selectBox', {
                    number: digit,
                  })}
                  aria-pressed={box === activeBox}
                  disabled={disabled}
                  onClick={() => selectCell(top * n + left)}
                >
                  {digits.map((d) => {
                    const r = top + Math.floor((d - 1) / 3);
                    const c = left + ((d - 1) % 3);
                    const index = r * n + c;
                    return (
                      <span
                        key={d}
                        aria-hidden='true'
                        data-selected={cursor === index}
                        data-given={!!clues[r][c]}
                        data-error={conflicts.has(index)}
                        data-peer={relation(n, row, col, r, c)}
                      >
                        {grid[r][c] || (notes[r][c] ? '·' : '')}
                      </span>
                    );
                  })}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div
        className='antiknight-board'
        role='grid'
        aria-label={t('games.antiknight.board', { size: n })}
        aria-rowcount={n}
        aria-colcount={n}
        style={{ '--size': n }}
        onKeyDown={keyDown}
        onContextMenu={(event) => event.preventDefault()}
      >
        {grid.map((line, r) => (
          <div key={r} role='row' aria-rowindex={r + 1}>
            {line.map((value, c) => {
              const index = r * n + c;
              const selected = index === cursor;
              const given = !!clues[r][c];
              const mask = notes[r][c];
              const state = given
                ? t('games.antiknight.clue', { value })
                : value
                  ? t('games.antiknight.digit', { value })
                  : mask
                    ? t('games.antiknight.candidates', {
                        values: digits
                          .filter((d) => mask & (1 << (d - 1)))
                          .join(', '),
                      })
                    : t('games.antiknight.empty');
              return (
                <button
                  key={c}
                  ref={selected && !disabled ? activeCell : null}
                  role='gridcell'
                  type='button'
                  className='antiknight-cell'
                  aria-colindex={c + 1}
                  aria-label={t('games.antiknight.cell', {
                    row: r + 1,
                    col: c + 1,
                    state,
                  })}
                  aria-disabled={disabled}
                  aria-readonly={given}
                  aria-selected={selected}
                  aria-invalid={conflicts.has(index)}
                  tabIndex={selected && !disabled ? 0 : -1}
                  data-cell={index}
                  data-given={given}
                  data-selected={selected}
                  data-error={conflicts.has(index)}
                  data-peer={selected ? null : relation(n, row, col, r, c)}
                  data-active={n === 5 || boxIndex(r, c) === activeBox}
                  data-top={n !== 5 && r > 0 && r % boxHeight === 0}
                  data-left={n !== 5 && c > 0 && c % 3 === 0}
                  onClick={() => !disabled && selectCell(index)}
                  onFocus={() => !disabled && setCursor(index)}
                  onPointerDown={(event) => {
                    // contextmenu can arrive after a touch has ended, or
                    // even after a new edit. Only a real secondary press erases.
                    if (event.button !== 2 || event.pointerType !== 'mouse')
                      return;
                    event.preventDefault();
                    if (disabled || given || event.isPrimary === false) return;
                    selectCell(index);
                    if (value || mask)
                      onEdit({ type: 'write', r, c, value: 0 });
                  }}
                >
                  {value ||
                    (mask ? (
                      <span className='antiknight-marks' aria-hidden='true'>
                        {digits.map((d) => (
                          <span key={d}>{mask & (1 << (d - 1)) ? d : ''}</span>
                        ))}
                      </span>
                    ) : null)}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {!disabled && (
        <div
          className='antiknight-pad'
          role='group'
          aria-label={t('games.antiknight.keypad')}
          onKeyDown={keyDown}
        >
          {digits.map((d) => (
            <button
              type='button'
              key={d}
              disabled={fixed || (pencil && !!grid[row][col])}
              aria-pressed={
                pencil
                  ? !!(notes[row][col] & (1 << (d - 1)))
                  : grid[row][col] === d
              }
              onClick={() => write(d)}
            >
              {d}
            </button>
          ))}
          <button type='button' disabled={fixed} onClick={() => write(0)}>
            <Eraser size={18} />
            {t('games.antiknight.erase')}
          </button>
          <button
            type='button'
            aria-pressed={pencil}
            onClick={() => setPencil(!pencil)}
          >
            <Pencil size={16} />
            {t('games.antiknight.notes')}
          </button>
        </div>
      )}
    </div>
  );
}

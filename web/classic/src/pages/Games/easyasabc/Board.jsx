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
import { Delete } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CROSS, LETTERS } from './engine';

const arrows = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};

export default function Board({ puzzle, marks, result, change, locked }) {
  const { t } = useTranslation();
  const { size: n, givens } = puzzle;
  const [selected, setSelected] = useState(0);
  const cells = useRef([]);
  const row = Math.floor(selected / n);
  const col = selected % n;
  const fixed = !!givens?.[row][col];
  const labels = {
    top: t('games.easyasabc.top'),
    bottom: t('games.easyasabc.bottom'),
    left: t('games.easyasabc.left'),
    right: t('games.easyasabc.right'),
  };
  const states = {
    pending: t('games.easyasabc.pendingClue'),
    satisfied: t('games.easyasabc.satisfied'),
    conflict: t('games.easyasabc.wrong'),
  };

  useLayoutEffect(() => {
    // History buttons can disable themselves as soon as a move is applied.
    // Restore the active cell after that render so the next key still works.
    cells.current[selected]?.focus({ preventScroll: true });
  }, [marks, selected]);

  const enter = (value) => {
    if (locked || fixed) return;
    change({ type: 'enter', r: row, c: col, value });
    if (marks[row][col] === value)
      cells.current[selected]?.focus({ preventScroll: true });
  };

  const keyDown = (event) => {
    if (
      locked ||
      event.defaultPrevented ||
      event.isComposing ||
      event.nativeEvent?.isComposing ||
      event.metaKey ||
      event.altKey ||
      event.ctrlKey
    )
      return;
    const key = event.key;
    if (Object.hasOwn(arrows, key)) {
      event.preventDefault();
      const [dr, dc] = arrows[key];
      const r = row + dr,
        c = col + dc;
      if (r < 0 || c < 0 || r >= n || c >= n) return;
      const index = r * n + c;
      setSelected(index);
      cells.current[index]?.focus();
      return;
    }
    let value;
    if (key === 'Backspace' || key === 'Delete') value = 0;
    else if (key === ' ' || key === 'Space' || key === 'x' || key === 'X')
      value = CROSS;
    else if (/^[1-5]$/.test(key)) value = Number(key);
    else if (/^[a-e]$/i.test(key))
      value = LETTERS.indexOf(key.toUpperCase()) + 1;
    else return;
    event.preventDefault();
    if (!event.repeat && value <= n - 2) enter(value);
  };

  return (
    <>
      <div className='easyasabc-scroll'>
        <div
          className='easyasabc-board'
          style={{ '--size': n }}
          role='group'
          aria-label={t('games.easyasabc.board')}
        >
          {Object.keys(labels).map((side) => {
            const vertical = side === 'top' || side === 'bottom';
            const edge = side === 'top' || side === 'left' ? 1 : n + 2;
            return puzzle[side].map((d, i) => {
              if (!d) return null;
              const status = result.edges[side][i];
              const label = t('games.easyasabc.clue', {
                side: labels[side],
                index: i + 1,
                letter: LETTERS[d - 1],
                state: states[status],
              });
              return (
                <span
                  key={side + i}
                  className='easyasabc-clue'
                  role='img'
                  aria-label={label}
                  title={label}
                  data-side={side}
                  data-status={status}
                  data-active={(vertical ? col : row) === i}
                  style={{
                    gridRow: vertical ? edge : i + 2,
                    gridColumn: vertical ? i + 2 : edge,
                  }}
                >
                  {LETTERS[d - 1]}
                </span>
              );
            });
          })}
          {marks.map((line, r) =>
            line.map((v, c) => {
              const i = r * n + c;
              const active = i === selected;
              const given = !!givens?.[r][c];
              const text = v === CROSS ? '×' : v ? LETTERS[v - 1] : '';
              const value = given
                ? t('games.easyasabc.given', { letter: text })
                : v === CROSS
                  ? t('games.easyasabc.cross')
                  : text || t('games.easyasabc.unknown');
              return (
                <button
                  type='button'
                  key={i}
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  className='easyasabc-cell'
                  aria-label={t('games.easyasabc.cell', {
                    row: r + 1,
                    col: c + 1,
                    value,
                  })}
                  tabIndex={active ? 0 : -1}
                  aria-pressed={active}
                  aria-disabled={locked || given}
                  aria-invalid={result.conflicts.has(i)}
                  data-axis={r === row || c === col}
                  data-edge={
                    c === 0 ? 'left' : c === n - 1 ? 'right' : undefined
                  }
                  data-given={given}
                  data-value={v}
                  style={{ gridRow: r + 2, gridColumn: c + 2 }}
                  onClick={() => setSelected(i)}
                  onFocus={() => setSelected(i)}
                  onKeyDown={keyDown}
                >
                  {text}
                </button>
              );
            }),
          )}
        </div>
      </div>
      <div
        className='easyasabc-pad'
        role='group'
        aria-label={t('games.easyasabc.pad')}
      >
        {[...LETTERS.slice(0, n - 2)].map((letter, i) => (
          <button
            type='button'
            key={letter}
            disabled={locked || fixed}
            aria-pressed={marks[row][col] === i + 1}
            onClick={() => enter(i + 1)}
          >
            {letter}
          </button>
        ))}
        <button
          type='button'
          disabled={locked || fixed}
          aria-pressed={marks[row][col] === CROSS}
          aria-label={t('games.easyasabc.cross')}
          title={t('games.easyasabc.cross')}
          onClick={() => enter(CROSS)}
        >
          ×
        </button>
        <button
          type='button'
          disabled={locked || fixed}
          aria-label={t('games.easyasabc.clear')}
          title={t('games.easyasabc.clear')}
          onClick={() => enter(0)}
        >
          <Delete size={19} />
        </button>
      </div>
    </>
  );
}

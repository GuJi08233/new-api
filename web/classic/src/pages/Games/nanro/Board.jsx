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
import { Eraser, LockKeyhole } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export default function Board({
  puzzle,
  marks,
  result,
  change,
  locked,
  dirty,
}) {
  const { t } = useTranslation();
  const { size: n, regions, clues } = puzzle;
  const [cursor, setCursor] = useState(() => clues.flat().indexOf(0));
  const buttons = useRef([]);
  const row = Math.floor(cursor / n),
    col = cursor % n;
  const region = regions[row][col],
    fixed = !!clues[row][col];
  const selected = marks.grid[row][col];

  // History buttons can disable themselves after a click. Keep the next
  // keystroke on the same cell, without moving the surrounding page.
  useLayoutEffect(() => {
    buttons.current[cursor]?.focus({ preventScroll: true });
  }, [cursor, marks]);

  const select = (i) => {
    setCursor(i);
    buttons.current[i]?.focus();
  };
  const enter = (value, cross = false) => {
    if (locked || fixed) return;
    change({ type: 'write', r: row, c: col, value, cross });
    buttons.current[cursor]?.focus({ preventScroll: true });
  };
  const keyDown = (event) => {
    if (
      locked ||
      event.defaultPrevented ||
      event.altKey ||
      event.keyCode === 229 ||
      event.nativeEvent?.keyCode === 229 ||
      event.isComposing ||
      event.nativeEvent?.isComposing
    )
      return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      if (!event.repeat)
        change({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      return;
    }
    if (event.shiftKey && key !== 'x') return;
    if (key.startsWith('arrow')) {
      event.preventDefault();
      if (key === 'arrowleft' && col > 0) select(cursor - 1);
      if (key === 'arrowright' && col < n - 1) select(cursor + 1);
      if (key === 'arrowup' && row > 0) select(cursor - n);
      if (key === 'arrowdown' && row < n - 1) select(cursor + n);
      return;
    }
    const cross = key === 'x' || key === ' ' || key === 'space';
    if (
      !cross &&
      !/^[0-9]$/.test(key) &&
      key !== 'backspace' &&
      key !== 'delete'
    )
      return;
    event.preventDefault();
    if (!event.repeat) enter(Number(key) || 0, cross);
  };

  return (
    <>
      <div className='nanro-scroll'>
        <div
          className='nanro-board'
          role='group'
          aria-label={t('games.nanro.board')}
          style={{ '--size': n }}
        >
          {regions.map((line, r) =>
            line.map((id, c) => {
              const i = r * n + c,
                value = marks.grid[r][c],
                cross = !!marks.crosses[r][c],
                given = !!clues[r][c];
              const error =
                result.mixed.has(i) ||
                result.over.has(i) ||
                result.touching.has(i) ||
                result.blocks.has(i);
              const split = dirty && result.disconnected.has(i);
              const label = given
                ? t('games.nanro.given', { value })
                : value ||
                  (cross ? t('games.nanro.cross') : t('games.nanro.empty'));
              return (
                <button
                  type='button'
                  key={i}
                  className='nanro-cell'
                  ref={(node) => {
                    buttons.current[i] = node;
                  }}
                  tabIndex={cursor === i ? 0 : -1}
                  aria-label={t('games.nanro.cell', {
                    row: r + 1,
                    col: c + 1,
                    value: label,
                    region: id + 1,
                    size: result.sizes[id],
                  })}
                  aria-pressed={cursor === i}
                  aria-disabled={given || locked}
                  aria-invalid={error || split}
                  data-split={split && !error}
                  data-region={id}
                  data-active={region === id}
                  data-value={value}
                  data-given={given}
                  data-top={r > 0 && regions[r - 1][c] !== id}
                  data-left={c > 0 && line[c - 1] !== id}
                  onClick={() => select(i)}
                  onFocus={() => setCursor(i)}
                  onKeyDown={keyDown}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (
                      locked ||
                      given ||
                      event.nativeEvent?.pointerType === 'touch'
                    )
                      return;
                    select(i);
                    if (value || cross)
                      change({ type: 'write', r, c, value: 0 });
                  }}
                >
                  {given && <LockKeyhole size={11} aria-hidden='true' />}
                  {value ? (
                    <b>{value}</b>
                  ) : cross ? (
                    <span aria-hidden='true'>×</span>
                  ) : null}
                </button>
              );
            }),
          )}
        </div>
      </div>
      {!locked && (
        <div className='nanro-input'>
          <span>
            {fixed
              ? t('games.nanro.given', { value: clues[row][col] })
              : t('games.nanro.room', {
                  region: region + 1,
                  size: result.sizes[region],
                })}
          </span>
          <div className='nanro-pad'>
            {[1, 2, 3, 4, 5, 6].map((v) => (
              <button
                key={v}
                type='button'
                disabled={fixed}
                aria-pressed={v === selected}
                onClick={() => enter(v)}
              >
                {v}
              </button>
            ))}
            <button
              type='button'
              aria-label={t('games.nanro.cross')}
              title={t('games.nanro.cross')}
              disabled={fixed}
              aria-pressed={!!marks.crosses[row][col]}
              onClick={() => enter(0, true)}
            >
              ×
            </button>
            <button
              type='button'
              aria-label={t('games.nanro.clear')}
              title={t('games.nanro.clear')}
              disabled={fixed}
              onClick={() => enter(0)}
            >
              <Eraser size={20} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}

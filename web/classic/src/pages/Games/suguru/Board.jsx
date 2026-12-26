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
import { Eraser, Pencil } from 'lucide-react';
import { useTranslation } from 'react-i18next';

// Region adjacency is planar. Removing a least-connected region each
// time leaves at most five painted neighbours when we color in reverse.
function regionColors(regions) {
  const graph = new Map();
  for (const id of regions.flat()) graph.set(id, new Set());
  regions.forEach((row, r) =>
    row.forEach((id, c) => {
      for (const next of [row[c + 1], regions[r + 1]?.[c]]) {
        if (next === undefined || id === next) continue;
        graph.get(id).add(next);
        graph.get(next).add(id);
      }
    }),
  );
  const stack = [];
  while (graph.size) {
    let chosen;
    for (const [id, adjacent] of graph) {
      if (chosen === undefined || adjacent.size < graph.get(chosen).size)
        chosen = id;
    }
    const neighbors = graph.get(chosen);
    graph.delete(chosen);
    stack.push([chosen, neighbors]);
    for (const id of neighbors) graph.get(id).delete(chosen);
  }
  const colors = [];
  for (const [id, neighbors] of stack.reverse()) {
    const used = new Set(Array.from(neighbors, (neighbor) => colors[neighbor]));
    let color = 0;
    while (used.has(color)) color++;
    colors[id] = color;
  }
  return colors;
}

export default function Board({ puzzle, marks, result, change, locked }) {
  const { t } = useTranslation();
  const { size: n, regions, clues } = puzzle;
  const colors = useMemo(() => regionColors(regions), [regions]);
  const [cursor, setCursor] = useState(() => clues.flat().indexOf(0));
  const [notes, setNotes] = useState(false);
  const buttons = useRef([]);
  const row = Math.floor(cursor / n),
    col = cursor % n;
  const region = regions[row][col],
    limit = result.sizes[region];
  const fixed = !!clues[row][col];
  // A history button may disable itself on the last undo, redo or reset.
  // Keep the selected cell ready for the next keystroke.
  useLayoutEffect(() => {
    buttons.current[cursor]?.focus({ preventScroll: true });
  }, [cursor, marks]);

  const select = (i) => {
    setCursor(i);
    buttons.current[i]?.focus();
  };
  const enter = (value) => {
    if (locked || fixed || value > limit) return;
    const note = notes && value > 0;
    if (note && marks.grid[row][col]) return;
    change({ type: 'write', r: row, c: col, value, note });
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
    if (event.shiftKey) return;
    if (key.startsWith('arrow')) {
      event.preventDefault();
      if (key === 'arrowleft' && col > 0) select(cursor - 1);
      if (key === 'arrowright' && col < n - 1) select(cursor + 1);
      if (key === 'arrowup' && row > 0) select(cursor - n);
      if (key === 'arrowdown' && row < n - 1) select(cursor + n);
      return;
    }
    if (key === 'backspace' || key === 'delete' || key === '0') {
      event.preventDefault();
      if (!event.repeat) enter(0);
    } else if (/^[1-5]$/.test(key)) {
      event.preventDefault();
      if (!event.repeat) enter(Number(key));
    }
  };

  return (
    <>
      <div className='suguru-scroll'>
        <div
          className='suguru-board'
          role='group'
          aria-label={t('games.suguru.board')}
          style={{ '--size': n }}
        >
          {regions.map((line, r) =>
            line.map((id, c) => {
              const i = r * n + c,
                value = marks.grid[r][c],
                mask = marks.notes[r][c];
              const candidates = [1, 2, 3, 4, 5].filter(
                (v) => mask & (1 << (v - 1)),
              );
              const error =
                result.collisions.has(i) || result.duplicates.has(i);
              const given = !!clues[r][c];
              const label = given
                ? t('games.suguru.given', { value })
                : value ||
                  (mask
                    ? t('games.suguru.candidates', {
                        digits: candidates.join(', '),
                      })
                    : t('games.suguru.empty'));
              return (
                <button
                  key={i}
                  type='button'
                  className='suguru-cell'
                  ref={(node) => {
                    buttons.current[i] = node;
                  }}
                  tabIndex={cursor === i ? 0 : -1}
                  aria-label={t('games.suguru.cell', {
                    row: r + 1,
                    col: c + 1,
                    value: label,
                    region: id + 1,
                    size: result.sizes[id],
                  })}
                  aria-pressed={i === cursor}
                  aria-invalid={error}
                  aria-disabled={given || locked}
                  data-color={colors[id]}
                  data-region={id}
                  data-active={region === id}
                  data-value={value}
                  data-given={given}
                  data-top={r > 0 && regions[r - 1][c] !== id}
                  data-left={c > 0 && line[c - 1] !== id}
                  onClick={() => select(i)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (
                      locked ||
                      given ||
                      event.nativeEvent?.pointerType === 'touch'
                    )
                      return;
                    select(i);
                    if (value || mask)
                      change({ type: 'write', r, c, value: 0, note: false });
                  }}
                  onFocus={() => setCursor(i)}
                  onKeyDown={keyDown}
                >
                  {value ? (
                    <b>{value}</b>
                  ) : (
                    !!mask && (
                      <span className='suguru-candidates'>
                        {candidates.map((v) => (
                          <span
                            key={v}
                            style={{
                              gridArea:
                                Math.floor((v - 1) / 3) +
                                1 +
                                ' / ' +
                                (((v - 1) % 3) + 1),
                            }}
                          >
                            {v}
                          </span>
                        ))}
                      </span>
                    )
                  )}
                </button>
              );
            }),
          )}
        </div>
      </div>
      {!locked && (
        <div className='suguru-input' onKeyDown={keyDown}>
          <div className='suguru-mode'>
            <span>
              {fixed
                ? t('games.suguru.given', { value: clues[row][col] })
                : t('games.suguru.range', { size: limit })}
            </span>
            <button
              type='button'
              aria-pressed={notes}
              onClick={() => setNotes(!notes)}
            >
              <Pencil size={15} />
              {t('games.suguru.notes')}
            </button>
          </div>
          <div className='suguru-pad'>
            {Array.from({ length: limit }, (_, i) => (
              <button
                key={i}
                type='button'
                disabled={fixed || !!(notes && marks.grid[row][col])}
                aria-pressed={
                  notes
                    ? !!(marks.notes[row][col] & (1 << i))
                    : marks.grid[row][col] === i + 1
                }
                onClick={() => enter(i + 1)}
              >
                {i + 1}
              </button>
            ))}
            <button
              type='button'
              aria-label={t('games.suguru.clear')}
              title={t('games.suguru.clear')}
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

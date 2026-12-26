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
import { ChevronLeft, ChevronRight, Droplet } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export default function Board({ puzzle, marks, report, locked, edit }) {
  const { t } = useTranslation();
  const { size, clues } = puzzle;
  const uid = useId();
  const [selected, setSelected] = useState(0);
  const boardRef = useRef(null);
  const drag = useRef(null);
  const suppressClick = useRef(false);

  const keyDown = (event) => {
    if (locked || event.altKey || event.ctrlKey || event.metaKey) return;
    const row = Math.floor(selected / size);
    const col = selected % size;
    let next = selected;
    switch (event.key) {
      case 'ArrowUp':
        if (row > 0) next -= size;
        break;
      case 'ArrowDown':
        if (row + 1 < size) next += size;
        break;
      case 'ArrowLeft':
        if (col > 0) next--;
        break;
      case 'ArrowRight':
        if (col + 1 < size) next++;
        break;
      case ' ':
      case 'Spacebar':
      case 'Space':
        edit([selected], 1);
        break;
      case 'x':
      case 'X':
        edit([selected], 2);
        break;
      case '0':
        edit([selected], 0);
        break;
      default:
        return;
    }
    event.preventDefault();
    if (next !== selected) {
      setSelected(next);
      boardRef.current?.querySelector('[data-cell="' + next + '"]')?.focus();
    }
  };

  const startDrag = (event, index) => {
    if (locked || event.button !== 0 || event.isPrimary === false) return;
    suppressClick.current = false;
    drag.current = {
      id: event.pointerId,
      last: index,
      value: (marks[Math.floor(index / size)][index % size] + 1) % 3,
      stroke: Symbol(),
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const moveDrag = (event) => {
    const active = drag.current;
    if (locked || !active || event.pointerId !== active.id) return;
    // Capture keeps the up/cancel events even outside the board. Hit test
    // at the actual pointer position instead of the capture target.
    const cell = event.currentTarget.ownerDocument
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest('[data-cell]');
    if (!cell || !event.currentTarget.contains(cell)) return;
    const index = Number(cell.dataset.cell);
    if (active.last === index) return;
    suppressClick.current = true;
    const row = Math.floor(active.last / size);
    const col = active.last % size;
    const dr = Math.floor(index / size) - row;
    const dc = (index % size) - col;
    const steps = Math.max(Math.abs(dr), Math.abs(dc));
    const path = [];
    for (let i = 0; i <= steps; i++) {
      path.push(
        (row + Math.round((i * dr) / steps)) * size +
          col +
          Math.round((i * dc) / steps),
      );
    }
    active.last = index;
    edit(path, active.value, active.stroke);
  };
  const endDrag = (event) => {
    if (event.pointerId === drag.current?.id) drag.current = null;
  };

  return (
    <div className='creek-field'>
      <div className='creek-board-wrap'>
        <div
          className='creek-board'
          style={{ '--creek-size': size }}
          ref={boardRef}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
        >
          <div
            className='creek-grid'
            role='grid'
            onKeyDown={keyDown}
            aria-label={t('games.creek.board', { size })}
          >
            {marks.map((row, r) => (
              <div key={r} role='row'>
                {row.map((mark, c) => {
                  const index = r * size + c;
                  const isolated = report.islands.has(index);
                  const label =
                    mark === 1
                      ? t('games.creek.black')
                      : mark === 2
                        ? t('games.creek.white')
                        : t('games.creek.empty');
                  const corners = [];
                  for (const y of [r, r + 1])
                    for (const x of [c, c + 1]) {
                      if (clues[y][x] >= 0)
                        corners.push(uid + '-' + y + '-' + x);
                    }
                  return (
                    <button
                      type='button'
                      role='gridcell'
                      key={index}
                      data-cell={index}
                      tabIndex={selected === index ? 0 : -1}
                      className={[
                        'creek-cell',
                        mark === 1 && 'creek-black',
                        mark === 2 && 'creek-white',
                        isolated && 'creek-island',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      aria-label={
                        t('games.creek.cell', { row: r + 1, col: c + 1 }) +
                        ' · ' +
                        label
                      }
                      aria-describedby={corners.join(' ') || undefined}
                      aria-selected={selected === index}
                      aria-invalid={isolated}
                      aria-disabled={locked}
                      onFocus={() => setSelected(index)}
                      onClick={(event) => {
                        if (locked || (suppressClick.current && event?.detail))
                          return;
                        setSelected(index);
                        edit([index]);
                      }}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        if (locked) return;
                        setSelected(index);
                        edit([index], 2);
                      }}
                      onPointerDown={(event) => startDrag(event, index)}
                    >
                      {mark === 2 && (
                        <Droplet
                          className='creek-drop'
                          size={20}
                          aria-hidden='true'
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div className='creek-vertices'>
            {clues.map((row, r) =>
              row.map((k, c) => {
                if (k < 0) return null;
                const count = report.counts[r][c];
                const state = count === k ? 'met' : count > k ? 'over' : 'open';
                const index = r * (size + 1) + c;
                return (
                  <span
                    key={index}
                    data-vertex={index}
                    data-state={state}
                    id={uid + '-' + r + '-' + c}
                    role='img'
                    aria-label={t('games.creek.clue', {
                      row: r + 1,
                      col: c + 1,
                      number: k,
                      actual: count,
                    })}
                    className='creek-clue'
                    style={{
                      left: (c * 100) / size + '%',
                      top: (r * 100) / size + '%',
                    }}
                  >
                    {k}
                  </span>
                );
              }),
            )}
          </div>
        </div>
      </div>
      <div className='creek-pan' data-size={size}>
        <button
          type='button'
          aria-label={t('左移')}
          onClick={() => boardRef.current?.parentElement.scrollBy(-132, 0)}
        >
          <ChevronLeft size={18} />
        </button>
        <span>{t('games.creek.drag')}</span>
        <button
          type='button'
          aria-label={t('右移')}
          onClick={() => boardRef.current?.parentElement.scrollBy(132, 0)}
        >
          <ChevronRight size={18} />
        </button>
      </div>
    </div>
  );
}

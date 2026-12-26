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

import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

export default function Board({
  size,
  digits,
  marks,
  selected,
  onSelect,
  result,
  cells,
  locked,
}) {
  const { t } = useTranslation();
  const { grid, notes } = marks;
  const { conflicts, duplicates, edges } = result;
  // There are only nine clue/status combinations. Localize them once per
  // language instead of interpolating every edge on every keystroke.
  const labels = useMemo(() => {
    const names = [
      t('games.kropki.none'),
      t('games.kropki.white'),
      t('games.kropki.black'),
    ];
    const statuses = {
      satisfied: t('games.kropki.satisfied'),
      violated: t('games.kropki.violated'),
      pending: t('games.kropki.unchecked'),
    };
    const directions = {};
    for (const [state, status] of Object.entries(statuses)) {
      directions[state] = names.map((name) => {
        const label = name + ' ' + status;
        return {
          right: t('games.kropki.right', { label }),
          below: t('games.kropki.below', { label }),
          left: t('games.kropki.left', { label }),
          above: t('games.kropki.above', { label }),
        };
      });
    }
    return directions;
  }, [t]);
  // Announce the clue from either endpoint, including the unmarked edges.
  const descriptions = Array.from({ length: size * size }, () => []);
  const dots = edges.map(({ first, second, dot, state }) => {
    const horizontal = second === first + 1;
    const clue = labels[state][dot];
    descriptions[first].push(horizontal ? clue.right : clue.below);
    descriptions[second].push(horizontal ? clue.left : clue.above);
    if (!dot && state !== 'violated') return null;
    const x = (first % size) + (horizontal ? 1 : 0.5);
    const y = Math.floor(first / size) + (horizontal ? 0.5 : 1);
    return (
      <i
        key={first + '-' + second}
        aria-hidden='true'
        className='kropki-pearl'
        data-dot={dot}
        data-state={state}
        style={{ left: (x * 100) / size + '%', top: (y * 100) / size + '%' }}
      />
    );
  });
  const selectedValue = grid[Math.floor(selected / size)][selected % size];
  return (
    <div className='kropki-frame'>
      <div
        className='kropki-board'
        style={{ '--n': size }}
        role='group'
        aria-label={t('games.kropki.board', { size })}
      >
        {grid.map((row, r) =>
          row.map((d, c) => {
            const i = r * size + c;
            const sameLine =
              r === Math.floor(selected / size) || c === selected % size;
            const candidates = digits.filter(
              (n) => notes[r][c] & (1 << (n - 1)),
            );
            const value =
              d ||
              (candidates.length
                ? t('games.kropki.notes', { digits: candidates.join(' ') })
                : t('games.kropki.empty'));
            const label = [
              t('games.kropki.cell', { row: r + 1, col: c + 1, value }),
            ];
            if (duplicates.has(i)) label.push(t('games.kropki.duplicate'));
            return (
              <button
                type='button'
                key={i}
                className='kropki-cell'
                ref={(el) => {
                  cells.current[i] = el;
                }}
                autoFocus={i === 0}
                tabIndex={selected === i ? 0 : -1}
                data-value={d}
                data-line={sameLine}
                data-match={!!d && d === selectedValue}
                aria-pressed={selected === i}
                aria-invalid={conflicts.has(i)}
                aria-label={label.concat(descriptions[i]).join(' · ')}
                disabled={locked}
                onClick={() => onSelect(i)}
              >
                {d ||
                  (candidates.length > 0 && (
                    <span className='kropki-notes' aria-hidden='true'>
                      {digits.map((n) => (
                        <small key={n}>{candidates.includes(n) ? n : ''}</small>
                      ))}
                    </span>
                  ))}
              </button>
            );
          }),
        )}
        {dots}
      </div>
    </div>
  );
}

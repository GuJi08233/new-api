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

import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { reachable, SIZE } from './engine';

const GEM_COLORS = [
  '',
  '#ff5470',
  '#ff9f43',
  '#ffd43b',
  '#43d17a',
  '#39b9ff',
  '#8675ff',
  '#e879f9',
];

const GEM_MARKS = [
  'empty',
  'circle',
  'diamond',
  'triangle',
  'square',
  'star',
  'ring',
  'hex',
];

export function Board({
  game,
  board: boardProp,
  selected: selectedProp,
  onSelect,
  onMove,
  disabled = false,
  cleared = [],
  spawned = [],
}) {
  const { t } = useTranslation();
  const board = game?.board || boardProp || [];
  const [localSelected, setLocalSelected] = useState(-1);
  const selected = selectedProp ?? localSelected;
  const reachableCells = useMemo(() => {
    if (selected < 0 || !board[selected]) return new Set();
    return new Set(
      board.map((value, index) =>
        !value && reachable(board, selected, index) ? index : -1,
      ),
    );
  }, [board, selected]);
  const clearedSet = useMemo(() => new Set(cleared), [cleared]);
  const spawnedSet = useMemo(() => new Set(spawned), [spawned]);

  const select = (index) => {
    if (disabled) return;
    if (board[index]) {
      if (selected === index) {
        setLocalSelected(-1);
        onSelect?.(-1);
      } else {
        setLocalSelected(index);
        onSelect?.(index);
      }
      return;
    }
    if (selected >= 0 && reachableCells.has(index)) {
      onMove?.(selected, index);
      setLocalSelected(-1);
      onSelect?.(-1);
    }
  };

  return (
    <div
      className='cl-board'
      role='grid'
      aria-label={t('games.colorlines.board')}
      style={{ '--cl-size': SIZE }}
    >
      {board.map((value, index) => (
        <button
          type='button'
          key={index}
          role='gridcell'
          data-cell={index}
          aria-label={t(
            value ? 'games.colorlines.gemCell' : 'games.colorlines.emptyCell',
            {
              color: value,
              row: Math.floor(index / SIZE) + 1,
              col: (index % SIZE) + 1,
            },
          )}
          aria-selected={selected === index}
          disabled={
            disabled || (!value && selected >= 0 && !reachableCells.has(index))
          }
          className={`cl-cell${selected === index ? ' is-selected' : ''}${
            reachableCells.has(index) ? ' is-reachable' : ''
          }${clearedSet.has(index) ? ' is-cleared' : ''}${spawnedSet.has(index) ? ' is-spawned' : ''}`}
          onClick={() => select(index)}
        >
          {value ? (
            <span
              className={`cl-gem cl-gem-${GEM_MARKS[value] || 'circle'}`}
              data-color={value}
              style={{ '--gem-color': GEM_COLORS[value] || GEM_COLORS[1] }}
              aria-hidden='true'
            />
          ) : (
            <span className='cl-cell-dot' aria-hidden='true' />
          )}
        </button>
      ))}
      {game?.last?.points > 0 && (
        <span
          className='cl-score-floater'
          key={`${game.moves}-${game.last.points}`}
          aria-live='polite'
        >
          +{game.last.points}
          {game.last.combo > 1 ? ` · ×${game.last.combo}` : ''}
        </span>
      )}
    </div>
  );
}

export default Board;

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

import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { shouldIgnoreGameKey } from '../common/gameKeys';

// The SVG and button hit areas use the same coordinates in a 100 × 100 square.
const cells = [
  [50, 50],
  [50, 17.5],
  [78.15, 33.75],
  [78.15, 66.25],
  [50, 82.5],
  [21.85, 66.25],
  [21.85, 33.75],
];

export default function HiveBoard({
  center,
  outer,
  draft,
  onLetter,
  onDelete,
  onSubmit,
  disabled,
}) {
  const { t } = useTranslation();
  const [letters, setLetters] = useState(outer);
  const shuffle = () => {
    const next = [...letters];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    if (next.every((letter, i) => letter === letters[i])) {
      next.push(next.shift());
    }
    setLetters(next);
  };

  const press = useRef(null);
  press.current = (key) => {
    if (disabled) return;
    if (key === 'Enter') onSubmit();
    else if (key === 'Backspace') onDelete();
    else onLetter(key.toLowerCase());
  };
  useEffect(() => {
    const onKey = (event) => {
      if (
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        !/^(Enter|Backspace|[a-z])$/i.test(event.key) ||
        shouldIgnoreGameKey(event)
      )
        return;
      event.preventDefault();
      if (!event.repeat || event.key === 'Backspace') press.current(event.key);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className='spellingbee-board-wrap'>
      <div
        className='spellingbee-hive'
        role='group'
        aria-label={t('games.spellingbee.hive')}
      >
        <svg
          className='spellingbee-hive-svg'
          viewBox='0 0 100 100'
          aria-hidden='true'
        >
          {cells.map(([x, y], index) => (
            <polygon
              key={index}
              transform={`translate(${x} ${y})`}
              points='-18,0 -9,-15.59 9,-15.59 18,0 9,15.59 -9,15.59'
              className={index === 0 ? 'is-center' : 'is-outer'}
            />
          ))}
        </svg>
        {[center, ...letters].map((letter, index) => (
          <button
            key={index}
            type='button'
            style={{ left: `${cells[index][0]}%`, top: `${cells[index][1]}%` }}
            className={`spellingbee-cell ${index ? 'spellingbee-outer' : 'spellingbee-center'}`}
            aria-label={
              index
                ? letter.toUpperCase()
                : `${t('games.spellingbee.center')}: ${letter.toUpperCase()}`
            }
            disabled={disabled}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onLetter(letter)}
          >
            {letter.toUpperCase()}
          </button>
        ))}
      </div>
      <div className='spellingbee-draft' aria-live='polite'>
        {draft || <span className='spellingbee-placeholder'>····</span>}
      </div>
      <div
        className='spellingbee-board-actions'
        onMouseDown={(event) => event.preventDefault()}
      >
        <button type='button' onClick={shuffle} disabled={disabled}>
          {t('games.spellingbee.shuffle')}
        </button>
        <button type='button' onClick={onDelete} disabled={disabled}>
          {t('games.spellingbee.delete')}
        </button>
        <button
          type='button'
          className='spellingbee-submit'
          onClick={onSubmit}
          disabled={disabled}
        >
          {t('games.spellingbee.submit')}
        </button>
      </div>
    </div>
  );
}

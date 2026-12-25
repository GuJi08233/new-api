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
import { Maximize2, Minimize2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

// Edge centers are 32√2 units apart. The rotated 44px squares never overlap,
// even on a phone. The overview is read-only so editing never shrinks them.
const STEP = 64;
const HALF = STEP / 2;

export default function Board({ puzzle, marks, analysis, disabled, onEdge }) {
  const { t } = useTranslation();
  const uid = useId().replace(/:/g, '');
  const { size, clues } = puzzle;
  const extent = (size + 1) * STEP;
  const [overview, setOverview] = useState(false);
  const viewport = useRef(null);
  const states = [
    t('games.slitherlink.empty'),
    t('games.slitherlink.line'),
    t('games.slitherlink.cross'),
  ];
  const locked = disabled || overview;

  return (
    <div className='slitherlink-grid' data-size={size}>
      <div className='slitherlink-scroll' ref={viewport}>
        <svg
          className='slitherlink-board'
          style={{ minWidth: overview ? 0 : extent }}
          viewBox={`0 0 ${extent} ${extent}`}
          role='group'
          aria-label={t('games.slitherlink.board', { size })}
          onClick={
            overview
              ? (event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  const position = (event.clientX - rect.left) / rect.width;
                  setOverview(false);
                  requestAnimationFrame(() => {
                    const el = viewport.current;
                    if (el)
                      el.scrollLeft =
                        el.scrollWidth * position - el.clientWidth / 2;
                  });
                }
              : undefined
          }
        >
          <defs>
            <linearGradient
              id={`ink${uid}`}
              x1='0'
              y1='0'
              x2={extent}
              y2={extent}
              gradientUnits='userSpaceOnUse'
            >
              <stop stopColor='#82f6ff' />
              <stop offset='0.55' stopColor='#38d5fa' />
              <stop offset='1' stopColor='#8aabff' />
            </linearGradient>
          </defs>
          {clues.map((clue, i) => {
            if (clue === -1) return null;
            const count = analysis.counts[i];
            const state =
              count === clue ? 'matched' : count > clue ? 'excess' : 'open';
            return (
              <g
                key={i}
                className={`slitherlink-clue is-${state}`}
                transform={`translate(${((i % size) + 1) * STEP} ${(Math.floor(i / size) + 1) * STEP})`}
              >
                <rect x='-17' y='-17' width='34' height='34' rx='11' />
                <text textAnchor='middle' y='8'>
                  {clue}
                </text>
              </g>
            );
          })}
          {marks.map((mark, index) => {
            const length = size * (size + 1);
            const vertical = index >= length;
            const width = vertical ? size + 1 : size;
            const edge = index % length;
            const row = Math.floor(edge / width);
            const col = edge % width;
            const x = col * STEP + (vertical ? HALF : STEP);
            const y = row * STEP + (vertical ? STEP : HALF);
            const label = { row: row + 1, col: col + 1, state: states[mark] };
            return (
              <g
                key={index}
                role='button'
                tabIndex={locked ? -1 : 0}
                aria-disabled={locked}
                aria-label={
                  vertical
                    ? t('games.slitherlink.vertical', label)
                    : t('games.slitherlink.horizontal', label)
                }
                className='slitherlink-edge'
                data-mark={mark}
                onClick={() => !locked && onEdge(index)}
                onKeyDown={(event) => {
                  if (
                    locked ||
                    event.repeat ||
                    !['Enter', ' '].includes(event.key)
                  )
                    return;
                  event.preventDefault();
                  onEdge(index);
                }}
              >
                <path
                  d={vertical ? `M${x} ${y - HALF}v64` : `M${x - HALF} ${y}h64`}
                  className='slitherlink-track'
                  stroke={mark === 1 ? `url(#ink${uid})` : undefined}
                  strokeLinecap='round'
                />
                {mark === 2 && (
                  <path
                    className='slitherlink-x'
                    transform={`translate(${x} ${y})`}
                    d='M-6 -6L6 6M6 -6L-6 6'
                  />
                )}
                <rect
                  className='slitherlink-target'
                  x='-22'
                  y='-22'
                  width='44'
                  height='44'
                  rx='4'
                  transform={`translate(${x} ${y}) rotate(45)`}
                />
              </g>
            );
          })}
          <g pointerEvents='none'>
            {analysis.degrees.map((degree, i) => (
              <g
                key={i}
                transform={`translate(${(i % (size + 1)) * STEP + HALF} ${Math.floor(i / (size + 1)) * STEP + HALF})`}
                className={`slitherlink-dot ${degree > 2 ? 'is-branch' : degree ? 'is-linked' : ''}`}
              >
                {degree > 2 && <circle r='10' className='slitherlink-ring' />}
                <circle r={degree ? 5 : 3.5} />
              </g>
            ))}
          </g>
        </svg>
      </div>
      <button
        type='button'
        className='slitherlink-zoom'
        aria-pressed={overview}
        onClick={() => setOverview((value) => !value)}
      >
        {overview ? <Maximize2 size={15} /> : <Minimize2 size={15} />}
        {overview
          ? t('games.slitherlink.edit')
          : t('games.slitherlink.overview')}
      </button>
    </div>
  );
}

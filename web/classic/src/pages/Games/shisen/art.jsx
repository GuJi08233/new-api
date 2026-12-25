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

import React, { memo } from 'react';

const ink = '#142f4a';
const red = '#bd2d31';
const jade = '#007451';

// Draw the glyphs as strokes so the tiles also work without CJK fonts.
const numbers = [
  'M8 20H56',
  'M15 10H49M7 30H57',
  'M12 5H52M17 19H47M7 34H57',
  'M10 34V6H54V34ZM25 6Q25 22 16 25M38 6V20Q38 24 47 22',
  'M11 5H53M28 5L22 34M15 18H46L44 34M7 34H57',
  'M29 3L35 10M8 14H56M24 21L12 34M40 21L52 34',
  'M8 21L55 13M27 3V28Q27 34 34 34H49Q54 34 54 27',
  'M24 7Q22 22 9 34M39 5Q42 23 55 34',
  'M12 13H42L40 29Q39 35 46 34H52L55 27M27 3Q27 27 9 35',
];
const honours = [
  'M8 14H56M13 46V24H51V46ZM13 35H51M32 5V73M30 46Q22 60 5 67M34 46Q43 59 59 66',
  'M6 14H58M32 5V25M10 71V25H54V70H46M22 32L26 40M42 32L38 40M18 42H46M18 54H46M32 42V68',
  'M6 11H58M9 67V25H55V67ZM25 11V27Q25 45 15 50M39 11V44Q39 49 49 47',
  'M7 25H24M24 8V71M6 60L24 51M39 8V62Q39 68 45 68H53Q57 68 57 54M39 38L56 22',
  'M10 55V20H54V55M10 49H54M32 5V73',
  'M10 9H27Q21 25 5 31M8 17L15 22M35 6Q42 24 58 30M40 16L49 7M48 23L56 15M10 34H25V45H12L10 55H25L22 70H13M35 45L39 32H49V42H56M33 49H53Q48 65 32 71M36 50Q44 64 57 70',
];
const patterns = [
  [],
  [[32, 39]],
  [
    [32, 21],
    [32, 57],
  ],
  [
    [14, 17],
    [32, 39],
    [50, 61],
  ],
  [
    [17, 21],
    [47, 21],
    [17, 57],
    [47, 57],
  ],
  [
    [15, 17],
    [49, 17],
    [32, 39],
    [15, 61],
    [49, 61],
  ],
  [
    [17, 13],
    [47, 13],
    [17, 39],
    [47, 39],
    [17, 65],
    [47, 65],
  ],
  [
    [12, 11],
    [32, 18],
    [52, 25],
    [17, 42],
    [47, 42],
    [17, 65],
    [47, 65],
  ],
  [
    [16, 10],
    [48, 10],
    [16, 29],
    [48, 29],
    [16, 49],
    [48, 49],
    [16, 68],
    [48, 68],
  ],
  [11, 32, 53].flatMap((y, i) => [12, 32, 52].map((x) => [x, y + i * 3])),
];

export const TileFace = memo(function TileFace({ face }) {
  const rank = ((face - 1) % 9) + 1;
  const bamboo = face <= 18;
  let design;
  if (face <= 9) {
    design = (
      <>
        <path d={numbers[rank - 1]} stroke={ink} strokeWidth='5.5' />
        <path
          d='M8 45H56M26 45Q25 66 10 75M25 55H48L44 73H34'
          stroke={red}
          strokeWidth='6'
        />
      </>
    );
  } else if (face === 10) {
    design = (
      <>
        <path
          fill={jade}
          d='M4 15Q20 2 27 17C33 26 14 35 48 37L59 65L39 49L47 75L27 54C-2 40 33 18 4 15Z'
        />
        <path fill={ink} d='M18 32Q38 15 54 29L36 31L46 34Q23 45 18 32Z' />
        <path
          d='M14 8L10 2M20 7L21 2M21 52L15 60H8'
          stroke={red}
          strokeWidth='3.6'
        />
        <circle cx='18' cy='15' r='2.5' fill='#fffbe5' />
      </>
    );
  } else if (face <= 27) {
    design = patterns[rank].map(([x, y], i) => {
      const color =
        rank === 1 || (rank === 5 && i === 2) || (rank >= 6 && i < rank - 4)
          ? red
          : bamboo || i % 2
            ? jade
            : ink;
      return (
        <g key={i} transform={`translate(${x} ${y})`}>
          {bamboo ? (
            <g stroke={color} strokeWidth='4.5'>
              <path d='M0 -7V7M-4 -7H4M-4 0H4M-4 7H4' />
            </g>
          ) : (
            <g transform={`scale(${rank === 1 ? 2.8 : rank < 7 ? 1.13 : 0.9})`}>
              <circle
                r='8.6'
                stroke={rank === 1 ? jade : color}
                strokeWidth='3.8'
              />
              <circle r='3.9' fill={color} />
              {rank === 1 && (
                <circle
                  r='5.6'
                  stroke={ink}
                  strokeWidth='1.5'
                  strokeDasharray='1.5 2'
                />
              )}
            </g>
          )}
        </g>
      );
    });
  } else if (face === 34) {
    design = (
      <>
        <rect
          x='9'
          y='7'
          width='46'
          height='64'
          rx='3'
          stroke={ink}
          strokeWidth='5'
        />
        <rect
          x='15'
          y='13'
          width='34'
          height='52'
          stroke={jade}
          strokeWidth='2.5'
          strokeDasharray='5 3'
        />
      </>
    );
  } else {
    design = (
      <path
        d={honours[face - 28]}
        stroke={face === 32 ? red : face === 33 ? jade : ink}
        strokeWidth={face === 32 ? 7 : 5}
      />
    );
  }
  return (
    <span className='shisen-face'>
      <svg
        viewBox='0 0 64 78'
        fill='none'
        strokeLinecap='round'
        strokeLinejoin='round'
        aria-hidden='true'
      >
        {design}
      </svg>
    </span>
  );
});

export function tileNames(t) {
  const ranks = Array.from({ length: 9 }, (_, i) => i + 1);
  return [
    '',
    ...ranks.map((rank) => t('games.shisen.characters', { rank })),
    ...ranks.map((rank) => t('games.shisen.bamboo', { rank })),
    ...ranks.map((rank) => t('games.shisen.dots', { rank })),
    t('games.shisen.east'),
    t('games.shisen.south'),
    t('games.shisen.west'),
    t('games.shisen.north'),
    t('games.shisen.red'),
    t('games.shisen.green'),
    t('games.shisen.white'),
  ];
}

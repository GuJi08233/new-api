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

import React, { useId } from 'react';

const pips = [
  [],
  [[32, 30]],
  [
    [19, 17],
    [45, 43],
  ],
  [
    [19, 17],
    [32, 30],
    [45, 43],
  ],
  [
    [19, 17],
    [45, 17],
    [19, 43],
    [45, 43],
  ],
  [
    [19, 17],
    [45, 17],
    [32, 30],
    [19, 43],
    [45, 43],
  ],
  [
    [19, 16],
    [45, 16],
    [19, 30],
    [45, 30],
    [19, 44],
    [45, 44],
  ],
];

// Rounded enamel, a shaded lower bevel and recessed pips. Each instance
// owns its paint servers, including when several game previews are mounted.
export function Die({ face }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className='yd-die' viewBox='0 0 64 66' aria-hidden='true'>
      <defs>
        <linearGradient id={id + 'rim'} x2='1' y2='.1'>
          <stop stopColor='#d89a54' />
          <stop offset='.18' stopColor='#ffdf9e' />
          <stop offset='.77' stopColor='#dca969' />
          <stop offset='1' stopColor='#a56c40' />
        </linearGradient>
        <linearGradient id={id + 'face'} x2='.5' y2='1'>
          <stop stopColor='#fff' />
          <stop offset='.5' stopColor='#fff9e9' />
          <stop offset='1' stopColor='#ffe0ab' />
        </linearGradient>
        <radialGradient id={id + 'pip'} cx='.55' cy='.92' r='.91'>
          <stop stopColor={face === 1 ? '#ff8258' : '#30638a'} />
          <stop offset='.68' stopColor={face === 1 ? '#ea412d' : '#143859'} />
          <stop offset='1' stopColor={face === 1 ? '#a3292e' : '#07182f'} />
        </radialGradient>
      </defs>
      <rect
        x='2'
        y='5'
        width='60'
        height='59'
        rx='13'
        fill={`url(#${id}rim)`}
      />
      <rect
        x='2.5'
        y='2'
        width='59'
        height='56'
        rx='12'
        fill={`url(#${id}face)`}
        stroke='#ffedcc'
      />
      <path
        d='M5 27V15Q5 5 16 5h30q7 0 10 5'
        fill='none'
        stroke='white'
        strokeWidth='2.5'
        strokeLinecap='round'
      />
      <path
        d='M10 53q5 3 12 3h20q11 0 15-8'
        fill='none'
        stroke='#fff7dd'
        strokeWidth='1.3'
      />
      {pips[face].map(([x, y]) => (
        <g key={x * 100 + y}>
          <circle cx={x} cy={y + 1} r={face === 1 ? 8 : 5.3} fill='#fff' />
          <circle
            cx={x}
            cy={y}
            r={face === 1 ? 8 : 5.3}
            fill={`url(#${id}pip)`}
          />
        </g>
      ))}
    </svg>
  );
}

export const lockStamp = (
  <svg className='yd-seal' aria-hidden='true' viewBox='0 0 32 32'>
    <circle
      cx='16'
      cy='16'
      r='15'
      fill='#ffc762'
      stroke='#123454'
      strokeWidth='2'
    />
    <circle
      cx='16'
      cy='16'
      r='12'
      fill='none'
      stroke='#ffefb4'
      strokeWidth='1.4'
    />
    <path
      d='M12 15v-3a4 4 0 0 1 8 0v3'
      fill='none'
      stroke='#102946'
      strokeWidth='2.6'
    />
    <rect x='9' y='14' width='14' height='10' rx='2.5' fill='#102946' />
    <path
      d='M16 18v2'
      stroke='#ffd782'
      strokeWidth='2.5'
      strokeLinecap='round'
    />
  </svg>
);

// A small set of scorecard marks, with the same pip layout as the tray.
export function CategoryMark({ name, face }) {
  if (face)
    return (
      <svg className='yd-mark' viewBox='0 0 64 60' aria-hidden='true'>
        <rect x='1' y='1' width='62' height='58' rx='14' fill='currentColor' />
        {pips[face].map(([x, y]) => (
          <circle key={x * 100 + y} cx={x} cy={y} r='5.7' fill='white' />
        ))}
      </svg>
    );
  return (
    <svg
      className='yd-mark'
      viewBox='0 0 24 24'
      aria-hidden='true'
      fill='none'
      stroke='currentColor'
      strokeWidth='2'
      strokeLinejoin='round'
      strokeLinecap='round'
    >
      {name === 'three_kind' && (
        <path d='M5 7v10m7-10v10m7-10v10' strokeWidth='4' />
      )}
      {name === 'four_kind' && (
        <path d='M4 7v10M9.3 7v10M14.7 7v10M20 7v10' strokeWidth='3.2' />
      )}
      {name === 'full_house' && (
        <path d='m2 11 10-9 10 9h-3v10H5V11Zm8 10v-7h4v7' />
      )}
      {name === 'small_straight' && (
        <path d='M2 19h5v-5h5V9h5V4h5' strokeWidth='3' />
      )}
      {name === 'large_straight' && (
        <path d='M2 20h4v-4h4v-4h4V8h4V4h4' strokeWidth='3' />
      )}
      {name === 'yahtzee' && (
        <path
          d='M12 2v13H3Zm3 4v9h6ZM3 18h18l-4 4H7Z'
          fill='currentColor'
          strokeWidth='1'
        />
      )}
      {name === 'chance' && (
        <path d='m9 4 2.6 6.4L18 13l-6.4 2.6L9 22l-2.6-6.4L1 13l5.4-2.6ZM19 2v5m-2.5-2.5h5' />
      )}
    </svg>
  );
}

export const rerollMark = (
  <svg
    width='21'
    height='21'
    viewBox='0 0 24 24'
    aria-hidden='true'
    fill='none'
    stroke='currentColor'
    strokeWidth='2.3'
    strokeLinecap='round'
    strokeLinejoin='round'
  >
    <path d='M3 11a9 9 0 0 1 16-5l2 3m0-6v6h-6M21 13a9 9 0 0 1-16 5l-2-3m0 6v-6h6' />
  </svg>
);

export function Regatta() {
  const id = useId().replace(/:/g, '');
  return (
    <svg className='yd-regatta' viewBox='0 0 620 276' aria-hidden='true'>
      <defs>
        <linearGradient id={id + 'sky'} x2='0' y2='1'>
          <stop stopColor='#0e355b' />
          <stop offset='.42' stopColor='#237f97' />
          <stop offset='.74' stopColor='#fc9c78' />
          <stop offset='1' stopColor='#ffce86' />
        </linearGradient>
        <linearGradient id={id + 'water'} x2='0' y2='1'>
          <stop stopColor='#2c9baf' />
          <stop offset='.38' stopColor='#156587' />
          <stop offset='1' stopColor='#0c2b4b' />
        </linearGradient>
        <linearGradient id={id + 'shade'}>
          <stop stopColor='#0b2746' />
          <stop offset='.3' stopColor='#0b2746' stopOpacity='.85' />
          <stop offset='.68' stopColor='#0b2746' stopOpacity='0' />
        </linearGradient>
        <linearGradient id={id + 'sail'} x2='.88' y2='.47'>
          <stop stopColor='#ffb454' />
          <stop offset='.75' stopColor='#ff684e' />
          <stop offset='1' stopColor='#da3944' />
        </linearGradient>
        <radialGradient id={id + 'halo'}>
          <stop stopColor='#fff5ba' />
          <stop offset='1' stopColor='#ffb36b' stopOpacity='0' />
        </radialGradient>
      </defs>
      <path fill={`url(#${id}sky)`} d='M0 0H620V180H0Z' />
      <circle cx='417' cy='142' r='142' fill={`url(#${id}halo)`} />
      <circle cx='417' cy='142' r='54' fill='#fff2b8' />
      <path
        d='M343 108h81l-26 3h-90Zm210-38h67v5h-109Zm-264 7h75l-60 3Zm236 49h95v5Z'
        fill='#fff6d2'
        opacity='.47'
      />
      <path
        d='m122 179 99-33 39 9 65-28 63 40 30 12 86-8 84-50 32 11v50Z'
        fill='#60658a'
        opacity='.78'
      />
      <path
        d='m0 174 180-16 33-10 25 3 66-17 62 36 38 10H0Zm510 6 62-21 48-19v40Z'
        fill='#214f6b'
      />
      <path d='M0 177H620V276H0Z' fill={`url(#${id}water)`} />
      <path
        d='M357 178h122l-38 3h-68Zm35 7h63l-24 3Zm-23 6h63l-16 3Zm45 6h30l-21 2h-52Zm-10 8h26l-14 2h-22Z'
        fill='#ffdb95'
      />
      <path
        d='M357 62q9 0 13 6 1-8 10-12m-60 37q6-1 10 3 1-6 7-8m63-53q5 0 7 4 2-6 8-7'
        fill='none'
        stroke='#143859'
        strokeWidth='2.6'
        strokeLinecap='round'
      />
      <g transform='rotate(-6 484 189)'>
        <path d='M484 28v164' stroke='#112d4b' strokeWidth='3' />
        <path d='M485 29l29 6-29 5Z' fill='#ff594b' />
        <path d='M479 44q-57 48-84 126 42-8 84 1Z' fill='#fff6db' />
        <path d='M479 44q-38 50-55 123l-29 3q27-78 84-126' fill='#ffdda1' />
        <path
          d='M490 51q56 47 83 127-40-17-84-9 27-60 1-118Z'
          fill={`url(#${id}sail)`}
        />
        <path d='M490 51q36 48 41 118l-42 1q27-60 1-119Z' fill='#f04946' />
        <path d='M502 119q27-2 48 7l9 17q-21-10-60-8Z' fill='#ffeaaf' />
        <path d='M379 183q94 12 190 1l-27 25H410Z' fill='#082340' />
        <path d='M379 183q94 12 190 1l-5 5q-91 11-178 0Z' fill='#fff1c8' />
        <path d='M440 188l14-12h58l13 11Z' fill='#143c5a' />
        <path
          d='M465 178h41'
          stroke='#f8cd83'
          strokeWidth='3'
          strokeDasharray='10 4'
        />
      </g>
      <path d='M322 213q46-13 95-5t98-6q49-13 105-5v79H0V215Z' fill='#0e4768' />
      <path
        d='M292 214q60-14 119-2t111-7q13-5 38-4-26 1-48 12-49 20-102 4t-118-3Z'
        fill='#58c3c1'
      />
      <path d='M0 212q100 16 222 5t231 9q86 14 167-17v67H0Z' fill='#0c2b4b' />
      <path
        d='M350 201h27m148 23h31m-168-7h12m163-2h20M299 184h43m235 4h20'
        stroke='#f9eee0'
        strokeWidth='2'
        strokeLinecap='round'
      />
      <path d='M0 0H620V276H0Z' fill={`url(#${id}shade)`} />
      <path
        d='m548 24 2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM291 28l1.3 4 4 1.3-4 1.3-1.3 4-1.3-4-4-1.3 4-1.3Z'
        fill='#fff0c4'
      />
    </svg>
  );
}

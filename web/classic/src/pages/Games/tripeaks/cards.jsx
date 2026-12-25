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
import { isRedSuit, RANK_LABELS } from '../common/cards';

// The upper half stays legible even when the two supporting cards overlap.
const pips = [
  'M0-21C-4-14-21-6-21 5c0 11 13 15 19 6L-8 22H8L2 11c6 9 19 5 19-6C21-6 4-14 0-21Z',
  'M0 21C-5 14-22 4-22-8-22-21-7-24 0-14 7-24 22-21 22-8 22 4 5 14 0 21Z',
  'M0-22 18 0 0 22-18 0Z',
  'M-8-4a11 11 0 1 1 16 0A11 11 0 1 1 2 11L8 22H-8L-2 11A11 11 0 1 1-8-4Z',
];

const crown = (
  <svg className='tp-crown' viewBox='0 0 52 36' aria-hidden='true'>
    <path
      d='M5 11 17 18 26 4 35 18 47 11 42 32H10Z'
      fill='#f6a129'
      stroke='#674024'
      strokeWidth='3'
      strokeLinejoin='round'
    />
    <path
      d='m6 11 11 7 9-14 9 14 11-7-5 14H11Z'
      fill='#ffdd6a'
      stroke='#fff1ae'
      strokeWidth='2'
      strokeLinejoin='round'
    />
    <path
      d='M12 30H40'
      stroke='#fff2ab'
      strokeWidth='3'
      strokeLinecap='round'
    />
    <path d='m26 12 4 5-4 5-4-5Z' fill='#009a9c' />
    <g fill='#fff2ae'>
      <circle cx='5' cy='10' r='3.5' />
      <circle cx='26' cy='4' r='3.5' />
      <circle cx='47' cy='10' r='3.5' />
    </g>
  </svg>
);

export const CardFace = memo(function CardFace({ card, peak = false }) {
  const suit = Math.floor((card - 1) / 13);
  const label = RANK_LABELS[(card - 1) % 13];
  return (
    <span className='tp-face' aria-hidden='true'>
      <svg viewBox='0 0 84 116' fill={isRedSuit(suit) ? '#bb153b' : '#112344'}>
        <rect
          x='3'
          y='3'
          width='78'
          height='110'
          rx='8'
          fill='none'
          stroke={peak ? '#d29a2a' : '#c6ced7'}
          strokeWidth={peak ? 3 : 1.5}
        />
        <text
          x='42'
          y='55'
          fontFamily='Arial, sans-serif'
          fontWeight='bold'
          textAnchor='middle'
          letterSpacing={label === '10' ? '-3' : '0'}
          fontSize='55'
        >
          {label}
        </text>
        <path d={pips[suit]} transform='translate(42 84)' />
      </svg>
      {peak && crown}
    </span>
  );
});

export const cardBack = (
  <svg className='tp-back' viewBox='0 0 84 116' aria-hidden='true'>
    <rect
      x='2'
      y='2'
      width='80'
      height='112'
      rx='9'
      fill='#23457c'
      stroke='#f8e1a1'
      strokeWidth='4'
    />
    <path
      d='M42 9 76 58 42 107 8 58Z M42 22 67 58 42 94 17 58Z'
      stroke='#92d5de'
      strokeWidth='2'
      fill='#102c56'
    />
    <path
      d='m11 16 6 6-6 6Zm62 0-6 6 6 6ZM11 88l6 6-6 6Zm62 0-6 6 6 6Z'
      fill='#f5cd75'
    />
    <path d='M19 66 31 50 35 54 42 40 50 54 54 50 66 66Z' fill='#ffcd76' />
    <path d='m34 56 8-16 8 16-8-5Z' fill='#fff9d9' />
    <path
      d='M31 73H53M38 79H46'
      stroke='#f5cd75'
      strokeWidth='2.5'
      strokeLinecap='round'
    />
  </svg>
);

// Static alpine panorama behind the table. The board itself uses no frame loop.
export const landscape = (
  <svg
    className='tp-landscape'
    viewBox='0 0 900 330'
    preserveAspectRatio='xMidYMax slice'
    aria-hidden='true'
  >
    <g fill='#b9fdff'>
      <path d='m129 69 2 7 7 2-7 2-2 7-2-7-7-2 7-2Zm546 22 2 7 7 2-7 2-2 7-2-7-7-2 7-2Zm-397-56 1 5 5 1-5 1-1 5-1-5-5-1 5-1Z' />
      <circle cx='94' cy='104' r='2' />
      <circle cx='191' cy='55' r='2' />
      <circle cx='625' cy='66' r='1.6' />
      <circle cx='804' cy='82' r='1.6' />
    </g>
    <path
      d='M0 192 80 143 132 166 266 95 359 156 443 101 558 157 688 100 900 182V330H0Z'
      fill='#3b869c'
    />
    <path
      d='M0 195 82 159 104 165 194 95 306 187 354 151 385 145 461 68 578 182 606 171 728 100 784 137 807 134 900 175V330H0Z'
      fill='#27597e'
    />
    <path
      d='m89 184 105-89-25 74-28 10-10 23Zm233 4 139-120-33 84-31 4-16 28Zm285-12 121-76-42 76-42-1Z'
      fill='#60b1bd'
    />
    <path
      d='m137 139 57-44 59 49-43-20 3 17-24-21-16 15 5-13Zm248 6 76-77 75 73-45-24 7 18-40-35-22 29 1-15-22 26 4-15Zm292-15 51-30 56 37-41-13 6 12-24-20-21 20 5-13Z'
      fill='#daf4ef'
    />
    <path
      d='M0 157 121 216 186 201 288 231 407 198 500 235 622 191 725 209 900 153V330H0Z'
      fill='#124561'
    />
    <path
      d='M0 199Q166 229 313 283L453 262 557 274 900 206V330H0Z'
      fill='#0c344e'
    />
    <g fill='#092b43'>
      {[12, 45, 77, 109, 160, 185, 238, 682, 725, 749, 774, 813, 867, 895].map(
        (x, i) => (
          <path
            key={x}
            transform={`translate(${x} ${239 + Math.min(x, 900 - x) * 0.26}) scale(${0.6 + (i % 3) * 0.24})`}
            d='M0-83 13-51 7-53 20-29 12-33 27 0H4V20H-4V0H-27L-12-33-20-29-7-53-13-51Z'
          />
        ),
      )}
      <path d='M0 227 104 261 198 276 310 313 485 315 596 309 717 273 833 252 900 221V330H0Z' />
    </g>
  </svg>
);

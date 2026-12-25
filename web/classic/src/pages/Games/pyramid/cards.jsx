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

import React from 'react';
import { rankOf, suitOf } from './engine';

const RANKS = [
  'A',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  'J',
  'Q',
  'K',
];
const SUITS = ['♠', '♥', '♦', '♣'];
const COLORS = ['#172033', '#c12755', '#c12755', '#172033'];

export const cardName = (card) =>
  card ? `${RANKS[rankOf(card) - 1]}${SUITS[suitOf(card)]}` : '';

export const CardFace = React.memo(function CardFace({
  card,
  back = false,
  selected = false,
  target = false,
}) {
  if (back) {
    return (
      <svg
        viewBox='0 0 70 96'
        className='py-card-face py-card-back'
        aria-hidden='true'
      >
        <rect x='2' y='2' width='66' height='92' rx='8' fill='#122b51' />
        <rect
          x='7'
          y='7'
          width='56'
          height='82'
          rx='5'
          fill='none'
          stroke='#76d9ff'
          strokeWidth='2'
        />
        <path
          d='M10 48 35 12l25 36-25 36Z'
          fill='none'
          stroke='#efc96b'
          strokeWidth='1.5'
          opacity='.9'
        />
        <path
          d='m35 18 20 30-20 30-20-30Z'
          fill='none'
          stroke='#f9f4d0'
          strokeWidth='1'
          opacity='.7'
        />
      </svg>
    );
  }
  if (!card) return <span className='py-empty-card' aria-hidden='true' />;
  const rank = RANKS[rankOf(card) - 1];
  const suit = SUITS[suitOf(card)];
  const color = COLORS[suitOf(card)];
  return (
    <svg
      viewBox='0 0 70 96'
      className={`py-card-face${selected ? ' is-selected' : ''}${target ? ' is-target' : ''}`}
      role='img'
      aria-label={cardName(card)}
    >
      <rect
        x='1'
        y='1'
        width='68'
        height='94'
        rx='8'
        fill='#fffdf8'
        stroke='currentColor'
        strokeWidth='2'
      />
      <text
        x='9'
        y='19'
        fill={color}
        fontSize='15'
        fontWeight='800'
        fontFamily='system-ui'
      >
        {rank}
      </text>
      <text x='9' y='34' fill={color} fontSize='13' fontFamily='serif'>
        {suit}
      </text>
      <text
        x='35'
        y='62'
        textAnchor='middle'
        fill={color}
        fontSize='31'
        fontWeight='700'
        fontFamily='serif'
      >
        {suit}
      </text>
      <g transform='rotate(180 35 48)'>
        <text
          x='9'
          y='19'
          fill={color}
          fontSize='15'
          fontWeight='800'
          fontFamily='system-ui'
        >
          {rank}
        </text>
        <text x='9' y='34' fill={color} fontSize='13' fontFamily='serif'>
          {suit}
        </text>
      </g>
      {selected && (
        <rect
          x='3'
          y='3'
          width='64'
          height='90'
          rx='6'
          fill='none'
          stroke='#f7c948'
          strokeWidth='3'
        />
      )}
      {target && <circle cx='58' cy='12' r='4' fill='#22d3ee' />}
    </svg>
  );
});

export { RANKS, SUITS };

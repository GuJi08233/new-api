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

const faces = [
  '一万',
  '二万',
  '三万',
  '四万',
  '五万',
  '六万',
  '七万',
  '八万',
  '九万',
  '一条',
  '二条',
  '三条',
  '中',
  '发',
  // IDs 14–17 are seasons, 18–21 are flowers (see canPair).
  '春',
  '夏',
  '秋',
  '冬',
  '梅',
  '兰',
  '竹',
  '菊',
  '东',
  '南',
  '西',
  '北',
  '白',
];

export const tileName = (kind) => faces[kind] || '麻将牌';

export function MahjongFace({ kind, className = '' }) {
  const uid = useId().replace(/:/g, '');
  const label = tileName(kind);
  const suit =
    kind < 9
      ? 'wan'
      : kind < 12
        ? 'bamboo'
        : kind >= 14 && kind <= 21
          ? 'flower'
          : 'honor';
  return (
    <svg
      className={`mahjong-face ${className}`.trim()}
      viewBox='0 0 100 132'
      aria-hidden='true'
    >
      <defs>
        <linearGradient id={`mj-tile-${uid}`} x1='0' y1='0' x2='1' y2='1'>
          <stop offset='0' stopColor='#fffdf5' />
          <stop offset='.55' stopColor='#e6dfca' />
          <stop offset='1' stopColor='#b9aa88' />
        </linearGradient>
        <linearGradient id={`mj-side-${uid}`} x1='0' y1='0' x2='1' y2='1'>
          <stop stopColor='#b6a37a' />
          <stop offset='1' stopColor='#706348' />
        </linearGradient>
      </defs>
      <path d='M7 8h83l7 7v102l-7 7H7l-7-7V15Z' fill={`url(#mj-side-${uid})`} />
      <rect
        x='5'
        y='4'
        width='84'
        height='116'
        rx='8'
        fill={`url(#mj-tile-${uid})`}
        stroke='#fefbea'
        strokeWidth='2'
      />
      <rect
        x='11'
        y='10'
        width='72'
        height='104'
        rx='5'
        fill='none'
        stroke='#9b8b69'
        strokeOpacity='.45'
      />
      <text
        x='47'
        y='70'
        textAnchor='middle'
        dominantBaseline='middle'
        className={`mahjong-glyph mahjong-${suit}`}
      >
        {label}
      </text>
      {kind >= 18 && kind <= 21 && (
        <path
          d='M24 94c9-10 18 10 27 0s18 10 27 0'
          fill='none'
          stroke='#bf5a42'
          strokeWidth='2.4'
          strokeLinecap='round'
        />
      )}
      {suit === 'honor' && (
        <circle
          cx='47'
          cy='95'
          r='11'
          fill='none'
          stroke='#b33532'
          strokeWidth='2'
          opacity='.65'
        />
      )}
    </svg>
  );
}

export const previewTiles = [0, 4, 11, 14, 18, 22];

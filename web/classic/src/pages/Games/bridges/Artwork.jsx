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

// The chart uses 60 SVG units per grid square. The deck pattern rotates
// with each lane so the planks always run across the direction of travel.
export function Lagoon({ puzzle, lanes, selected }) {
  const id = useId().replace(/:/g, '');
  const { size, islands } = puzzle;
  const width = size * 60;
  return (
    <svg
      className='hashi-lagoon'
      viewBox={`0 0 ${width} ${width}`}
      aria-hidden='true'
    >
      <defs>
        <pattern
          id={id + 'water'}
          width='120'
          height='120'
          patternUnits='userSpaceOnUse'
        >
          <g fill='none' stroke='#a8fff6' strokeLinecap='round'>
            <path
              d='M10 43q4 4 8 0t8 0m-11 5q4 3 8 0M88 81q5 4 10 0t10 0'
              opacity='.24'
              strokeWidth='1.6'
            />
            <path d='M50 108q6-4 12 0t12 0M37 9q6 4 11 0' opacity='.2' />
            <circle cx='63' cy='65' r='2' opacity='.35' />
            <circle cx='68' cy='58' r='1' opacity='.28' />
          </g>
        </pattern>
        <pattern
          id={id + 'grid'}
          width='60'
          height='60'
          patternUnits='userSpaceOnUse'
        >
          <circle cx='30' cy='30' r='1.7' fill='#cffafe' opacity='.32' />
        </pattern>
        <pattern
          id={id + 'timber'}
          width='16'
          height='12'
          patternUnits='userSpaceOnUse'
        >
          <rect width='16' height='12' fill='#803f28' />
          <rect width='7' height='11' rx='1.4' fill='#ffca7e' />
          <rect x='8' width='7' height='11' rx='1.4' fill='#e59c55' />
          <path d='M1 1h5M9 1h5M3 4v4m9-4v2' stroke='#fff6c4' opacity='.72' />
          <path d='M1 10h5m3 0h5' stroke='#ab5428' />
          <path
            d='M3.5 2.5v.1m0 5.8v.1m8-6v.1m0 5.8v.1'
            stroke='#924c2c'
            strokeWidth='1.6'
            strokeLinecap='round'
          />
        </pattern>
      </defs>
      <rect width={width} height={width} fill={`url(#${id}water)`} />
      <rect width={width} height={width} fill={`url(#${id}grid)`} />
      {lanes.map(({ from, to, count, blocked }) => {
        if (blocked) return null;
        const a = islands[from];
        const b = islands[to];
        const length = 60 * (b.x - a.x + b.y - a.y);
        const lit = selected === from || selected === to;
        return (
          <g
            key={from + '-' + to}
            transform={`translate(${a.x * 60 + 30} ${a.y * 60 + 30}) rotate(${a.x === b.x ? 90 : 0})`}
          >
            {!count && (
              <path
                d={`M0 0H${length}`}
                stroke={lit ? '#fff4b6' : '#bbf9fd'}
                opacity={lit ? 1 : 0.36}
                strokeDasharray={lit ? '6 6' : '2 7'}
                strokeWidth={lit ? 3 : 2}
                strokeLinecap='round'
              />
            )}
            {count > 0 &&
              (count === 2 ? [-9, 9] : [0]).map((offset) => (
                <g key={offset} transform={`translate(0 ${offset})`}>
                  <rect
                    x='1'
                    y='-5'
                    width={length}
                    height='15'
                    fill='#003456'
                    opacity='.48'
                  />
                  <rect
                    y='-6'
                    width={length}
                    height='12'
                    fill={`url(#${id}timber)`}
                    stroke={lit ? '#ffec8b' : '#743b28'}
                    strokeWidth='1.8'
                  />
                </g>
              ))}
          </g>
        );
      })}
    </svg>
  );
}

export function Island({ goal, degree }) {
  const full = degree === goal;
  const over = degree > goal;
  return (
    <svg viewBox='0 0 64 64' aria-hidden='true'>
      <circle cx='32' cy='35' r='29' fill='#003855' opacity='.45' />
      <path
        d='M5 21C0 36 6 51 20 57s28 2 35-9M12 12Q24 0 40 5'
        fill='none'
        stroke='#b4fff3'
        strokeLinecap='round'
        strokeWidth='3'
        opacity='.85'
      />
      <circle
        cx='32'
        cy='32'
        r='27.5'
        fill='#c57c43'
        stroke='#714327'
        strokeWidth='1.5'
      />
      <circle
        cx='32'
        cy='30'
        r='27'
        fill='#ffdc9b'
        stroke='#fff0c8'
        strokeWidth='1.6'
      />
      <circle cx='32' cy='30' r='22.5' className='hashi-face' />
      <path
        d='M13 23Q19 7 37 10'
        stroke='white'
        opacity='.5'
        strokeWidth='2.4'
        strokeLinecap='round'
        fill='none'
      />
      <path
        d='M14 15q-11 0-9-7 8 0 9 7m0 0q-4-10 4-12 2 7-4 12'
        fill='#1c9967'
        stroke='#075f52'
        strokeWidth='1.2'
      />
      <path d='M14 15q5-10 11-4-5 6-11 4' fill='#a7dc64' stroke='#2e8c56' />
      <text x='32' y='39' textAnchor='middle' fontSize='28' fontWeight='800'>
        {goal}
      </text>
      {Array.from({ length: goal }, (_, i) => (
        <circle
          key={i}
          cx={32 + (i - (goal - 1) / 2) * 5}
          cy='46'
          r='1.8'
          fill={i < degree ? '#fff' : '#85582f'}
          opacity={i < degree ? 1 : 0.55}
        />
      ))}
      {(full || over) && (
        <g>
          <circle
            cx='51'
            cy='12'
            r='9.5'
            fill={over ? '#b51c38' : '#047655'}
            stroke='white'
            strokeWidth='1.8'
          />
          <path
            d={over ? 'M51 7.5v5m0 4v.1' : 'm46.5 12 3 3 6-6'}
            fill='none'
            stroke='white'
            strokeWidth='2.6'
            strokeLinecap='round'
            strokeLinejoin='round'
          />
        </g>
      )}
    </svg>
  );
}

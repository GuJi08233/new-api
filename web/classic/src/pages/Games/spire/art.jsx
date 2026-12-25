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

const glyphs = {
  attack: 'M4 20 18 6l3-1-1 4L6 22M4 13l7 7M3 21l3-3',
  block: 'M12 2 3 6v5q1 7 9 11 8-4 9-11V6ZM12 6v11M8 10h8',
  charge: 'M14 2 4 14h7l-1 8 10-13h-7Z',
  poison: 'M12 2C9 8 4 11 4 15a8 8 0 0 0 16 0c0-4-5-7-8-13ZM8 15q0 3 3 3',
  thorns: 'm4 20 16-16M6 18 3 9l7 5-1-9 5 5 1-7M6 18l9 3-5-7 9 1-5-5 7-1',
  combo: 'm3 15 8-11-2 8h5l-9 9 2-6Zm12 2 6-8m-4 11 4-5',
  draw: 'M4 5h12v16H4ZM8 2h12v16M7 13h6m-3-3v6',
  deck: 'm2 8 10-5 10 5-10 5Zm0 4 10 5 10-5M2 16l10 5 10-5',
  discard: 'M6 5h12v16H6ZM3 10V2h12M9 12l3 3 3-3m-3 3V8',
  camp: 'M3 22 21 18M3 18l18 4M10 16C4 14 6 8 7 7c0 3 2 3 3 4 3-3 2-7 1-9 7 3 9 12 3 14',
  treasure: 'M3 9V6l3-3h12l3 3v14H3V9h18M10 9v4h4V9M7 4v5m10-5v5',
  elite: 'M3 6 9 9l3-7 3 7 6-3-3 12H6Zm4 15h10',
  boss: 'm3 4 6 4 3-4 3 4 6-4-2 13-7 5-7-5Zm3 7 4 3m8-3-4 3m-2 2v2',
  relic: 'M12 2 3 11l9 11 9-11Zm0 5-4 4 4 5 4-5Z',
  hp: 'M12 21C-5 10 6-1 12 7c6-8 17 3 0 14Z',
  score: 'm12 2 3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1Z',
  weak: 'm4 5 8 7 8-7M4 12l8 7 8-7',
  vulnerable: 'm4 19 8-7 8 7M4 12l8-7 8 7',
  back: 'M21 12H3m8-8-8 8 8 8',
  close: 'M5 5l14 14M5 19 19 5',
};

export function Glyph({ name }) {
  return (
    <svg
      aria-hidden='true'
      viewBox='0 0 24 24'
      fill='none'
      stroke='currentColor'
      strokeWidth='1.9'
      strokeLinecap='round'
      strokeLinejoin='round'
    >
      <path d={glyphs[name] || glyphs.attack} />
    </svg>
  );
}

// The tower and bridges are separate silhouettes over the rising moon.
export function Skyline() {
  const uid = useId().replace(/:/g, '');
  return (
    <svg
      className='sp-sky'
      aria-hidden='true'
      viewBox='0 0 900 460'
      preserveAspectRatio='xMidYMid slice'
    >
      <defs>
        <linearGradient id={uid + 'sky'} x2='0' y2='1'>
          <stop stopColor='#0c1535' />
          <stop offset='.49' stopColor='#206076' />
          <stop offset='.77' stopColor='#63bbab' />
          <stop offset='1' stopColor='#e9b882' />
        </linearGradient>
        <linearGradient id={uid + 'moon'} x2='.1' y2='1'>
          <stop stopColor='#fffad4' />
          <stop offset='1' stopColor='#ef965a' />
        </linearGradient>
        <radialGradient id={uid + 'light'}>
          <stop stopColor='#ffe29c' stopOpacity='.55' />
          <stop offset='1' stopColor='#ffe29c' stopOpacity='0' />
        </radialGradient>
      </defs>
      <path fill={`url(#${uid}sky)`} d='M0 0h900v460H0z' />
      {Array.from({ length: 80 }, (_, i) => (
        <circle
          key={i}
          cx={(i * 223) % 900}
          cy={(i * i * 61) % 240}
          r={i % 5 === 0 ? 1.6 : 0.7}
          fill='#fffbdc'
          opacity={0.3 + (i % 6) * 0.11}
        />
      ))}
      <circle cx='450' cy='186' r='214' fill={`url(#${uid}light)`} />
      <circle cx='450' cy='186' r='103' fill={`url(#${uid}moon)`} />
      <g fill='none' stroke='#f4de9b' opacity='.46'>
        <circle cx='450' cy='186' r='111' />
        <circle
          cx='450'
          cy='186'
          r='126'
          strokeDasharray='1 7'
          strokeWidth='4'
        />
        <path d='m232 131 53-1m299 77h132M99 183h231m276 33h72' />
      </g>
      <path
        fill='#357983'
        d='M0 186 92 240 157 164 183 197 201 189 257 265 305 243 372 319 536 307 623 185 642 215 695 154 730 201 811 166 900 242V460H0Z'
      />
      <path
        fill='#82cec3'
        opacity='.62'
        d='M80 262 313 276 175 284 366 296 0 315ZM603 278l235-29-86 22 148-5v31l-308 9 81-14Z'
      />
      <path
        fill='#214b61'
        d='m0 183 40 37 12-20 90 76 25-20 35 56 27-27 115 72 205 9 96-94 30 22 44-78 23 12 72-85 17 41 69-52v328H0Z'
      />
      <g fill='#142f45'>
        <path d='M343 384 390 280l24-16 9-68 9-38 9-37 9-82 9 82 10 37 8 38 9 68 24 16 47 104Z' />
        {[0, 1, 2, 3].map((i) => (
          <g
            key={i}
            transform={`translate(450 ${117 + i * 43}) scale(${1 + i * 0.35})`}
          >
            <path d='M-28 0Q-15 0 0-22 15 0 28 0L16 8h-32Z' />
            <path fill='#0b2036' d='M-28 0 28 0 16 8h-32Z' />
            <path fill='#ffdb84' d='M-9 11h2v5h-2Zm8 0h2v7h-2Zm8 0h2v5H7Z' />
          </g>
        ))}
        <path d='m295 363 11-101 11 47 17-24 13 62 31-133 11 119 120 3 19-126 21 121 17-60 14 71 21-99 18 126Z' />
      </g>
      <path
        fill='#ffefab'
        d='m450 23 3 14 9 3-9 3-3 15-3-15-9-3 9-3ZM450 263q-16 10-16 38h32q0-28-16-38'
      />
      <path
        fill='#10253a'
        d='M0 279 151 367 238 329 294 371 391 301h118l97 70 56-42 87 38L900 279V460H0Z'
      />
      <path
        d='M450 302 509 326 370 361 558 414 276 460'
        fill='none'
        stroke='#fbb971'
        strokeWidth='5'
      />
      {[0, 1].map((side) => (
        <g
          key={side}
          transform={side ? 'translate(900) scale(-1 1)' : undefined}
        >
          <path
            d='M0 142 38 248l21-55 22 84 75 9 36 104 65 70H0Z'
            fill='#0a172b'
          />
          <path
            d='M117 283Q286 430 399 304M117 262Q286 409 399 283'
            fill='none'
            stroke='#13263c'
            strokeWidth='5'
          />
          {[0, 1, 2, 3, 4].map((i) => (
            <path
              key={i}
              fill='#ffc26e'
              d='M-4 0h8v13h-8Zm2-5h4v3h-4Z'
              transform={`translate(${149 + i * 41} ${249 - ((i * 67) % 155)}) scale(${1 - i * 0.13})`}
            />
          ))}
        </g>
      ))}
    </svg>
  );
}

// A hooded climber and six spirit masks with distinct crowns and silhouettes.
export function Fighter({ enemy }) {
  const hero = enemy === undefined;
  const color = [
    '#f59d74',
    '#b1e584',
    '#c5a6ff',
    '#ffd382',
    '#5eeac2',
    '#ff765d',
  ][enemy];
  return (
    <svg aria-hidden='true' className='sp-fighter' viewBox='0 0 150 144'>
      <ellipse cx='75' cy='132' rx='60' ry='7' fill='#050e21' opacity='.55' />
      {hero ? (
        <g>
          <path d='M78 55Q36 54 10 120l38-11-12 19 59-1Z' fill='#098c95' />
          <path d='M47 91 19 114 46 84 7 95 49 57Z' fill='#51dcca' />
          <path
            d='M61 65 45 130h18l14-24 17 24h15L93 60Z'
            fill='#162844'
            stroke='#39637a'
            strokeWidth='3'
          />
          <path
            d='M48 64Q39 26 78 9q32 11 29 54L80 77Z'
            fill='#2ba3a3'
            stroke='#9af8dc'
            strokeWidth='3'
          />
          <path d='M60 57q0-17 27-27 21 7 19 30L86 71Z' fill='#0a1a36' />
          <path d='m74 49 12 2-2 5Zm20 3 8-5-6 9Z' fill='#ffed9c' />
          <path d='M39 55 91 67l13-7-8 18-39 1Z' fill='#ef9265' />
          <path d='m45 68 29 10-16 29Z' fill='#5ee8c6' />
          <path
            d='m81 106 56-74-3 23-46 57Z'
            fill='#d7fffa'
            stroke='#59ccce'
            strokeWidth='2'
          />
          <path
            d='m75 118 21-27m-10-3 17 15'
            stroke='#ffce72'
            strokeWidth='6'
          />
        </g>
      ) : (
        <g style={{ color }}>
          <path
            d='M12 72 35 44l40-24 40 24 23 28-28-6 15 49-34-13-16 25-16-25-34 13 15-49Z'
            fill='#20213c'
            stroke='currentColor'
            strokeWidth='3'
          />
          <path
            d={
              [
                'M49 52 16 9l39 20 20-9 20 9 39-20-33 43Z',
                'M36 45 11 52 28 17l47 6 47-6 17 35-25-7Z',
                'M45 52 5 25l52 7 18-30 18 30 52-7-40 27Z',
                'M32 52 14 6l43 25 18-29 18 29 43-25-18 46Z',
                'M44 48Q0 38 27 4q0 38 48 6 48 32 48-6 27 34-17 44Z',
                'M29 60 3 10l37 19-3-22 28 17L75 0l10 24 28-17-3 22 37-19-26 50Z',
              ][enemy]
            }
            fill='currentColor'
          />
          <path fill='#392747' d='M32 38 75 20l43 18-11 48-32 26-32-26Z' />
          <path d='M32 38 75 56l43-18-14 36-29 22-29-22Z' fill='currentColor' />
          <path
            d='M41 51 69 65 57 70Zm68 0L81 65l12 5ZM63 79l12-7 12 7-12 29Z'
            fill='#17203a'
          />
          <path
            d='M75 21 83 37 75 52 67 37ZM15 88l8 12-8 15-8-15Zm120 0 8 12-8 15-8-15Z'
            fill='#fff1ab'
          />
        </g>
      )}
    </svg>
  );
}

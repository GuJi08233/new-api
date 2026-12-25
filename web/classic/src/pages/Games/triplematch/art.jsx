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

// Share the painted faces across all copies of a kind. No external assets or
// per-tile SVG IDs are needed, even with the full seven layers on screen.
const motifs = [
  <g key='bell'>
    <path
      d='M30 16Q5 18 14 5q8-4 18 7Q44 0 50 7t-15 10L48 30 30 18 16 29Z'
      fill='#d83431'
    />
    <path d='M18 9q6 0 10 5m17-5-10 5' stroke='#ff9982' strokeWidth='3' />
    <circle cx='32' cy='51' r='7' fill='#9f4823' />
    <path
      d='M15 31Q15 14 32 14t17 17q0 9 6 13 3 6-5 7H14q-8-1-5-7 6-4 6-13'
      fill='#f5a316'
      stroke='#ad5612'
      strokeWidth='2'
    />
    <path d='M16 37q-1-21 15-21 10 0 13 10l-3 11Z' fill='#ffce35' />
    <path d='M22 30q1-7 7-8M14 45h34' stroke='#fff6b7' strokeWidth='4' />
    <path d='M15 37h34' stroke='#c05b17' strokeWidth='3' />
    <path d='m33 27 4 5-4 5-4-5Z' fill='#d93824' />
  </g>,
  <g key='cloud'>
    <path
      d='M52 46H17C0 44 2 25 15 24 19 3 48 4 48 24 63 21 64 44 52 46'
      fill='#269bdd'
      stroke='#1166ac'
      strokeWidth='2.5'
    />
    <path d='M8 31q3-6 10-5 8-25 26-7-19-6-22 14-8-4-14-2' fill='#a5eeff' />
    <path
      d='M14 39h15c15 0 14-19 3-17-9 1-6 12 0 8m11 9h6q9-2 3-8'
      fill='none'
      stroke='#edfcff'
      strokeWidth='4'
    />
    <path
      d='M23 52h21q7 0 5-3M9 50h7'
      stroke='#2075c1'
      fill='none'
      strokeWidth='4'
    />
  </g>,
  <g key='lotus'>
    <path d='M32 49Q17 39 3 46q10 16 29 6 21 9 29-8-19-3-29 5' fill='#06897b' />
    <path
      d='M32 46Q12 41 12 14q14 2 20 20 5-18 20-20 0 24-20 32Z'
      fill='#dc3979'
      stroke='#b8286a'
      strokeWidth='2'
    />
    <path
      d='M32 44Q12 26 32 4q19 20 0 40'
      fill='#ff79aa'
      stroke='#de3775'
      strokeWidth='2'
    />
    <path
      d='M32 47Q10 50 5 27q17-3 27 15 10-17 27-15-4 21-27 20'
      fill='#fb558c'
      stroke='#b31f61'
      strokeWidth='2'
    />
    <path
      d='M32 12q-6 11-1 17m-20 3 11 6m31-6-11 6'
      stroke='#ffd8de'
      strokeWidth='3'
      fill='none'
    />
    <ellipse cx='32' cy='42' rx='8' ry='4' fill='#ffd554' />
  </g>,
  <g key='jade'>
    <path
      d='M32 4v12M32 41q0 14-9 17m9-14q1 11 8 14m-8-14v15'
      stroke='#d5392e'
      strokeWidth='4'
      fill='none'
    />
    <circle
      cx='32'
      cy='28'
      r='18'
      stroke='#006e66'
      strokeWidth='11'
      fill='none'
    />
    <circle
      cx='32'
      cy='26'
      r='18'
      stroke='#12bea1'
      strokeWidth='10'
      fill='none'
    />
    <path
      d='M15 30q-2-14 11-20M42 40q7-5 7-12'
      stroke='#98ffe1'
      strokeWidth='4'
      fill='none'
    />
    <path d='m32 6 4 5-4 5-4-5Z' fill='#f36b2b' stroke='#963715' />
    <rect
      x='26'
      y='44'
      width='12'
      height='6'
      rx='3'
      fill='#ffc74e'
      stroke='#b45014'
      strokeWidth='2'
    />
  </g>,
  <g key='koi'>
    <path
      d='M39 21Q52 3 56 16L45 30M17 31Q2 26 6 43l15-2'
      fill='#fd9236'
      stroke='#df4d24'
      strokeWidth='2'
    />
    <path
      d='M41 45Q45 29 58 31l-7 13q9 3 7 13-14 0-19-8'
      fill='#fa5a29'
      stroke='#c62d1e'
      strokeWidth='2'
    />
    <path
      d='M44 47Q6 62 11 24q2-20 19-17 17 4 4 20-15 18 10 20Z'
      fill='#fff6d9'
      stroke='#dd481a'
      strokeWidth='2.5'
    />
    <path
      d='M13 26Q14 6 29 8q12 3 7 14l-7-2-7 7ZM14 38l13-6q-2 10 10 14-18 6-23-8'
      fill='#fb4c21'
    />
    <path d='M17 17q5-8 12-6' fill='none' stroke='#ffb678' strokeWidth='3' />
    <circle
      cx='27'
      cy='16'
      r='3.2'
      fill='#3d2722'
      stroke='white'
      strokeWidth='1.4'
    />
    <circle cx='47' cy='7' r='3' fill='#55b9e4' />
  </g>,
  <g key='bamboo'>
    <path d='m17 55 7-45m10 44 5-32' stroke='#277138' strokeWidth='8' />
    <path d='m18 53 7-42m10 42 5-31' stroke='#96c932' strokeWidth='4' />
    <path d='m14 39 10 2m-7-17 9 2m5 9 9 2' stroke='#175b36' strokeWidth='3' />
    <path
      d='M21 34Q4 33 5 15q11 3 16 19M22 23Q25 4 41 4q-3 11-19 19M37 29q3-17 22-15-5 12-22 15M37 39q15-8 21 10-17-2-21-10'
      fill='#24954d'
      stroke='#0b6737'
      strokeWidth='1.5'
    />
    <path
      d='M31 46q-8 4-8 14 12-6 8-14M39 30q10-7 20 0-8 7-20 0'
      fill='#81ba2b'
    />
  </g>,
  <g key='lingzhi'>
    <path
      d='M25 56Q44 47 30 22l12-3q13 29-7 37Z'
      fill='#ffba67'
      stroke='#9c402e'
      strokeWidth='3'
    />
    <path
      d='M29 28C14 53-6 28 11 17 10 8 30 5 37 10 56 4 65 27 52 33q-9 6-17-5Z'
      fill='#9b2852'
      stroke='#732446'
      strokeWidth='2'
    />
    <path
      d='M17 30Q5 26 18 18q5-9 19-3 14-6 16 9'
      fill='none'
      stroke='#fc7756'
      strokeWidth='6'
    />
    <path
      d='M15 23q6-9 16-8m8 1 7 1M13 51q14-6 17-1'
      fill='none'
      stroke='#ffe49e'
      strokeWidth='3'
    />
    <path
      d='M9 51q-8-9 8-14 12-9 15 4-1 7-12 5Z'
      fill='#cf3642'
      stroke='#842642'
      strokeWidth='2'
    />
  </g>,
  <g key='stars'>
    <circle cx='31' cy='34' r='22' fill='#594195' />
    <path
      d='m30 9 7 15 17 3-13 12 3 16-14-8-15 8 3-16L6 27l17-3Z'
      fill='#ffb51c'
      stroke='#aa5421'
      strokeWidth='2'
    />
    <path d='m30 13 1 21-19-6 13-2Zm0 21 11 17-11-7-11 7Z' fill='#fff496' />
    <path
      d='m49 3 2 7 7 3-7 2-2 7-3-7-6-2 6-3ZM12 7l2 5 5 2-5 2-2 5-2-5-5-2 5-2Z'
      fill='#9c54c9'
    />
    <circle cx='30' cy='34' r='4' fill='#fffbe5' />
  </g>,
  <g key='moon'>
    <circle cx='32' cy='31' r='25' fill='#25479b' />
    <path d='M30 10a21 21 0 1 0 22 23Q25 39 30 10Z' fill='#ffcf4c' />
    <path d='M25 15Q6 38 31 47' stroke='#fff7be' strokeWidth='4' fill='none' />
    <path d='m43 12 2 6 6 2-6 2-2 6-2-6-6-2 6-2Z' fill='#fff7d8' />
    <path
      d='M30 55q-6-7 5-8 4-12 15-4 9-3 10 5 1 7-10 7Z'
      fill='#7cdafe'
      stroke='#276cc3'
      strokeWidth='2'
    />
  </g>,
  <g key='fruit'>
    <path
      d='M17 30Q38 25 36 6q-2 21 9 28M35 16l-4 29'
      stroke='#85453a'
      strokeWidth='4'
      fill='none'
    />
    <path
      d='M34 16Q14 22 9 6q14-5 25 10m2-1Q51 1 60 14 50 26 36 15'
      fill='#399535'
    />
    <circle
      cx='18'
      cy='34'
      r='12'
      fill='#ef493a'
      stroke='#b42d33'
      strokeWidth='2'
    />
    <circle
      cx='45'
      cy='32'
      r='12'
      fill='#ff7341'
      stroke='#bb3730'
      strokeWidth='2'
    />
    <circle
      cx='32'
      cy='46'
      r='13'
      fill='#da2142'
      stroke='#a31b32'
      strokeWidth='2'
    />
    <path d='m13 31 3-3m24 1 3-3M26 43l4-4' stroke='#ffe4bf' strokeWidth='4' />
  </g>,
  <g key='fan'>
    <path
      d='M4 23Q32-8 60 23L41 44q-9-7-18 0Z'
      fill='#cd5caf'
      stroke='#762369'
      strokeWidth='2.2'
    />
    <path d='M10 29q22-24 44 0l-8 10q-14-13-28 0Z' fill='#ffa7c0' />
    <path
      d='M6 24l29 32M18 15l14 37m0-41v41m14-37L32 52m26-28L29 56'
      stroke='#7f4030'
      strokeWidth='2.5'
    />
    <path d='m22 21 4 9m12 2 4-11' stroke='#ffe587' strokeWidth='3' />
    <circle
      cx='32'
      cy='50'
      r='4'
      fill='#ffd855'
      stroke='#99482a'
      strokeWidth='1.5'
    />
  </g>,
  <g key='lantern'>
    <path
      d='M32 3v12m-3 28-2 15m5-14v16m3-18 3 16'
      stroke='#c9311c'
      strokeWidth='3'
    />
    <rect
      x='10'
      y='12'
      width='44'
      height='33'
      rx='15'
      fill='#ed3427'
      stroke='#a02520'
      strokeWidth='2.5'
    />
    <ellipse
      cx='32'
      cy='28'
      rx='13'
      ry='16'
      stroke='#ff9344'
      strokeWidth='3'
      fill='#ff552c'
    />
    <path d='M32 19 41 28 32 38 23 28Z' fill='#ffe36b' />
    <path d='M22 11h20m-20 34h20' stroke='#91431f' strokeWidth='7' />
    <path d='M23 10h18M23 44h18' stroke='#ffc543' strokeWidth='4' />
    <path d='M15 25q1-5 5-7' fill='none' stroke='#ffccb0' strokeWidth='3' />
  </g>,
];

export const faces = motifs.map((motif) => (
  <svg
    key={motif.key}
    aria-hidden='true'
    viewBox='0 0 64 64'
    strokeLinecap='round'
    strokeLinejoin='round'
  >
    {motif}
  </svg>
));

const pine = (
  <g fill='#124440'>
    <path d='M0 0Q5-60 1-94L10 0Z' />
    <path d='m5-103-9 25 6-1-15 20 8-1-15 15 12 1-18 21 26-8 2 14 6-13 24 5-16-16 9 1-16-19 9 2-14-21 7 4Z' />
  </g>
);

export const landscape = (
  <svg
    aria-hidden='true'
    className='tm-landscape'
    viewBox='0 0 800 660'
    preserveAspectRatio='xMidYMid slice'
  >
    <circle cx='560' cy='133' r='72' fill='#ffdb96' opacity='.82' />
    <circle
      cx='560'
      cy='133'
      r='80'
      stroke='#ffdda0'
      fill='none'
      opacity='.65'
    />
    <path
      fill='#93c8ad'
      d='M0 175Q72 148 97 180L137 150 175 173 227 130 287 193 318 161 433 242 534 191 570 205 640 139 692 181 760 136 800 187V399H0Z'
    />
    <path
      fill='#599f94'
      d='M0 132 38 153 91 248 158 178 170 201 226 219 344 314 422 297 489 332 555 263 605 248 652 183 696 229 765 161 800 175V440H0Z'
    />
    <path
      fill='#337d78'
      d='M0 223 59 209 98 266 164 296 230 351 386 399 560 321 638 290 685 239 728 270 800 201V660H0Z'
    />
    <g fill='none' stroke='#ffebbd' strokeLinecap='round' opacity='.72'>
      <path
        d='M24 167h148m-91-10h30m10 0h84M586 143h136m-168-10h104m-11 22h31M163 279h135m-156 9h50M552 330h200m-125 13h70'
        strokeWidth='3'
      />
      <path d='M32 488q81-33 174 7t229-5 251-12 137-5M-73 532q81-33 174 7t229-5 251-12 290-12' />
    </g>
    <path
      fill='#21645f'
      d='M0 309Q115 389 192 399T354 485Q580 460 800 317V660H0Z'
    />
    <path fill='#124440' d='M0 429q70 0 186 96t304 33q214-37 310-124v226H0Z' />
    <g transform='translate(54 469) scale(1.3)'>{pine}</g>
    <g transform='translate(97 489) scale(.85)'>{pine}</g>
    <g transform='translate(146 523) scale(.6)'>{pine}</g>
    <g transform='translate(690 521)'>{pine}</g>
    <g transform='translate(737 481) scale(1.5)'>{pine}</g>
    <g transform='translate(772 489) scale(.84)'>{pine}</g>
    <path
      d='M108 114q10-2 18 5 1-8 13-14-12 10-11 21ZM141 98q8-2 14 3 4-9 14-9-11 6-12 15ZM618 83q10 0 13 5 2-6 12-10-9 9-9 15Z'
      fill='#155b5d'
    />
    <g fill='#ffdf94'>
      {[
        [77, 287],
        [153, 373],
        [219, 85],
        [658, 402],
        [723, 306],
        [484, 94],
        [166, 523],
        [617, 542],
      ].map(([x, y]) => (
        <path
          key={x}
          transform={`translate(${x} ${y})`}
          d='M0-8 2-2 7 0 2 2 0 8-2 2-7 0-2-2Z'
        />
      ))}
    </g>
  </svg>
);

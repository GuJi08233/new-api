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

export default function Valley() {
  const id = useId();
  return (
    <svg className='creek-valley' viewBox='0 0 760 188' aria-hidden='true'>
      <defs>
        <linearGradient id={id + 'sky'} x2='0' y2='1'>
          <stop stopColor='#3d9ba1' />
          <stop offset='.55' stopColor='#ffe7ac' />
          <stop offset='1' stopColor='#eaf7bd' />
        </linearGradient>
        <linearGradient id={id + 'stream'} x2='0' y2='1'>
          <stop stopColor='#fff1b8' />
          <stop offset='.4' stopColor='#9df1d1' />
          <stop offset='1' stopColor='#32afba' />
        </linearGradient>
        <path
          id={id + 'pine'}
          d='M-1 0v-9h-11l7-11h-5l7-13h-4l7-17 7 17H3l7 13H5l7 11H1v9Z'
        />
      </defs>
      <path fill={'url(#' + id + 'sky)'} d='M0 0h760v188H0z' />
      <circle cx='399' cy='71' r='51' fill='#fff6ca' opacity='.16' />
      <circle cx='399' cy='71' r='34' fill='#fff6ca' />
      <path
        d='M174 46h90m-35 6h78m146-19h92m-112 6h60M320 71h48'
        stroke='#fff9d9'
        strokeWidth='3'
        strokeLinecap='round'
        opacity='.48'
      />
      <path
        fill='#80ae9a'
        d='M0 72 89 25l76 31 61-20 86 36 30-10 65 35 69-40 36 9 83-49 45 29 120-36v178H0Z'
      />
      <path
        fill='#448988'
        d='M0 22 88 50l41-6 46 29 38-7 139 38 92 4 73-30 46 4 129-57 68 4v159H0Z'
      />
      <path
        fill='#236464'
        d='M0 34q78 16 150 46l29-1 100 26 146 8 118-12 52-29 35 4 130-48v160H0Z'
      />
      <g fill='#15494a'>
        {Array.from({ length: 32 }, (_, i) => {
          const x = 24 + i * 8;
          const y = 62 + i * 2;
          const scale = (1 - i / 39) * (0.42 + ((i * 7) % 11) / 18);
          return (
            <g key={i}>
              <use
                href={'#' + id + 'pine'}
                transform={
                  'translate(' + x + ' ' + y + ') scale(' + scale + ')'
                }
              />
              <use
                href={'#' + id + 'pine'}
                transform={
                  'translate(' +
                  (751 - x) +
                  ' ' +
                  (y + 5) +
                  ') scale(' +
                  scale * 1.2 +
                  ')'
                }
              />
            </g>
          );
        })}
        <path d='M0 43q152 74 373 71 267-6 387-64v138H0Z' />
      </g>
      <path
        fill={'url(#' + id + 'stream)'}
        d='M350 112h80c-60 5 129 7 75 17-38 7-232 4-143 16 68 9 243-1 290 43H201c215-32 18-30 28-44 9-13 208-15 211-21 2-4-59-4-90-11Z'
      />
      <path
        fill='none'
        stroke='#edffec'
        strokeWidth='2'
        strokeLinecap='round'
        opacity='.78'
        d='M338 154q57 0 96 7m-64 15h134m-180-39 66-4m-5 38h25m15-44 46-2'
      />
      <path
        fill='#102e34'
        d='M0 99Q119 153 203 144l70 19-98 13 66 12H0Zm760-22Q632 139 464 140l133 20 72 28h91Z'
      />
      <g fill='#102e34'>
        <use
          href={'#' + id + 'pine'}
          transform='translate(57 136) scale(2.25)'
        />
        <use
          href={'#' + id + 'pine'}
          transform='translate(104 147) scale(1.55)'
        />
        <use
          href={'#' + id + 'pine'}
          transform='translate(701 128) scale(2.2)'
        />
        <use
          href={'#' + id + 'pine'}
          transform='translate(658 135) scale(1.45)'
        />
        <path d='M280 180q14-30 40 0Zm218-10q24-28 43 0Zm-52 16q13-19 24 0Z' />
      </g>
      <path
        d='M287 173q9-9 21-3m198-6q10-9 19-4'
        stroke='#82bab2'
        strokeWidth='2'
        fill='none'
      />
      <path
        stroke='#26575c'
        fill='none'
        strokeWidth='2'
        strokeLinecap='round'
        d='M307 36q6-2 10 4 6-8 12-7m-47-8q5 0 8 3 3-5 8-5m38 4 6 2 6-4'
      />
    </svg>
  );
}

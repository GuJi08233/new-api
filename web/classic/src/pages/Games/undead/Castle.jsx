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

export default function Castle() {
  const id = useId();
  return (
    <svg className='undead-art' viewBox='0 0 680 234' aria-hidden='true'>
      <defs>
        <linearGradient id={id + 'sky'} x2='0' y2='1'>
          <stop stopColor='#101433' />
          <stop offset='.53' stopColor='#404882' />
          <stop offset='1' stopColor='#ba93bf' />
        </linearGradient>
        <linearGradient id={id + 'glass'} x2='1' y2='1'>
          <stop stopColor='#619be3' />
          <stop offset='.5' stopColor='#383e77' />
          <stop offset='1' stopColor='#0e1836' />
        </linearGradient>
        <radialGradient id={id + 'light'}>
          <stop stopColor='#fff5c5' />
          <stop offset='1' stopColor='#ffe58c' stopOpacity='0' />
        </radialGradient>
        <g id={id + 'spire'}>
          <path d='M0 0 18 64H12V157H-12V64H-18Z' fill='#181e42' />
          <path d='M0 0V60H-17ZM-12 67H0V157H-12Z' fill='#2c335f' />
          <path
            d='M-5 87V76L-3 73 -1 76V87ZM3 106V95L5 92 7 95V106Z'
            fill='#ffcf7b'
          />
          <path
            d='M0 6V-14M0-13Q7-17 19-10Q13-12 0-6'
            stroke='#191c3d'
            fill='#cb7195'
          />
        </g>
        <g id={id + 'pine'} fill='#101734'>
          <path d='M0 0 14 38 8 35 23 64 15 61 29 91H-29L-15 61 -23 64 -8 35 -14 38Z' />
        </g>
      </defs>
      <rect width='680' height='234' fill={'url(#' + id + 'sky)'} />
      <circle
        cx='455'
        cy='86'
        r='109'
        fill={'url(#' + id + 'light)'}
        opacity='.36'
      />
      <circle cx='455' cy='86' r='52' fill='#fff2cb' />
      <path
        d='M43 95H203M163 101H238M399 108H532M479 102H577M555 75H650'
        stroke='#fff'
        strokeWidth='3'
        opacity='.28'
        strokeLinecap='round'
      />
      <g fill='#fff2cf'>
        {[
          [63, 54],
          [140, 28],
          [182, 75],
          [221, 50],
          [291, 21],
          [387, 36],
          [530, 35],
          [587, 51],
          [625, 22],
        ].map(([x, y]) => (
          <path
            key={x}
            transform={'translate(' + x + ' ' + y + ')'}
            d='M0-6 1-1 5 0 1 1 0 6 -1 1 -5 0 -1-1Z'
          />
        ))}
      </g>
      <path d='M0 127Q49 112 161 146T387 142T680 116V234H0Z' fill='#495080' />
      <path
        d='M444 183V139H468V110L484 92 498 110H516V75H551V118H571V96H601V188Z'
        fill='#202749'
      />
      <use
        href={'#' + id + 'spire'}
        transform='translate(536 23) scale(1.14)'
      />
      <use href={'#' + id + 'spire'} transform='translate(478 65) scale(.78)' />
      <use href={'#' + id + 'spire'} transform='translate(592 50) scale(.93)' />
      <use
        href={'#' + id + 'spire'}
        transform='translate(112 46) scale(1.08)'
      />
      <use href={'#' + id + 'spire'} transform='translate(147 84) scale(.79)' />
      <path
        d='M391 67q8-3 12 3 3-8 12-9-9 5-11 14-6-7-13-8M432 85q7-1 10 4 2-6 9-7-7 4-8 11-5-6-11-8'
        fill='#24294f'
      />
      <path d='M0 159Q106 121 216 175T492 165T680 143V234H0Z' fill='#191e42' />
      {[0, 36, 71, 118, 156, 517, 547, 585, 637, 670].map((x, i) => (
        <use
          key={x}
          href={'#' + id + 'pine'}
          transform={
            'translate(' +
            x +
            ' ' +
            (82 + Math.min(i, 9 - i) * 20) +
            ') scale(' +
            (1.65 - Math.min(i, 9 - i) * 0.21) +
            ')'
          }
        />
      ))}
      <path d='M0 187Q165 225 338 207T680 185V234H0Z' fill='#101734' />
      <path
        d='M257 206V104Q257 51 340 17Q423 51 423 104V206Z'
        fill='#1c2245'
        stroke='#fbd79a'
        strokeWidth='3'
      />
      <path
        d='M269 197V105Q269 61 340 29Q411 61 411 105V197Z'
        fill={'url(#' + id + 'glass)'}
        stroke='#bddeff'
        strokeWidth='6'
      />
      <path
        d='M277 155 389 66M356 192 407 151'
        stroke='#b7d3fd'
        strokeWidth='12'
        opacity='.15'
      />
      <path
        d='M244 207H436M233 216H447'
        stroke='#9ba8db'
        strokeWidth='6'
        strokeLinecap='round'
      />
      <path d='M340 9 348 20 340 31 332 20Z' fill='#ffdd9b' />
      <path
        d='M308 112V93A32 32 0 0 1 372 93V112L356 104 341 114 325 104Z'
        fill='#aceaff'
        stroke='#edfcff'
        strokeWidth='3'
      />
      <path
        d='M328 83V89M352 83V89'
        stroke='#253353'
        strokeWidth='7'
        strokeLinecap='round'
      />
      <path d='M310 184 370 124' stroke='#90b3e7' strokeWidth='15' />
      <path d='M307 181 367 121' stroke='#f8ffff' strokeWidth='5' />
      <path d='M204 151H340' stroke='#ffd271' strokeWidth='4' />
      <path d='M340 151V115' stroke='#8bdcff' strokeWidth='4' />
      <circle cx='203' cy='151' r='40' fill={'url(#' + id + 'light)'} />
      <path d='M193 184H213V197H193ZM196 166H210V185H196Z' fill='#edb764' />
      <path d='M203 133Q188 152 203 163Q218 155 203 133' fill='#fff2a9' />
      <path
        d='M340 134 343 148 357 151 343 154 340 168 337 154 323 151 337 148Z'
        fill='#fff7bd'
      />
    </svg>
  );
}

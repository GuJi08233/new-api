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

import React, { useEffect, useId, useRef } from 'react';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { shouldIgnoreGameKey } from '../common/gameKeys';
import { beginSwipe, finishSwipe } from '../common/pointer';
import { CELLS } from './engine';

// Order matches the replay digits. Angles are clockwise from the positive x-axis.
const KEYS = ['Q', 'W', 'A', 'E', 'S', 'D'];
const ANGLES = [-120, -60, 180, 0, 120, 60];
const POSITIONS = CELLS.map(({ q, r }) => ({
  x: (q + r / 2) * 86,
  y: r * 43 * Math.sqrt(3),
}));
const COLORS = [
  ['#acfff1', '#32dfce'],
  ['#aceaff', '#54afff'],
  ['#e0ceff', '#a68aff'],
  ['#ffc6ed', '#ff79bf'],
  ['#ffdfb1', '#ff8d63'],
  ['#fff4ad', '#ffbe39'],
  ['#edffa1', '#b1ed54'],
  ['#bbffd0', '#54e090'],
  ['#a8f7ff', '#2addee'],
  ['#ffe4f9', '#f79bff'],
  ['#fffde0', '#ffd42f'],
  ['#bffffa', '#ae8afa'],
  ['#ffead2', '#ff749a'],
  ['#c3f9ff', '#63ed93'],
  ['#feff9d', '#ff8a8a'],
  ['#ffd4ff', '#69ceff'],
  ['#e2fdff', '#f4ff6b'],
];
const HEX =
  'M-5 -42 Q0 -45 5 -42 L34 -25 Q39 -22 39 -16 V16 Q39 22 34 25 L5 42 Q0 45 -5 42 L-34 25 Q-39 22 -39 16 V-16 Q-39 -22 -34 -25Z';

export function swipeDirection(x, y) {
  if (Math.hypot(x, y) < 18) return -1;
  const sector = Math.round((Math.atan2(y, x) * 3) / Math.PI);
  return [3, 5, 4, 2, 0, 1][(sector + 6) % 6];
}

const Honeycomb = React.memo(function Honeycomb({ id }) {
  return (
    <>
      <defs>
        <path id={id} d={HEX} />
        <linearGradient id={id + '-well'} x2='0' y2='1'>
          <stop stopColor='#0d142e' />
          <stop offset='1' stopColor='#1c2f50' />
        </linearGradient>
        {COLORS.map(([light, dark], i) => (
          <linearGradient key={i} id={id + '-' + i} x2='.32' y2='1'>
            <stop stopColor={light} />
            <stop offset='1' stopColor={dark} />
          </linearGradient>
        ))}
      </defs>
      {POSITIONS.map(({ x, y }, i) => (
        <g key={i} transform={`translate(${x} ${y})`}>
          <use
            href={'#' + id}
            fill={`url(#${id}-well)`}
            stroke='#476396'
            strokeWidth='1.6'
          />
          <path
            d='M-29 25 0 41 29 25'
            fill='none'
            stroke='#77ebff'
            strokeOpacity='.32'
            strokeWidth='2'
          />
          <circle r='2' fill='#5b83a9' opacity='.58' />
        </g>
      ))}
    </>
  );
});

function Tile({ id, value, from, to, className }) {
  const level = Math.log2(value) - 1;
  const size = [0, 38, 34, 27, 22, 18, 15][String(value).length];
  const origin =
    from !== to || className === 'hex-ghost' ? POSITIONS[from] : null;
  const target = POSITIONS[to];
  return (
    <g
      className={className}
      style={
        origin && {
          '--dx': origin.x - target.x + 'px',
          '--dy': origin.y - target.y + 'px',
        }
      }
    >
      <use href={'#' + id} fill={COLORS[level][1]} y='3' opacity='.52' />
      <use
        href={'#' + id}
        fill={`url(#${id}-${level})`}
        stroke='#ffffff'
        strokeOpacity='.76'
        strokeWidth='1.8'
      />
      <path
        d='M-35 -11V-16Q-35 -20 -31 -22L-4 -38Q0 -41 4 -38L18 -30'
        fill='none'
        stroke='#fff'
        strokeOpacity='.58'
        strokeLinecap='round'
        strokeWidth='3'
      />
      <text y='.35em' textAnchor='middle' fontSize={size} fill='#10172f'>
        {value}
      </text>
    </g>
  );
}

export default function HexBoard({ game, playing, onMove, children }) {
  const { t } = useTranslation();
  const id = 'hex' + useId().replace(/:/g, '');
  const swipe = useRef(null);
  const moveRef = useRef(onMove);
  useEffect(() => {
    moveRef.current = onMove;
  }, [onMove]);
  const labels = [
    t('games.hex2048.upLeft'),
    t('games.hex2048.upRight'),
    t('games.hex2048.left'),
    t('games.hex2048.right'),
    t('games.hex2048.downLeft'),
    t('games.hex2048.downRight'),
  ];

  useEffect(() => {
    if (!playing) {
      swipe.current = null;
      return;
    }
    function keyDown(event) {
      if (event.ctrlKey || event.altKey || event.metaKey || event.repeat)
        return;
      // Non-Latin layouts can still use the same physical keys.
      let dir = KEYS.indexOf(event.key?.toUpperCase());
      if (dir < 0 && event.code?.startsWith('Key')) {
        dir = KEYS.indexOf(event.code.slice(3));
      }
      if (dir < 0 || shouldIgnoreGameKey(event)) return;
      event.preventDefault();
      moveRef.current(dir);
    }
    globalThis.addEventListener('keydown', keyDown);
    return () => globalThis.removeEventListener('keydown', keyDown);
  }, [playing]);

  function startSwipe(event) {
    if (
      !playing ||
      event.button !== 0 ||
      swipe.current ||
      event.isPrimary === false
    )
      return;
    swipe.current = beginSwipe(null, event);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function endSwipe(event, cancelled) {
    const { current, delta } = finishSwipe(swipe.current, event, 0);
    swipe.current = current;
    if (!playing || cancelled || !delta) return;
    const dir = swipeDirection(delta.x, delta.y);
    if (dir >= 0) onMove(dir);
  }

  return (
    <div className='hex-orbit' data-playing={playing}>
      <svg
        className='hex-board'
        role='img'
        aria-label={t('games.hex2048.board')}
        viewBox='-220 -204 440 408'
        onPointerDown={startSwipe}
        onPointerUp={(event) => endSwipe(event, false)}
        onPointerCancel={(event) => endSwipe(event, true)}
        onLostPointerCapture={(event) => endSwipe(event, true)}
      >
        <Honeycomb id={id} />
        <g key={game.moves} className='hex-tiles'>
          {game.board.map((value, i) => {
            if (!value) return null;
            const { x, y } = POSITIONS[i];
            const origins = game.last?.origins[i];
            const merging = origins?.length === 2;
            const fresh = game.last?.spawned === i;
            return (
              <g key={i} transform={`translate(${x} ${y})`} data-tile={value}>
                {merging &&
                  origins.map((from) => (
                    <Tile
                      key={from}
                      id={id}
                      value={value / 2}
                      from={from}
                      to={i}
                      className='hex-ghost'
                    />
                  ))}
                <Tile
                  id={id}
                  value={value}
                  from={origins?.[0]}
                  to={i}
                  className={merging || fresh ? 'hex-pop' : 'hex-slide'}
                />
              </g>
            );
          })}
        </g>
      </svg>
      {KEYS.map((key, dir) => (
        <button
          key={key}
          className='hex-direction'
          type='button'
          data-direction={dir}
          disabled={!playing}
          aria-keyshortcuts={key}
          aria-label={t('games.hex2048.shortcut', {
            direction: labels[dir],
            key,
          })}
          onClick={() => onMove(dir)}
        >
          <ArrowRight
            aria-hidden
            size={21}
            strokeWidth={2.5}
            style={{ transform: `rotate(${ANGLES[dir]}deg)` }}
          />
          <kbd>{key}</kbd>
        </button>
      ))}
      {children}
    </div>
  );
}

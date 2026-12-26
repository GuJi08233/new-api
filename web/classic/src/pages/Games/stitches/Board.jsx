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

import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { CircleDot, ZoomIn, ZoomOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const moves = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};
const swatches = [
  '#ffe2a9',
  '#adcfc9',
  '#f5c5b4',
  '#cfcced',
  '#d6e3ad',
  '#abd2e7',
  '#f4d2df',
  '#f3ebc7',
  '#c7d4ba',
  '#c0b9d7',
  '#efbda0',
];

function Badge({ axis, index, count, target }) {
  const { t } = useTranslation();
  const values = { index: index + 1, count, target };
  return (
    <span
      className={'stitches-count stitches-' + axis}
      aria-label={
        axis === 'row'
          ? t('games.stitches.row', values)
          : t('games.stitches.column', values)
      }
      data-count={count}
      data-target={target}
      data-state={
        count === target ? 'met' : count > target ? 'excess' : 'pending'
      }
    >
      <small>{count}</small>
      <b>{target}</b>
    </span>
  );
}

function Thread({ edge, bad, id }) {
  const [r, c, y, x] = edge;
  const angle = r === y ? (x > c ? 0 : 180) : y > r ? 90 : -90;
  return (
    <g
      transform={`translate(${c * 48 + 24} ${r * 48 + 24}) rotate(${angle})`}
      data-conflict={bad}
    >
      <g fill={bad ? '#a41022' : '#473037'} stroke='#fff8dc' strokeWidth='1.6'>
        <circle r='6.5' />
        <circle cx='48' r='6.5' />
      </g>
      <path d='M0 1 Q24 -3 48 1' stroke='#66302f66' strokeWidth='8' />
      <path
        d='M0 0 Q24 -5 48 0'
        stroke={bad ? '#cc1028' : `url(#${id})`}
        strokeWidth='6.6'
      />
      <path
        d='M1 -1 Q24 -6 47 -1'
        stroke={bad ? '#ffb5ae' : '#ffdd8a'}
        strokeWidth='1.4'
        strokeDasharray='3 2'
      />
    </g>
  );
}

export default function Board({
  puzzle,
  marks,
  analysis,
  disabled,
  selected,
  select,
  preview,
  setPreview,
  onEdit,
}) {
  const { t } = useTranslation();
  const { size: n, regions, rowCounts, colCounts } = puzzle;
  const { rows, cols, holes, conflicts } = analysis;
  const [cursor, setCursor] = useState(0);
  const [markMode, setMarkMode] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const host = useRef(null);
  const cells = useRef([]);
  const id = useId().replace(/:/g, '') + 'thread';
  const locked = disabled || preview;

  useLayoutEffect(() => {
    const node = host.current;
    if (!node) return;
    const measure = () => {
      const small = node.clientWidth < 44 * n + 44;
      setNarrow(small);
      if (!small) setPreview(false);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [n, setPreview]);

  const region = (i) => regions[Math.floor(i / n)][i % n];
  const stitch = (a, b) => {
    if (locked || region(a) === region(b)) return;
    onEdit({ type: 'stitch', a, b, n });
  };
  const dot = (i) => {
    if (locked || holes[i]) return;
    onEdit({ type: 'dot', i });
  };
  const choose = (i) => {
    if (locked) return;
    setCursor(i);
    if (markMode) return dot(i);
    if (
      selected !== null &&
      region(selected) !== region(i) &&
      Math.abs(Math.floor(selected / n) - Math.floor(i / n)) +
        Math.abs((selected % n) - (i % n)) ===
        1
    ) {
      stitch(selected, i);
      return;
    }
    select(i === selected ? null : i);
  };
  const onKey = (event, i) => {
    if (locked || event.metaKey || event.ctrlKey || event.altKey) return;
    const { key } = event;
    if (key === 'Escape') {
      select(null);
      setMarkMode(false);
      return;
    }
    if (['x', 'X', ' ', 'Enter'].includes(key)) {
      event.preventDefault();
      if (event.repeat) return;
      if (key.toLowerCase() === 'x') dot(i);
      else choose(i);
      return;
    }
    if (!Object.hasOwn(moves, key)) return;
    event.preventDefault();
    const [dy, dx] = moves[key],
      y = Math.floor(i / n) + dy,
      x = (i % n) + dx;
    if (y < 0 || y >= n || x < 0 || x >= n) return;
    const next = y * n + x;
    if (event.shiftKey && !event.repeat) stitch(i, next);
    setCursor(next);
    cells.current[next]?.focus();
  };

  const seams = [];
  const buttons = regions.flatMap((row, r) =>
    row.map((patch, c) => {
      const i = r * n + c;
      for (const j of [i + 1, i + n]) {
        if (j >= n * n || (j === i + 1 && c === n - 1) || region(j) === patch)
          continue;
        const right = j === i + 1;
        const path = right
          ? `M${48 * (c + 1)} ${48 * r}v48`
          : `M${48 * c} ${48 * (r + 1)}h48`;
        seams.push(
          <g key={i + '-' + j}>
            <path
              d={path}
              stroke='#514044'
              strokeWidth='3.4'
              strokeLinecap='square'
            />
            <path
              className='stitches-hit'
              data-edge={i + '-' + j}
              d={path}
              stroke='transparent'
              strokeWidth='17'
              pointerEvents={locked || markMode ? 'none' : 'stroke'}
              onClick={() => {
                if (!markMode) stitch(i, j);
              }}
              onContextMenu={(event) => event.preventDefault()}
            />
          </g>,
        );
      }
      const marked = marks.dots.includes(i);
      const state = holes[i]
        ? t('games.stitches.occupied')
        : marked
          ? t('games.stitches.excluded')
          : t('games.stitches.empty');
      return (
        <button
          type='button'
          className='stitches-cell'
          key={i}
          ref={(node) => {
            cells.current[i] = node;
          }}
          data-cell={i}
          data-region={patch}
          data-conflict={conflicts.has(i)}
          data-dot={marked}
          style={{ '--swatch': swatches[patch % swatches.length] }}
          aria-label={t('games.stitches.cell', {
            row: r + 1,
            col: c + 1,
            patch: patch + 1,
            state,
          })}
          aria-pressed={selected === i}
          aria-invalid={conflicts.has(i)}
          disabled={locked}
          tabIndex={cursor === i ? 0 : -1}
          onFocus={() => setCursor(i)}
          onKeyDown={(event) => onKey(event, i)}
          onClick={() => choose(i)}
          onContextMenu={(event) => {
            event.preventDefault();
            dot(i);
          }}
        />
      );
    }),
  );
  return (
    <>
      <div className='stitches-scroll' ref={host}>
        <div
          className='stitches-cloth'
          style={{ '--n': n, '--min': preview ? '0px' : 44 * n + 44 + 'px' }}
          data-preview={preview}
        >
          <div className='stitches-columns'>
            {colCounts.map((target, i) => (
              <Badge
                axis='column'
                key={i}
                index={i}
                count={cols[i]}
                target={target}
              />
            ))}
          </div>
          <div className='stitches-rows'>
            {rowCounts.map((target, i) => (
              <Badge
                axis='row'
                key={i}
                index={i}
                count={rows[i]}
                target={target}
              />
            ))}
          </div>
          <div
            className='stitches-board'
            role='group'
            aria-label={t('games.stitches.board', { size: n })}
          >
            {buttons}
            <svg
              aria-hidden='true'
              viewBox={`0 0 ${n * 48} ${n * 48}`}
              fill='none'
            >
              <defs>
                <linearGradient
                  id={id}
                  gradientUnits='userSpaceOnUse'
                  x1='0'
                  y1='-6'
                  x2='0'
                  y2='3'
                >
                  <stop stopColor='#ad3d1f' />
                  <stop offset='.28' stopColor='#ffa43e' />
                  <stop offset='.56' stopColor='#f16629' />
                  <stop offset='1' stopColor='#99271d' />
                </linearGradient>
              </defs>
              {seams}
              <g strokeLinecap='round'>
                {marks.stitches.map((edge, i) => (
                  <Thread
                    key={i}
                    id={id}
                    edge={edge}
                    bad={
                      conflicts.has(edge[0] * n + edge[1]) ||
                      conflicts.has(edge[2] * n + edge[3])
                    }
                  />
                ))}
              </g>
            </svg>
          </div>
        </div>
      </div>
      <div className='stitches-modes'>
        {!disabled && (
          <button
            type='button'
            disabled={preview}
            aria-pressed={markMode}
            onClick={() => {
              select(null);
              setMarkMode(!markMode);
            }}
          >
            <CircleDot size={16} />
            {t('games.stitches.markMode')}
          </button>
        )}
        {narrow && (
          <button type='button' onClick={() => setPreview(!preview)}>
            {preview ? <ZoomIn size={16} /> : <ZoomOut size={16} />}
            {preview ? t('games.stitches.back') : t('games.stitches.overview')}
          </button>
        )}
      </div>
    </>
  );
}

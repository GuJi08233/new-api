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
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const STEP = 48,
  RIM = 36;
const turns = { 3: 0, 6: 90, 12: 180, 9: 270 };
const angles = { N: 0, E: 90, S: 180, W: 270 };

function Rails({ d }) {
  return (
    <g fill='none'>
      <path d={d} stroke='#44352b' strokeWidth='5.6' />
      <path d={d} stroke='#99a7a6' strokeWidth='3.6' />
      <path d={d} stroke='#fffef4' strokeWidth='1.6' />
    </g>
  );
}

// The inner and outer rails share a center at the corner of a tile.
// Their tangents and spacing match the two rails of the adjoining tile.
const RailPieces = React.memo(function RailPieces({ uid }) {
  return (
    <>
      <g id={uid + 'half'}>
        <path
          d='M-14 -20H14M-14 -12H14M-14 -4H14'
          stroke='#69422b'
          strokeWidth='6'
        />
        <path
          d='M-13 -21H13M-13 -13H13M-13 -5H13'
          stroke='#c5884c'
          strokeWidth='3'
        />
        <Rails d='M-7 -24.2V.2M7 -24.2V.2' />
      </g>
      <g id={uid + 'bend'}>
        {[0, 1, 2, 3, 4].map((i) => (
          <g key={i} transform={`rotate(${-9 - i * 18} 24 -24)`}>
            <rect x='-14' y='-27' width='28' height='6' rx='1' fill='#69422b' />
            <path d='M-13 -25H13' stroke='#c5884c' strokeWidth='3' />
          </g>
        ))}
        <Rails d='M-7 -24.2V-24A31 31 0 0 0 24 7H24.2M7 -24.2V-24A17 17 0 0 0 24 -7H24.2' />
      </g>
      <g id={uid + 'rivet'}>
        <circle r='8.5' fill='#54361e' stroke='#ffe6a1' strokeWidth='1.6' />
        <path
          d='M-3 0v-2a3 3 0 0 1 6 0v2'
          fill='none'
          stroke='#ffda82'
          strokeWidth='1.8'
        />
        <rect x='-4.5' y='-1' width='9' height='6' rx='1' fill='#ffda82' />
        <circle cy='1.5' r='1.2' fill='#54361e' />
      </g>
    </>
  );
});

function Track({ mask, uid }) {
  if (Object.hasOwn(turns, mask))
    return (
      <use href={'#' + uid + 'bend'} transform={`rotate(${turns[mask]})`} />
    );
  return [1, 2, 4, 8].map((bit, i) =>
    mask & bit ? (
      <use
        key={bit}
        href={'#' + uid + 'half'}
        transform={`rotate(${90 * i})`}
      />
    ) : null,
  );
}

function Station({ station, name, uid, paired }) {
  const { row, col, side } = station;
  const sign = paired
    ? side === 'E'
      ? 'translate(0 -11) scale(.65)'
      : 'translate(-11 0) scale(.65)'
    : '';
  return (
    <g
      data-station={name}
      transform={`translate(${col * STEP + 24} ${row * STEP + 24}) rotate(${angles[side]})`}
    >
      <use href={'#' + uid + 'half'} transform='translate(0 -24)' />
      <g transform={`translate(0 -42) rotate(${-angles[side]}) ${sign}`}>
        <rect
          x='-16'
          y='-14'
          width='32'
          height='28'
          rx='6'
          fill={name === 'A' ? '#116157' : '#aa4028'}
          stroke='#ffdf94'
          strokeWidth='2'
        />
        <text
          y='8'
          fontSize='22'
          fontWeight='900'
          textAnchor='middle'
          fill='#fffcda'
        >
          {name}
        </text>
        <path d='M-14 0h2M12 0h2' stroke='#ffe49b' strokeWidth='3' />
      </g>
    </g>
  );
}

function Clue({ x, y, value, target, paired }) {
  const state = value === target ? 'good' : value > target ? 'bad' : 'open';
  return (
    <g
      transform={`translate(${x} ${y}) scale(${paired ? 0.65 : 1})`}
      data-state={state}
      data-clue={target}
    >
      <title>
        {value} / {target}
      </title>
      <rect
        x='-15'
        y='-16'
        width='30'
        height='32'
        rx='7'
        stroke='#462d1b'
        fill={
          state === 'good' ? '#167052' : state === 'bad' ? '#b02d2a' : '#ffcf73'
        }
      />
      <text
        y='5'
        fontSize='20'
        fontWeight='800'
        textAnchor='middle'
        fill={state === 'open' ? '#633818' : '#fffde8'}
      >
        {target}
      </text>
      <path d='M-10 10H10' stroke='#391f14' opacity='.35' strokeWidth='3' />
      <path
        d={`M-10 10h${target ? 20 * Math.min(value / target, 1) : 20}`}
        stroke={state === 'open' ? '#8e520b' : '#fffde8'}
        strokeWidth='3'
      />
    </g>
  );
}

// Hit testing uses SVG coordinates even in a narrow, paged view.
function hit(event, n, first, span) {
  const bounds = event.currentTarget.getBoundingClientRect();
  const x =
    first +
    (((event.clientX - bounds.left) * (span * STEP + 2 * RIM)) / bounds.width -
      RIM) /
      STEP;
  const y =
    (((event.clientY - bounds.top) * (n * STEP + 2 * RIM)) / bounds.height -
      RIM) /
    STEP;
  if (!(x >= first && x < first + span && y >= 0 && y < n)) return null;
  const r = Math.floor(y),
    c = Math.floor(x),
    i = r * n + c;
  const dx = x - c - 0.5,
    dy = y - r - 0.5;
  let edge = null;
  if (
    Math.abs(dx) > 0.27 &&
    Math.abs(dy) < 0.34 &&
    c + Math.sign(dx) >= 0 &&
    c + Math.sign(dx) < n
  )
    edge = [i, i + Math.sign(dx)];
  else if (
    Math.abs(dy) > 0.27 &&
    Math.abs(dx) < 0.34 &&
    r + Math.sign(dy) >= 0 &&
    r + Math.sign(dy) < n
  )
    edge = [i, i + n * Math.sign(dy)];
  return { i, edge };
}

export function composing(event) {
  return (
    event.isComposing ||
    event.nativeEvent?.isComposing ||
    event.keyCode === 229 ||
    event.nativeEvent?.keyCode === 229
  );
}

export default function Board({
  boardRef,
  puzzle,
  marks,
  analysis,
  disabled,
  cross,
  preview,
  onEdit,
}) {
  const { t } = useTranslation();
  const uid = useId().replace(/:/g, '');
  const { size: n, rowClues, colClues, start, end, givens } = puzzle;
  const { rows, cols, masks, conflicts } = analysis;
  const [cursor, setCursor] = useState(0);
  const [selected, setSelected] = useState(null);
  const [armed, setArmed] = useState(null);
  const [columns, setColumns] = useState(n);
  const [offset, setOffset] = useState(0);
  const drag = useRef(null);
  const wrap = useRef(null);
  const cursorTile = useRef(null);
  const navigating = useRef(false);
  const mode = cross ? 2 : 1;
  const row = Math.floor(cursor / n),
    col = cursor % n;
  const span = preview ? n : columns,
    first = Math.min(offset, n - span),
    last = first + span;
  const pan = span - 1;
  useLayoutEffect(() => {
    if (!wrap.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      setColumns(
        Math.min(
          n,
          Math.max(
            2,
            Math.floor(entry.contentRect.width / 44 - (2 * RIM) / STEP),
          ),
        ),
      );
    });
    observer.observe(wrap.current);
    return () => observer.disconnect();
  }, [n]);
  useLayoutEffect(() => {
    drag.current = null;
    setSelected(null);
    setArmed(null);
  }, [disabled, mode, first, span]);
  useLayoutEffect(() => {
    // The visible columns can change on rotation as well as navigation.
    // Scroll only after the new page has actually mounted the target cell.
    if (col < first || col >= last) {
      setOffset(col < first ? col : col - span + 1);
      return;
    }
    if (!navigating.current) return;
    navigating.current = false;
    cursorTile.current?.scrollIntoView?.({
      inline: 'nearest',
      block: 'nearest',
    });
  }, [row, col, first, last, span]);

  const down = (event) => {
    if (
      disabled ||
      event.button !== 0 ||
      event.isPrimary === false ||
      drag.current
    )
      return;
    const spot = hit(event, n, first, span);
    if (!spot) return;
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = {
      id: event.pointerId,
      last: spot.i,
      edge: spot.edge,
      stroke: new Set(),
    };
    setCursor(spot.i);
    setArmed(null);
  };
  const move = (event) => {
    const line = drag.current;
    if (!line || disabled || event.pointerId !== line.id) return;
    const spot = hit(event, n, first, span);
    if (!spot || spot.i === line.last) return;
    const diff = spot.i - line.last;
    if (diff % n && Math.floor(spot.i / n) !== Math.floor(line.last / n))
      return;
    const step = Math.sign(diff) * (diff % n ? 1 : n);
    while (line.last !== spot.i) {
      const a = line.last,
        b = a + step,
        key = Math.min(a, b) * n * n + Math.max(a, b);
      if (!line.stroke.has(key)) {
        line.stroke.add(key);
        onEdit({ a, b, mode, stroke: line.stroke });
      }
      line.last = b;
    }
    setSelected(null);
    setCursor(spot.i);
  };
  const up = (event) => {
    const line = drag.current;
    if (!line || event.pointerId !== line.id) return;
    move(event);
    drag.current = null;
    if (disabled || line.stroke.size) return;
    const release = hit(event, n, first, span);
    if (release?.i !== line.last) return;
    const i = line.last;
    if (line.edge) {
      if (release.edge?.[1] !== line.edge[1]) return;
      setSelected(null);
      onEdit({ a: line.edge[0], b: line.edge[1], mode });
      return;
    }
    if (
      selected !== null &&
      Math.abs(Math.floor(selected / n) - Math.floor(i / n)) +
        Math.abs((selected % n) - (i % n)) ===
        1
    )
      onEdit({ a: selected, b: i, mode });
    setSelected(selected === i ? null : i);
  };
  const cancel = (event) => {
    if (drag.current?.id === event.pointerId) drag.current = null;
  };
  const keyDown = (event) => {
    if (
      disabled ||
      drag.current ||
      composing(event) ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    const key = event.key.toLowerCase();
    if (key === 'backspace') {
      event.preventDefault();
      setSelected(null);
      setArmed(null);
      onEdit({ type: 'undo' });
      return;
    }
    if (['enter', ' ', 'x', 'escape'].includes(key)) {
      event.preventDefault();
      setSelected(null);
      setArmed(key === 'escape' || armed ? null : key === 'x' ? 2 : mode);
      return;
    }
    const dirs = {
      arrowleft: -1,
      arrowright: 1,
      arrowup: -n,
      arrowdown: n,
      a: -1,
      d: 1,
      w: -n,
      s: n,
    };
    if (!Object.hasOwn(dirs, key)) return;
    event.preventDefault();
    const step = dirs[key],
      next = cursor + step;
    if (
      next < 0 ||
      next >= n * n ||
      (step === -1 && cursor % n === 0) ||
      (step === 1 && cursor % n === n - 1)
    )
      return;
    if (event.shiftKey || armed || key.length === 1)
      onEdit({ a: cursor, b: next, mode: armed || mode });
    setSelected(null);
    setArmed(null);
    navigating.current = true;
    setCursor(next);
  };
  const tiles = [],
    clues = [],
    crosses = [];
  const stations = [start, end];
  // Opposite ports can share a row or column. Give the exit sign and
  // its count separate positions even when both rims are occupied.
  const pairedRow =
    span === n &&
    start.row === end.row &&
    stations.every((s) => s.side === 'W' || s.side === 'E');
  const pairedCol =
    start.col === end.col &&
    stations.every((s) => s.side === 'N' || s.side === 'S');
  for (let r = 0; r < n; r++) {
    const splitRow = pairedRow && r === start.row;
    const west =
      first === 0 && stations.some((s) => s.side === 'W' && s.row === r);
    clues.push(
      <Clue
        key={'r' + r}
        x={west ? last * STEP + 18 : first * STEP - 18}
        y={r * STEP + (splitRow ? 35 : 24)}
        paired={splitRow}
        value={rows[r]}
        target={rowClues[r]}
      />,
    );
    for (let c = first; c < last; c++) {
      const i = r * n + c,
        x = c * STEP + 24,
        y = r * STEP + 24;
      if (!r) {
        const splitCol = pairedCol && c === start.col;
        const north = stations.some((s) => s.side === 'N' && s.col === c);
        clues.push(
          <Clue
            key={'c' + c}
            x={x + (splitCol ? 11 : 0)}
            paired={splitCol}
            y={north ? n * STEP + 18 : -18}
            value={cols[c]}
            target={colClues[c]}
          />,
        );
      }
      const fixed = givens.some((g) => g.row === r && g.col === c);
      const bad = conflicts.has(i);
      if (marks.hLinks[r][c] === 2)
        crosses.push(`M${x + 18} ${y - 6}l12 12m0 -12l-12 12`);
      if (marks.vLinks[r]?.[c] === 2)
        crosses.push(`M${x - 6} ${y + 18}l12 12m0 -12l-12 12`);
      tiles.push(
        <g
          key={i}
          ref={cursor === i ? cursorTile : null}
          data-cell={i}
          data-fixed={fixed || undefined}
          data-conflict={bad || undefined}
          transform={`translate(${x} ${y})`}
        >
          <rect x='-24' y='-24' width='48' height='48' fill='transparent' />
          {(bad || fixed) && (
            <rect
              x='-22'
              y='-22'
              width='44'
              height='44'
              rx='4'
              fill={bad ? '#ffceba' : '#ffe19a'}
              stroke={bad ? '#c22e22' : '#a97228'}
              strokeWidth='2'
            />
          )}
          {masks[i] !== 0 && <Track mask={masks[i]} uid={uid} />}
          {bad && (
            <circle r='5' fill='#c5281e' stroke='#fff1c9' strokeWidth='1.8' />
          )}
          {fixed && <use href={'#' + uid + 'rivet'} x='-14' y='-14' />}
          {!disabled && (selected === i || cursor === i) && (
            <rect
              className={selected === i || armed ? '' : 'tracks-cursor'}
              x='-21'
              y='-21'
              width='42'
              height='42'
              rx='5'
              stroke='#0066a2'
              strokeWidth='3.5'
              strokeDasharray={selected === i || armed ? undefined : '5 3'}
              fill='none'
            />
          )}
        </g>,
      );
    }
  }
  const label =
    t('games.tracks.cell', { row: row + 1, col: col + 1 }) +
    ' · ' +
    rows[row] +
    '/' +
    rowClues[row] +
    ' · ' +
    cols[col] +
    '/' +
    colClues[col];
  const shift = (delta) => {
    const next = Math.max(0, Math.min(n - span, first + delta));
    if (!disabled) boardRef.current?.focus({ preventScroll: true });
    setOffset(next);
    setCursor(row * n + Math.max(next, Math.min(next + span - 1, col)));
  };
  return (
    <div className='tracks-map' ref={wrap}>
      <svg
        ref={boardRef}
        className='tracks-board'
        role='application'
        tabIndex={disabled ? -1 : 0}
        viewBox={`${first * STEP - RIM} ${-RIM} ${span * STEP + 2 * RIM} ${n * STEP + 2 * RIM}`}
        aria-label={t('games.tracks.board', { size: n }) + ' · ' + label}
        aria-disabled={disabled}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onContextMenu={(event) => {
          event.preventDefault();
          if (
            disabled ||
            drag.current ||
            event.isPrimary === false ||
            event.nativeEvent?.pointerType === 'touch'
          )
            return;
          const edge = hit(event, n, first, span)?.edge;
          if (!edge) return;
          event.currentTarget.focus({ preventScroll: true });
          setSelected(null);
          setCursor(edge[0]);
          setArmed(null);
          onEdit({ a: edge[0], b: edge[1], mode: 2 });
        }}
        onKeyDown={keyDown}
        onBlur={() => {
          drag.current = null;
          setSelected(null);
          setArmed(null);
        }}
      >
        <defs>
          <RailPieces uid={uid} />
          <linearGradient id={uid + 'turf'} x2='.35' y2='1'>
            <stop stopColor='#fff5d7' />
            <stop offset='1' stopColor='#d6d6a8' />
          </linearGradient>
          <pattern
            id={uid + 'field'}
            width={STEP}
            height={STEP}
            patternUnits='userSpaceOnUse'
          >
            <rect width='48' height='48' fill='#a9a580' />
            <rect
              x='1'
              y='1'
              width='46'
              height='46'
              rx='4'
              fill={`url(#${uid}turf)`}
            />
            <path
              d='M3 43V6Q3 3 6 3H42'
              fill='none'
              stroke='#fffbe5'
              strokeWidth='1.5'
            />
            <circle cx='24' cy='24' r='2.2' fill='#aba782' />
          </pattern>
        </defs>
        <rect
          x={first * STEP}
          width={span * STEP}
          height={n * STEP}
          fill={`url(#${uid}field)`}
        />
        {tiles}
        <path
          d={crosses.join('')}
          stroke='#753621'
          strokeWidth='4'
          strokeLinecap='round'
        />
        {clues}
        {stations.map(
          (s, i) =>
            s.col >= first &&
            s.col < last && (
              <Station
                key={i}
                paired={
                  (pairedRow && s.side === 'E') || (pairedCol && s.side === 'S')
                }
                station={s}
                name={i ? 'B' : 'A'}
                uid={uid}
              />
            ),
        )}
      </svg>
      {span < n && (
        <div className='tracks-pan'>
          <button type='button' disabled={!first} onClick={() => shift(-pan)}>
            <ArrowLeft size={16} />
            {t('games.tracks.left')}
          </button>
          <span>
            {first + 1}–{last} / {n}
          </span>
          <button
            type='button'
            disabled={last === n}
            onClick={() => shift(pan)}
          >
            {t('games.tracks.right')}
            <ArrowRight size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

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

import React, {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { edgeValue } from './engine';
import { useTranslation } from 'react-i18next';

// Centers of perpendicular targets are 32√2 px apart. Each rotated
// 44 px square fits without overlapping another one.
const STEP = 64;
const HALF = STEP / 2;
const directions = {
  w: [0, -1],
  a: [-1, 0],
  s: [0, 1],
  d: [1, 0],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export function isComposing(event) {
  return (
    event.isComposing ||
    event.nativeEvent?.isComposing ||
    event.keyCode === 229 ||
    event.nativeEvent?.keyCode === 229
  );
}

export function nextEdge(point, key, n) {
  const [dx, dy] = directions[key];
  const { x, y } = point;
  // Moving across the edge pivots at opposite ends for opposite keys.
  // This makes border edges reachable in both orientations.
  const next = dx
    ? { x: x + dx * (x % 2 ? 2 : 1), y: y - dx * (y % 2) }
    : { x: x - dy * (x % 2), y: y + dy * (y % 2 ? 2 : 1) };
  const limit = 2 * (n - 1);
  return next.x < 0 || next.y < 0 || next.x > limit || next.y > limit
    ? point
    : next;
}

// Keep BOTH endpoints inside the viewport, including on resize.
export function visibleOrigin(origin, selection, span, n) {
  const start = (prev, value) =>
    Math.max(
      0,
      Math.ceil(value / 2) - span + 1,
      Math.min(prev, Math.floor(value / 2), n - span),
    );
  return { x: start(origin.x, selection.x), y: start(origin.y, selection.y) };
}

// Neighboring sections share at least one cell so no edge falls in a gap.
export function pageStart(current, direction, span, n) {
  if (!direction || span >= n) return current;
  const last = n - span;
  const steps = Math.ceil((n - 1) / (span - 1)) - 1;
  for (let i = 0; i <= steps; i++) {
    const index = direction > 0 ? i : steps - i;
    const next = Math.round((index * last) / steps);
    if ((next - current) * direction > 0) return next;
  }
  return current;
}

export function traceEdges(from, to) {
  if (from.x !== to.x && from.y !== to.y) {
    // Infer a missed corner only when a sample is one half-step from
    // the turn. Do not invent a path between distant diagonal samples.
    if (Math.abs(from.x - to.x) === 1) {
      if (from.x % 2) return traceEdges({ x: to.x, y: from.y }, to);
      return [...traceEdges(from, { x: from.x, y: to.y }), to];
    }
    if (Math.abs(from.y - to.y) === 1) {
      if (from.y % 2) return traceEdges({ x: from.x, y: to.y }, to);
      return [...traceEdges(from, { x: to.x, y: from.y }), to];
    }
    return [];
  }
  const points = [];
  const dx = Math.sign(to.x - from.x),
    dy = Math.sign(to.y - from.y);
  let { x, y } = from;
  while (x !== to.x || y !== to.y) {
    x += dx;
    y += dy;
    if ((x + y) % 2) points.push({ x, y });
  }
  return points;
}

export default function Board({
  puzzle,
  marks,
  analysis,
  disabled,
  overview,
  setOverview,
  onEdit,
}) {
  const { t } = useTranslation();
  const n = puzzle.size;
  // Give touching rooms different tints independently of their solution.
  const colors = useMemo(() => {
    const ids = puzzle.regions.flat();
    const palette = [];
    for (const id of new Set(ids)) {
      const adjacent = new Set();
      for (const [i, v] of ids.entries()) {
        if (v !== id) continue;
        const r = Math.floor(i / n),
          c = i % n;
        for (const other of [
          puzzle.regions[r - 1]?.[c],
          puzzle.regions[r + 1]?.[c],
          puzzle.regions[r][c - 1],
          puzzle.regions[r][c + 1],
        ])
          adjacent.add(palette[other]);
      }
      let tint = 0;
      while (adjacent.has(tint)) tint++;
      palette[id] = tint;
    }
    return palette;
  }, [puzzle.regions, n]);
  const cellLabels = useMemo(() => {
    const names = ['', t('games.moonsun.moon'), t('games.moonsun.sun')];
    return puzzle.regions.map((row, r) =>
      row.map((id, c) => {
        const room = t('games.moonsun.room', { id: id + 1 });
        const symbol = names[puzzle.symbols[r][c]];
        return symbol ? room + ' ' + symbol : room;
      }),
    );
  }, [puzzle, t]);
  const host = useRef(null);
  const active = useRef(null);
  const focusPending = useRef(true);
  const drag = useRef(null);
  const [crossTool, setCrossTool] = useState(false);
  const [span, setSpan] = useState(n);
  const [cursor, setCursor] = useState({ x: 1, y: 0 });
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const start = visibleOrigin(origin, cursor, span, n);
  const split = span < n;
  const zoomedOut = split && overview;
  const locked = disabled || zoomedOut;
  const offset = zoomedOut ? { x: 0, y: 0 } : start;
  const extent = (zoomedOut ? n : span) * STEP;

  const cancelStroke = useCallback(() => {
    const stroke = drag.current;
    drag.current = null;
    if (stroke?.board.hasPointerCapture?.(stroke.id))
      stroke.board.releasePointerCapture(stroke.id);
  }, []);
  useLayoutEffect(() => {
    const node = host.current;
    if (!node) return;
    let previousWidth = node.clientWidth;
    const measure = () => {
      if (node.clientWidth < previousWidth) cancelStroke();
      previousWidth = node.clientWidth;
      const width = Math.min(
        n,
        Math.max(2, Math.floor(node.clientWidth / STEP)),
      );
      if (width === n) {
        // The preview toggle disappears at full width. Keep keyboard
        // focus in the puzzle and do not reopen preview on the next shrink.
        if (node.querySelector('.moonsun-nav :focus'))
          focusPending.current = true;
        setOverview(false);
      }
      setSpan(width);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [n, setOverview, cancelStroke]);
  useLayoutEffect(() => {
    if (focusPending.current && !locked) {
      active.current?.focus({ preventScroll: !!drag.current });
      focusPending.current = false;
    }
  }, [cursor, locked, span]);
  // Layout or tool changes can end a stroke before the browser receives
  // pointerup. Release the browser's capture as well as the local brush.
  useLayoutEffect(() => cancelStroke, [cancelStroke, locked, span, crossTool]);

  const select = (point, focus = false) => {
    focusPending.current = focus;
    setCursor(point);
    setOrigin(visibleOrigin(start, point, span, n));
  };
  const pan = (dx, dy) => {
    cancelStroke();
    const x = pageStart(start.x, dx, span, n);
    const y = pageStart(start.y, dy, span, n);
    focusPending.current = true;
    setOrigin({ x, y });
    setCursor({
      x: cursor.x + 2 * (x - start.x),
      y: cursor.y + 2 * (y - start.y),
    });
  };
  const toggle = (point, mark) => {
    if (locked) return;
    select(point, true);
    const cross = mark === 2 || crossTool;
    onEdit({
      points: [point],
      tool: cross ? (edgeValue(marks, point) === 2 ? 0 : 2) : undefined,
    });
  };
  const onKey = (event, point) => {
    if (locked || drag.current || isComposing(event)) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (Object.hasOwn(directions, key)) {
      event.preventDefault();
      select(nextEdge(point, key, n), true);
    } else if (['Enter', ' ', 'x'].includes(key)) {
      event.preventDefault();
      if (!event.repeat) toggle(point, key === 'x' ? 2 : undefined);
    }
  };
  const position = (event, rect, base, span) => {
    const axis = (v, base, size) =>
      Math.max(
        0,
        Math.min(
          2 * span - 2,
          Math.round((v * 2 * span) / (size || span * STEP)) - 1,
        ),
      ) +
      base * 2;
    return {
      x: axis(event.clientX - rect.left, base.x, rect.width),
      y: axis(event.clientY - rect.top, base.y, rect.height),
    };
  };
  const beginStroke = (event) => {
    if (
      locked ||
      event.button !== 0 ||
      event.isPrimary === false ||
      drag.current
    )
      return;
    const board = event.currentTarget;
    const rect = board.getBoundingClientRect();
    const data = event.target.dataset;
    const edge =
      data.x !== undefined ? { x: Number(data.x), y: Number(data.y) } : null;
    const hit = position(event, rect, start, span);
    // Close to a cell center, wait for movement before choosing the first
    // segment. A simple tap still gets the full 44px target.
    const onVertex = hit.x % 2 === 0 && hit.y % 2 === 0;
    if (!onVertex && !edge) return;
    const point = onVertex ? hit : edge;
    board.setPointerCapture(event.pointerId);
    const stroke = Symbol();
    drag.current = {
      id: event.pointerId,
      board,
      hostWidth: host.current?.clientWidth,
      point,
      rect: {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      },
      base: start,
      span,
      stroke,
      tap: edge,
      first: onVertex ? null : edge,
    };
  };
  const draw = (event) => {
    const d = drag.current;
    if (!d || event.pointerId !== d.id || locked) return;
    const next = position(event, d.rect, d.base, d.span);
    if (next.x % 2 && next.y % 2) return;
    const points = traceEdges(d.point, next);
    // Moving from the middle of an edge to its endpoint crosses no
    // other midpoint, but still paints that edge instead of cycling it.
    const reachedEnd =
      d.first &&
      Math.abs(next.x - d.first.x) + Math.abs(next.y - d.first.y) === 1;
    d.point = next;
    if (!points.length && !reachedEnd) return;
    // Delay the initial click until we can distinguish a tap (cycle)
    // from a stroke (paint lines even across an existing cross).
    if (d.first) points.unshift(d.first);
    d.first = null;
    d.tap = null;
    select(points.at(-1), true);
    // The first edge determines the whole stroke, even after a turn.
    const brush = crossTool ? 2 : 1;
    d.tool ??= edgeValue(marks, points[0]) === brush ? 0 : brush;
    onEdit({ points, tool: d.tool, stroke: d.stroke });
  };

  const labels = [
    t('games.moonsun.empty'),
    t('games.moonsun.line'),
    t('games.moonsun.cross'),
  ];
  const buttons = [];
  // Batch each stroke style into one SVG path. Unselected offscreen
  // guides can be skipped, but connecting lines continue to the crop.
  const guides = [],
    rails = [],
    errors = [],
    crosses = [];
  for (const axis of ['hEdges', 'vEdges']) {
    const vertical = axis === 'vEdges';
    marks[axis].forEach((row, r) =>
      row.forEach((mark, c) => {
        const x = 2 * c + Number(!vertical),
          y = 2 * r + Number(vertical);
        const point = { x, y };
        const key = x + '-' + y;
        const cx = (x + 1) * HALF;
        const cy = (y + 1) * HALF;
        const left = cx - offset.x * STEP;
        const top = cy - offset.y * STEP;
        if (left < 0 || left > extent || top < 0 || top > extent) return;
        const segment = vertical
          ? `M${cx} ${cy - HALF}v${STEP}`
          : `M${cx - HALF} ${cy}h${STEP}`;
        const index = r * n + c;
        if (mark === 1) {
          rails.push(segment);
          if (
            analysis.premature ||
            analysis.conflicts.has(index) ||
            analysis.conflicts.has(index + (vertical ? n : 1))
          )
            errors.push(segment);
        }
        if (!left || left === extent || !top || top === extent) return;
        if (mark !== 1) guides.push(segment);
        if (mark === 2) crosses.push(`M${cx - 7} ${cy - 7}l14 14m0 -14l-14 14`);
        if (zoomedOut) return;
        const selected = cursor.x === x && cursor.y === y;
        const label = { row: r + 1, col: c + 1, state: labels[mark] };
        buttons.push(
          <button
            type='button'
            key={key}
            className='moonsun-edge'
            ref={selected ? active : null}
            tabIndex={selected ? 0 : -1}
            disabled={locked}
            data-x={x}
            data-y={y}
            data-mark={mark}
            style={{ left, top }}
            aria-label={[
              vertical
                ? t('games.moonsun.vertical', label)
                : t('games.moonsun.horizontal', label),
              cellLabels[r][c],
              cellLabels[r + Number(vertical)][c + Number(!vertical)],
            ].join(' · ')}
            onKeyDown={(event) => onKey(event, point)}
            onClick={(event) => {
              if (!event.detail && !drag.current) toggle(point);
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              if (!drag.current) toggle(point, 2);
            }}
          />,
        );
      }),
    );
  }
  const cells = [],
    clues = [],
    boundaries = [];
  const range = zoomedOut ? n : span;
  for (let r = offset.y; r < offset.y + range; r++) {
    for (let c = offset.x; c < offset.x + range; c++) {
      const v = r * n + c,
        id = puzzle.regions[r][c];
      const x = c * STEP,
        y = r * STEP;
      const symbol = puzzle.symbols[r][c];
      const bad = analysis.conflicts.has(v);
      const visited = analysis.neighbors[v].length > 0;
      const fill = analysis.badRooms.has(id)
        ? '#471d34'
        : ['#101d37', '#243356', '#102e43', '#30264b', '#182844'][
            colors[id] % 5
          ];
      cells.push(
        <rect
          key={v}
          x={x}
          y={y}
          width={STEP}
          height={STEP}
          fill={fill}
          stroke='#536581'
          strokeWidth='.7'
        />,
      );
      if (puzzle.regions[r - 1]?.[c] !== id) boundaries.push(`M${x} ${y}h64`);
      if (puzzle.regions[r][c - 1] !== id) boundaries.push(`M${x} ${y}v64`);
      if (c === offset.x + range - 1 && puzzle.regions[r][c + 1] !== id)
        boundaries.push(`M${x + STEP} ${y}v64`);
      if (r === offset.y + range - 1 && puzzle.regions[r + 1]?.[c] !== id)
        boundaries.push(`M${x} ${y + STEP}h64`);
      clues.push(
        <g
          key={v}
          transform={`translate(${x + HALF} ${y + HALF})`}
          data-symbol={symbol || undefined}
          data-region={id}
        >
          {symbol ? (
            <>
              <circle r='16' fill='#0a162e' />
              {symbol === 1 ? (
                <path
                  d='M-2 -11A11.2 11.2 0 1 0 11 3.5A11 11 0 0 1-2 -11Z'
                  fill='#c3e5ff'
                />
              ) : (
                <g stroke='#ffcb60' strokeWidth='2.5' strokeLinecap='round'>
                  <circle r='5.5' fill='#ffcb60' />
                  <path d='M0 -12v2.5M0 12V9.5M-12 0h2.5M12 0H9.5M-8.5 -8.5l1.8 1.8M8.5 8.5l-1.8-1.8M8.5 -8.5l-1.8 1.8M-8.5 8.5l1.8-1.8' />
                </g>
              )}
            </>
          ) : (
            <circle r='3' fill={visited ? '#a2ffe5' : '#9cafcc'} />
          )}
          {bad ? (
            <circle className='moonsun-bad' r={symbol ? 17 : 10} />
          ) : (
            symbol !== 0 &&
            visited && <circle className='moonsun-good' r='16' />
          )}
        </g>,
      );
    }
  }
  const track = rails.join('');
  const exclusions = crosses.join('');
  return (
    <div className='moonsun-frame' ref={host}>
      {split && (
        <div className='moonsun-nav'>
          <div>
            {[
              [ArrowLeft, -1, 0, t('games.moonsun.left')],
              [ArrowUp, 0, -1, t('games.moonsun.up')],
              [ArrowDown, 0, 1, t('games.moonsun.down')],
              [ArrowRight, 1, 0, t('games.moonsun.right')],
            ].map(([Icon, dx, dy, label]) => (
              <button
                type='button'
                key={label}
                aria-label={label}
                title={label}
                disabled={
                  zoomedOut ||
                  start.x + dx < 0 ||
                  start.y + dy < 0 ||
                  start.x + dx > n - span ||
                  start.y + dy > n - span
                }
                onClick={() => pan(dx, dy)}
              >
                <Icon size={19} />
              </button>
            ))}
            <button
              type='button'
              aria-label={
                zoomedOut
                  ? t('games.moonsun.back')
                  : t('games.moonsun.overview')
              }
              onClick={() => {
                focusPending.current = zoomedOut;
                setOverview(!zoomedOut);
              }}
            >
              {zoomedOut ? <ZoomIn size={19} /> : <ZoomOut size={19} />}
            </button>
          </div>
          <span aria-live='polite'>
            {zoomedOut
              ? t('games.moonsun.overview')
              : t('games.moonsun.range', {
                  rows: `${start.y + 1}–${start.y + span}`,
                  cols: `${start.x + 1}–${start.x + span}`,
                })}
          </span>
        </div>
      )}
      <div
        className='moonsun-board'
        role='group'
        aria-label={t('games.moonsun.board', { size: puzzle.size })}
        style={{ width: span * STEP }}
        onPointerDown={beginStroke}
        onPointerMove={draw}
        onLostPointerCapture={(event) => {
          if (drag.current?.id === event.pointerId) drag.current = null;
        }}
        onPointerUp={(event) => {
          const stroke = drag.current;
          if (!stroke || stroke.id !== event.pointerId) return;
          // A release can arrive before ResizeObserver reports the shrink.
          // Never map it onto an edge from the previous viewport.
          if (host.current && host.current.clientWidth < stroke.hostWidth)
            return cancelStroke();
          draw(event);
          if (stroke.tap) toggle(stroke.tap);
          cancelStroke();
        }}
        onPointerCancel={(event) => {
          if (drag.current?.id === event.pointerId) cancelStroke();
        }}
      >
        <svg
          viewBox={`${offset.x * STEP} ${offset.y * STEP} ${extent} ${extent}`}
          aria-hidden='true'
        >
          {cells}
          <path
            d={boundaries.join('')}
            stroke='#bac8ed'
            strokeWidth='3.5'
            fill='none'
          />
          <path d={guides.join('')} className='moonsun-guide' />
          <path d={track} className='moonsun-halo' />
          <path d={track} className='moonsun-rails' />
          <path d={track} className='moonsun-glint' />
          <path d={errors.join('')} className='moonsun-error-line' />
          {clues}
          <path d={exclusions} className='moonsun-cross-outline' />
          <path d={exclusions} className='moonsun-cross' />
        </svg>
        {buttons}
      </div>
      {!disabled && (
        <div className='moonsun-brush'>
          <button
            type='button'
            disabled={locked}
            aria-pressed={!crossTool}
            onClick={() => setCrossTool(false)}
          >
            <span aria-hidden='true'>━</span>
            {t('games.moonsun.drawTool')}
          </button>
          <button
            type='button'
            disabled={locked}
            aria-pressed={crossTool}
            onClick={() => setCrossTool(true)}
          >
            <span aria-hidden='true'>×</span>
            {t('games.moonsun.cross')}
          </button>
        </div>
      )}
    </div>
  );
}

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
  useId,
  useLayoutEffect,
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
  stopStroke,
  onEdit,
}) {
  const { t } = useTranslation();
  const n = puzzle.size;
  const labelsByCell = [];
  const states = {
    missing: t('games.reflectlink.unused'),
    satisfied: t('games.reflectlink.matched'),
    violated: t('games.reflectlink.mismatch'),
  };
  const mirrorNames = [
    '',
    t('games.reflectlink.ne'),
    t('games.reflectlink.nw'),
    t('games.reflectlink.se'),
    t('games.reflectlink.sw'),
  ];
  puzzle.mirrors.forEach((row, r) =>
    row.forEach((code, c) => {
      if (!code) return;
      const v = r * n + c;
      const clue = puzzle.clues[r][c];
      labelsByCell[v] = t('games.reflectlink.mirrorAt', {
        row: r + 1,
        col: c + 1,
        dir: mirrorNames[code],
        clue: clue === -1 ? t('games.reflectlink.unnumbered') : clue,
        state: states[analysis.status[v]],
      });
    }),
  );
  const uid = useId().replace(/:/g, '');
  const host = useRef(null);
  const active = useRef(null);
  const focusPending = useRef(true);
  const drag = useRef(null);
  const rightPointers = useRef(new Set());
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
    let lastWidth = node.clientWidth;
    const measure = () => {
      if (node.clientWidth < lastWidth) cancelStroke();
      lastWidth = node.clientWidth;
      const width = Math.min(
        n,
        Math.max(2, Math.floor(node.clientWidth / STEP)),
      );
      if (width === n) {
        // The preview toggle disappears at full width. Keep keyboard
        // focus in the puzzle and do not reopen preview on the next shrink.
        if (node.querySelector('.reflectlink-nav :focus'))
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
  useLayoutEffect(() => {
    if (stopStroke) stopStroke.current = cancelStroke;
    return () => {
      if (stopStroke) stopStroke.current = null;
      cancelStroke();
    };
  }, [cancelStroke, locked, span, crossTool, stopStroke]);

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
  const position = (event, { rect, start, span }) => {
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
      x: axis(event.clientX - rect.left, start.x, rect.width),
      y: axis(event.clientY - rect.top, start.y, rect.height),
    };
  };
  const beginStroke = (event) => {
    // Mouse and touch can each have a primary pointer. A right press
    // ignored during another device's stroke can still fire a menu later.
    const right = event.button === 2;
    if (drag.current) {
      if (right) rightPointers.current.add(event.pointerId);
      return;
    }
    if (locked || (event.button !== 0 && !right) || event.isPrimary === false)
      return;
    const board = event.currentTarget;
    const rect = board.getBoundingClientRect();
    const data = event.target.dataset;
    const edge =
      data.x !== undefined ? { x: Number(data.x), y: Number(data.y) } : null;
    const hit = position(event, { rect, start, span });
    // Close to a cell center, wait for movement before choosing the first
    // segment. A simple tap still gets the full 44px target.
    const onVertex = hit.x % 2 === 0 && hit.y % 2 === 0;
    if (!onVertex && !edge) return;
    const point = onVertex ? hit : edge;
    rightPointers.current.clear();
    if (right || event.buttons & 2) rightPointers.current.add(event.pointerId);
    event.preventDefault?.();
    try {
      board.setPointerCapture(event.pointerId);
    } catch {
      // A released pointer cannot safely start a drag.
      if (edge) toggle(edge, right ? 2 : undefined);
      return;
    }
    const stroke = Symbol();
    drag.current = {
      id: event.pointerId,
      button: event.button,
      brush: right || crossTool ? 2 : 1,
      board,
      point,
      rect,
      start,
      span,
      stroke,
      tap: edge,
      first: onVertex ? null : edge,
    };
  };
  const draw = (event, ending = false) => {
    const d = drag.current;
    if (!d || event.pointerId !== d.id || locked) return;
    // Pointer events report a chord's intermediate press/release as a move.
    // A context menu can arrive even after the final button was released.
    if (event.buttons & 2 || event.button === 2)
      rightPointers.current.add(d.id);
    if (
      ending
        ? event.button !== undefined && event.button !== d.button
        : event.buttons !== undefined &&
          !(event.buttons & (d.button === 2 ? 2 : 1))
    ) {
      cancelStroke();
      return;
    }
    if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY))
      return;
    const next = position(event, d);
    if (next.x % 2 && next.y % 2) return;
    const points = traceEdges(d.point, next);
    // An ambiguous diagonal is neither a tap nor a new stroke origin.
    if (!points.length && next.x !== d.point.x && next.y !== d.point.y) {
      cancelStroke();
      return;
    }
    // Moving from the middle of an edge to its endpoint crosses no
    // other midpoint, but still paints that edge instead of clearing it.
    const reachedEnd =
      d.first &&
      Math.abs(next.x - d.first.x) + Math.abs(next.y - d.first.y) === 1;
    d.point = next;
    if (!points.length && !reachedEnd) return;
    // Delay the initial click until we can distinguish a tap (toggle)
    // from a stroke (paint lines even across an existing cross).
    if (d.first) points.unshift(d.first);
    d.first = null;
    d.tap = null;
    select(points.at(-1), true);
    // The first edge determines the whole stroke, even after a turn.
    const brush = d.brush;
    d.tool ??= edgeValue(marks, points[0]) === brush ? 0 : brush;
    onEdit({ points, tool: d.tool, stroke: d.stroke });
  };

  const labels = [
    t('games.reflectlink.empty'),
    t('games.reflectlink.line'),
    t('games.reflectlink.cross'),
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
        const end = index + (vertical ? n : 1);
        if (mark === 1) {
          rails.push(segment);
          if (analysis.badEdges.has(index * 64 + end)) errors.push(segment);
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
            className='reflectlink-edge'
            ref={selected ? active : null}
            tabIndex={selected ? 0 : -1}
            disabled={locked}
            data-x={x}
            data-y={y}
            data-mark={mark}
            style={{ left, top }}
            aria-label={[
              vertical
                ? t('games.reflectlink.vertical', label)
                : t('games.reflectlink.horizontal', label),
              labelsByCell[index],
              labelsByCell[end],
            ]
              .filter(Boolean)
              .join(' · ')}
            onKeyDown={(event) => onKey(event, point)}
            onClick={(event) => {
              if (
                !event.detail &&
                !event.nativeEvent?.pointerType &&
                !drag.current
              )
                toggle(point);
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              const id = event.nativeEvent?.pointerId ?? event.pointerId;
              if (
                drag.current ||
                event.nativeEvent?.pointerType === 'touch' ||
                (rightPointers.current.size &&
                  (!id || id < 0 || rightPointers.current.has(id)))
              )
                return;
              toggle(point, 2);
            }}
          />,
        );
      }),
    );
  }
  const nodes = [];
  const range = zoomedOut ? n : span;

  for (let r = offset.y; r < offset.y + range; r++) {
    for (let c = offset.x; c < offset.x + range; c++) {
      const x = c * STEP + HALF,
        y = r * STEP + HALF;
      const v = r * n + c;
      const mirror = puzzle.mirrors[r][c];
      const clue = puzzle.clues[r][c];
      const problem = analysis.conflicts.has(v);
      if (!mirror) {
        const through =
          marks.hEdges[r][c - 1] === 1 &&
          marks.hEdges[r][c] === 1 &&
          marks.vEdges[r - 1]?.[c] === 1 &&
          marks.vEdges[r]?.[c] === 1;
        nodes.push(
          through ? (
            <g key={v} transform={`translate(${x} ${y})`} data-crossing={v}>
              <path d='M-11 0H11' stroke='#131c3c' strokeWidth='15' />
              <path
                d='M-12 0H12'
                stroke={problem ? '#ff99a3' : '#8ffbed'}
                strokeWidth='6'
              />
            </g>
          ) : (
            <circle
              key={v}
              cx={x}
              cy={y}
              r={problem ? 7 : 3.6}
              fill={problem ? '#ff99a3' : '#a5bfdb'}
              stroke='#111c39'
              strokeWidth='1.5'
            />
          ),
        );
        continue;
      }
      const sx = mirror % 2 ? 1 : -1,
        sy = mirror <= 2 ? 1 : -1;
      nodes.push(
        <g
          key={v}
          className='reflectlink-mirror'
          data-mirror={v}
          data-state={analysis.status[v]}
          transform={`translate(${x} ${y})`}
        >
          <g transform={`scale(${sx} ${sy})`}>
            <path
              d='M0 -23V-19M19 0H23'
              stroke={problem ? '#ff99a3' : '#ffdc83'}
              strokeWidth='5'
              strokeLinecap='round'
            />
            <path
              className='reflectlink-face'
              d='M-20 -20H20V20Z'
              strokeLinejoin='round'
            />
          </g>
          {problem && <circle r='28' className='reflectlink-warning' />}
          {clue !== -1 && (
            <text
              textAnchor='middle'
              x={sx * (clue > 9 ? 8 : 7)}
              y={clue > 9 ? -sy * 8 + 5 : -sy * 7 + 6}
              fontSize={clue > 9 ? 14 : 17}
            >
              {clue}
            </text>
          )}
        </g>,
      );
    }
  }
  const track = rails.join('');
  return (
    <div className='reflectlink-frame' ref={host}>
      {split && (
        <div className='reflectlink-nav'>
          <div>
            {[
              [ArrowLeft, -1, 0, t('games.reflectlink.left')],
              [ArrowUp, 0, -1, t('games.reflectlink.up')],
              [ArrowDown, 0, 1, t('games.reflectlink.down')],
              [ArrowRight, 1, 0, t('games.reflectlink.right')],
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
                  ? t('games.reflectlink.back')
                  : t('games.reflectlink.overview')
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
              ? t('games.reflectlink.overview')
              : t('games.reflectlink.range', {
                  rows: `${start.y + 1}–${start.y + span}`,
                  cols: `${start.x + 1}–${start.x + span}`,
                })}
          </span>
        </div>
      )}
      <div
        className='reflectlink-board'
        data-overview={zoomedOut}
        role='group'
        aria-label={t('games.reflectlink.board', { size: puzzle.size })}
        style={{ width: span * STEP }}
        onPointerDown={beginStroke}
        onPointerMove={draw}
        onContextMenu={(event) => event.preventDefault()}
        onLostPointerCapture={(event) => {
          if (drag.current?.id === event.pointerId) drag.current = null;
        }}
        onPointerUp={(event) => {
          if (drag.current?.id === event.pointerId) {
            draw(event, true);
            const d = drag.current;
            if (d?.tap) toggle(d.tap, d.brush === 2 ? 2 : undefined);
            cancelStroke();
          }
        }}
        onPointerCancel={(event) => {
          if (drag.current?.id === event.pointerId) cancelStroke();
        }}
      >
        <svg
          viewBox={`${offset.x * STEP} ${offset.y * STEP} ${extent} ${extent}`}
          aria-hidden='true'
        >
          <defs>
            <pattern
              id={uid + 'grid'}
              width={STEP}
              height={STEP}
              patternUnits='userSpaceOnUse'
            >
              <path
                d='M64 0H0V64'
                stroke='#9abfff44'
                strokeWidth='1.5'
                fill='none'
              />
            </pattern>
            <linearGradient
              id={uid + 'light'}
              gradientUnits='userSpaceOnUse'
              x2={n * STEP}
              y2={n * STEP}
            >
              <stop stopColor='#a7f3ff' />
              <stop offset='.48' stopColor='#f2feff' />
              <stop offset='1' stopColor='#70ffd8' />
            </linearGradient>
          </defs>
          <rect width={n * STEP} height={n * STEP} fill={`url(#${uid}grid)`} />
          <path d={guides.join('')} className='reflectlink-guide' />
          <path d={track} className='reflectlink-halo' />
          <path d={track} className='reflectlink-rails' />
          <path
            d={track}
            className='reflectlink-glint'
            stroke={`url(#${uid}light)`}
          />
          <path d={errors.join('')} className='reflectlink-error-line' />
          {nodes}
          <path d={crosses.join('')} className='reflectlink-cross' />
        </svg>
        {buttons}
      </div>
      {!disabled && (
        <div className='reflectlink-brush'>
          <button
            type='button'
            disabled={locked}
            aria-pressed={!crossTool}
            onClick={() => setCrossTool(false)}
          >
            <span aria-hidden='true'>━</span>
            {t('games.reflectlink.drawTool')}
          </button>
          <button
            type='button'
            disabled={locked}
            aria-pressed={crossTool}
            onClick={() => setCrossTool(true)}
          >
            <span aria-hidden='true'>×</span>
            {t('games.reflectlink.cross')}
          </button>
        </div>
      )}
    </div>
  );
}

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
import { edgeKey, edgeValue } from './engine';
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
  stroke,
  disabled,
  overview,
  setOverview,
  onEdit,
}) {
  const { t } = useTranslation();
  const n = puzzle.size;
  const labelsAt = useMemo(() => {
    const labels = new Map();
    puzzle.clues.forEach((cells, row) =>
      cells.forEach((value, col) => {
        if (value)
          labels.set(
            2 * col + '-' + 2 * row,
            t('games.kuroshiro.clueAt', {
              row: row + 1,
              col: col + 1,
              value:
                value === 1
                  ? t('games.kuroshiro.white')
                  : t('games.kuroshiro.black'),
            }),
          );
      }),
    );
    return labels;
  }, [puzzle.clues, t]);
  const host = useRef(null);
  const active = useRef(null);
  const focusPending = useRef(true);
  const drag = useRef(null);
  const rightStroke = useRef(false);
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

  useLayoutEffect(() => {
    const node = host.current;
    if (!node) return;
    const measure = () => {
      const width = Math.min(
        n,
        Math.max(2, Math.floor(node.clientWidth / STEP)),
      );
      if (width === n) {
        // The preview toggle disappears at full width. Keep keyboard
        // focus in the puzzle and do not reopen preview on the next shrink.
        if (node.querySelector('.kuroshiro-nav :focus'))
          focusPending.current = true;
        setOverview(false);
      }
      setSpan(width);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [n, setOverview]);
  useLayoutEffect(() => {
    if (focusPending.current && !locked) {
      active.current?.focus({ preventScroll: !!drag.current });
      focusPending.current = false;
    }
  }, [cursor, locked, span]);
  const cancelStroke = useCallback(() => {
    const stroke = drag.current;
    drag.current = null;
    try {
      if (stroke && stroke.board.hasPointerCapture?.(stroke.id) !== false)
        stroke.board.releasePointerCapture?.(stroke.id);
    } catch {
      // The browser may have already revoked this pointer.
    }
  }, []);
  // Layout or tool changes can end a stroke before the browser receives
  // pointerup. Release the browser's capture as well as the local brush.
  useLayoutEffect(() => cancelStroke, [cancelStroke, locked, span, crossTool]);

  // Undo, redo and reset replace the marks outside the active stroke.
  useLayoutEffect(() => {
    if (drag.current && stroke !== drag.current.stroke) cancelStroke();
  }, [marks, stroke, cancelStroke]);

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
    if (isComposing(event)) {
      // Native Enter and Space on buttons also produce a click.
      if (event.key === 'Enter' || event.key === ' ') event.preventDefault();
      return;
    }
    if (locked || drag.current) return;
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
  const position = (event, rect, base = start) => {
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
      (event.button !== 0 && event.button !== 2) ||
      event.isPrimary === false ||
      drag.current
    )
      return;
    rightStroke.current = event.button === 2;
    const board = event.currentTarget;
    const rect = board.getBoundingClientRect();
    const data = event.target.dataset ?? {};
    const edge =
      data.x !== undefined ? { x: Number(data.x), y: Number(data.y) } : null;
    const hit = position(event, rect);
    // Close to a vertex, wait for movement before choosing the first
    // segment. A simple tap still gets the full 44px target.
    const onVertex = hit.x % 2 === 0 && hit.y % 2 === 0;
    if (!onVertex && !edge) return;
    const point = onVertex ? hit : edge;
    try {
      board.setPointerCapture(event.pointerId);
    } catch {
      // A canceled pointer may have disappeared before React dispatched it.
      return;
    }
    const stroke = Symbol();
    drag.current = {
      id: event.pointerId,
      button: event.button,
      buttons: event.button === 2 ? 2 : 1,
      brush: event.button === 2 || crossTool ? 2 : 1,
      board,
      point,
      rect,
      origin: start,
      stroke,
      tap: edge,
      first: onVertex ? null : edge,
    };
  };
  const draw = (event, releasing = false) => {
    const d = drag.current;
    if (!d || event.pointerId !== d.id || locked) return;
    // A chorded mouse release can produce pointermove instead of pointerup.
    if (!releasing && event.buttons != null && !(event.buttons & d.buttons)) {
      cancelStroke();
      return;
    }
    const next = position(event, d.rect, d.origin);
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
    const brush = d.brush;
    d.tool ??= edgeValue(marks, points[0]) === brush ? 0 : brush;
    onEdit({ points, tool: d.tool, stroke: d.stroke });
  };

  const labels = [
    t('games.kuroshiro.empty'),
    t('games.kuroshiro.line'),
    t('games.kuroshiro.cross'),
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
            analysis.badEdges.has(edgeKey(index, index + (vertical ? n : 1)))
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
            className='kuroshiro-edge'
            ref={selected ? active : null}
            tabIndex={selected ? 0 : -1}
            disabled={locked}
            data-x={x}
            data-y={y}
            data-mark={mark}
            style={{
              // Keep the rotated target inside the board while ResizeObserver
              // recalculates the visible section after a viewport change.
              left: `clamp(32px, ${(100 * left) / extent}%, 100% - 32px)`,
              top: `clamp(32px, ${(100 * top) / extent}%, 100% - 32px)`,
            }}
            aria-label={[
              vertical
                ? t('games.kuroshiro.vertical', label)
                : t('games.kuroshiro.horizontal', label),
              labelsAt.get(2 * c + '-' + 2 * r),
              labelsAt.get(
                2 * (c + Number(!vertical)) + '-' + 2 * (r + Number(vertical)),
              ),
            ]
              .filter(Boolean)
              .join(' · ')}
            onKeyDown={(event) => onKey(event, point)}
            onClick={(event) => {
              if (!event.detail && !drag.current) toggle(point);
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              if (
                rightStroke.current ||
                event.nativeEvent?.pointerType === 'touch'
              ) {
                rightStroke.current = false;
                return;
              }
              if (!drag.current) toggle(point, 2);
            }}
          />,
        );
      }),
    );
  }
  const vertices = [];
  const highlights = [];
  const range = zoomedOut ? n : span;
  for (let r = offset.y; r < offset.y + range; r++) {
    for (let c = offset.x; c < offset.x + range; c++) {
      const x = c * STEP + HALF,
        y = r * STEP + HALF;
      const index = r * n + c;
      const circle = puzzle.clues[r][c] !== 0;
      if (
        analysis.ends.has(index) ||
        (!circle && analysis.conflicts.has(index))
      ) {
        highlights.push(
          <circle
            className='kuroshiro-bad'
            key={index}
            cx={x}
            cy={y}
            r={circle ? 20 : 11}
          />,
        );
      }
      if (!circle)
        vertices.push(`M${x} ${y - 5}q1 4 5 5q-4 1 -5 5q-1 -4 -5 -5q4 -1 5 -5`);
    }
  }
  const track = rails.join('');
  return (
    <div className='kuroshiro-frame' ref={host}>
      {split && (
        <div className='kuroshiro-nav'>
          <div>
            {[
              [ArrowLeft, -1, 0, t('games.kuroshiro.left')],
              [ArrowUp, 0, -1, t('games.kuroshiro.up')],
              [ArrowDown, 0, 1, t('games.kuroshiro.down')],
              [ArrowRight, 1, 0, t('games.kuroshiro.right')],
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
                  ? t('games.kuroshiro.back')
                  : t('games.kuroshiro.overview')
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
              ? t('games.kuroshiro.overview')
              : t('games.kuroshiro.range', {
                  rows: `${start.y + 1}–${start.y + span}`,
                  cols: `${start.x + 1}–${start.x + span}`,
                })}
          </span>
        </div>
      )}
      <div
        className='kuroshiro-board'
        role='group'
        aria-label={t('games.kuroshiro.board', { size: puzzle.size })}
        style={{ width: span * STEP }}
        onContextMenu={(event) => event.preventDefault()}
        onPointerDown={beginStroke}
        onPointerMove={draw}
        onLostPointerCapture={(event) => {
          if (drag.current?.id === event.pointerId) drag.current = null;
        }}
        onPointerUp={(event) => {
          if (drag.current?.id === event.pointerId) {
            const d = drag.current;
            if (event.button != null && event.button !== d.button) {
              if (!(event.buttons & d.buttons)) cancelStroke();
              return;
            }
            draw(event, true);
            if (d.tap) toggle(d.tap, d.brush === 2 ? 2 : undefined);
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
          <path d={guides.join('')} className='kuroshiro-guide' />
          <path d={track} className='kuroshiro-halo' />
          <path d={track} className='kuroshiro-rails' />
          <path d={track} className='kuroshiro-glint' />
          <path d={errors.join('')} className='kuroshiro-error-line' />
          <path d={vertices.join('')} fill='#c3e5ef' />
          {highlights}
          {puzzle.clues.flatMap((cells, row) =>
            cells.map((value, col) => {
              if (!value) return null;
              if (
                row < offset.y ||
                col < offset.x ||
                row >= offset.y + range ||
                col >= offset.x + range
              )
                return null;
              const index = row * n + col;
              const state = analysis.status[index];
              return (
                <g
                  key={index}
                  data-clue={value}
                  data-state={state}
                  transform={`translate(${col * STEP + HALF} ${row * STEP + HALF})`}
                >
                  <circle
                    r='15'
                    fill={value === 1 ? '#fffef8' : '#080b12'}
                    stroke={value === 1 ? '#133b49' : '#f0f8ff'}
                    strokeWidth='2.5'
                  />
                  {state !== 'pending' && (
                    <circle
                      className={
                        state === 'violated'
                          ? 'kuroshiro-bad'
                          : 'kuroshiro-good'
                      }
                      r='20'
                    />
                  )}
                </g>
              );
            }),
          )}
          <path d={crosses.join('')} className='kuroshiro-cross' />
        </svg>
        {buttons}
      </div>
      {!disabled && (
        <div className='kuroshiro-brush'>
          <button
            type='button'
            disabled={locked}
            aria-pressed={!crossTool}
            onClick={() => setCrossTool(false)}
          >
            <span aria-hidden='true'>━</span>
            {t('games.kuroshiro.drawTool')}
          </button>
          <button
            type='button'
            disabled={locked}
            aria-pressed={crossTool}
            onClick={() => setCrossTool(true)}
          >
            <span aria-hidden='true'>×</span>
            {t('games.kuroshiro.cross')}
          </button>
        </div>
      )}
    </div>
  );
}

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
  useId,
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
import { useTranslation } from 'react-i18next';

// Centers of perpendicular targets are 32√2 px apart. Each rotated
// 44 px square fits without overlapping another one.
const STEP = 64;
const HALF = STEP / 2;
const directions = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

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
  // An odd fixed coordinate runs through cell centers. The parallel
  // edges it crosses don't form a continuous stroke.
  if ((from.x === to.x && from.x % 2) || (from.y === to.y && from.y % 2))
    return [];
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
  const n = puzzle.size + 1;
  const labelsByCell = useMemo(
    () =>
      puzzle.clues.map((row, r) =>
        row.map((value, c) =>
          value
            ? t('games.corral.clueAt', { row: r + 1, col: c + 1, value })
            : null,
        ),
      ),
    [puzzle.clues, t],
  );
  const uid = useId().replace(/:/g, '');
  const host = useRef(null);
  const active = useRef(null);
  const focusPending = useRef(true);
  const previousMarks = useRef(marks);
  const drag = useRef(null);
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
    if (!node || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const width = Math.min(
        n,
        Math.max(2, Math.floor(node.clientWidth / STEP)),
      );
      if (width === n) {
        // The preview toggle disappears at full width. Keep keyboard
        // focus in the puzzle and do not reopen preview on the next shrink.
        if (node.querySelector('.corral-nav :focus'))
          focusPending.current = true;
        setOverview(false);
      }
      setSpan(width);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [n, setOverview]);
  useLayoutEffect(() => {
    // Undo, redo and reset can disable the button that just took focus.
    // Return to the selected edge without moving the viewport in that case.
    const edited = previousMarks.current !== marks;
    previousMarks.current = marks;
    if ((focusPending.current || edited) && !locked) {
      active.current?.focus({ preventScroll: edited || !!drag.current });
      focusPending.current = false;
    }
  }, [cursor, locked, marks, span]);
  useLayoutEffect(() => {
    drag.current = null;
  }, [locked, span]);

  const select = (point, focus = false) => {
    focusPending.current = focus;
    setCursor(point);
    setOrigin(visibleOrigin(start, point, span, n));
  };
  const pan = (dx, dy) => {
    drag.current = null;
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
    onEdit({ points: [point], tool: mark });
  };
  const onKey = (event, point) => {
    if (locked || drag.current) return;
    const { key } = event;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (Object.hasOwn(directions, key)) {
      event.preventDefault();
      select(nextEdge(point, key, n), true);
    } else if (['Enter', ' ', 'x', 'X'].includes(key)) {
      event.preventDefault();
      if (!event.repeat)
        toggle(point, key.toLowerCase() === 'x' ? 2 : undefined);
    }
  };
  const position = (event, rect) => {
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
    if (locked || event.button !== 0 || drag.current) return;
    const board = event.currentTarget;
    const rect = board.getBoundingClientRect();
    const data = event.target.dataset;
    const edge =
      data.x !== undefined ? { x: Number(data.x), y: Number(data.y) } : null;
    const hit = position(event, rect);
    // Close to a vertex, wait for movement before choosing the first
    // segment. A simple tap still gets the full 44px target.
    const onVertex = hit.x % 2 === 0 && hit.y % 2 === 0;
    if (!onVertex && !edge) return;
    const point = onVertex ? hit : edge;
    board.setPointerCapture(event.pointerId);
    const stroke = Symbol();
    drag.current = {
      id: event.pointerId,
      point,
      rect,
      stroke,
      tap: edge,
      first: onVertex ? null : edge,
    };
  };
  const draw = (event) => {
    const d = drag.current;
    if (!d || event.pointerId !== d.id || locked) return;
    const next = position(event, d.rect);
    if (next.x % 2 && next.y % 2) return;
    if (next.x === d.point.x && next.y === d.point.y) return;
    const points = traceEdges(d.point, next);
    // Keep the last connected point when a sample skips an ambiguous turn.
    if (
      !points.length &&
      Math.abs(next.x - d.point.x) + Math.abs(next.y - d.point.y) > 1
    ) {
      d.tap = null;
      return;
    }
    d.point = next;
    // Moving from the middle of an edge to its endpoint crosses no
    // other midpoint, but still paints that edge instead of cycling it.
    if (!points.length && !d.first) return;
    // Delay the initial click until we can distinguish a tap (cycle)
    // from a stroke (paint lines even across an existing cross).
    if (d.first) points.unshift(d.first);
    d.first = null;
    d.tap = null;
    select(points.at(-1), true);
    onEdit({ points, tool: 1, stroke: d.stroke });
  };

  const labels = [
    t('games.corral.empty'),
    t('games.corral.line'),
    t('games.corral.cross'),
  ];
  const buttons = [];
  // Batch each stroke style into one SVG path. Unselected offscreen
  // guides can be skipped, but connecting lines continue to the crop.
  const guides = [],
    rails = [],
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
        if (mark === 1) rails.push(segment);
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
            className='corral-edge'
            ref={selected ? active : null}
            tabIndex={selected ? 0 : -1}
            disabled={locked}
            data-x={x}
            data-y={y}
            data-mark={mark}
            style={{ left, top }}
            aria-label={[
              vertical
                ? t('games.corral.vertical', label)
                : t('games.corral.horizontal', label),
              labelsByCell[r]?.[c],
              vertical ? labelsByCell[r]?.[c - 1] : labelsByCell[r - 1]?.[c],
            ]
              .filter(Boolean)
              .join(' · ')}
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
  const track = rails.join('');
  const pasture = [];
  const numbers = [];
  const posts = [];
  const faults = [];
  // A section spans one more vertex than cell. Exclude half-visible
  // numbers along the crop, while rails continue into the next section.
  const cells = (zoomedOut ? n : span) - 1;
  for (let r = offset.y; r < offset.y + cells; r++) {
    for (let c = offset.x; c < offset.x + cells; c++) {
      const x = (c + 1) * STEP,
        y = (r + 1) * STEP;
      if (analysis.inside[r][c])
        pasture.push(`M${x - HALF} ${y - HALF}h${STEP}v${STEP}h-${STEP}Z`);
      const clue = puzzle.clues[r][c];
      if (!clue) continue;
      const state = analysis.status[r][c];
      const good = state === 'satisfied';
      const bad = !good && state !== 'pending';
      const diff = analysis.visible[r][c] - clue;
      numbers.push(
        <g
          key={r + '-' + c}
          data-state={state}
          transform={`translate(${x} ${y})`}
        >
          <circle
            r='19'
            className={
              bad ? 'corral-bad' : good ? 'corral-good' : 'corral-given'
            }
          />
          <text
            className='corral-digit'
            fill={bad ? '#9a2530' : good ? '#066449' : '#382e1b'}
          >
            {clue}
          </text>
          {bad && (
            <g transform='translate(15 15)'>
              <rect
                x='-12'
                y='-8'
                width='24'
                height='16'
                rx='7'
                fill='#b3293c'
              />
              <text className='corral-delta'>
                {state === 'outside' ? '×' : diff > 0 ? '+' + diff : diff}
              </text>
            </g>
          )}
        </g>,
      );
    }
  }
  analysis.neighbors.forEach((neighbors, i) => {
    const x = (i % n) * STEP + HALF,
      y = Math.floor(i / n) * STEP + HALF;
    if (analysis.conflicts.has(i))
      faults.push(
        <circle
          key={i}
          cx={x}
          cy={y}
          r='10'
          fill='#bf3244'
          stroke='#fff3e6'
          strokeWidth='2'
        />,
      );
    else if (neighbors.length) posts.push(`M${x - 6} ${y - 6}h12v12h-12Z`);
  });
  return (
    <div className='corral-frame' ref={host}>
      {split && (
        <div className='corral-nav'>
          <div>
            {[
              [ArrowLeft, -1, 0, t('games.corral.left')],
              [ArrowUp, 0, -1, t('games.corral.up')],
              [ArrowDown, 0, 1, t('games.corral.down')],
              [ArrowRight, 1, 0, t('games.corral.right')],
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
                zoomedOut ? t('games.corral.back') : t('games.corral.overview')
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
              ? t('games.corral.overview')
              : t('games.corral.range', {
                  rows: `${start.y + 1}–${start.y + span - 1}`,
                  cols: `${start.x + 1}–${start.x + span - 1}`,
                })}
          </span>
        </div>
      )}
      <div
        className='corral-board'
        role='group'
        aria-label={t('games.corral.board', { size: puzzle.size })}
        style={{ width: span * STEP }}
        onPointerDown={beginStroke}
        onPointerMove={draw}
        onLostPointerCapture={(event) => {
          if (drag.current?.id === event.pointerId) drag.current = null;
        }}
        onPointerUp={(event) => {
          if (drag.current?.id === event.pointerId) {
            draw(event);
            if (drag.current.tap) toggle(drag.current.tap);
            drag.current = null;
          }
        }}
        onPointerCancel={(event) => {
          if (drag.current?.id === event.pointerId) drag.current = null;
        }}
      >
        <svg
          viewBox={`${offset.x * STEP} ${offset.y * STEP} ${extent} ${extent}`}
          aria-hidden='true'
        >
          <defs>
            <pattern
              id={uid + 'field'}
              width='64'
              height='64'
              patternUnits='userSpaceOnUse'
            >
              <circle r='3.5' cx='32' cy='32' fill='#8a8067' />
              <path
                d='M8 20l-2-5m2 5 3-7m0 7 2-2M49 47l-2-5m2 5 3-6'
                fill='none'
                stroke='#8d9c69'
                opacity='.28'
                strokeLinecap='round'
                strokeWidth='1.5'
              />
            </pattern>
          </defs>
          {analysis.closed && (
            <path
              className='corral-pasture'
              d={pasture.join('')}
              fill='#c9ebbc'
            />
          )}
          <rect width={n * STEP} height={n * STEP} fill={`url(#${uid}field)`} />
          <path d={guides.join('')} className='corral-guide' />
          <path d={track} className='corral-rails' />
          <path
            d={track}
            className='corral-wood'
            stroke={analysis.split ? '#db4250' : '#dc9955'}
          />
          <path d={track} className='corral-grain' />
          <path d={crosses.join('')} className='corral-cross' />
          <path
            d={posts.join('')}
            fill='#f0bc77'
            stroke='#70411c'
            strokeWidth='2.5'
            strokeLinejoin='round'
          />
          {faults}
          {numbers}
        </svg>
        {buttons}
      </div>
    </div>
  );
}

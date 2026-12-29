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
import { edgeKey, markValue } from './engine';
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
  const describeCell = (r, c) => {
    const id = puzzle.regions[r][c];
    const clue = puzzle.regionClues[id];
    const color = marks.shaded[r][c]
      ? t('games.regionalyajilin.black')
      : t('games.regionalyajilin.white');
    const count =
      clue < 0
        ? t('games.regionalyajilin.noClue')
        : t('games.regionalyajilin.count', { count: clue });
    return t('games.regionalyajilin.clueAt', {
      row: r + 1,
      col: c + 1,
      region: id + 1,
      value: color + ' · ' + count,
    });
  };
  const host = useRef(null);
  const active = useRef(null);
  const focusPending = useRef(true);
  const drag = useRef(null);
  const [shadeTool, setShadeTool] = useState(false);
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
        if (node.querySelector('.regionalyajilin-nav :focus'))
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
  useLayoutEffect(() => cancelStroke, [cancelStroke, locked, span, shadeTool]);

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
  const changeTool = (shade) => {
    if (locked || shade === shadeTool) return;
    cancelStroke();
    setShadeTool(shade);
    const x = cursor.x & ~1,
      y = cursor.y & ~1;
    select(
      { x: shade ? x : x + (x / 2 === start.x + span - 1 ? -1 : 1), y },
      true,
    );
  };
  const toggle = (point, tool) => {
    if (locked || drag.current) return;
    select(point, true);
    onEdit({ points: [point], tool });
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
      if (!shadeTool) select(nextEdge(point, key, n), true);
      else {
        const [dx, dy] = directions[key];
        const x = point.x + dx * 2,
          y = point.y + dy * 2;
        if (x >= 0 && y >= 0 && x < 2 * n && y < 2 * n) select({ x, y }, true);
      }
    } else if (['Enter', ' ', 'x'].includes(key)) {
      event.preventDefault();
      if (event.repeat) return;
      if (key === 'x') changeTool(!shadeTool);
      else toggle(point);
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
    const right = event.button === 2;
    if (drag.current) return;
    if (
      locked ||
      (event.button !== 0 && event.button !== 2) ||
      event.isPrimary === false ||
      !event.currentTarget
    )
      return;
    const board = event.currentTarget;
    const rect = board.getBoundingClientRect();
    const data = event.target?.dataset ?? {};
    const shading = shadeTool || (right && data.x === undefined);
    const edge =
      !shading && data.x !== undefined
        ? { x: Number(data.x), y: Number(data.y) }
        : null;
    const hit = position(event, rect);
    const onVertex = hit.x % 2 === 0 && hit.y % 2 === 0;
    if (!shading && !onVertex && !edge) return;
    const point = onVertex ? hit : edge;
    event.preventDefault?.();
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
      shading,
      board,
      point,
      rect,
      origin: start,
      stroke,
      tap: edge,
      tool: right && edge ? (markValue(marks, edge) === 2 ? 0 : 2) : undefined,
      first: onVertex ? null : edge,
    };
    if (shading) paintCell(event, drag.current);
  };
  const paintCell = (event, d) => {
    const { left, top, width, height } = d.rect;
    const c = Math.floor(((event.clientX - left) * span) / width);
    const r = Math.floor(((event.clientY - top) * span) / height);
    if (
      !Number.isInteger(c) ||
      !Number.isInteger(r) ||
      c < 0 ||
      c >= span ||
      r < 0 ||
      r >= span
    )
      return;
    const point = { x: (d.origin.x + c) * 2, y: (d.origin.y + r) * 2 };
    if (d.last?.x === point.x && d.last.y === point.y) return;
    const points = [];
    // A fast horizontal or vertical swipe can skip pointer samples.
    if (d.last && (d.last.x === point.x || d.last.y === point.y)) {
      const dx = Math.sign(point.x - d.last.x) * 2;
      const dy = Math.sign(point.y - d.last.y) * 2;
      let { x, y } = d.last;
      while (x !== point.x || y !== point.y) {
        x += dx;
        y += dy;
        points.push({ x, y });
      }
    } else points.push(point);
    d.last = point;
    d.tool ??= markValue(marks, point) ? 0 : 1;
    if (shadeTool) select(point, true);
    onEdit({ points, tool: d.tool, stroke: d.stroke });
  };
  const draw = (event, releasing = false) => {
    const d = drag.current;
    if (!d || event.pointerId !== d.id || locked) return;
    // A chorded mouse release can produce pointermove instead of pointerup.
    if (!releasing && event.buttons != null && !(event.buttons & d.buttons)) {
      cancelStroke();
      return;
    }
    if(d.shading) return paintCell(event,d);
    const next = position(event, d.rect, d.origin);
    if (next.x % 2 && next.y % 2) return;
    const points = traceEdges(d.point, next);
    // Moving from the middle of an edge to its endpoint crosses no
    // other midpoint, but still paints that edge.
    const reachedEnd =
      d.first &&
      Math.abs(next.x - d.first.x) + Math.abs(next.y - d.first.y) === 1;
    d.point = next;
    if (!points.length && !reachedEnd) return;
    // Commit a tap on release, or include the initial edge in the stroke.
    if (d.first) points.unshift(d.first);
    d.first = null;
    d.tap = null;
    select(points.at(-1), true);
    // The first edge determines the whole stroke, even after a turn.
    d.tool ??= markValue(marks, points[0]) === 1 ? 0 : 1;
    onEdit({ points, tool: d.tool, stroke: d.stroke });
  };

  const labels = [
    t('games.regionalyajilin.empty'),
    t('games.regionalyajilin.line'),
    t('games.regionalyajilin.cross'),
  ];
  const buttons = [];
  // Batch each stroke style into one SVG path. Unselected offscreen
  // guides can be skipped, but connecting lines continue to the crop.
  const guides = [],
    crosses = [],
    rails = [],
    errors = [];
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
        // A line crossing the crop ends at its midpoint on this page.
        // The neighbouring page shows the other half.
        const along = vertical ? top : left;
        const boundary = along === 0 || along === extent;
        const before = along === 0 ? 0 : HALF;
        const length = boundary ? HALF : STEP;
        const segment = vertical
          ? `M${cx} ${cy - before}v${length}`
          : `M${cx - before} ${cy}h${length}`;
        const index = r * n + c;
        if (mark === 1) {
          rails.push(segment);
          if (
            analysis.premature ||
            analysis.badEdges.has(edgeKey(index, index + (vertical ? n : 1)))
          )
            errors.push(segment);
        }
        // Only draw the clipped rail for edges with an offscreen endpoint.
        // Clamping their buttons here would overlap the last visible targets.
        if (boundary) return;
        if (mark === 0) guides.push(segment);
        if (mark === 2) crosses.push(`M${cx - 7} ${cy - 7}l14 14m0 -14l-14 14`);
        if (zoomedOut || shadeTool) return;
        const selected = cursor.x === x && cursor.y === y;
        const state = { label: labels[mark] };
        buttons.push(
          <button
            type='button'
            key={key}
            className='regionalyajilin-edge'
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
                ? t('games.regionalyajilin.vertical', state)
                : t('games.regionalyajilin.horizontal', state),
              describeCell(r, c),
              describeCell(r + Number(vertical), c + Number(!vertical)),
            ]
              .filter(Boolean)
              .join(' · ')}
            onKeyDown={(event) => onKey(event, point)}
            onClick={(event) => {
              if (!event.detail && !drag.current) toggle(point);
            }}
          />,
        );
      }),
    );
  }
  const tiles=[], badges=[], boundaries=[], dots=[];
  const range = zoomedOut ? n : span;
  const visible=new Set();
  for(let r=offset.y;r<offset.y+range;r++){
    for(let c=offset.x;c<offset.x+range;c++){
      const index=r*n+c, id=puzzle.regions[r][c], clue=puzzle.regionClues[id];
      const left=c*STEP, top=r*STEP, black=marks.shaded[r][c];
      const x=left+HALF, y=top+HALF;
      const conflict=analysis.conflicts.has(index);
      if(!c || puzzle.regions[r][c-1]!==id) boundaries.push(`M${left} ${top}v${STEP}`);
      if(!r || puzzle.regions[r-1][c]!==id) boundaries.push(`M${left} ${top}h${STEP}`);
      if(c===n-1 || (c===offset.x+range-1 && puzzle.regions[r][c+1]!==id))
        boundaries.push(`M${left+STEP} ${top}v${STEP}`);
      if(r===n-1 || (r===offset.y+range-1 && puzzle.regions[r+1][c]!==id))
        boundaries.push(`M${left} ${top+STEP}h${STEP}`);
      tiles.push(<g key={index} data-region={id} data-shaded={black} transform={`translate(${left} ${top})`}>
        <rect width={STEP} height={STEP} fill={id%2?'#12394a':'#0f2d40'} stroke='#567686'/>
        {black===1 && <rect x='6' y='6' width='52' height='52' rx='6' fill='#020308' stroke='#dcecf5' strokeWidth='2'/>}
        {conflict && <rect className='regionalyajilin-bad' x='5' y='5' width='54' height='54' rx='6'/>}
      </g>);
      if(!black) dots.push(<circle key={index} cx={x} cy={y} r={analysis.ends.has(index)?6:3.2} fill={analysis.ends.has(index)?'#ffda90':'#c8e4ec'}/>);
      if(clue>=0 && !visible.has(id)){
        visible.add(id);
        const state=analysis.status[id];
        badges.push(<g key={id} data-clue={clue} data-state={state} transform={`translate(${left+4} ${top+4})`}>
          <rect width='22' height='21' rx='4' fill={state==='violated'?'#ff9586':state==='satisfied'?'#83f5d0':'#ffe9b7'}/>
          <text x='11' y='16' textAnchor='middle' fontSize={clue>9?13:16} fontWeight='800' fill='#081928'>{clue}</text>
        </g>);
      }
      if(shadeTool && !zoomedOut){
        const point={x:c*2,y:r*2}, selected=cursor.x===point.x && cursor.y===point.y;
        buttons.push(<button key={index} type='button' className='regionalyajilin-cell'
          ref={selected?active:null} tabIndex={selected?0:-1} disabled={locked}
          aria-label={describeCell(r,c)} aria-pressed={!!black} data-x={point.x} data-y={point.y} data-mark={black}
          style={{left:(c-offset.x)*STEP,top:(r-offset.y)*STEP}}
          onKeyDown={event=>onKey(event,point)} onClick={event=>{if(!event.detail) toggle(point)}}/>);
      }
    }
  }
  const track = rails.join('');
  return (
    <div className='regionalyajilin-frame' ref={host}>
      {split && (
        <div className='regionalyajilin-nav'>
          <div>
            {[
              [ArrowLeft, -1, 0, t('games.regionalyajilin.left')],
              [ArrowUp, 0, -1, t('games.regionalyajilin.up')],
              [ArrowDown, 0, 1, t('games.regionalyajilin.down')],
              [ArrowRight, 1, 0, t('games.regionalyajilin.right')],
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
                  ? t('games.regionalyajilin.back')
                  : t('games.regionalyajilin.overview')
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
              ? t('games.regionalyajilin.overview')
              : t('games.regionalyajilin.range', {
                  rows: `${start.y + 1}–${start.y + span}`,
                  cols: `${start.x + 1}–${start.x + span}`,
                })}
          </span>
        </div>
      )}
      <div
        className='regionalyajilin-board'
        role='group'
        aria-label={t('games.regionalyajilin.board', { size: puzzle.size })}
        style={{ width: span * STEP }}
        // Pointer events own right-click edits. A delayed native menu
        // may arrive after another gesture and must never edit the board.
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
            cancelStroke();
            if(d.tap) toggle(d.tap, d.tool);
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
          {tiles}
          <path d={boundaries.join('')} stroke='#f3e5bc' strokeWidth='4' strokeLinecap='square' fill='none'/>
          <path d={guides.join('')} className='regionalyajilin-guide' />
          <path d={crosses.join('')} stroke='#061c2c' strokeWidth='8' fill='none' />
          <path d={crosses.join('')} stroke='#ffda90' strokeWidth='4' fill='none' />
          <path d={track} className='regionalyajilin-halo' />
          <path d={track} className='regionalyajilin-rails' />
          <path d={track} className='regionalyajilin-glint' />
          <path d={errors.join('')} className='regionalyajilin-error-line' />
          {dots}
          {badges}
        </svg>
        {buttons}
      </div>
      {!disabled && (
        <div className='regionalyajilin-brush'>
          <button
            type='button'
            disabled={locked}
            aria-pressed={!shadeTool}
            onClick={() => changeTool(false)}
          >
            <span aria-hidden='true'>━</span>
            {t('games.regionalyajilin.drawTool')}
          </button>
          <button
            type='button'
            disabled={locked}
            aria-pressed={shadeTool}
            onClick={() => changeTool(true)}
          >
            <span aria-hidden='true'>■</span>
            {t('games.regionalyajilin.shadeTool')}
          </button>
        </div>
      )}
    </div>
  );
}

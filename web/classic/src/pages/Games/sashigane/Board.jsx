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

import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { edgeValue } from './engine';

const rotations = { R: 0, D: 90, L: 180, U: 270 };
const directions = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};
const clamp = (x, n) => Math.max(0, Math.min(n - 0.0001, x));

function boardPoint(event, node, n) {
  const { left, top, width, height } = node.getBoundingClientRect();
  if (
    !width ||
    !height ||
    !Number.isFinite(event.clientX) ||
    !Number.isFinite(event.clientY)
  )
    return null;
  return {
    width,
    x: clamp(((event.clientX - left) * n) / width, n),
    y: clamp(((event.clientY - top) * n) / height, n),
  };
}

// A cell centre selects a region. Near an internal line choose the closest
// wall, retaining the stroke axis at ambiguous intersections.
export function hitEdge({ x, y }, n, axis, from) {
  const col = Math.round(x),
    row = Math.round(y);
  const dx = col > 0 && col < n ? Math.abs(x - col) : Infinity;
  const dy = row > 0 && row < n ? Math.abs(y - row) : Infinity;
  if (Math.min(dx, dy) > 0.32) return null;
  // A finger rarely follows the line exactly. Crossing a perpendicular
  // line must not leave a spur on every vertex of a straight stroke.
  let vertical = dx < dy;
  if (axis !== undefined && Math.max(dx, dy) <= 0.32) {
    vertical = axis;
    // Starting the next leg exactly on the perpendicular line is a turn.
    if (from && from.x === x && dx === 0) vertical = true;
    if (from && from.y === y && dy === 0) vertical = false;
  }
  // When the stroke stops on a vertex, keep the segment just traversed.
  const position = vertical ? y : x;
  const previous = vertical ? from?.y : from?.x;
  const segment =
    previous < position ? Math.ceil(position) - 1 : Math.floor(position);
  return vertical
    ? 2 * (segment * n + col - 1) + 1
    : 2 * ((row - 1) * n + segment);
}

function release(stroke) {
  const active = stroke.current;
  stroke.current = null;
  if (!active) return;
  try {
    active.node.releasePointerCapture?.(active.id);
  } catch {
    // A cancelled pointer may have already lost capture.
  }
}

export default function Board({ puzzle, marks, result, change, locked }) {
  const { t } = useTranslation();
  const { size: n, clues } = puzzle;
  const node = useRef(null);
  const stroke = useRef(null);
  const [cursor, setCursor] = useState(0);
  const [hover, setHover] = useState(null);
  const [preview, setPreview] = useState(null);
  const [focused, setFocused] = useState(false);
  const active = hover ?? cursor;
  const selected = result.owner[active];
  const cells = useMemo(
    () => new Map(clues.map((q) => [q.r * n + q.c, q])),
    [clues, n],
  );

  useLayoutEffect(() => {
    const element = node.current;
    const cancel = () => {
      release(stroke);
      setHover(null);
      setPreview(null);
    };
    const observer =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            const current = stroke.current;
            if (
              current &&
              current.width !== element.getBoundingClientRect().width
            )
              cancel();
          })
        : null;
    if (element) observer?.observe(element);
    globalThis.window?.addEventListener('resize', cancel);
    globalThis.window?.addEventListener('blur', cancel);
    return () => {
      observer?.disconnect();
      globalThis.window?.removeEventListener('resize', cancel);
      globalThis.window?.removeEventListener('blur', cancel);
      release(stroke);
    };
  }, [locked, n]);

  const down = (event) => {
    if (
      locked ||
      stroke.current ||
      event.isPrimary === false ||
      event.button !== 0
    )
      return;
    const target = event.currentTarget;
    const point = boardPoint(event, target, n);
    if (!point) return;
    event.preventDefault();
    target.focus?.({ preventScroll: true });
    setCursor(Math.floor(point.y) * n + Math.floor(point.x));
    setHover(null);
    const edge = hitEdge(point, n);
    setPreview(edge);
    if (edge === null) return;
    try {
      target.setPointerCapture(event.pointerId);
    } catch {
      return;
    }
    const value = 1 - edgeValue(marks, n, edge);
    stroke.current = {
      id: event.pointerId,
      node: target,
      point,
      value,
      axis: edge & 1,
      seen: new Set([edge]),
      width: point.width,
    };
    change({ type: 'paint', edges: [edge], value });
  };
  const move = (event) => {
    const pen = stroke.current;
    if (
      locked ||
      event.isPrimary === false ||
      (pen && event.pointerId !== pen.id)
    )
      return;
    const point = boardPoint(event, event.currentTarget, n);
    if (pen && point?.width !== pen.width) {
      release(stroke);
      setPreview(null);
      setHover(null);
      return;
    }
    if (!point) return;
    if (!pen) {
      if (event.pointerType !== 'touch') {
        setHover(Math.floor(point.y) * n + Math.floor(point.x));
        setPreview(hitEdge(point, n));
      }
      return;
    }
    const { x, y } = pen.point,
      dx = point.x - x,
      dy = point.y - y;
    if (!dx && !dy) return;
    const steps = Math.max(
      1,
      Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 5),
    );
    const edges = [];
    for (let k = 1; k <= steps; k++) {
      const edge = hitEdge(
        { x: x + (dx * k) / steps, y: y + (dy * k) / steps },
        n,
        pen.axis,
        pen.point,
      );
      if (edge === null || pen.seen.has(edge)) continue;
      pen.axis = edge & 1;
      pen.seen.add(edge);
      if (edgeValue(marks, n, edge) !== pen.value) edges.push(edge);
    }
    setPreview(hitEdge(point, n, pen.axis, pen.point));
    pen.point = point;
    if (edges.length)
      change({ type: 'paint', edges, value: pen.value, continueStroke: true });
  };
  const end = (event) => {
    if (event.pointerId !== stroke.current?.id) return;
    if (event.type === 'pointerup') move(event);
    release(stroke);
    setPreview(null);
    setHover(null);
  };
  const keyDown = (event) => {
    if (
      locked ||
      stroke.current ||
      event.isComposing ||
      event.nativeEvent?.isComposing ||
      event.keyCode === 229 ||
      event.nativeEvent?.keyCode === 229 ||
      event.altKey
    )
      return;
    if (event.metaKey || event.ctrlKey) {
      const key = event.key.toLowerCase();
      if (key === 'z' || key === 'y') {
        event.preventDefault();
        change({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      }
      return;
    }
    const delta = directions[event.key];
    if (!delta) return;
    event.preventDefault();
    setPreview(null);
    setHover(null);
    const [dr, dc] = delta;
    const r = Math.floor(cursor / n) + dr,
      c = (cursor % n) + dc;
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    const next = r * n + c;
    if (!event.shiftKey) {
      setCursor(next);
      return;
    }
    if (event.repeat) return;
    const edge = Math.min(cursor, next) * 2 + Number(dc !== 0);
    change({
      type: 'paint',
      edges: [edge],
      value: 1 - edgeValue(marks, n, edge),
    });
  };
  const errors = selected.errors;
  const feedback = errors.has('wall')
    ? t('games.sashigane.wallError')
    : errors.has('corner')
      ? t('games.sashigane.cornerError')
      : errors.has('area')
        ? t('games.sashigane.areaError')
        : errors.has('arrow')
          ? t('games.sashigane.arrowError')
          : errors.has('shape')
            ? t('games.sashigane.shapeError')
            : t('games.sashigane.good');
  const label = t('games.sashigane.cell', {
    row: 1 + Math.floor(active / n),
    col: 1 + (active % n),
    count: selected.cells.length,
  });
  const textId = React.useId();
  return (
    <>
      <svg
        className='sashigane-board'
        ref={node}
        viewBox={`0 0 ${n * 50} ${n * 50}`}
        role='application'
        aria-label={t('games.sashigane.board')}
        aria-describedby={textId}
        aria-disabled={locked}
        tabIndex={locked ? -1 : 0}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onPointerLeave={() => {
          if (!stroke.current) {
            setHover(null);
            setPreview(null);
          }
        }}
        onKeyDown={keyDown}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setHover(null);
          setPreview(null);
          release(stroke);
        }}
      >
        {result.owner.map((region, i) => {
          const q = cells.get(i),
            bad = result.badClues.has(i);
          const status = !result.walls
            ? 'plain'
            : region.bend === null
              ? 'invalid'
              : region.errors.size
                ? 'conflict'
                : 'valid';
          return (
            <g
              key={i}
              transform={`translate(${(i % n) * 50} ${Math.floor(i / n) * 50})`}
            >
              <rect
                width='50'
                height='50'
                className='sashigane-cell'
                data-status={status}
                data-active={selected === region}
              />
              {q && (
                <g
                  className='sashigane-clue'
                  data-invalid={bad}
                  transform='translate(25 25)'
                >
                  {q.type === 'circle' ? (
                    <>
                      <circle
                        r='16'
                        stroke='currentColor'
                        strokeWidth='2.6'
                        fill='none'
                      />
                      {q.number && (
                        <text textAnchor='middle' y='7' fill='currentColor'>
                          {q.number}
                        </text>
                      )}
                    </>
                  ) : (
                    <path
                      transform={`rotate(${rotations[q.dir]})`}
                      d='M-13 0H13M3 -10L13 0 3 10'
                      fill='none'
                      stroke='currentColor'
                      strokeWidth='3.5'
                      strokeLinecap='round'
                      strokeLinejoin='round'
                    />
                  )}
                </g>
              )}
              {focused && i === cursor && (
                <rect
                  x='4'
                  y='4'
                  width='42'
                  height='42'
                  className='sashigane-cursor'
                />
              )}
            </g>
          );
        })}
        {result.owner.map((_, i) => {
          const x = (i % n) * 50,
            y = Math.floor(i / n) * 50;
          return [2 * i, 2 * i + 1].map((edge) => {
            const vertical = edge & 1;
            if (vertical ? i % n === n - 1 : i >= n * (n - 1)) return null;
            const exists = edgeValue(marks, n, edge);
            if (!exists && (locked || edge !== preview)) return null;
            return (
              <path
                key={edge}
                d={vertical ? `M${x + 50} ${y}v50` : `M${x} ${y + 50}h50`}
                className='sashigane-wall'
                data-loose={result.loose.has(edge)}
                data-preview={edge === preview && !locked}
              />
            );
          });
        })}
      </svg>
      <div
        id={textId}
        className='sashigane-inspector'
        aria-live='polite'
        data-invalid={errors.size > 0 && !!result.walls}
      >
        <span>{label}</span>
        <strong>
          {!result.walls ? t('games.sashigane.instructions') : feedback}
        </strong>
      </div>
    </>
  );
}

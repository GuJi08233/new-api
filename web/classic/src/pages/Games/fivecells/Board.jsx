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

import React, { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const horizontal = 'hEdges',
  vertical = 'vEdges';
const steps = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};

function hitTest(event, node, rows, cols, last) {
  const box = node.getBoundingClientRect();
  if (!box.width || !box.height) return null;
  let x = ((event.clientX - box.left) * cols) / box.width;
  let y = ((event.clientY - box.top) * rows) / box.height;
  // A captured pointer can skip from inside the board to beyond the
  // frame. Extend only a stroke still aligned with its last grid line.
  if (
    last?.[0] === horizontal &&
    Math.abs(y - last[1] - 1) <= 0.32 &&
    (x < 0 || x >= cols)
  ) {
    x = x < 0 ? 0 : cols;
    y = last[1] + 1;
  } else if (
    last?.[0] === vertical &&
    Math.abs(x - last[2] - 1) <= 0.32 &&
    (y < 0 || y >= rows)
  ) {
    y = y < 0 ? 0 : rows;
    x = last[2] + 1;
  }
  const vx = Math.round(x),
    hy = Math.round(y);
  const dx = Math.abs(x - vx),
    dy = Math.abs(y - hy);
  // A stroke that reaches a vertex finishes the incoming segment.
  // Wait until it moves away from that vertex to choose a new direction.
  if (last && dx < 0.2 && dy < 0.2) {
    const [axis, r, c] = last;
    if (axis === vertical && vx === c + 1 && hy >= 0 && hy <= rows) {
      const end = hy > r ? hy - 1 : hy;
      return { index: end * cols + c, edge: [axis, end, c] };
    }
    if (axis === horizontal && hy === r + 1 && vx >= 0 && vx <= cols) {
      const end = vx > c ? vx - 1 : vx;
      return { index: r * cols + end, edge: [axis, r, end] };
    }
  }
  if (!(x >= 0 && x < cols && y >= 0 && y < rows)) return null;
  const c = Math.floor(x),
    r = Math.floor(y);
  let edge = null;
  // The centre of a cell is reserved for inspecting its region.
  if (Math.min(dx, dy) <= 0.32) {
    if (dx < dy && vx > 0 && vx < cols) edge = [vertical, r, vx - 1];
    if (dy <= dx && hy > 0 && hy < rows) edge = [horizontal, hy - 1, c];
  }
  return { index: r * cols + c, edge };
}

function release(stroke) {
  const active = stroke.current;
  if (!active) return;
  stroke.current = null;
  try {
    active.node.releasePointerCapture?.(active.id);
  } catch {
    // The browser may already have cancelled this pointer.
  }
}

export default function Board({ puzzle, marks, result, change, locked }) {
  const { t } = useTranslation();
  const { rows, cols, clues } = puzzle;
  const [cursor, setCursor] = useState(0);
  const [hover, setHover] = useState(null);
  const [focus, setFocus] = useState(false);
  const stroke = useRef(null);
  const board = useRef(null);
  const index = hover?.index ?? cursor;
  const area = result.component[index];
  const size = result.areas[area];
  const row = Math.floor(index / cols),
    col = index % cols;
  const clue = clues[row][col];

  useLayoutEffect(() => {
    const cancel = () => {
      release(stroke);
      setHover(null);
    };
    if (locked) cancel();
    const host = globalThis.window;
    host?.addEventListener('resize', cancel);
    host?.addEventListener('blur', cancel);
    const observer =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            const active = stroke.current;
            if (
              active &&
              active.node.getBoundingClientRect().width !== active.width
            )
              cancel();
          })
        : null;
    if (board.current) observer?.observe(board.current);
    return () => {
      release(stroke);
      observer?.disconnect();
      host?.removeEventListener('resize', cancel);
      host?.removeEventListener('blur', cancel);
    };
  }, [locked, rows, cols]);

  const paint = (edge) => {
    const active = stroke.current;
    if (!active || !edge) return;
    const [axis, r, c] = edge;
    const previous = active.last;
    const along = axis === horizontal ? 2 : 1;
    const fixed = 3 - along;
    const from =
      previous && previous[0] === axis && previous[fixed] === edge[fixed]
        ? previous[along]
        : edge[along];
    const edges = [];
    for (
      let pos = Math.min(from, edge[along]);
      pos <= Math.max(from, edge[along]);
      pos++
    ) {
      const part = axis === horizontal ? [axis, r, pos] : [axis, pos, c];
      const key = part.join('-');
      if (active.visited.has(key)) continue;
      active.visited.add(key);
      if (marks[axis][part[1]][part[2]] !== active.value) edges.push(part);
    }
    active.last = edge;
    if (edges.length)
      change({
        type: 'paint',
        edges,
        value: active.value,
        continueStroke: !!previous,
      });
  };

  const down = (event) => {
    if (
      locked ||
      stroke.current ||
      event.button !== 0 ||
      event.isPrimary === false
    )
      return;
    const node = event.currentTarget;
    const hit = hitTest(event, node, rows, cols);
    if (!hit) return;
    event.preventDefault();
    node.focus({ preventScroll: true });
    setCursor(hit.index);
    setHover(hit);
    if (!hit.edge) return;
    const [axis, r, c] = hit.edge;
    const active = {
      id: event.pointerId,
      node,
      width: node.getBoundingClientRect().width,
      value: 1 - marks[axis][r][c],
      visited: new Set(),
    };
    stroke.current = active;
    try {
      node.setPointerCapture?.(active.id);
    } catch {
      release(stroke);
      return;
    }
    paint(hit.edge);
  };
  const move = (event) => {
    const active = stroke.current;
    if (
      locked ||
      (active && event.pointerId !== active.id) ||
      event.isPrimary === false
    )
      return;
    const hit = hitTest(event, event.currentTarget, rows, cols, active?.last);
    setHover(hit);
    if (!active || !hit) return;
    setCursor(hit.index);
    paint(hit.edge);
  };
  const end = (event) => {
    if (stroke.current?.id !== event.pointerId) return;
    release(stroke);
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
    const { key, ctrlKey, metaKey, shiftKey } = event;
    if (ctrlKey || metaKey) {
      const lower = key.toLowerCase();
      if (lower === 'z' || lower === 'y') {
        event.preventDefault();
        change({ type: lower === 'y' || shiftKey ? 'redo' : 'undo' });
      }
      return;
    }
    const step = steps[key];
    if (!step) return;
    event.preventDefault();
    setHover(null);
    const r = Math.floor(cursor / cols),
      c = cursor % cols;
    const [dr, dc] = step;
    const y = r + dr,
      x = c + dc;
    if (x < 0 || x >= cols || y < 0 || y >= rows) return;
    if (!shiftKey) {
      setCursor(y * cols + x);
      return;
    }
    if (event.repeat) return;
    const axis = dr ? horizontal : vertical,
      a = Math.min(r, y),
      b = Math.min(c, x);
    change({
      type: 'paint',
      edges: [[axis, a, b]],
      value: 1 - marks[axis][a][b],
    });
  };

  const highlight = hover || focus || stroke.current || result.areas.length > 1;
  return (
    <>
      <div
        ref={board}
        className='fivecells-board'
        role='application'
        tabIndex={locked ? -1 : 0}
        aria-disabled={locked}
        aria-label={t('games.fivecells.keyboard')}
        style={{ '--cols': cols, aspectRatio: cols + '/' + rows }}
        onFocus={() => setFocus(true)}
        onBlur={() => {
          setFocus(false);
          release(stroke);
        }}
        onKeyDown={keyDown}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={(event) => {
          if (stroke.current?.id === event.pointerId) {
            move(event);
            end(event);
          }
        }}
        onLostPointerCapture={end}
        onPointerCancel={end}
        onPointerLeave={(event) => {
          if (!stroke.current && event.isPrimary !== false) setHover(null);
        }}
        onContextMenu={(event) => event.preventDefault()}
      >
        {result.component.map((id, i) => {
          const r = Math.floor(i / cols),
            c = i % cols;
          const n = clues[r][c];
          const selected = highlight && area === id;
          const invalid = result.invalid.has(i);
          return (
            <div
              key={i}
              className='fivecells-cell'
              data-status={
                invalid
                  ? 'invalid'
                  : result.areas[id] === 5
                    ? 'complete'
                    : selected
                      ? 'selected'
                      : undefined
              }
              data-current={!!selected}
              data-cursor={focus && !hover && cursor === i}
            >
              {n >= 0 && (
                <b data-met={result.counts[i] === n && !invalid}>{n}</b>
              )}
            </div>
          );
        })}
        <svg
          aria-hidden='true'
          viewBox={'0 0 ' + cols * 100 + ' ' + rows * 100}
        >
          {[horizontal, vertical].map((axis) =>
            marks[axis].map((line, r) =>
              line.map((wall, c) => {
                const key = [axis, r, c].join('-');
                const hot = hover?.edge?.join('-') === key;
                if (!wall && !hot) return null;
                const h = axis === horizontal;
                const x = (c + (h ? 0 : 1)) * 100,
                  y = (r + (h ? 1 : 0)) * 100;
                const invalid =
                  result.redundant.has(key) &&
                  result.areas[result.component[r * cols + c]] <= 5;
                return (
                  <path
                    key={key}
                    d={'M' + x + ' ' + y + (h ? 'h100' : 'v100')}
                    className={invalid ? 'bad' : hot ? 'hot' : undefined}
                    strokeDasharray={wall ? undefined : '12 10'}
                  />
                );
              }),
            ),
          )}
        </svg>
      </div>
      <div
        className='fivecells-inspector'
        aria-live='polite'
        data-size={size === 5 ? 'exact' : size > 5 ? 'over' : 'under'}
      >
        <strong>{t('games.fivecells.area', { size })}</strong>
        <span>{t('games.fivecells.cell', { row: row + 1, col: col + 1 })}</span>
        {clue >= 0 && (
          <span>
            {t('games.fivecells.clue', {
              count: result.counts[index],
              target: clue,
            })}
          </span>
        )}
      </div>
    </>
  );
}

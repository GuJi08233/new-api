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
import { useTranslation } from 'react-i18next';

const horizontal = 'hWalls',
  vertical = 'vWalls';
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

export function isComposing(event) {
  return (
    event.isComposing ||
    event.nativeEvent?.isComposing ||
    event.keyCode === 229 ||
    event.nativeEvent?.keyCode === 229
  );
}

// All pointer input (including the secondary button) is handled during
// the stroke. A delayed contextmenu or synthetic click never paints.
export default function Board({
  puzzle,
  marks,
  stroke,
  analysis,
  disabled,
  onEdit,
  onPainting,
}) {
  const { t } = useTranslation();
  const inspectorId = useId();
  const { rows, cols, clues } = puzzle;
  const [tool, setTool] = useState(1);
  const [cursor, setCursor] = useState(0);
  const [hover, setHover] = useState(null);
  const [focus, setFocus] = useState(false);
  const active = useRef(null),
    board = useRef(null);
  const selected = Math.min(cursor, rows * cols - 1);
  const index = Math.min(hover?.index ?? selected, rows * cols - 1);
  const area = analysis.component[index],
    size = analysis.areas[area];
  const row = Math.floor(index / cols),
    col = index % cols;
  const clue = clues[row][col];
  const markNames = [
    t('空白'),
    t('games.pentominous.wall'),
    t('games.pentominous.cross'),
  ];
  const edgeDescription = [
    [t('上'), marks.hWalls[row - 1]?.[col]],
    [t('右'), marks.vWalls[row][col]],
    [t('下'), marks.hWalls[row]?.[col]],
    [t('左'), marks.vWalls[row][col - 1]],
  ]
    .filter(([, mark]) => mark !== undefined)
    .map(([side, mark]) => side + ' ' + markNames[mark])
    .join(', ');
  useLayoutEffect(() => {
    if (!disabled) board.current?.focus({ preventScroll: true });
  }, [disabled]);
  const release = useCallback(() => {
    const drag = active.current;
    if (!drag) return;
    active.current = null;
    try {
      drag.node.releasePointerCapture?.(drag.id);
    } catch {
      /* lost capture */
    }
    onPainting(false);
    setHover(null);
  }, [onPainting]);
  useLayoutEffect(() => {
    if (disabled || (active.current && active.current.key !== stroke))
      release();
  }, [disabled, stroke, marks, release]);
  useLayoutEffect(() => {
    const host = globalThis.window;
    host?.addEventListener('resize', release);
    host?.addEventListener('blur', release);
    const observer =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            const drag = active.current;
            if (!drag) return;
            const box = drag.node.getBoundingClientRect();
            if (box.width !== drag.width || box.height !== drag.height)
              release();
          })
        : null;
    if (board.current) observer?.observe(board.current);
    return () => {
      release();
      observer?.disconnect();
      host?.removeEventListener('resize', release);
      host?.removeEventListener('blur', release);
    };
  }, [rows, cols, release]);

  const paint = (edge) => {
    const drag = active.current;
    if (!drag || !edge) return;
    const [axis, r, c] = edge,
      previous = drag.last;
    const along = axis === horizontal ? 2 : 1,
      fixed = 3 - along;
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
      if (drag.visited.has(key)) continue;
      drag.visited.add(key);
      if (marks[axis][part[1]][part[2]] !== drag.value) edges.push(part);
    }
    drag.last = edge;
    if (edges.length)
      onEdit({ type: 'paint', edges, value: drag.value, stroke: drag.key });
  };
  const down = (event) => {
    if (
      disabled ||
      active.current ||
      event.isPrimary === false ||
      ![0, 2].includes(event.button)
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
    const brush = event.button === 2 ? 2 : tool;
    const value = marks[axis][r][c] === brush ? 0 : brush;
    if (marks[axis][r][c] === value) return;
    const { width, height } = node.getBoundingClientRect();
    try {
      node.setPointerCapture?.(event.pointerId);
    } catch {
      return;
    }
    active.current = {
      id: event.pointerId,
      node,
      width,
      height,
      button: event.button,
      value,
      visited: new Set(),
      key: Symbol(),
    };
    onPainting(true);
    paint(hit.edge);
  };
  const move = (event, final = false) => {
    const drag = active.current;
    if (
      disabled ||
      event.isPrimary === false ||
      (drag && event.pointerId !== drag.id)
    )
      return;
    if (drag) {
      const mask = drag.button === 2 ? 2 : 1;
      const box = drag.node.getBoundingClientRect();
      if (
        (final
          ? event.button !== undefined && event.button !== drag.button
          : event.buttons !== undefined && !(event.buttons & mask)) ||
        box.width !== drag.width ||
        box.height !== drag.height
      ) {
        release();
        return;
      }
    }
    const hit = hitTest(event, event.currentTarget, rows, cols, drag?.last);
    setHover(hit);
    if (!drag || !hit) return;
    setCursor(hit.index);
    paint(hit.edge);
  };
  const end = (event) => {
    if (active.current?.id === event.pointerId) release();
  };

  const keyDown = (event) => {
    if (
      disabled ||
      active.current ||
      isComposing(event) ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    const key = event.key;
    if (['1', '2', '0'].includes(key)) {
      event.preventDefault();
      setTool(Number(key));
      return;
    }
    const step = steps[key];
    if (!step) return;
    event.preventDefault();
    setHover(null);
    const r = Math.floor(selected / cols),
      c = selected % cols;
    const [dr, dc] = step,
      y = r + dr,
      x = c + dc;
    if (x < 0 || y < 0 || x >= cols || y >= rows) return;
    if (!event.shiftKey) {
      setCursor(y * cols + x);
      return;
    }
    if (event.repeat) return;
    const axis = dr ? horizontal : vertical,
      a = Math.min(r, y),
      b = Math.min(c, x);
    onEdit({
      type: 'paint',
      edges: [[axis, a, b]],
      value: marks[axis][a][b] === tool ? 0 : tool,
    });
  };

  const started = analysis.areas.length > 1 || analysis.redundant.size > 0;
  return (
    <>
      {!disabled && (
        <div
          className='pentominous-brush'
          role='group'
          aria-label={t('games.pentominous.brush')}
        >
          {[
            [1, '━', t('games.pentominous.wall')],
            [2, '×', t('games.pentominous.cross')],
            [0, '◇', t('games.pentominous.erase')],
          ].map(([id, icon, label]) => (
            <button
              type='button'
              key={id}
              aria-pressed={tool === id}
              onClick={() => {
                release();
                setTool(id);
              }}
            >
              <span aria-hidden='true'>{icon}</span>
              {label}
            </button>
          ))}
        </div>
      )}
      <div
        ref={board}
        className='pentominous-board'
        role='application'
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        aria-label={t('games.pentominous.keyboard')}
        aria-describedby={inspectorId}
        style={{ '--cols': cols, aspectRatio: cols + '/' + rows }}
        onFocus={() => setFocus(true)}
        onBlur={() => {
          setFocus(false);
          release();
        }}
        onKeyDown={keyDown}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={(event) => {
          if (active.current?.id === event.pointerId) {
            move(event, true);
            end(event);
          }
        }}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onPointerLeave={(event) => {
          if (!active.current && event.isPrimary !== false) setHover(null);
        }}
        onContextMenu={(event) => event.preventDefault()}
      >
        {analysis.component.map((id, i) => {
          const r = Math.floor(i / cols),
            c = i % cols,
            n = clues[r][c];
          const bad = started && analysis.conflicts.has(i);
          return (
            <div
              key={i}
              className='pentominous-cell'
              data-cell={i}
              data-status={
                bad ? 'invalid' : analysis.letters[id] ? 'complete' : undefined
              }
              data-current={!!(hover || focus) && area === id}
              data-cursor={focus && !hover && selected === i}
            >
              {n && <strong>{n}</strong>}
              {analysis.badges[id] === i && (
                <b data-offset={!!n}>{analysis.letters[id]}</b>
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
              line.map((mark, c) => {
                const key = [axis, r, c].join('-');
                const hot = hover?.edge?.join('-') === key && !disabled;
                if (!mark && !hot) return null;
                const h = axis === horizontal;
                const x = (c + (h ? 0 : 1)) * 100,
                  y = (r + (h ? 1 : 0)) * 100;
                if (mark === 2 || (!mark && tool === 2)) {
                  return (
                    <path
                      key={key}
                      className='cross'
                      transform={
                        'translate(' +
                        (x + (h ? 50 : 0)) +
                        ' ' +
                        (y + (h ? 0 : 50)) +
                        ')'
                      }
                      d='M-10 -10L10 10M10 -10L-10 10'
                      opacity={mark ? 1 : 0.85}
                    />
                  );
                }
                const invalid =
                  analysis.redundant.has(key) &&
                  analysis.areas[analysis.component[r * cols + c]] <= 5;
                return (
                  <path
                    key={key}
                    d={'M' + x + ' ' + y + (h ? 'h100' : 'v100')}
                    className={invalid ? 'bad' : hot ? 'hot' : undefined}
                    strokeDasharray={mark ? undefined : '12 10'}
                  />
                );
              }),
            ),
          )}
        </svg>
      </div>
      <div
        id={inspectorId}
        className='pentominous-inspector'
        aria-live='polite'
        aria-atomic='true'
        data-bad={started && analysis.conflicts.has(index)}
      >
        <span>
          {t('games.pentominous.cell', { row: row + 1, col: col + 1 })}
        </span>
        <strong>
          {t('games.pentominous.area', { size })} {analysis.letters[area]}
        </strong>
        {clue && <span>{t('games.pentominous.clue', { letter: clue })}</span>}
        <span className='pentominous-reader'>
          {edgeDescription}.{' '}
          {tool === 0 ? t('games.pentominous.erase') : markNames[tool]}
        </span>
      </div>
    </>
  );
}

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
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

// Region adjacency is planar. Removing a least-connected region each
// time leaves at most five painted neighbours when we color in reverse.
function regionColors(regions) {
  const graph = new Map();
  for (const id of regions.flat()) graph.set(id, new Set());
  regions.forEach((row, r) =>
    row.forEach((id, c) => {
      for (const next of [row[c + 1], regions[r + 1]?.[c]]) {
        if (next === undefined || id === next) continue;
        graph.get(id).add(next);
        graph.get(next).add(id);
      }
    }),
  );
  const stack = [];
  while (graph.size) {
    let chosen;
    for (const [id, adjacent] of graph) {
      if (chosen === undefined || adjacent.size < graph.get(chosen).size)
        chosen = id;
    }
    const neighbors = graph.get(chosen);
    graph.delete(chosen);
    stack.push([chosen, neighbors]);
    for (const id of neighbors) graph.get(id).delete(chosen);
  }
  const colors = [];
  for (const [id, neighbors] of stack.reverse()) {
    const used = new Set(Array.from(neighbors, (neighbor) => colors[neighbor]));
    let color = 0;
    while (used.has(color)) color++;
    colors[id] = color;
  }
  return colors;
}

export default function Board({ puzzle, marks, result, change, locked }) {
  const { t } = useTranslation();
  const { size: n, regions } = puzzle;
  const colors = useMemo(() => regionColors(regions), [regions]);
  const [cursor, setCursor] = useState(0);
  const frame = useRef(null);
  const cells = useRef([]);
  const stroke = useRef(null);
  const [capacity, setCapacity] = useState(n);
  const [offset, setOffset] = useState(0);
  const shown = Math.min(n, capacity);
  const left = Math.max(
    (cursor % n) - shown + 1,
    Math.min(offset, cursor % n, n - shown),
  );

  useLayoutEffect(() => {
    const node = frame.current;
    if (!node) return;
    const measure = () =>
      setCapacity(Math.max(1, Math.floor(node.clientWidth / 44)));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const select = (index) => {
    setOffset(left);
    setCursor(index);
  };
  const move = (index) => {
    select(index);
    // The destination may be just beyond the mounted columns.
    cells.current[index]?.focus({ preventScroll: true });
  };
  const focusAfterShift = useRef(true);
  useLayoutEffect(() => {
    if (focusAfterShift.current)
      cells.current[cursor]?.focus({ preventScroll: true });
    focusAfterShift.current = false;
  }, [cursor, left]);

  const paint = (i, value) => {
    select(i);
    if (locked || marks[Math.floor(i / n)][i % n] === value) return;
    change({ type: 'paint', cells: [i], value });
  };
  const press = (event, i, value) => {
    if (event.button !== 0 || event.isPrimary === false || stroke.current)
      return;
    move(i);
    if (locked) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    stroke.current = { id: event.pointerId, value, last: i };
    paint(i, value);
  };
  const drag = (event) => {
    const active = stroke.current;
    if (!active || active.id !== event.pointerId || locked) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.floor(((event.clientX - rect.left) * shown) / rect.width);
    const y = Math.floor(((event.clientY - rect.top) * n) / rect.height);
    if (x < 0 || x >= shown || y < 0 || y >= n) return;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const end = y * n + left + x;
    if (active.last === end) return;
    // Interpolate fast swipes, retaining the brush chosen on pointer down.
    const r = Math.floor(active.last / n),
      c = active.last % n;
    const dy = y - r,
      dx = left + x - c;
    const distance = Math.max(Math.abs(dx), Math.abs(dy));
    const path = [];
    for (let step = 1; step <= distance; step++) {
      const rr = r + Math.round((dy * step) / distance),
        cc = c + Math.round((dx * step) / distance);
      if (marks[rr][cc] !== active.value) path.push(rr * n + cc);
    }
    active.last = end;
    setCursor(end);
    if (path.length)
      change({
        type: 'paint',
        cells: path,
        value: active.value,
        continueStroke: true,
      });
  };
  const release = (event) => {
    if (!stroke.current || stroke.current.id !== event.pointerId) return;
    stroke.current = null;
    cells.current[cursor]?.focus({ preventScroll: true });
  };
  const keyDown = (event, i, value) => {
    if (
      event.altKey ||
      event.isComposing ||
      event.nativeEvent?.isComposing ||
      stroke.current
    )
      return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      if (!event.repeat)
        change({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      return;
    }
    const r = Math.floor(i / n),
      c = i % n;
    let next = i;
    switch (key) {
      case 'arrowleft':
        if (c > 0) next--;
        break;
      case 'arrowright':
        if (c < n - 1) next++;
        break;
      case 'arrowup':
        if (r > 0) next -= n;
        break;
      case 'arrowdown':
        if (r < n - 1) next += n;
        break;
      case ' ':
      case 'enter':
        if (!event.repeat) paint(i, (value + 1) % 3);
        break;
      case 'x':
        if (!event.repeat) paint(i, value === 2 ? 0 : 2);
        break;
      case '0':
      case 'delete':
      case 'backspace':
        paint(i, 0);
        break;
      default:
        return;
    }
    event.preventDefault();
    if (next !== i) {
      focusAfterShift.current = !cells.current[next];
      move(next);
    }
  };
  const shift = (direction) => {
    const start = Math.max(
      0,
      Math.min(n - shown, left + direction * Math.max(shown - 1, 1)),
    );
    const next = cursor + start - left;
    select(next);
    setOffset(start);
  };

  // Put the badge on the first visible square even when a narrow screen
  // clips the region's original corner.
  const visibleRegions = new Set();
  return (
    <>
      {shown < n && (
        <div className='norinori-nav'>
          <button
            type='button'
            aria-label={t('games.norinori.previous')}
            disabled={left === 0}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          <span aria-live='polite'>
            {t('games.norinori.range', {
              first: left + 1,
              last: left + shown,
              total: n,
            })}
          </span>
          <button
            type='button'
            aria-label={t('games.norinori.next')}
            disabled={left + shown === n}
            onClick={() => shift(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      <div className='norinori-frame' ref={frame}>
        <div
          className='norinori-board'
          style={{ '--cols': shown, '--size': n }}
          onPointerMove={drag}
          onPointerUp={release}
          onLostPointerCapture={release}
          onPointerCancel={release}
        >
          {marks.map((line, r) =>
            line.map((value, c) => {
              if (c < left || c >= left + shown) return null;
              const i = r * n + c;

              const region = regions[r][c];
              const count = result.counts[region];
              const badge = !visibleRegions.has(region);
              visibleRegions.add(region);
              const peer = result.partners.get(i);
              const joined =
                peer === undefined
                  ? undefined
                  : peer === i + 1
                    ? 'right'
                    : peer === i - 1
                      ? 'left'
                      : peer > i
                        ? 'bottom'
                        : 'top';
              const isolated = result.singles.has(i);
              const cluster = result.clusters.has(i);
              const invalid = isolated || cluster || count > 2;
              const label =
                value === 1
                  ? t('games.norinori.black')
                  : value === 2
                    ? t('games.norinori.dot')
                    : t('games.norinori.empty');
              return (
                <button
                  type='button'
                  key={i}
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  className='norinori-cell'
                  style={{
                    '--top': regions[r - 1]?.[c] !== region ? '1.5px' : '0px',
                    '--right': regions[r][c + 1] !== region ? '1.5px' : '0px',
                    '--bottom':
                      regions[r + 1]?.[c] !== region ? '1.5px' : '0px',
                    '--left': regions[r][c - 1] !== region ? '1.5px' : '0px',
                  }}
                  data-color={colors[region]}
                  data-region={region}
                  data-value={value}
                  data-state={
                    count > 2 ? 'over' : count === 2 ? 'met' : 'under'
                  }
                  data-join={joined}
                  data-cross={
                    peer !== undefined &&
                    regions[Math.floor(peer / n)][peer % n] !== region
                  }
                  data-error={
                    isolated ? 'single' : cluster ? 'cluster' : undefined
                  }
                  tabIndex={cursor === i ? 0 : -1}
                  aria-invalid={invalid}
                  aria-label={t('games.norinori.cell', {
                    row: r + 1,
                    col: c + 1,
                    value: label,
                    region: region + 1,
                    count,
                  })}
                  aria-disabled={locked}
                  onFocus={() => select(i)}
                  onKeyDown={(event) => keyDown(event, i, value)}
                  onPointerDown={(event) => press(event, i, (value + 1) % 3)}
                  onClick={(event) => {
                    // Pointer presses already painted. Keep keyboard/assistive clicks.
                    if (!event.detail || typeof PointerEvent === 'undefined')
                      paint(i, (value + 1) % 3);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (!stroke.current) paint(i, value === 2 ? 0 : 2);
                  }}
                >
                  <i aria-hidden='true' />
                  {badge && <b aria-hidden='true'>{count}/2</b>}
                </button>
              );
            }),
          )}
        </div>
      </div>
    </>
  );
}

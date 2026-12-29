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
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { BLACK, DOT } from './engine';

const cycle = [BLACK, DOT, 0];
const overviewColors = ['#fff8ed', '#4a241a', '#ffca45'];

function releaseStroke(stroke) {
  const active = stroke.current;
  if (!active) return;
  stroke.current = null;
  try {
    active.target.releasePointerCapture?.(active.id);
  } catch {
    // The browser may have already released capture on cancel or removal.
  }
}

export default function Board({
  puzzle,
  marks,
  result,
  change,
  setPainting,
  locked,
  tool,
  started,
}) {
  const { t } = useTranslation();
  const { size: n, clues } = puzzle;
  const labels = [
    t('games.chocobanana.empty'),
    t('games.chocobanana.black'),
    t('games.chocobanana.white'),
  ];
  const [cursor, setCursor] = useState(0);
  const [hover, setHover] = useState(null);
  const activeIndex = hover ?? cursor;
  const active = result.byCell[activeIndex];
  const target =
    clues[Math.floor(activeIndex / n)][activeIndex % n] || active.target;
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
    let width;
    const measure = () => {
      if (width === node.clientWidth) return;
      // A narrower viewport may unmount the button holding capture.
      // Its pointerup/lostpointercapture will no longer reach the board.
      if (stroke.current) {
        releaseStroke(stroke);
        setPainting(false);
      }
      setHover(null);
      width = node.clientWidth;
      setCapacity(Math.max(1, Math.floor(width / 44)));
    };
    measure();
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(measure)
        : null;
    observer?.observe(node);
    return () => {
      observer?.disconnect();
      releaseStroke(stroke);
    };
  }, [setPainting]);

  const select = (index) => {
    setOffset(left);
    setCursor(index);
  };
  // Wait for the destination column to mount. A keyboard user also needs
  // the active row to stay visible inside the scrolling game viewport.
  const focusAfterShift = useRef('initial');
  useLayoutEffect(() => {
    if (!focusAfterShift.current) return;
    const cell = cells.current[cursor];
    cell?.focus({ preventScroll: true });
    if (focusAfterShift.current === 'keyboard')
      cell?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    focusAfterShift.current = null;
  }, [cursor, left]);

  const paint = (i, value) => {
    select(i);
    if (locked || marks[Math.floor(i / n)][i % n] === value) return;
    change({ type: 'paint', cells: [i], value });
  };
  const press = (event, i, value) => {
    if (event.isPrimary === false || stroke.current) {
      event.preventDefault?.();
      return;
    }
    if (event.button !== 0) return;
    cells.current[i]?.focus({ preventScroll: true });
    if (locked) return;
    setHover(null);
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // The pointer may have ended before this handler ran. No up or
      // lostcapture event can be relied on to end a drag in that case.
      paint(i, value);
      return;
    }
    stroke.current = {
      id: event.pointerId,
      target: event.currentTarget,
      left,
      shown,
      // Use one coordinate system for a stroke, even if a translated
      // status or a storage warning changes height above the board.
      bounds: event.currentTarget.parentElement?.getBoundingClientRect(),
      value,
      last: i,
      edited: marks[Math.floor(i / n)][i % n] !== value,
    };
    setPainting(true);
    paint(i, value);
  };
  const drag = (event) => {
    const active = stroke.current;
    if (!active || active.id !== event.pointerId || locked) return;
    if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY))
      return;
    const rect = active.bounds ?? event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.floor(
      ((event.clientX - rect.left) * active.shown) / rect.width,
    );
    const y = Math.floor(((event.clientY - rect.top) * n) / rect.height);
    if (x < 0 || x >= active.shown || y < 0 || y >= n) return;
    const end = y * n + active.left + x;
    if (active.last === end) return;
    // Fill skipped cells on fast swipes without cycling on backtracking.
    const r = Math.floor(active.last / n),
      c = active.last % n;
    const dy = y - r,
      dx = active.left + x - c;
    const distance = Math.max(Math.abs(dx), Math.abs(dy));
    const path = [];
    for (let step = 1; step <= distance; step++) {
      const rr = r + Math.round((dy * step) / distance),
        cc = c + Math.round((dx * step) / distance);
      if (marks[rr][cc] !== active.value) path.push(rr * n + cc);
    }
    active.last = end;
    setCursor(end);
    if (path.length) {
      change({
        type: 'paint',
        cells: path,
        value: active.value,
        continueStroke: active.edited,
      });
      active.edited = true;
    }
  };
  const release = (event) => {
    if (!stroke.current || stroke.current.id !== event.pointerId) return;
    const last = stroke.current.last;
    releaseStroke(stroke);
    setPainting(false);
    cells.current[last]?.focus({ preventScroll: true });
  };
  const keyDown = (event, i, value) => {
    if (
      event.altKey ||
      event.keyCode === 229 ||
      event.nativeEvent?.keyCode === 229 ||
      event.isComposing ||
      event.nativeEvent?.isComposing ||
      stroke.current
    ) {
      // These keys can also activate a native button through a synthetic
      // click, even if the key handler itself never paints a cell.
      if (event.key === 'Enter' || event.key === ' ') event.preventDefault();
      return;
    }
    setHover(null);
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
      case 'space':
      case 'enter':
        if (!event.repeat) paint(i, cycle[value]);
        break;
      case 'b':
      case 'x':
        if (!event.repeat) paint(i, key === 'b' ? BLACK : DOT);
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
      focusAfterShift.current = 'keyboard';
      select(next);
    }
  };
  const shift = (direction) => {
    if (stroke.current) return;
    setHover(null);
    const start = Math.max(
      0,
      Math.min(n - shown, left + direction * Math.max(shown - 1, 1)),
    );
    const next = cursor + start - left;
    select(next);
    setOffset(start);
  };

  return (
    <>
      {shown < n && (
        <div className='chocobanana-nav'>
          <button
            type='button'
            aria-label={t('games.chocobanana.previous')}
            disabled={left === 0}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          {/* Keep the whole board visible when only a few columns fit. */}
          <svg
            className='chocobanana-overview'
            aria-hidden='true'
            viewBox={`0 0 ${n * 8} ${n * 8}`}
          >
            {marks.map((row, r) =>
              row.map((v, c) => {
                const i = r * n + c;
                return (
                  <g key={i} transform={`translate(${8 * c} ${8 * r})`}>
                    <rect
                      width='8'
                      height='8'
                      fill={
                        started && result.invalid.has(i)
                          ? '#df3444'
                          : overviewColors[v]
                      }
                      stroke='#ac7969'
                      strokeWidth='.4'
                    />
                    {clues[r][c] > 0 && (
                      <circle
                        cx='4'
                        cy='4'
                        r='1.5'
                        fill={v === BLACK ? '#ffe8ac' : '#502013'}
                      />
                    )}
                  </g>
                );
              }),
            )}
            <rect
              x={left * 8 + 1}
              y='1'
              width={shown * 8 - 2}
              height={n * 8 - 2}
              fill='none'
              stroke='#df8626'
              strokeWidth='2'
            />
          </svg>
          <span aria-live='polite'>
            {t('games.chocobanana.range', {
              first: left + 1,
              last: left + shown,
              total: n,
            })}
          </span>
          <button
            type='button'
            aria-label={t('games.chocobanana.next')}
            disabled={left + shown === n}
            onClick={() => shift(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      <div
        className='chocobanana-inspector'
        role='status'
        data-status={started ? active.status : undefined}
      >
        {!started
          ? t('games.chocobanana.instructions')
          : target
            ? t('games.chocobanana.clue', { count: active.area, target })
            : t('games.chocobanana.unclued', { count: active.area })}
      </div>
      <div className='chocobanana-frame' ref={frame}>
        <div
          className='chocobanana-board'
          style={{ '--cols': shown }}
          onPointerMove={drag}
          onPointerUp={(event) => {
            // A fast swipe can end beyond the last delivered move.
            drag(event);
            release(event);
          }}
          onLostPointerCapture={release}
          onPointerCancel={release}
        >
          {marks.map((line, r) =>
            line.map((value, c) => {
              if (c < left || c >= left + shown) return null;
              const i = r * n + c;
              const clue = clues[r][c] || undefined;
              const paintValue = tool ?? cycle[value];
              const invalid = started && result.invalid.has(i);
              const label = clue
                ? labels[value] +
                  ' · ' +
                  t('games.chocobanana.number', { target: clue })
                : labels[value];
              // Round only exposed corners, including at the edge of a mobile page.
              let shape;
              if (value === BLACK) {
                const top = marks[r - 1]?.[c] !== BLACK,
                  right = c === left + shown - 1 || line[c + 1] !== BLACK,
                  bottom = marks[r + 1]?.[c] !== BLACK,
                  start = c === left || line[c - 1] !== BLACK;
                shape = {
                  borderRadius: [
                    top && start,
                    top && right,
                    bottom && right,
                    bottom && start,
                  ]
                    .map((corner) => (corner ? '10px' : '0'))
                    .join(' '),
                  '--edges': [top, right, bottom, start]
                    .map((edge) => (edge ? '3px' : '0'))
                    .join(' '),
                };
              }
              return (
                <button
                  type='button'
                  key={i}
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  className='chocobanana-cell'
                  style={shape}
                  data-value={value}
                  data-clue={clue}
                  data-active={activeIndex === i}
                  data-invalid={invalid}
                  onPointerEnter={(event) => {
                    if (!stroke.current && event.pointerType !== 'touch')
                      setHover(i);
                  }}
                  onPointerLeave={() => setHover(null)}
                  tabIndex={cursor === i ? 0 : -1}
                  aria-invalid={invalid}
                  aria-label={t('games.chocobanana.cell', {
                    row: r + 1,
                    col: c + 1,
                    value: label,
                  })}
                  aria-disabled={locked}
                  aria-pressed={value === BLACK}
                  onFocus={() => {
                    if (!stroke.current && cursor !== i) select(i);
                  }}
                  onKeyDown={(event) => keyDown(event, i, value)}
                  onPointerDown={(event) => press(event, i, paintValue)}
                  onClick={(event) => {
                    // Pointer presses already painted. Keep keyboard/assistive clicks.
                    if (
                      !stroke.current &&
                      !event.nativeEvent?.pointerType &&
                      (!event.detail || typeof PointerEvent === 'undefined')
                    )
                      paint(i, paintValue);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (
                      !stroke.current &&
                      event.nativeEvent?.pointerType !== 'touch' &&
                      !event.nativeEvent?.sourceCapabilities?.firesTouchEvents
                    )
                      paint(i, value === DOT ? 0 : DOT);
                  }}
                >
                  <i aria-hidden='true' />
                  {clue !== undefined && <b aria-hidden='true'>{clue}</b>}
                </button>
              );
            }),
          )}
        </div>
      </div>
    </>
  );
}

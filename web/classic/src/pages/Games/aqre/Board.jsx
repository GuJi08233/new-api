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
const overviewColors = ['#fff5d7', '#123b46', '#d9b189'];

export default function Board({ puzzle, marks, result, change, locked, tool }) {
  const { t } = useTranslation();
  const { size: n, regions } = puzzle;
  const labels = [
    t('games.aqre.empty'),
    t('games.aqre.black'),
    t('games.aqre.white'),
  ];
  const [cursor, setCursor] = useState(0);
  const [hover, setHover] = useState(null);
  const activeIndex = hover ?? cursor;
  const activeId = regions[Math.floor(activeIndex / n)][activeIndex % n];
  const area = result.areas[activeId];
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
    if (typeof ResizeObserver === 'undefined') {
      globalThis.window?.addEventListener('resize', measure);
      return () => globalThis.window?.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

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
      // Capture on the stable board instead of the cell. A narrow resize can
      // unmount the cell that received the press while the pointer is down.
      event.currentTarget.parentElement?.setPointerCapture?.(event.pointerId);
    } catch {
      // The pointer may have ended before this handler ran. No up or
      // lostcapture event can be relied on to end a drag in that case.
      paint(i, value);
      return;
    }
    stroke.current = {
      id: event.pointerId,
      value,
      last: i,
      edited: marks[Math.floor(i / n)][i % n] !== value,
    };
    paint(i, value);
  };
  const drag = (event) => {
    const active = stroke.current;
    if (!active || active.id !== event.pointerId || locked) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.floor(((event.clientX - rect.left) * shown) / rect.width);
    const y = Math.floor(((event.clientY - rect.top) * n) / rect.height);
    if (x < 0 || x >= shown || y < 0 || y >= n) return;
    const end = y * n + left + x;
    if (active.last === end) return;
    // Fill skipped cells on fast swipes without cycling on backtracking.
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
    stroke.current = null;
    cells.current[cursor]?.focus({ preventScroll: true });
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
        <div className='aqre-nav'>
          <button
            type='button'
            aria-label={t('games.aqre.previous')}
            disabled={left === 0}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          {/* Keep the whole board visible when only a few columns fit. */}
          <svg
            className='aqre-overview'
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
                        result.invalid.has(i) ||
                        (v === BLACK &&
                          result.areas[regions[r][c]].status === 'over')
                          ? '#e52637'
                          : overviewColors[v]
                      }
                      stroke='#ab784e'
                      strokeWidth='.4'
                    />
                    {regions[r - 1]?.[c] !== regions[r][c] && (
                      <path d='M0 0H8' stroke='#431d13' />
                    )}
                    {regions[r][c - 1] !== regions[r][c] && (
                      <path d='M0 0V8' stroke='#431d13' />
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
            {t('games.aqre.range', {
              first: left + 1,
              last: left + shown,
              total: n,
            })}
          </span>
          <button
            type='button'
            aria-label={t('games.aqre.next')}
            disabled={left + shown === n}
            onClick={() => shift(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      <div className='aqre-inspector' role='status' data-status={area.status}>
        {area.target >= 0 ? (
          <>
            <span>{t('games.aqre.region')}</span>
            <b>
              {area.count} / {area.target}
            </b>
            <span>
              {area.status === 'met'
                ? t('games.aqre.met')
                : area.status === 'over'
                  ? t('games.aqre.over')
                  : t('games.aqre.under')}
            </span>
          </>
        ) : (
          t('games.aqre.unclued')
        )}
      </div>
      <div className='aqre-frame' ref={frame}>
        <div
          className='aqre-board'
          style={{ '--cols': shown }}
          onPointerMove={drag}
          onPointerUp={release}
          onLostPointerCapture={release}
          onPointerCancel={release}
        >
          {marks.map((line, r) =>
            line.map((value, c) => {
              if (c < left || c >= left + shown) return null;
              const i = r * n + c;
              const id = regions[r][c];
              const info = result.areas[id];
              const clue =
                info.first === i && info.target >= 0 ? info.target : undefined;
              const paintValue = tool ?? cycle[value];
              const invalid = result.invalid.has(i);
              const count =
                info.target >= 0
                  ? t('games.aqre.clue', {
                      count: info.count,
                      target: info.target,
                    })
                  : t('games.aqre.unclued');
              const walls = [
                regions[r - 1]?.[c] !== id,
                regions[r][c + 1] !== id,
                regions[r + 1]?.[c] !== id,
                regions[r][c - 1] !== id,
              ]
                .map((edge, side) =>
                  edge ? (side === 0 || side === 3 ? '2px' : '1px') : '0',
                )
                .join(' ');
              return (
                <button
                  type='button'
                  key={i}
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  className='aqre-cell'
                  style={{ '--walls': walls }}
                  data-value={value}
                  data-clue={clue}
                  data-status={info.status}
                  data-active={activeId === id}
                  data-invalid={invalid}
                  onPointerEnter={(event) => {
                    if (!stroke.current && event.pointerType !== 'touch')
                      setHover(i);
                  }}
                  onPointerLeave={() => setHover(null)}
                  tabIndex={cursor === i ? 0 : -1}
                  aria-invalid={
                    invalid ||
                    info.status === 'over' ||
                    info.status === 'impossible'
                  }
                  aria-label={t('games.aqre.cell', {
                    row: r + 1,
                    col: c + 1,
                    value: labels[value] + ' · ' + count,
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

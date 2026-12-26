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
import { ChevronLeft, ChevronRight, Scan } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { crossConflicts, inspect, layout } from './engine';

const colors = ['mint', 'apricot', 'blue', 'lilac', 'lime', 'sand'];

function selection(start, end, n, rects, index) {
  const top = Math.floor(start / n),
    left = start % n;
  const bottom = Math.floor(end / n),
    right = end % n;
  const r = Math.min(top, bottom),
    c = Math.min(left, right);
  const h = Math.abs(bottom - top) + 1,
    w = Math.abs(right - left) + 1;
  const overlap = rects.some(
    (other, i) =>
      i !== index &&
      r < other.r + other.h &&
      r + h > other.r &&
      c < other.c + other.w &&
      c + w > other.c,
  );
  return { box: { r, c, h, w }, overlap, index };
}

export function isComposing(event) {
  return (
    event.isComposing ||
    event.nativeEvent?.isComposing ||
    event.keyCode === 229 ||
    event.nativeEvent?.keyCode === 229
  );
}

function pointerCell(event, bounds, n) {
  const c = Math.floor(((event.clientX - bounds.left) * n) / bounds.width);
  const r = Math.floor(((event.clientY - bounds.top) * n) / bounds.height);
  if (!(r >= 0 && r < n && c >= 0 && c < n)) return null;
  return r * n + c;
}

function Frame({ box, tone, state, preview }) {
  return (
    <div
      aria-hidden='true'
      className={preview ? 'tatamibari-preview' : 'tatamibari-rect'}
      data-tone={tone}
      data-state={state}
      style={{
        gridColumn: `${box.c + 1} / span ${box.w}`,
        gridRow: `${box.r + 1} / span ${box.h}`,
      }}
    />
  );
}

export default function Board({ puzzle, rects, analysis, disabled, onEdit }) {
  const { t } = useTranslation();
  const { size: n, clues } = puzzle;
  const { owners, states } = analysis;
  const hintId = useId();
  const grid = useRef(null);
  const viewport = useRef(null);
  const drag = useRef(null);
  const [cursor, setCursor] = useState(0);
  const [anchor, setAnchor] = useState(null);
  const [preview, setPreview] = useState(null);
  const [blocked, setBlocked] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [overview, setOverview] = useState(false);

  const crosses = useMemo(() => {
    if (!preview || preview.overlap) return analysis.crosses;
    const boxes = rects.slice();
    boxes[preview.index < 0 ? boxes.length : preview.index] = preview.box;
    return crossConflicts(n, layout(n, boxes));
  }, [preview, rects, n, analysis.crosses]);

  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const resize = () => {
      const small = node.clientWidth < n * 44;
      setNarrow(small);
      if (!small) setOverview(false);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    return () => observer.disconnect();
  }, [n]);

  // An undo, external reset or receipt also retires any pending gesture.
  useLayoutEffect(() => {
    drag.current = null;
    setAnchor(null);
    setPreview(null);
    setBlocked(false);
  }, [rects, disabled, overview]);

  // Reuse cell announcements during a drag. Only its endpoints change.
  const cellLabels = useMemo(
    () =>
      clues.map((row, r) =>
        row.map(
          (clue, c) =>
            t('games.tatamibari.cell', { row: r + 1, col: c + 1 }) +
            (clue ? ' · ' + t('games.tatamibari.clue', { shape: clue }) : ''),
        ),
      ),
    [clues, t],
  );
  const labels = {
    match: t('games.tatamibari.match'),
    empty: t('games.tatamibari.empty'),
    multiple: t('games.tatamibari.multiple'),
    mismatch: t('games.tatamibari.mismatch'),
    overlap: t('games.tatamibari.overlap'),
    shape: t('games.tatamibari.shape'),
    cross: t('games.tatamibari.cross'),
  };
  let previewState = null;
  if (preview) {
    const { box, overlap } = preview;
    previewState = overlap ? 'overlap' : inspect(clues, box);
    if (
      previewState === 'match' &&
      crosses.some(
        ({ r, c }) =>
          (r === box.r || r === box.r + box.h) &&
          (c === box.c || c === box.c + box.w),
      )
    )
      previewState = 'cross';
  }
  const sizeLabel = (box) => `${box.w} × ${box.h} = ${box.w * box.h}`;
  const cancel = () => {
    drag.current = null;
    setPreview(null);
    setAnchor(null);
    setBlocked(false);
  };
  const commit = (selected) => {
    cancel();
    if (selected.overlap) {
      setBlocked(true);
      return;
    }
    const { box, index } = selected;
    // Choosing the same corner twice draws a one-cell square.
    onEdit({ type: 'draw', box, index });
  };

  const choose = (i) => {
    if (disabled || overview || drag.current) return;
    setCursor(i);
    setBlocked(false);
    if (anchor !== null) {
      commit(selection(anchor, i, n, rects, -1));
    } else if (owners[i] !== -1) {
      onEdit({ type: 'remove', index: owners[i] });
    } else {
      setAnchor(i);
      setPreview(null);
    }
  };
  const press = (e, i) => {
    if (disabled || overview || e.altKey || isComposing(e)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
      return;
    }
    if (drag.current) return;
    let next = i;
    switch (e.key) {
      case 'ArrowLeft':
        if (i % n) next--;
        break;
      case 'ArrowRight':
        if (i % n < n - 1) next++;
        break;
      case 'ArrowUp':
        if (i >= n) next -= n;
        break;
      case 'ArrowDown':
        if (i < n * (n - 1)) next += n;
        break;
      case 'Home':
        next = e.ctrlKey ? 0 : i - (i % n);
        break;
      case 'End':
        next = e.ctrlKey ? n * n - 1 : i - (i % n) + n - 1;
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (!e.repeat) choose(i);
        return;
      case 'Backspace':
      case 'Delete':
        e.preventDefault();
        cancel();
        if (owners[i] !== -1) onEdit({ type: 'remove', index: owners[i] });
        return;
      default:
        return;
    }
    e.preventDefault();
    setCursor(next);
    if (anchor !== null) setPreview(selection(anchor, next, n, rects, -1));
    grid.current?.querySelector(`[data-cell="${next}"]`)?.focus();
  };

  const start = (e, i) => {
    if (
      disabled ||
      overview ||
      drag.current ||
      e.button !== 0 ||
      e.isPrimary === false
    )
      return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const origin = anchor ?? i;
    const index = anchor === null ? owners[i] : -1;
    drag.current = {
      id: e.pointerId,
      origin,
      index,
      last: i,
      x: e.clientX,
      y: e.clientY,
      moved: false,
      bounds: grid.current.getBoundingClientRect(),
    };
    setBlocked(false);
    setCursor(i);
    setPreview(selection(origin, i, n, rects, index));
  };

  const move = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const i = pointerCell(e, d.bounds, n);
    // A deliberate drag can start and end in the same cell. Keep taps
    // available for choosing distant corners on a scrollable board.
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 4) d.moved = true;
    if (i === d.last) return;
    d.last = i;
    setPreview(i === null ? null : selection(d.origin, i, n, rects, d.index));
  };

  const release = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const i = pointerCell(e, d.bounds, n);
    if (disabled || i === null) return cancel();
    setPreview(null);
    if (
      i === d.origin &&
      !d.moved &&
      Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4
    )
      choose(i);
    else commit(selection(d.origin, i, n, rects, d.index));
  };

  const abort = (e) => {
    if (drag.current?.id === e.pointerId) cancel();
  };

  return (
    <>
      <div
        className='tatamibari-readout'
        role='status'
        aria-atomic='true'
        data-state={blocked ? 'overlap' : previewState || 'idle'}
      >
        <span className='tatamibari-measure' aria-hidden='true'>
          {t('games.tatamibari.change')}
        </span>
        <span>
          {disabled ? null : preview ? (
            <>
              <b>{sizeLabel(preview.box)}</b> {labels[previewState]}
            </>
          ) : blocked ? (
            labels.overlap
          ) : anchor !== null ? (
            t('games.tatamibari.second')
          ) : (
            t('games.tatamibari.change')
          )}
        </span>
      </div>
      <div className='tatamibari-viewport' ref={viewport}>
        <div
          className='tatamibari-board'
          style={{ '--size': n }}
          data-overview={overview}
          ref={grid}
          role='grid'
          aria-label={t('games.tatamibari.board', { size: n })}
          aria-describedby={hintId}
          aria-readonly={overview || disabled}
          onPointerMove={move}
          onPointerUp={release}
          onPointerCancel={abort}
          onLostPointerCapture={abort}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div aria-hidden='true' className='tatamibari-frames'>
            {rects.map((box, i) =>
              preview?.index === i ? null : (
                <Frame
                  key={i}
                  box={box}
                  state={states[i]}
                  tone={colors[i % colors.length]}
                />
              ),
            )}
            {preview && (
              <Frame box={preview.box} state={previewState} preview />
            )}
            {crosses.map(({ r, c }) => (
              <span
                key={`${r}:${c}`}
                className='tatamibari-cross'
                style={{
                  gridColumn: `${c} / span 2`,
                  gridRow: `${r} / span 2`,
                }}
                title={t('games.tatamibari.cross')}
              >
                ×
              </span>
            ))}
          </div>
          {clues.map((row, r) => (
            <div role='row' key={r}>
              {row.map((clue, c) => {
                const i = r * n + c;
                const index = owners[i];
                const box = rects[index];
                const label =
                  cellLabels[r][c] +
                  (box
                    ? ' · ' + sizeLabel(box) + ' · ' + labels[states[index]]
                    : '');
                if (overview)
                  return (
                    <span role='gridcell' key={i} aria-label={label}>
                      {clue || ''}
                    </span>
                  );
                return (
                  <button
                    type='button'
                    key={i}
                    role='gridcell'
                    data-cell={i}
                    tabIndex={cursor === i ? 0 : -1}
                    aria-label={label}
                    aria-selected={anchor === i}
                    aria-invalid={!!box && states[index] !== 'match'}
                    disabled={disabled}
                    onFocus={() => setCursor(i)}
                    onPointerDown={(e) => start(e, i)}
                    onKeyDown={(e) => press(e, i)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (
                        disabled ||
                        drag.current ||
                        e.nativeEvent?.pointerType === 'touch'
                      )
                        return;
                      cancel();
                      if (index !== -1) onEdit({ type: 'remove', index });
                    }}
                    onClick={(e) => {
                      if (e.detail === 0 && !isComposing(e)) choose(i);
                    }}
                  >
                    {clue || ''}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {narrow && (
        <div className='tatamibari-nav'>
          <button
            type='button'
            disabled={overview}
            aria-label={t('games.tatamibari.left')}
            onClick={() => {
              viewport.current.scrollLeft -= 132;
            }}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type='button'
            aria-pressed={overview}
            onClick={() => setOverview(!overview)}
          >
            <Scan size={16} />
            {overview
              ? t('games.tatamibari.back')
              : t('games.tatamibari.overview')}
          </button>
          <button
            type='button'
            disabled={overview}
            aria-label={t('games.tatamibari.right')}
            onClick={() => {
              viewport.current.scrollLeft += 132;
            }}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
      <span className='tatamibari-sr' id={hintId}>
        {t('games.tatamibari.keyboard')}
      </span>
    </>
  );
}

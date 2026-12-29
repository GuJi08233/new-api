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

import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { rayTargets } from './engine';

const directions = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  a: [0, -1],
  d: [0, 1],
  w: [-1, 0],
  s: [1, 0],
};

export function isComposing(event) {
  return (
    event.isComposing ||
    event.nativeEvent?.isComposing ||
    event.keyCode === 229 ||
    event.nativeEvent?.keyCode === 229
  );
}
function Ray({ n, source, tip, preview, conflict }) {
  const x = (source % n) + 0.5;
  const y = Math.floor(source / n) + 0.5;
  const dx = (tip % n) + 0.5 - x;
  const dy = Math.floor(tip / n) + 0.5 - y;
  const angle = dx ? (dx > 0 ? 0 : 180) : dy > 0 ? 90 : -90;
  const length = Math.abs(dx || dy);
  return (
    <g
      transform={`translate(${x} ${y}) rotate(${angle})`}
      className={
        preview
          ? 'fourwinds-preview'
          : conflict
            ? 'fourwinds-excess'
            : undefined
      }
    >
      <path d={`M.34 0H${length}`} stroke='currentColor' strokeWidth='.1' />
      <path
        transform={`translate(${length} 0)`}
        d='M.19 0L-.14 -.2V.2Z'
        fill='currentColor'
      />
    </g>
  );
}

export default function Board({
  puzzle,
  analysis,
  disabled,
  onEdit,
  onPainting,
}) {
  const { t } = useTranslation();
  const { size: n, clues } = puzzle;
  const cells = clues.flat();
  const { owner, counts, rays, conflicts } = analysis;
  const [cursor, setCursor] = useState(() => cells.findIndex((v) => v > 0));
  const [selected, setSelected] = useState(null);
  const [preview, setPreview] = useState(null);
  const board = useRef(null);
  const active = useRef(null);
  const targets = rayTargets(puzzle, analysis, selected);

  const release = useCallback(() => {
    const stroke = active.current;
    if (!stroke) return;
    active.current = null;
    setPreview(null);
    onPainting(false);
    try {
      stroke.element.releasePointerCapture?.(stroke.id);
    } catch {
      // The browser can revoke capture before pointercancel.
    }
  }, [onPainting]);

  // An undo, a resized board or loss of focus cancels the pending gesture.
  useLayoutEffect(() => {
    const events = globalThis.window;
    events?.addEventListener('blur', release);
    events?.addEventListener('resize', release);
    events?.addEventListener('pagehide', release);
    return () => {
      events?.removeEventListener('blur', release);
      events?.removeEventListener('resize', release);
      events?.removeEventListener('pagehide', release);
      release();
    };
  }, [release, analysis, disabled]);

  const focus = (cell, reveal = false) => {
    setCursor(cell);
    const node = board.current?.querySelector?.(`[data-cell="${cell}"]`);
    node?.focus({ preventScroll: true });
    if (reveal) node?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };

  const activate = (cell, erase = false, source = selected) => {
    if (disabled || active.current) return;
    focus(cell);
    if (cells[cell] >= 0) {
      if (!erase) setSelected(cell);
      return;
    }
    // A covered square identifies its own source, including on touch.
    const from = owner[cell] >= 0 ? owner[cell] : source;
    const target = rayTargets(puzzle, analysis, from).get(cell);
    if (!target || (erase && !target.length)) return;
    setSelected(from);
    onEdit({ type: 'ray', target, erase });
  };

  const begin = (event, cell) => {
    if (
      disabled ||
      active.current ||
      event.isPrimary === false ||
      (event.button !== 0 && event.button !== 2)
    )
      return;
    event.preventDefault();
    if (event.button === 2) {
      if (owner[cell] >= 0) activate(cell, true);
      return;
    }
    focus(cell);
    const source =
      cells[cell] >= 0 ? cell : owner[cell] >= 0 ? owner[cell] : selected;
    if (source === null) return;
    setSelected(source);
    const element = board.current;
    if (!element?.setPointerCapture) {
      activate(cell, false, source);
      return;
    }
    try {
      element.setPointerCapture(event.pointerId);
    } catch {
      activate(cell, false, source);
      return;
    }
    active.current = {
      id: event.pointerId,
      source,
      cell,
      element,
      rect: element.getBoundingClientRect(),
    };
    onPainting(true);
  };

  const move = (event, ending = false) => {
    const stroke = active.current;
    if (!stroke || event.pointerId !== stroke.id) return;
    const { source, element } = stroke;
    const rect = element.getBoundingClientRect();
    if (
      disabled ||
      rect.width !== stroke.rect.width ||
      rect.height !== stroke.rect.height ||
      (ending ? event.button !== 0 : event.buttons !== 1)
    ) {
      release();
      return;
    }
    const x = Math.floor(((event.clientX - rect.left) * n) / rect.width);
    const y = Math.floor(((event.clientY - rect.top) * n) / rect.height);
    const cell = x >= 0 && x < n && y >= 0 && y < n ? y * n + x : -1;
    const target = rayTargets(puzzle, analysis, source).get(cell);
    if (!ending) {
      setPreview(target ? cell : null);
      return;
    }
    release();
    // Resolve once on pointerup so even a long ray is one undoable move.
    if (cell === stroke.cell || target) activate(cell, false, source);
  };

  const keyDown = (event, cell) => {
    if (
      disabled ||
      isComposing(event) ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (key === 'Escape') {
      event.preventDefault();
      release();
      setSelected(null);
      return;
    }
    if (active.current) return;
    if (Object.hasOwn(directions, key)) {
      event.preventDefault();
      const [dy, dx] = directions[key];
      const y = Math.floor(cell / n) + dy,
        x = (cell % n) + dx;
      if (x >= 0 && x < n && y >= 0 && y < n) focus(y * n + x, true);
      return;
    }
    const erase = key === 'Delete' || key === 'Backspace';
    if (erase || key === ' ' || key === 'Enter') {
      event.preventDefault();
      if (!event.repeat && (!erase || owner[cell] >= 0)) activate(cell, erase);
    }
  };

  return (
    <>
      <div
        ref={board}
        className='fourwinds-board'
        style={{ '--n': n }}
        role='grid'
        aria-label={t('games.fourwinds.board', { size: n })}
        onPointerMove={(event) => move(event)}
        onPointerUp={(event) => move(event, true)}
        onPointerCancel={(event) => {
          if (event.pointerId === active.current?.id) release();
        }}
        onLostPointerCapture={(event) => {
          if (event.pointerId === active.current?.id) release();
        }}
        // A menu may arrive after the next stroke. Only the press edits.
        onContextMenu={(event) => event.preventDefault()}
      >
        {clues.map((row, y) => (
          <div key={y} role='row'>
            {row.map((clue, x) => {
              const cell = y * n + x;
              const numbered = clue >= 0;
              const from = owner[cell];
              const state = numbered
                ? t('games.fourwinds.clue', { clue, hits: counts[cell] })
                : from >= 0
                  ? t('games.fourwinds.linked', {
                      row: Math.floor(from / n) + 1,
                      col: (from % n) + 1,
                    })
                  : t('games.fourwinds.empty');
              return (
                <div
                  key={cell}
                  role='gridcell'
                  data-cell={cell}
                  className='fourwinds-cell'
                  aria-label={t('games.fourwinds.cell', {
                    row: y + 1,
                    col: x + 1,
                    state,
                  })}
                  aria-disabled={disabled}
                  aria-selected={cell === selected}
                  aria-invalid={conflicts.has(cell)}
                  tabIndex={!disabled && cursor === cell ? 0 : -1}
                  data-target={(targets.has(cell) && !disabled) || undefined}
                  data-clue={numbered ? clue : undefined}
                  data-done={(numbered && counts[cell] === clue) || undefined}
                  onFocus={() => setCursor(cell)}
                  onKeyDown={(event) => keyDown(event, cell)}
                  onPointerDown={(event) => begin(event, cell)}
                  onClick={(event) => {
                    if (event.detail === 0) activate(cell);
                  }}
                >
                  {numbered && <span>{clue}</span>}
                </div>
              );
            })}
          </div>
        ))}
        <svg viewBox={`0 0 ${n} ${n}`} aria-hidden='true'>
          {rays.map((ray) => (
            <Ray
              key={ray.tip}
              n={n}
              {...ray}
              conflict={conflicts.has(ray.source)}
            />
          ))}
          {preview !== null && selected !== null && (
            <Ray n={n} source={selected} tip={preview} preview />
          )}
        </svg>
      </div>
      <div className='fourwinds-measure' role='status'>
        {selected !== null &&
          !disabled &&
          t('games.fourwinds.clue', {
            clue: cells[selected],
            hits: counts[selected],
          })}
      </div>
    </>
  );
}

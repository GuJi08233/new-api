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

import React, { useEffect, useRef, useState } from 'react';
import { Lightbulb, RotateCcw, Undo2, Zap } from 'lucide-react';
import { RANK_LABELS } from '../common/cards';
import { shouldIgnoreGameKey } from '../common/gameKeys';
import { beginSwipe, swipeDelta } from '../common/pointer';
import {
  canDeal,
  canMove,
  canUndo,
  COLUMNS,
  hint,
  points,
  rank,
  runLength,
  suit,
} from './engine';

const symbols = ['♠', '♥'];

export function Face({ card, full = true }) {
  const value = rank(card);
  const symbol = symbols[suit(card)];
  return (
    <span
      className={'spider-face' + (suit(card) ? ' spider-red' : '')}
      aria-hidden='true'
    >
      <span className='spider-rank'>
        {RANK_LABELS[value - 1]}
        <b>{symbol}</b>
      </span>
      {full && (
        <>
          <span className='spider-pip'>
            {value > 10 && (
              <svg viewBox='0 0 44 21' fill='currentColor'>
                <path d='M2 3 13 10 22 0 31 10 42 3 37 17H7Z' />
                <path d='M7 20H37' stroke='currentColor' strokeWidth='2' />
                <path d='m22 5 3 5-3 4-3-4Z' fill='#fff4d5' />
              </svg>
            )}
            {symbol}
          </span>
          <span className='spider-rank spider-inverted'>
            {RANK_LABELS[value - 1]}
            <b>{symbol}</b>
          </span>
        </>
      )}
    </span>
  );
}

export default function Board({ game, onAction, onQuit, t }) {
  const [selected, setSelected] = useState(null);
  const [suggestion, setSuggestion] = useState(null);
  const [smart, setSmart] = useState(false);
  const [dragging, setDragging] = useState(false);
  const pointer = useRef(null);
  const suppressClick = useRef(false);
  const rows = game.stock.length / COLUMNS;
  const dealable = canDeal(game);
  const targets = game.tableau.map(
    (_, col) => selected && canMove(game, selected.from, col, selected.count),
  );

  function clearSelection() {
    setSelected(null);
    setSuggestion(null);
  }

  function play(action) {
    clearSelection();
    onAction(action);
  }

  function pick(from, count) {
    if (targets[from]) {
      play({ type: 'move', ...selected, to: from });
      return;
    }
    clearSelection();
    if (!count || count > runLength(game, from)) return;
    if (from === selected?.from && count === selected.count) return;
    const source = { from, count };
    const move = smart && hint(game, source);
    if (move) play(move);
    else setSelected(source);
  }

  function showHint() {
    const move = hint(game);
    setSuggestion(move || { type: 'stuck' });
    setSelected(
      move?.type === 'move' ? { from: move.from, count: move.count } : null,
    );
  }

  useEffect(() => {
    if (typeof window === 'undefined') return;
    function keyDown(event) {
      if (
        event.repeat ||
        pointer.current ||
        event.altKey ||
        shouldIgnoreGameKey(event)
      )
        return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && (key !== 'z' || event.shiftKey))
        return;
      if (key === 'escape') clearSelection();
      else if (key === 'h') showHint();
      else if (key === 'd' && dealable) play({ type: 'deal' });
      else if ((key === 'u' || key === 'z') && canUndo(game))
        play({ type: 'undo' });
      else if (/^[0-9]$/.test(key)) {
        const col = (Number(key) + 9) % COLUMNS;
        pick(col, runLength(game, col));
      } else return;
      event.preventDefault();
    }
    window.addEventListener('keydown', keyDown);
    return () => window.removeEventListener('keydown', keyDown);
  });

  function startDrag(event, from, count) {
    if (pointer.current || event.button !== 0 || event.isPrimary === false)
      return;
    suppressClick.current = false;
    if (count > runLength(game, from)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointer.current = { ...beginSwipe(null, event), from, count };
  }

  function moveDrag(event) {
    const drag = pointer.current;
    if (!drag || drag.id !== event.pointerId) return;
    const delta = swipeDelta(drag, event, drag.moved ? 0 : 6);
    if (!delta) return;
    if (!drag.moved) {
      drag.moved = true;
      setDragging(true);
      setSelected({ from: drag.from, count: drag.count });
      setSuggestion(null);
    }
    event.currentTarget.style.setProperty('--drag-x', delta.x + 'px');
    event.currentTarget.style.setProperty('--drag-y', delta.y + 'px');
  }

  function endDrag(event) {
    const drag = pointer.current;
    if (!drag || drag.id !== event.pointerId) return;
    pointer.current = null;
    if (!drag.moved) return;
    suppressClick.current = true;
    setDragging(false);
    clearSelection();
    if (event.type !== 'pointerup') return;
    const hit = event.currentTarget.ownerDocument
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest('[data-column]');
    if (!hit || !event.currentTarget.contains(hit)) return;
    const to = Number(hit.dataset.column);
    if (canMove(game, drag.from, to, drag.count))
      play({ type: 'move', from: drag.from, to, count: drag.count });
  }

  let tip = t('games.spider.tip');
  if (suggestion?.type === 'move') {
    tip = t('games.spider.suggest', {
      from: suggestion.from + 1,
      to: suggestion.to + 1,
    });
  } else if (suggestion?.type === 'deal') tip = t('games.spider.dealHint');
  else if (suggestion?.type === 'stuck') tip = t('games.spider.stuck');
  else if (selected)
    tip = targets.some(Boolean)
      ? t('games.spider.target')
      : t('games.spider.blocked');
  else if (rows && !dealable) tip = t('games.spider.fill');
  else if (smart) tip = t('games.spider.smartTip');

  return (
    <section
      className='spider-table spider-felt'
      aria-label={t('games.spider.board')}
    >
      <div className='spider-stats'>
        <span>
          {t('games.spider.moves')}
          <strong>{game.moves}</strong>
        </span>
        <span>
          {t('games.spider.points')}
          <strong>{points(game)}</strong>
        </span>
        <span>
          {t('games.spider.sets')}
          <strong>{game.completed.length}/8</strong>
        </span>
        <div className='spider-sets' aria-hidden='true'>
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i} data-suit={game.completed[i]}>
              {symbols[game.completed[i]]}
            </span>
          ))}
        </div>
        <button
          type='button'
          className='spider-stock'
          disabled={!dealable}
          data-hint={suggestion?.type === 'deal' || undefined}
          aria-keyshortcuts='D'
          onClick={() => play({ type: 'deal' })}
        >
          <span aria-hidden='true'>
            {Array.from({ length: rows }, (_, i) => (
              <i key={i} className='spider-back' />
            ))}
          </span>
          {t('games.spider.deal')} · {rows}
        </button>
      </div>
      <div
        className='spider-columns'
        data-dragging={dragging || undefined}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onClickCapture={(event) => {
          if (pointer.current || (suppressClick.current && event.detail))
            event.stopPropagation();
          suppressClick.current = false;
        }}
      >
        {game.tableau.map((pile, col) => {
          const movable = runLength(game, col);
          const label = t('games.spider.column', { n: col + 1 });
          return (
            <div
              key={col}
              data-column={col}
              data-target={targets[col] || undefined}
              data-hint={suggestion?.to === col || undefined}
              className='spider-column'
              onClick={(event) => {
                if (targets[col] && !event.target.closest('button'))
                  pick(col, 0);
              }}
            >
              <span className='spider-number' aria-hidden='true'>
                {col + 1}
              </span>
              {pile.map((card, index) => {
                if (index < game.hidden[col])
                  return (
                    <span
                      className='spider-back'
                      aria-hidden='true'
                      key={index}
                    />
                  );
                const count = pile.length - index;
                const picked =
                  selected?.from === col && count <= selected.count;
                return (
                  <button
                    key={index}
                    className={
                      'spider-card' + (count === 1 ? ' spider-top' : '')
                    }
                    type='button'
                    aria-label={
                      label +
                      ' · ' +
                      RANK_LABELS[rank(card) - 1] +
                      symbols[suit(card)]
                    }
                    aria-pressed={picked}
                    disabled={!targets[col] && count > movable}
                    onPointerDown={(event) => startDrag(event, col, count)}
                    onClick={() => pick(col, count)}
                  >
                    <Face card={card} full={count === 1} />
                  </button>
                );
              })}
              {!pile.length && (
                <button
                  type='button'
                  className='spider-space'
                  aria-label={label}
                  disabled={!targets[col]}
                  onClick={() => pick(col, 0)}
                />
              )}
            </div>
          );
        })}
      </div>
      <div className='spider-tip' role='status'>
        {tip}
      </div>
      <div className='spider-tools'>
        <button
          type='button'
          disabled={!canUndo(game)}
          aria-keyshortcuts='U Control+Z Meta+Z'
          onClick={() => play({ type: 'undo' })}
        >
          <Undo2 />
          {t('games.spider.undo')}
        </button>
        <button type='button' aria-keyshortcuts='H' onClick={showHint}>
          <Lightbulb />
          {t('games.spider.hint')}
        </button>
        <button
          type='button'
          aria-pressed={smart}
          onClick={() => {
            clearSelection();
            setSmart(!smart);
          }}
        >
          <Zap />
          {t('games.spider.smart')}
        </button>
        <button type='button' onClick={onQuit}>
          <RotateCcw />
          {t('games.spider.new')}
        </button>
      </div>
    </section>
  );
}

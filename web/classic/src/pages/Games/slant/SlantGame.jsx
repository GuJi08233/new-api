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
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Play,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { SlantIcon } from '../common/GameIcons';
import {
  analyze,
  blank,
  edit,
  LEVELS,
  validGrid,
  validSession,
} from './engine';
import { useMounted } from './useSlantStorage';
import { skillResultMessage } from '../common/skillRules';

function Blueprint() {
  return (
    <svg viewBox='0 0 320 150' className='slant-art' aria-hidden='true'>
      <g fill='none' stroke='currentColor' strokeWidth='1'>
        <path d='M18 127 84 31l63 96 66-96 70 96' />
        <path d='M28 111h250M48 91h226M69 70h193' strokeDasharray='2 6' />
        <circle cx='84' cy='31' r='4' />
        <circle cx='147' cy='127' r='4' />
        <circle cx='213' cy='31' r='4' />
      </g>
    </svg>
  );
}

export default function SlantGame({
  ready,
  verification,
  onStart,
  onResume,
  onEdit,
  onProgress,
  onFinish,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).slant, [t]);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const mounted = useMounted();
  const inFlight = useRef(false);

  const begin = async (resume) => {
    if (inFlight.current || busy || (resume ? !onResume : !ready)) return;
    if (!resume && onResume && !confirm) {
      setConfirm(true);
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setConfirm(false);
    setError('');
    try {
      const response = resume ? await onResume() : await onStart(level);
      if (!mounted.current) return;
      const puzzle = response?.data;
      if (!validSession(puzzle) || (!resume && puzzle.level !== level)) {
        setError(response?.error || t('games.slant.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.slant.invalid'));
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  if (round)
    return (
      <Round
        puzzle={round.puzzle}
        saved={round.saved}
        name={names[level - 1]}
        onProgress={onProgress}
        onFinish={onFinish}
        onEdit={onEdit}
        onLeave={() => {
          onLeave?.(round.puzzle.session_id);
          setRound(null);
        }}
        symbol={symbol}
      />
    );

  return (
    <section className='slant-stage slant-intro'>
      <Blueprint />
      <SlantIcon size={56} />
      <h1>{t('games.slant.name')}</h1>
      <p>{t('games.slant.description')}</p>
      <div
        className='slant-levels'
        role='group'
        aria-label={t('games.slant.levelLabel')}
      >
        {names.map((name, index) => (
          <button
            type='button'
            key={name}
            disabled={busy || confirm}
            aria-pressed={level === index + 1}
            onClick={() => setLevel(index + 1)}
          >
            <strong>
              {LEVELS[index].size} × {LEVELS[index].size}
            </strong>
            {name}
          </button>
        ))}
      </div>
      <div className='slant-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.slant.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.slant.cancel')}
            </button>
            <button
              type='button'
              className='slant-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.slant.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.slant.resume')}
              </button>
            )}
            <button
              type='button'
              className='slant-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.slant.loading') : t('games.slant.start')}
            </button>
          </>
        )}
      </div>
      {verification}
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

function Round({
  puzzle,
  saved,
  name,
  onProgress,
  onFinish,
  onLeave,
  onEdit,
  symbol,
}) {
  const { t } = useTranslation();
  const { size, session_id: id } = puzzle;
  const mounted = useMounted();
  const [grid, setGrid] = useState(() =>
    validGrid(saved, size) ? saved : blank(size),
  );
  const [history, setHistory] = useState([]);
  const [selected, setSelected] = useState(0);
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [message, setMessage] = useState('');
  const [receipt, setReceipt] = useState(null);
  const submitting = useRef(false);
  const locked = sending || retry || !!receipt;
  const result = useMemo(() => analyze(puzzle, grid), [puzzle, grid]);
  const filled = grid.flat().filter(Boolean).length;
  const reward =
    receipt && skillResultMessage(receipt, t, symbol, { byLevel: true });
  const cells = useRef([]);
  const frame = useRef(null);
  const [capacity, setCapacity] = useState(size);
  const [offset, setOffset] = useState(0);
  const shown = Math.min(capacity, size);
  const selectedCol = selected % size;
  const left = Math.max(
    selectedCol - shown + 1,
    Math.min(offset, selectedCol, size - shown),
  );

  useLayoutEffect(() => {
    onProgress?.(id, grid);
  }, [id, grid, onProgress]);

  useLayoutEffect(() => {
    const node = frame.current;
    if (!node) return;
    // Keep both outside clue circles inside the frame.
    const measure = () =>
      setCapacity(Math.max(1, Math.floor((node.clientWidth - 32) / 44)));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    cells.current[selected]?.focus({ preventScroll: true });
  }, [selected, left]);

  const change = (next) => {
    if (locked || submitting.current || next === grid) return;
    setHistory((items) => [...items.slice(-99), grid]);
    setGrid(next);
    setMessage('');
    onEdit?.();
  };

  const undo = () => {
    if (locked || submitting.current || !history.length) return;
    setGrid(history[history.length - 1]);
    setHistory((items) => items.slice(0, -1));
    setMessage('');
  };

  const select = (index) => {
    setOffset(left);
    setSelected(index);
  };

  const shift = (direction) => {
    const next = Math.max(
      0,
      Math.min(size - shown, left + direction * Math.max(1, shown - 1)),
    );
    setOffset(next);
    setSelected(selected + next - left);
  };

  const cycle = (r, c, reverse = false) => {
    select(r * size + c);
    change(edit(grid, r, c, reverse));
  };

  const keyDown = (event, r, c) => {
    if (event.altKey || event.isComposing || event.nativeEvent?.isComposing)
      return;
    const key = event.key;
    if (event.ctrlKey || event.metaKey) {
      if (key.toLowerCase() !== 'z' || event.shiftKey) return;
      event.preventDefault();
      if (!event.repeat) undo();
      return;
    }
    const index = r * size + c;
    switch (key) {
      case 'ArrowLeft':
        select(c > 0 ? index - 1 : index);
        break;
      case 'ArrowRight':
        select(c < size - 1 ? index + 1 : index);
        break;
      case 'ArrowUp':
        select(r > 0 ? index - size : index);
        break;
      case 'ArrowDown':
        select(r < size - 1 ? index + size : index);
        break;
      case ' ':
      case 'Enter':
        if (!event.repeat) cycle(r, c);
        break;
      case '/':
      case '\\':
      case 'Backspace':
      case 'Delete': {
        const value = key === '/' ? 1 : key === '\\' ? 2 : 0;
        if (grid[r][c] !== value) {
          const next = grid.slice();
          next[r] = grid[r].slice();
          next[r][c] = value;
          change(next);
        }
        break;
      }
      default:
        return;
    }
    event.preventDefault();
  };

  const submit = async () => {
    if (!result.solved || submitting.current || sending || receipt) return;
    submitting.current = true;
    setSending(true);
    setMessage('');
    try {
      const response = await onFinish({ session_id: id, grid });
      if (!mounted.current) return;
      if (response?.data) {
        setReceipt(response.data);
        return;
      }
      // An uncertain outcome can only be retried with the same board.
      setRetry(!!(response?.network || response?.limited || response?.auth));
      setMessage(response?.error || t('games.slant.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.slant.retry'));
      }
    } finally {
      if (mounted.current) {
        submitting.current = false;
        setSending(false);
      }
    }
  };

  return (
    <section
      className='slant-stage slant-play'
      aria-label={t('games.slant.board')}
    >
      <header className='slant-round-head'>
        <div>
          <b>
            {name} · {size} × {size}
          </b>
          <span>{t('games.slant.instructions')}</span>
        </div>
        <span className='slant-progress'>
          {result.cycle ? t('games.slant.loop') : `${filled}/${size * size}`}
        </span>
      </header>
      {shown < size && (
        <div className='slant-nav'>
          <button
            type='button'
            aria-label={t('games.slant.previous')}
            disabled={!left}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          <span aria-live='polite'>
            {t('games.slant.range', {
              first: left + 1,
              last: left + shown,
              total: size,
            })}
          </span>
          <button
            type='button'
            aria-label={t('games.slant.next')}
            disabled={left + shown === size}
            onClick={() => shift(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      <div ref={frame} className='slant-frame'>
        <div
          className='slant-board'
          style={{ '--slant-cols': shown, '--slant-size': size }}
        >
          {grid.map((row, r) =>
            row.map((value, c) => {
              if (c < left || c >= left + shown) return null;
              const index = r * size + c;
              return (
                <button
                  type='button'
                  key={index}
                  ref={(node) => {
                    cells.current[index] = node;
                  }}
                  className='slant-cell'
                  data-value={value}
                  data-cycle={result.cycleEdges.has(index)}
                  data-selected={selected === index}
                  tabIndex={selected === index ? 0 : -1}
                  aria-disabled={locked}
                  aria-invalid={result.cycleEdges.has(index)}
                  aria-label={t('games.slant.cell', {
                    row: r + 1,
                    col: c + 1,
                    value:
                      value === 0
                        ? t('games.slant.empty')
                        : value === 1
                          ? '/'
                          : '\\',
                  })}
                  onFocus={() => select(index)}
                  onKeyDown={(event) => keyDown(event, r, c)}
                  onClick={() => cycle(r, c)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    cycle(r, c, true);
                  }}
                >
                  <i aria-hidden='true' />
                </button>
              );
            }),
          )}
          {puzzle.clues.map((row, r) =>
            row.map((value, c) => {
              if (value < 0 || c < left || c > left + shown) return null;
              return (
                <span
                  key={c}
                  className='slant-clue'
                  data-state={result.clueStates[r][c]}
                  style={{ '--clue-row': r, '--clue-col': c - left }}
                  role='img'
                  aria-label={t('games.slant.clue', {
                    row: r + 1,
                    col: c + 1,
                    value,
                  })}
                >
                  {value}
                </span>
              );
            }),
          )}
        </div>
      </div>
      {receipt ? (
        <div className='slant-message' role='status'>
          <b>{t('games.slant.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='slant-toolbar'>
            <button
              type='button'
              disabled={!history.length || locked}
              onClick={undo}
            >
              <Undo2 size={17} />
              {t('games.slant.undo')}
            </button>
            <button
              type='button'
              disabled={!filled || locked}
              onClick={() => change(blank(size))}
            >
              <RotateCcw size={17} />
              {t('games.slant.reset')}
            </button>
            <button
              type='button'
              className='slant-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.slant.submitting')
                : retry
                  ? t('games.slant.retry')
                  : t('games.slant.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <p className='slant-hint' role={result.cycle ? 'alert' : 'status'}>
            {result.cycle
              ? t('games.slant.loopWarning')
              : t('games.slant.keyboard')}
          </p>
        </>
      )}
      <button
        type='button'
        className='slant-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.slant.again') : t('games.slant.leave')}
      </button>
    </section>
  );
}

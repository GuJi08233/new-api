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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  Play,
  Redo2,
  RotateCcw,
  Undo2,
  ChevronRight,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { TapaIcon } from '../common/GameIcons';
import { analyze, SIZES, validSession, validMarks } from './engine';
import { useMounted } from './useTapaStorage';

export { validMarks };

export function blankGrid(size) {
  return Array.from({ length: size }, () => Array(size).fill(0));
}

function copyGrid(grid) {
  return grid.map((row) => [...row]);
}

function binaryGrid(marks) {
  return marks.map((row) => row.map((value) => (value === 1 ? 1 : 0)));
}

export default function TapaGame({
  ready,
  verification,
  onStart,
  onResume,
  onProgress,
  onEdit,
  onFinish,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).tapa, [t]);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const mounted = useMounted();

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
        setError(response?.error || t('games.tapa.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.tapa.invalid'));
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  if (round) {
    return (
      <Round
        key={round.puzzle.session_id}
        puzzle={round.puzzle}
        saved={round.saved}
        onProgress={onProgress}
        onEdit={onEdit}
        onFinish={onFinish}
        onLeave={() => {
          onLeave?.(round.puzzle.session_id);
          setRound(null);
        }}
        symbol={symbol}
      />
    );
  }

  return (
    <section className='tapa-stage tapa-intro'>
      <TapaIcon size={116} />
      <h1>{t('games.tapa.name')}</h1>
      <p>{t('games.tapa.description')}</p>
      <details className='tapa-rules'>
        <summary>{t('games.tapa.ruleTitle')}</summary>
        <p>{t('games.tapa.ruleClue')}</p>
        <p>{t('games.tapa.ruleConnected')}</p>
        <p>{t('games.tapa.ruleBlock')}</p>
      </details>
      <div
        className='tapa-levels'
        role='group'
        aria-label={t('games.tapa.levelLabel')}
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
              {SIZES[index]}×{SIZES[index]}
            </strong>
            {name}
          </button>
        ))}
      </div>
      <div className='tapa-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.tapa.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.tapa.cancel')}
            </button>
            <button
              type='button'
              className='tapa-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.tapa.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.tapa.resume')}
              </button>
            )}
            <button
              type='button'
              className='tapa-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.tapa.loading') : t('games.tapa.start')}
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
  onProgress,
  onEdit,
  onFinish,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const { size, session_id: sessionId } = puzzle;
  const mounted = useMounted();
  const [{ marks, history, future }, setBoard] = useState(() => ({
    marks: validMarks(saved, size)
      ? saved.map((row, r) =>
          row.map((value, c) => (puzzle.clues[r][c] ? 0 : value)),
        )
      : blankGrid(size),
    history: [],
    future: [],
  }));
  const [selected, setSelected] = useState(0);
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [message, setMessage] = useState('');
  const boardRef = useRef(null);
  const drag = useRef(null);
  const suppressClick = useRef(false);
  const submitting = useRef(false);
  const binary = useMemo(() => binaryGrid(marks), [marks]);
  const report = useMemo(() => analyze(puzzle, binary), [puzzle, binary]);
  const locked = sending || !!receipt || retry;

  useEffect(() => {
    if (!receipt) onProgress?.(sessionId, marks);
  }, [marks, onProgress, receipt, sessionId]);

  // Store one undo snapshot per stroke. Keep updater functions pure even
  // when React replays several pointer moves together.
  const edit = (indices, value, stroke) => {
    if (locked) return;
    setBoard((old) => {
      const next = copyGrid(old.marks);
      let changed = false;
      for (const i of indices) {
        const r = Math.floor(i / size);
        const c = i % size;
        if (puzzle.clues[r][c] !== null) continue;
        const mark = value ?? (next[r][c] + 1) % 3;
        if (next[r][c] === mark) continue;
        next[r][c] = mark;
        changed = true;
      }
      if (!changed) return old;
      return {
        marks: next,
        history:
          stroke && old.stroke === stroke
            ? old.history
            : [...old.history.slice(-49), old.marks],
        future: [],
        stroke,
      };
    });
    onEdit?.();
  };

  const undo = () => {
    if (history.length && !locked)
      setBoard({
        marks: history.at(-1),
        history: history.slice(0, -1),
        future: [marks, ...future],
      });
  };
  const redo = () => {
    if (future.length && !locked)
      setBoard({
        marks: future[0],
        history: [...history, marks],
        future: future.slice(1),
      });
  };
  const reset = () => {
    if (!locked)
      setBoard({
        marks: blankGrid(size),
        history: [...history.slice(-49), marks],
        future: [],
      });
  };

  const keyDown = (event) => {
    if (locked || event.altKey || event.ctrlKey || event.metaKey) return;
    const row = Math.floor(selected / size);
    const col = selected % size;
    let next = selected;
    switch (event.key) {
      case 'ArrowUp':
        if (row > 0) next -= size;
        break;
      case 'ArrowDown':
        if (row + 1 < size) next += size;
        break;
      case 'ArrowLeft':
        if (col > 0) next--;
        break;
      case 'ArrowRight':
        if (col + 1 < size) next++;
        break;
      case ' ':
      case 'Spacebar':
        edit([selected], 1);
        break;
      case 'x':
      case 'X':
        edit([selected], 2);
        break;
      case '0':
        edit([selected], 0);
        break;
      default:
        return;
    }
    event.preventDefault();
    if (next !== selected) {
      setSelected(next);
      boardRef.current?.querySelector('[data-cell="' + next + '"]')?.focus();
    }
  };

  const startDrag = (event, index) => {
    if (locked || event.button !== 0 || event.isPrimary === false) return;
    suppressClick.current = false;
    drag.current = { id: event.pointerId, last: index, stroke: Symbol() };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const moveDrag = (event) => {
    const active = drag.current;
    if (locked || !active || event.pointerId !== active.id) return;
    // Capture keeps the up/cancel events even outside the board. Hit test
    // at the actual pointer position instead of the capture target.
    const cell = event.currentTarget.ownerDocument
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest('[data-cell]');
    if (!cell || !event.currentTarget.contains(cell)) return;
    const index = Number(cell.dataset.cell);
    if (active.last === index) return;
    suppressClick.current = true;
    const row = Math.floor(active.last / size);
    const col = active.last % size;
    const dr = Math.floor(index / size) - row;
    const dc = (index % size) - col;
    const steps = Math.max(Math.abs(dr), Math.abs(dc));
    const path = [];
    for (let i = 0; i <= steps; i++) {
      path.push(
        (row + Math.round((i * dr) / steps)) * size +
          col +
          Math.round((i * dc) / steps),
      );
    }
    active.last = index;
    edit(path, 1, active.stroke);
  };
  const endDrag = (event) => {
    if (event.pointerId === drag.current?.id) drag.current = null;
  };

  const submit = async () => {
    if (!report.solved || submitting.current || sending || receipt) return;
    submitting.current = true;
    drag.current = null;
    setSending(true);
    setMessage('');
    try {
      const response = await onFinish(
        { session_id: sessionId, grid: binary },
        retry ? 'retry' : 'submit',
      );
      if (!mounted.current) return;
      if (response?.data?.session_id === sessionId) {
        setReceipt(response.data);
        return;
      }
      setRetry(!!response?.network);
      setMessage(response?.error || t('games.tapa.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.tapa.retry'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setSending(false);
    }
  };

  return (
    <section className='tapa-stage tapa-play'>
      <div className='tapa-round-head'>
        <button type='button' disabled={sending} onClick={onLeave}>
          <ChevronLeft size={18} />
          {t('games.tapa.leave')}
        </button>
        <strong>{t('games.tapa.board', { size })}</strong>
      </div>
      <div
        className='tapa-toolbar'
        role='toolbar'
        aria-label={t('games.tapa.tools')}
      >
        <button
          type='button'
          onClick={undo}
          disabled={!history.length || locked}
          aria-label={t('games.tapa.undo')}
        >
          <Undo2 size={17} />
        </button>
        <button
          type='button'
          onClick={redo}
          disabled={!future.length || locked}
          aria-label={t('games.tapa.redo')}
        >
          <Redo2 size={17} />
        </button>
        <button type='button' onClick={reset} disabled={locked}>
          <RotateCcw size={17} />
          {t('games.tapa.reset')}
        </button>
      </div>
      <div className='tapa-board-wrap'>
        <div
          className='tapa-board'
          ref={boardRef}
          style={{ '--tapa-size': size }}
          role='grid'
          aria-label={t('games.tapa.board', { size })}
          onKeyDown={keyDown}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
        >
          {puzzle.clues.map((row, r) => (
            <div role='row' key={r}>
              {row.map((clue, c) => {
                const index = r * size + c;
                const mark = marks[r][c];
                const conflict = report.conflicts.has(index);
                const label =
                  mark === 1
                    ? t('games.tapa.black')
                    : mark === 2
                      ? t('games.tapa.white')
                      : t('games.tapa.empty');
                return (
                  <button
                    type='button'
                    role='gridcell'
                    key={index}
                    data-cell={index}
                    tabIndex={selected === index ? 0 : -1}
                    className={[
                      'tapa-cell',
                      clue && 'tapa-clue',
                      mark === 1 && 'tapa-black',
                      mark === 2 && 'tapa-white',
                      conflict && 'tapa-conflict',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    aria-label={
                      clue
                        ? t('games.tapa.clue', { clue: clue.join(', ') })
                        : t('games.tapa.cell', { row: r + 1, col: c + 1 }) +
                          ' · ' +
                          label
                    }
                    aria-selected={selected === index}
                    aria-invalid={conflict}
                    aria-disabled={!!clue || locked}
                    onFocus={() => setSelected(index)}
                    onClick={(event) => {
                      if (
                        clue ||
                        locked ||
                        (suppressClick.current && event?.detail)
                      )
                        return;
                      setSelected(index);
                      edit([index]);
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      if (clue || locked) return;
                      setSelected(index);
                      edit([index], 2);
                    }}
                    onPointerDown={(event) => {
                      if (!clue) startDrag(event, index);
                    }}
                  >
                    {clue && (
                      <span
                        className='tapa-digits'
                        data-count={clue.length}
                        aria-hidden='true'
                      >
                        {clue.map((number, i) => (
                          <span key={i}>{number}</span>
                        ))}
                      </span>
                    )}
                    {mark === 2 && (
                      <span className='tapa-dot' aria-hidden='true' />
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className='tapa-pan' data-size={size}>
        <button
          type='button'
          aria-label={t('左移')}
          onClick={() => boardRef.current?.parentElement.scrollBy(-132, 0)}
        >
          <ChevronLeft size={18} />
        </button>
        <span>{t('games.tapa.drag')}</span>
        <button
          type='button'
          aria-label={t('右移')}
          onClick={() => boardRef.current?.parentElement.scrollBy(132, 0)}
        >
          <ChevronRight size={18} />
        </button>
      </div>
      <div className='tapa-status' role='status'>
        {report.solved
          ? t('games.tapa.ready')
          : t('games.tapa.progress', {
              done: report.cluesSatisfied,
              total: report.cluesTotal,
            })}
        {report.conflicts.size > 0 && (
          <span>
            {t('games.tapa.errors', { count: report.conflicts.size })}
          </span>
        )}
      </div>
      <button
        type='button'
        className='tapa-primary tapa-submit'
        disabled={!report.solved || sending || !!receipt}
        onClick={submit}
      >
        <Check size={17} />
        {sending ? t('games.tapa.submitting') : t('games.tapa.submit')}
      </button>
      {receipt && (
        <div className='tapa-receipt' role='status'>
          <strong>{t('games.tapa.won')}</strong>
          <span>
            {t('games.tapa.reward', { coins: receipt.reward, symbol })}
          </span>
        </div>
      )}
      {message && <p role='alert'>{message}</p>}
      <p className='tapa-help'>
        {t('games.tapa.help')} {t('games.tapa.tip')}
      </p>
    </section>
  );
}

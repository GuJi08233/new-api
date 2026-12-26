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
import React, { useMemo, useReducer, useRef, useState } from 'react';
import {
  Check,
  Eraser,
  Play,
  Redo2,
  RotateCcw,
  Square,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import Board from './Board';
import { useMounted } from '../common/usePuzzleStorage';
import { skillResultMessage } from '../common/skillRules';
import {
  BLACK,
  DOT,
  initialMarks,
  validMarks,
  validReceipt,
  validSession,
  analyze,
} from './engine';

function editHistory(state, action) {
  if (action.type === 'undo') {
    if (!state.past.length) return state;
    return {
      past: state.past.slice(0, -1),
      marks: state.past.at(-1),
      future: [state.marks, ...state.future],
    };
  }
  if (action.type === 'redo') {
    if (!state.future.length) return state;
    return {
      past: [...state.past, state.marks],
      marks: state.future[0],
      future: state.future.slice(1),
    };
  }
  const next =
    action.type === 'reset'
      ? initialMarks(action.puzzle)
      : state.marks.map((row) => row.slice());
  if (action.type === 'paint')
    for (const index of action.cells)
      next[Math.floor(index / next.length)][index % next.length] = action.value;
  if (action.type !== 'paint' && action.type !== 'reset') return state;
  return {
    past: action.continueStroke
      ? state.past
      : [...state.past.slice(-99), state.marks],
    marks: next,
    future: [],
  };
}

function Art() {
  return (
    <div className='snakegrid-art' aria-hidden='true'>
      <span>⌁</span>
      <span>🐍</span>
      <span>⌁</span>
    </div>
  );
}

export default function SnakegridGame({
  ready,
  verification,
  onStart,
  onResume,
  onProgress,
  onFinish,
  onLeave,
  onEdit,
  symbol,
}) {
  const { t } = useTranslation();
  const names = [
    t('games.snakegrid.easy'),
    t('games.snakegrid.medium'),
    t('games.snakegrid.hard'),
  ];
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useMounted();
  const [confirm, setConfirm] = useState(false);
  const inFlight = useRef(false);

  const begin = async (resume = false) => {
    if (
      !mounted.current ||
      inFlight.current ||
      busy ||
      (resume ? !onResume : !ready)
    )
      return;
    if (!resume && onResume && !confirm) {
      setConfirm(true);
      return;
    }
    setConfirm(false);
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const response = resume ? await onResume() : await onStart(level);
      if (!mounted.current) return;
      const puzzle = response?.data;
      if (!validSession(puzzle) || (!resume && puzzle.level !== level)) {
        setError(response?.error || t('games.snakegrid.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.snakegrid.invalid'));
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  if (!round)
    return (
      <section className='snakegrid-stage snakegrid-intro'>
        <Art />
        <h1>{t('games.snakegrid.name')}</h1>
        <p>{t('games.snakegrid.description')}</p>
        <div
          className='snakegrid-levels'
          role='group'
          aria-label={t('games.snakegrid.levelLabel')}
        >
          {names.map((name, index) => (
            <button
              key={name}
              type='button'
              aria-pressed={level === index + 1}
              disabled={busy || confirm}
              onClick={() => setLevel(index + 1)}
            >
              <strong>
                {[6, 8, 10][index]} × {[6, 8, 10][index]}
              </strong>
              {name}
            </button>
          ))}
        </div>
        {confirm && onResume && (
          <p role='alert'>{t('这一局不会结算，开始新的一局后就作废了。')}</p>
        )}
        <div className='snakegrid-actions'>
          {confirm && onResume ? (
            <button type='button' onClick={() => setConfirm(false)}>
              {t('取消')}
            </button>
          ) : (
            onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.snakegrid.resume')}
              </button>
            )
          )}
          <button
            type='button'
            className='snakegrid-primary'
            disabled={busy || !ready}
            onClick={() => begin(false)}
          >
            <Play size={17} fill='currentColor' />
            {busy
              ? t('games.snakegrid.loading')
              : confirm && onResume
                ? t('确认')
                : t('games.snakegrid.start')}
          </button>
        </div>
        {verification}
        {error && <p role='alert'>{error}</p>}
      </section>
    );

  return (
    <Round
      puzzle={round.puzzle}
      saved={round.saved}
      onEdit={onEdit}
      symbol={symbol}
      onProgress={onProgress}
      onFinish={onFinish}
      onLeave={() => {
        onLeave?.();
        setRound(null);
      }}
      t={t}
    />
  );
}

function Round({
  puzzle,
  saved,
  onEdit,
  symbol,
  onProgress,
  onFinish,
  onLeave,
  t,
}) {
  const id = puzzle.session_id;
  const mounted = useMounted();
  const [tool, setTool] = useState(BLACK);
  const [{ marks, past, future }, dispatch] = useReducer(
    editHistory,
    saved,
    (initial) => {
      // Older drafts may predate the fixed endpoint marks.
      const marks = validMarks(puzzle, initial)
        ? initial.map((row) => row.slice())
        : initialMarks(puzzle);
      for (const { row, col } of [puzzle.head, puzzle.tail])
        marks[row][col] = BLACK;
      return { past: [], marks, future: [] };
    },
  );
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [message, setMessage] = useState('');
  const [receipt, setReceipt] = useState(null);
  const submitting = useRef(false);
  const locked = sending || retry || !!receipt;
  const result = useMemo(() => analyze(puzzle, marks), [puzzle, marks]);
  const reasons = {
    diagonal: t('games.snakegrid.diagonal'),
    branch: t('games.snakegrid.branch'),
    isolated: t('games.snakegrid.isolated'),
    overlap: t('games.snakegrid.overlap'),
    over: t('games.snakegrid.over'),
  };
  const reward =
    receipt && skillResultMessage(receipt, t, symbol, { byLevel: true });
  React.useLayoutEffect(() => {
    onProgress?.(id, marks);
  }, [id, marks, onProgress]);

  const change = (action) => {
    if (!mounted.current || locked || submitting.current) return;
    dispatch(action);
    setMessage('');
    if (!action.continueStroke) onEdit?.();
  };
  const submit = async () => {
    if (
      !mounted.current ||
      !result.solved ||
      submitting.current ||
      sending ||
      receipt
    )
      return;
    submitting.current = true;
    setSending(true);
    setMessage('');
    try {
      const payload = {
        session_id: id,
        grid: marks.map((row) => row.map((v) => (v === BLACK ? 1 : 0))),
      };
      const response = await onFinish(payload, retry);
      if (!mounted.current) return;
      if (response?.expired) {
        onLeave();
        return;
      }
      if (validReceipt(response?.data, payload)) {
        setReceipt(response.data);
        return;
      }
      // Retain the exact board while the server outcome is unknown.
      setRetry(
        !!(
          response?.network ||
          response?.auth ||
          response?.limited ||
          !response?.error
        ),
      );
      setMessage(response?.error || t('games.snakegrid.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.snakegrid.retry'));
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
      className='snakegrid-stage snakegrid-play'
      aria-label={t('games.snakegrid.board')}
    >
      <header className='snakegrid-round-head'>
        <b>
          {t('games.snakegrid.name')} · {puzzle.size} × {puzzle.size}
        </b>
        <span
          aria-label={t('games.snakegrid.progress', {
            filled: result.black,
            total: result.total,
          })}
        >
          {t('games.snakegrid.blackCount', { count: result.black })} /{' '}
          {result.total}
        </span>
      </header>
      {!receipt && (
        <div
          className='snakegrid-tools'
          role='group'
          aria-label={t('games.snakegrid.controls')}
        >
          {[
            [BLACK, Square, t('games.snakegrid.black')],
            [DOT, Eraser, t('games.snakegrid.dot')],
            [0, RotateCcw, t('games.snakegrid.erase')],
          ].map(([value, Icon, label]) => (
            <button
              type='button'
              key={label}
              aria-pressed={tool === value}
              disabled={locked}
              onClick={() => setTool(value)}
            >
              <Icon size={17} />
              {label}
            </button>
          ))}
        </div>
      )}
      <Board
        puzzle={puzzle}
        marks={marks}
        result={result}
        change={change}
        locked={locked}
        tool={tool}
      />
      {receipt ? (
        <div className='snakegrid-message' role='status'>
          <b>{t('games.snakegrid.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='snakegrid-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.snakegrid.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.snakegrid.redo')}
            </button>
            <button
              type='button'
              disabled={locked}
              onClick={() => change({ type: 'reset', puzzle })}
            >
              <RotateCcw size={17} />
              {t('games.snakegrid.reset')}
            </button>
            <button
              type='button'
              className='snakegrid-primary'
              title={t('games.snakegrid.submit')}
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.snakegrid.submitting')
                : retry
                  ? t('games.snakegrid.retry')
                  : t('games.snakegrid.finish')}
            </button>
          </div>
          <p className='snakegrid-hint' role='status'>
            {result.violations.size
              ? [
                  t('games.snakegrid.violation'),
                  ...Array.from(result.reasons, (reason) => reasons[reason]),
                ].join(' · ')
              : result.solved
                ? t('games.snakegrid.ready')
                : t('games.snakegrid.instructions')}
          </p>
          {message && <p role='alert'>{message}</p>}
        </>
      )}
      <button
        type='button'
        className='snakegrid-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {t('games.snakegrid.leave')}
      </button>
    </section>
  );
}

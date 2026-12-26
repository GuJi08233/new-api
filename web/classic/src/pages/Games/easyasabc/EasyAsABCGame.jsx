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
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { Check, Redo2, Play, RotateCcw, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import Board from './Board';
import {
  analyze,
  blank,
  LETTERS,
  LEVELS,
  submission,
  validMarks,
  validReceipt,
  validSession,
} from './engine';
import { useMounted } from '../common/usePuzzleStorage';
import { skillResultMessage } from '../common/skillRules';

export default function EasyAsABCGame({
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
  const names = useMemo(() => getGameLevelNames(t).easyasabc, [t]);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const mounted = useMounted();
  const inFlight = useRef(false);

  const begin = async (resume) => {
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
    inFlight.current = true;
    setBusy(true);
    setConfirm(false);
    setError('');
    try {
      const response = resume ? await onResume() : await onStart(level);
      if (!mounted.current) return;
      const puzzle = response?.data;
      if (!validSession(puzzle) || (!resume && puzzle.level !== level)) {
        setError(response?.error || t('games.easyasabc.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.easyasabc.invalid'));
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
    <section className='easyasabc-stage easyasabc-intro'>
      <div className='easyasabc-example' aria-hidden='true'>
        <svg
          viewBox='0 0 48 48'
          fill='none'
          stroke='currentColor'
          strokeWidth='2.6'
        >
          <path d='M3 24Q24-5 45 24 24 53 3 24Z' />
          <circle cx='24' cy='24' r='9' />
          <circle cx='24' cy='24' r='4' fill='currentColor' />
        </svg>
        <span>B</span>
        <b>×</b>
        <b>×</b>
        <b>B</b>
        <b>A</b>
        <b>C</b>
      </div>
      <h1>{t('games.easyasabc.name')}</h1>
      <p>{t('games.easyasabc.description')}</p>
      <div
        className='easyasabc-levels'
        role='group'
        aria-label={t('games.easyasabc.levelLabel')}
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
            <small>A–{LETTERS[index + 2]}</small>
          </button>
        ))}
      </div>
      <div className='easyasabc-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.easyasabc.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.easyasabc.cancel')}
            </button>
            <button
              type='button'
              className='easyasabc-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.easyasabc.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.easyasabc.resume')}
              </button>
            )}
            <button
              type='button'
              className='easyasabc-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.easyasabc.loading') : t('games.easyasabc.start')}
            </button>
          </>
        )}
      </div>
      {verification}
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

// Each move (including a reset) keeps one immutable board in history.
function editHistory(state, action) {
  const { past, marks, future } = state;
  if (action.type === 'undo') {
    if (!past.length) return state;
    return {
      past: past.slice(0, -1),
      marks: past.at(-1),
      future: [marks, ...future],
    };
  }
  if (action.type === 'redo') {
    if (!future.length) return state;
    return {
      past: [...past, marks],
      marks: future[0],
      future: future.slice(1),
    };
  }

  let next;
  if (action.type === 'reset') {
    next = action.initial;
  } else {
    const { r, c, value } = action;
    if (marks[r][c] === value) return state;
    next = marks.slice();
    next[r] = marks[r].slice();
    next[r][c] = value;
  }
  return { past: [...past.slice(-99), marks], marks: next, future: [] };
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
  const initialMarks = useMemo(
    () => puzzle.givens ?? blank(size),
    [puzzle, size],
  );
  const [{ marks, past, future }, dispatch] = useReducer(
    editHistory,
    saved,
    (initial) => ({
      past: [],
      marks: validMarks(puzzle, initial) ? initial : initialMarks,
      future: [],
    }),
  );
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [message, setMessage] = useState('');
  const [receipt, setReceipt] = useState(null);
  const submitting = useRef(false);
  const locked = sending || retry || !!receipt;
  const result = useMemo(() => analyze(puzzle, marks), [puzzle, marks]);
  const dirty = marks.some((row, r) =>
    row.some((v, c) => v !== initialMarks[r][c]),
  );
  const reward =
    receipt && skillResultMessage(receipt, t, symbol, { byLevel: true });
  useLayoutEffect(() => {
    onProgress?.(id, marks);
  }, [id, marks, onProgress]);

  const change = (action) => {
    if (locked || submitting.current) return;
    dispatch(action);
    setMessage('');
    onEdit?.();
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
      const payload = { session_id: id, grid: submission(marks) };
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
      setMessage(response?.error || t('games.easyasabc.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.easyasabc.retry'));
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
      className='easyasabc-stage easyasabc-play'
      aria-label={t('games.easyasabc.board')}
    >
      <header className='easyasabc-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.easyasabc.progress', {
            filled: result.filled,
            total: size * size,
          })}
        </span>
      </header>
      <Board
        puzzle={puzzle}
        marks={marks}
        result={result}
        change={change}
        locked={locked}
      />
      {receipt ? (
        <div className='easyasabc-message' role='status'>
          <b>{t('games.easyasabc.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='easyasabc-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.easyasabc.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.easyasabc.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !dirty}
              onClick={() => change({ type: 'reset', initial: initialMarks })}
            >
              <RotateCcw size={17} />
              {t('games.easyasabc.reset')}
            </button>
            <button
              type='button'
              className='easyasabc-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.easyasabc.submitting')
                : retry
                  ? t('games.easyasabc.retry')
                  : t('games.easyasabc.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='easyasabc-hint' aria-live='polite'>
            {result.duplicate && (
              <p role='alert'>{t('games.easyasabc.duplicate')}</p>
            )}
            {result.overflow && (
              <p role='alert'>{t('games.easyasabc.overflow')}</p>
            )}
            {result.wrongView && (
              <p role='alert'>{t('games.easyasabc.conflict')}</p>
            )}
            {!result.conflicts.size && (
              <p>
                {result.solved
                  ? t('games.easyasabc.ready')
                  : t('games.easyasabc.instructions')}
              </p>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='easyasabc-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.easyasabc.again') : t('games.easyasabc.leave')}
      </button>
    </section>
  );
}

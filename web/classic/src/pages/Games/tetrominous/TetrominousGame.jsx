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
import Board, { Piece } from './Board';
import {
  analyze,
  LETTERS,
  LEVELS,
  validMarks,
  validReceipt,
  validSession,
} from './engine';
import { useMounted } from '../common/usePuzzleStorage';
import { skillResultMessage } from '../common/skillRules';

export default function TetrominousGame({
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
  const names = useMemo(() => getGameLevelNames(t).tetrominous, [t]);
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
        setError(response?.error || t('games.tetrominous.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.tetrominous.invalid'));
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
    <section className='tetrominous-stage tetrominous-intro'>
      <div className='tetrominous-example' aria-hidden='true'>
        {[...LETTERS].map((letter, i) => (
          <span key={letter} data-value={i + 1}>
            <Piece letter={letter} />
            {letter}
          </span>
        ))}
      </div>
      <h1>{t('games.tetrominous.name')}</h1>
      <p>{t('games.tetrominous.description')}</p>
      <div
        className='tetrominous-levels'
        role='group'
        aria-label={t('games.tetrominous.levelLabel')}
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
            <small>
              {t('games.tetrominous.pieces', {
                count: LEVELS[index].size ** 2 / 4,
              })}
            </small>
          </button>
        ))}
      </div>
      <div className='tetrominous-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.tetrominous.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.tetrominous.cancel')}
            </button>
            <button
              type='button'
              className='tetrominous-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.tetrominous.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.tetrominous.resume')}
              </button>
            )}
            <button
              type='button'
              className='tetrominous-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy
                ? t('games.tetrominous.loading')
                : t('games.tetrominous.start')}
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
  const sameStroke = action.stroke && state.stroke === action.stroke;
  return {
    past: sameStroke ? past : [...past.slice(-99), marks],
    marks: next,
    future: [],
    stroke: action.stroke,
  };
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
  const initialMarks = puzzle.clues;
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
      const payload = { session_id: id, grid: marks };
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
      setMessage(response?.error || t('games.tetrominous.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.tetrominous.retry'));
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
      className='tetrominous-stage tetrominous-play'
      aria-label={t('games.tetrominous.board')}
    >
      <header className='tetrominous-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.tetrominous.progress', {
            complete: result.complete,
            total: (size * size) / 4,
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
      {saved && !validMarks(puzzle, saved) && (
        <p role='alert'>{t('games.tetrominous.storage')}</p>
      )}
      {receipt ? (
        <div className='tetrominous-message' role='status'>
          <b>{t('games.tetrominous.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='tetrominous-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.tetrominous.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.tetrominous.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !dirty}
              onClick={() => change({ type: 'reset', initial: initialMarks })}
            >
              <RotateCcw size={17} />
              {t('games.tetrominous.reset')}
            </button>
            <button
              type='button'
              className='tetrominous-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.tetrominous.submitting')
                : retry
                  ? t('games.tetrominous.retry')
                  : t('games.tetrominous.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='tetrominous-hint' aria-live='polite'>
            {result.large && <p role='alert'>{t('games.tetrominous.large')}</p>}
            {result.wrong && <p role='alert'>{t('games.tetrominous.wrong')}</p>}
            {result.trapped && (
              <p role='alert'>{t('games.tetrominous.trapped')}</p>
            )}
            {!result.conflicts.size && (
              <p>
                {result.solved
                  ? t('games.tetrominous.ready')
                  : t('games.tetrominous.instructions')}
              </p>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='tetrominous-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.tetrominous.again') : t('games.tetrominous.leave')}
      </button>
    </section>
  );
}

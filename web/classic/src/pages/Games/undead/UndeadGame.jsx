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
import Castle from './Castle';
import {
  analyze,
  initialMarks,
  LEVELS,
  validMarks,
  validReceipt,
  validSession,
} from './engine';
import { useMounted } from '../common/usePuzzleStorage';
import { skillResultMessage } from '../common/skillRules';

export default function UndeadGame({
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
  const names = useMemo(() => getGameLevelNames(t).undead, [t]);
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
        setError(response?.error || t('games.undead.invalid'));
        return;
      }
      setLevel(puzzle.level);
      const saved = resume ? response.marks : null;
      if (saved != null && !validMarks(puzzle, saved))
        setError(t('games.undead.storage'));
      setRound({ puzzle, saved });
    } catch {
      if (mounted.current) setError(t('games.undead.invalid'));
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
        warning={error}
        name={names[level - 1]}
        onProgress={onProgress}
        onFinish={onFinish}
        onEdit={onEdit}
        onLeave={() => {
          onLeave?.(round.puzzle.session_id);
          setError('');
          setRound(null);
        }}
        symbol={symbol}
      />
    );

  return (
    <section className='undead-stage undead-intro'>
      <Castle />
      <h1>{t('games.undead.name')}</h1>
      <p>{t('games.undead.description')}</p>
      <div
        className='undead-levels'
        role='group'
        aria-label={t('games.undead.levelLabel')}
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
      <div className='undead-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.undead.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.undead.cancel')}
            </button>
            <button
              type='button'
              className='undead-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.undead.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.undead.resume')}
              </button>
            )}
            <button
              type='button'
              className='undead-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.undead.loading') : t('games.undead.start')}
            </button>
          </>
        )}
      </div>
      {verification}
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

// A drag creates a single history entry even when several pointer events
// arrive together. Every snapshot shares untouched rows with its neighbors.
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
  const n = marks.length;
  const next =
    action.type === 'reset' ? initialMarks(action.puzzle) : marks.slice();
  if (action.type === 'paint') {
    for (const i of action.cells) {
      const r = Math.floor(i / n),
        c = i % n;
      if (next[r] === marks[r]) next[r] = marks[r].slice();
      next[r][c] = action.value;
    }
  }
  return {
    past: action.continueStroke ? past : [...past.slice(-99), marks],
    marks: next,
    future: [],
  };
}

function Round({
  puzzle,
  saved,
  warning,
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
  const [{ marks, past, future }, dispatch] = useReducer(
    editHistory,
    saved,
    (initial) => ({
      past: [],
      marks: validMarks(puzzle, initial) ? initial : initialMarks(puzzle),
      future: [],
    }),
  );
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [message, setMessage] = useState('');
  const [receipt, setReceipt] = useState(null);
  const submitting = useRef(false);
  const stroke = useRef(null);
  const locked = sending || retry || !!receipt;
  const result = useMemo(() => analyze(puzzle, marks), [puzzle, marks]);
  const reward =
    receipt && skillResultMessage(receipt, t, symbol, { byLevel: true });
  useLayoutEffect(() => {
    onProgress?.(id, marks);
  }, [id, marks, onProgress]);

  const change = (action) => {
    if (locked || submitting.current) return;
    if (stroke.current && action.type !== 'paint') return;
    dispatch(action);
    setMessage('');
    if (!action.continueStroke) onEdit?.();
  };
  const submit = async () => {
    if (
      !result.solved ||
      submitting.current ||
      sending ||
      receipt ||
      stroke.current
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
      setMessage(response?.error || t('games.undead.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.undead.retry'));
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
      className='undead-stage undead-play'
      aria-label={t('games.undead.board', { size })}
    >
      <header className='undead-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.undead.progress', {
            met: result.rays.filter((ray) => ray.status === 'met').length,
            total: result.rays.length,
          })}
        </span>
      </header>
      {warning && <p role='alert'>{warning}</p>}
      <Board
        puzzle={puzzle}
        marks={marks}
        result={result}
        change={change}
        stroke={stroke}
        locked={locked}
      />
      {receipt ? (
        <div className='undead-message' role='status'>
          <b>{t('games.undead.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='undead-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.undead.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.undead.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !marks.some((row) => row.some((v) => v > 0))}
              onClick={() => change({ type: 'reset', puzzle })}
            >
              <RotateCcw size={17} />
              {t('games.undead.reset')}
            </button>
            <button
              type='button'
              className='undead-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.undead.submitting')
                : retry
                  ? t('games.undead.retry')
                  : t('games.undead.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='undead-hint' aria-live='polite'>
            {result.solved ? (
              t('games.undead.ready')
            ) : result.rays.some((ray) => ray.status === 'over') ||
              Object.keys(result.counts).some(
                (k) => result.counts[k] > puzzle.counts[k],
              ) ? (
              <p role='alert'>{t('games.undead.conflict')}</p>
            ) : (
              t('games.undead.instructions')
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='undead-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current && !stroke.current) onLeave();
        }}
      >
        {receipt ? t('games.undead.again') : t('games.undead.leave')}
      </button>
    </section>
  );
}

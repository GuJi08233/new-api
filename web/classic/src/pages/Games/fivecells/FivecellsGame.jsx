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
  initialMarks,
  LEVELS,
  validMarks,
  validReceipt,
  validSession,
} from './engine';
import { useMounted } from '../common/usePuzzleStorage';
import { skillResultMessage } from '../common/skillRules';

// Three connected five-cell pieces. Corner clues include the frame.
function FivecellsExample() {
  return (
    <svg className='fivecells-art' aria-hidden='true' viewBox='0 0 640 238'>
      <g fill='none' stroke='#8ddbc7' opacity='.23'>
        {Array.from({ length: 11 }, (_, i) => (
          <path
            key={i}
            transform={'translate(0 ' + i * 12 + ')'}
            d='M-50 6C90 -98 96 122 270 45S490 174 690 -10'
          />
        ))}
      </g>
      <g transform='translate(188 40) rotate(-5 132 79)'>
        <rect x='-11' y='-4' width='286' height='180' rx='14' fill='#062a32' />
        <rect
          x='-11'
          y='-11'
          width='286'
          height='180'
          rx='14'
          fill='#fff6d9'
          stroke='#f1c382'
          strokeWidth='3'
        />
        <g transform='scale(52.8)'>
          <path d='M0 0h2v2H1v1H0Z' fill='#8ce5bf' />
          <path d='M2 0h3v1H4v1H2Z' fill='#ffcf7c' />
          <path d='M4 1h1v2H1V2h3Z' fill='#add7f5' />
          <path
            d='M1 0v3M2 0v3M3 0v3M4 0v3M0 1h5M0 2h5'
            fill='none'
            stroke='#294953'
            strokeWidth='.025'
            opacity='.55'
          />
          <path
            d='M0 0h5v3H0ZM1 3V2h3V1h1M2 2V0'
            fill='none'
            stroke='#103b3c'
            strokeWidth='.095'
            strokeLinejoin='round'
          />
        </g>
        {[
          [0, 0, 2],
          [3, 0, 1],
          [4, 0, 3],
          [0, 1, 1],
          [2, 1, 2],
          [0, 2, 3],
          [2, 2, 2],
          [4, 2, 2],
        ].map(([c, r, n]) => (
          <text
            key={r * 5 + c}
            x={c * 52.8 + 26.4}
            y={r * 52.8 + 36}
            fontSize='28'
            fontWeight='bold'
            textAnchor='middle'
            fill='#123437'
          >
            {n}
          </text>
        ))}
      </g>
      <path
        d='m130 62 5 14 14 5-14 5-5 14-5-14-14-5 14-5zm380 82 4 10 10 4-10 4-4 10-4-10-10-4 10-4z'
        fill='#ffdd91'
      />
      <g fill='#95e5c4'>
        <circle cx='126' cy='148' r='5' />
        <circle cx='502' cy='66' r='4' />
      </g>
    </svg>
  );
}

export default function FivecellsGame({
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
  const names = useMemo(() => getGameLevelNames(t).fivecells, [t]);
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
        setError(response?.error || t('games.fivecells.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.fivecells.invalid'));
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
    <section className='fivecells-stage fivecells-intro'>
      <FivecellsExample />
      <h1>{t('games.fivecells.name')}</h1>
      <p>{t('games.fivecells.description')}</p>
      <div
        className='fivecells-levels'
        role='group'
        aria-label={t('games.fivecells.levelLabel')}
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
              {LEVELS[index].rows} × {LEVELS[index].cols}
            </strong>
            {name}
          </button>
        ))}
      </div>
      <div className='fivecells-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.fivecells.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.fivecells.cancel')}
            </button>
            <button
              type='button'
              className='fivecells-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.fivecells.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.fivecells.resume')}
              </button>
            )}
            <button
              type='button'
              className='fivecells-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.fivecells.loading') : t('games.fivecells.start')}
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
  const next =
    action.type === 'reset' ? initialMarks(action.puzzle) : { ...marks };
  if (action.type === 'paint') {
    for (const [axis, r, c] of action.edges) {
      if (next[axis] === marks[axis]) next[axis] = marks[axis].slice();
      if (next[axis][r] === marks[axis][r])
        next[axis][r] = marks[axis][r].slice();
      next[axis][r][c] = action.value;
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
  name,
  onProgress,
  onFinish,
  onLeave,
  onEdit,
  symbol,
}) {
  const { t } = useTranslation();
  const { rows, cols, session_id: id } = puzzle;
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
  const locked = sending || retry || !!receipt;
  const result = useMemo(() => analyze(puzzle, marks), [puzzle, marks]);
  const reward =
    receipt && skillResultMessage(receipt, t, symbol, { byLevel: true });
  useLayoutEffect(() => {
    onProgress?.(id, marks);
  }, [id, marks, onProgress]);

  const change = (action) => {
    if (locked || submitting.current) return;
    dispatch(action);
    setMessage('');
    if (!action.continueStroke) onEdit?.();
  };
  const submit = async () => {
    if (!result.solved || submitting.current || sending || receipt) return;
    submitting.current = true;
    setSending(true);
    setMessage('');
    try {
      const payload = {
        session_id: id,
        ...marks,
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
      setMessage(response?.error || t('games.fivecells.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.fivecells.retry'));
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
      className='fivecells-stage fivecells-play'
      aria-label={t('games.fivecells.board')}
    >
      <header className='fivecells-round-head'>
        <b>
          {name} · {rows} × {cols}
        </b>
        <span>
          {t('games.fivecells.progress', {
            filled: result.complete,
            total: (rows * cols) / 5,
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
        <div className='fivecells-message' role='status'>
          <b>{t('games.fivecells.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='fivecells-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.fivecells.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.fivecells.redo')}
            </button>
            <button
              type='button'
              disabled={
                locked ||
                !Object.values(marks).some((axis) =>
                  axis.some((row) => row.some(Boolean)),
                )
              }
              onClick={() => change({ type: 'reset', puzzle })}
            >
              <RotateCcw size={17} />
              {t('games.fivecells.reset')}
            </button>
            <button
              type='button'
              className='fivecells-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.fivecells.submitting')
                : retry
                  ? t('games.fivecells.retry')
                  : t('games.fivecells.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='fivecells-hint' aria-live='polite'>
            {result.invalid.size ? (
              <p role='alert'>{t('games.fivecells.violation')}</p>
            ) : (
              <p>
                {result.solved
                  ? t('games.fivecells.ready')
                  : t('games.fivecells.instructions')}
              </p>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='fivecells-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.fivecells.again') : t('games.fivecells.leave')}
      </button>
    </section>
  );
}

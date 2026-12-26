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
  LEVELS,
  validMarks,
  validReceipt,
  validSession,
} from './engine';
import { useMounted } from '../common/usePuzzleStorage';
import { skillResultMessage } from '../common/skillRules';

// A completed five-cell region and its three-cell neighbour.
function TileMosaic() {
  const id = React.useId();
  return (
    <svg className='suguru-art' viewBox='0 0 640 212' aria-hidden='true'>
      <defs>
        <linearGradient id={id + 'clay'} x2='.25' y2='1'>
          <stop stopColor='#ffdea1' />
          <stop offset='1' stopColor='#df8963' />
        </linearGradient>
        <linearGradient id={id + 'jade'} x2='.35' y2='1'>
          <stop stopColor='#c8efe0' />
          <stop offset='1' stopColor='#7fc8be' />
        </linearGradient>
        <pattern
          id={id + 'inlay'}
          width='52'
          height='52'
          patternUnits='userSpaceOnUse'
        >
          <path
            d='M26 0 52 26 26 52 0 26Z M26 12 40 26 26 40 12 26Z'
            fill='none'
            stroke='currentColor'
          />
          <circle cx='26' cy='26' r='4' fill='currentColor' />
        </pattern>
      </defs>
      <rect
        width='640'
        height='212'
        fill={'url(#' + id + 'inlay)'}
        opacity='.09'
      />
      <g
        transform='translate(181 30) rotate(-5 139 72)'
        fontFamily='Georgia, serif'
        fontSize='40'
        fontWeight='700'
        textAnchor='middle'
      >
        <rect
          width='278'
          height='145'
          rx='18'
          fill='#092c33'
          opacity='.18'
          transform='translate(0 8)'
        />
        <rect width='278' height='145' rx='18' fill='#16454a' />
        {[1, 2, 5, 1, 3, 4, 3, 2].map((digit, i) => {
          const clay = i === 3 || i > 5;
          return (
            <g
              key={i}
              transform={`translate(${7 + (i % 4) * 67} ${7 + Math.floor(i / 4) * 67})`}
            >
              <rect
                width='63'
                height='64'
                rx='10'
                fill={clay ? '#964e40' : '#397b70'}
              />
              <rect
                width='63'
                height='60'
                rx='10'
                fill={`url(#${id}${clay ? 'clay' : 'jade'})`}
              />
              <path
                d='M7 15V11Q7 6 13 6H47'
                fill='none'
                stroke='white'
                opacity='.55'
                strokeWidth='2'
                strokeLinecap='round'
              />
              <text x='31.5' y='44' fill={clay ? '#6e3724' : '#16454a'}>
                {digit}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}

// Suppress compatibility mouse events from a pinch, including a long
// press on a cell. Keep keyboard activation available after the gesture.
export function SuguruControls({ children }) {
  const multiTouch = useRef(false);
  const guard = (event) => {
    if (!multiTouch.current) return;
    if (
      event.type === 'click' &&
      event.detail === 0 &&
      !event.nativeEvent?.pointerType
    )
      return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <main
      onPointerDownCapture={(event) => {
        multiTouch.current = event.isPrimary === false;
        guard(event);
      }}
      onTouchStartCapture={(event) => {
        multiTouch.current = event.touches.length > 1;
      }}
      onMouseDownCapture={guard}
      onClickCapture={guard}
      onContextMenuCapture={guard}
    >
      {children}
    </main>
  );
}

export default function SuguruGame({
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
  const names = useMemo(() => getGameLevelNames(t).suguru, [t]);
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
        setError(response?.error || t('games.suguru.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.suguru.invalid'));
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
    <section className='suguru-stage suguru-intro'>
      <TileMosaic />
      <h1>{t('games.suguru.name')}</h1>
      <p>{t('games.suguru.description')}</p>
      <div
        className='suguru-levels'
        role='group'
        aria-label={t('games.suguru.levelLabel')}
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
      <div className='suguru-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.suguru.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.suguru.cancel')}
            </button>
            <button
              type='button'
              className='suguru-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.suguru.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.suguru.resume')}
              </button>
            )}
            <button
              type='button'
              className='suguru-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.suguru.loading') : t('games.suguru.start')}
            </button>
          </>
        )}
      </div>
      {verification}
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

// The history stores grid and notes together, including resets.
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
    next = { grid: action.clues, notes: blank(action.clues.length) };
  } else {
    const { r, c, value, note } = action;
    const digit = note ? 0 : value;
    const mask = note ? marks.notes[r][c] ^ (1 << (value - 1)) : 0;
    if (marks.grid[r][c] === digit && marks.notes[r][c] === mask) return state;
    const grid = marks.grid.slice(),
      notes = marks.notes.slice();
    grid[r] = grid[r].slice();
    notes[r] = notes[r].slice();
    grid[r][c] = digit;
    notes[r][c] = mask;
    next = { grid, notes };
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
  const [{ marks, past, future }, dispatch] = useReducer(
    editHistory,
    saved,
    (initial) => ({
      past: [],
      marks: validMarks(puzzle, initial)
        ? initial
        : { grid: puzzle.clues, notes: blank(size) },
      future: [],
    }),
  );
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [message, setMessage] = useState('');
  const [receipt, setReceipt] = useState(null);
  const submitting = useRef(false);
  const locked = sending || retry || !!receipt;
  const result = useMemo(
    () => analyze(puzzle, marks.grid),
    [puzzle, marks.grid],
  );
  const dirty = marks.grid.some((row, r) =>
    row.some((v, c) => v !== puzzle.clues[r][c] || marks.notes[r][c]),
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
    if (!result.solved || submitting.current || sending || receipt) return;
    submitting.current = true;
    setSending(true);
    setMessage('');
    try {
      const payload = { session_id: id, grid: marks.grid };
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
      setMessage(response?.error || t('games.suguru.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.suguru.retry'));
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
      className='suguru-stage suguru-play'
      aria-label={t('games.suguru.board')}
    >
      <header className='suguru-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.suguru.progress', {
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
        <div className='suguru-message' role='status'>
          <b>{t('games.suguru.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='suguru-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.suguru.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.suguru.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !dirty}
              onClick={() => change({ type: 'reset', clues: puzzle.clues })}
            >
              <RotateCcw size={17} />
              {t('games.suguru.reset')}
            </button>
            <button
              type='button'
              className='suguru-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.suguru.submitting')
                : retry
                  ? t('games.suguru.retry')
                  : t('games.suguru.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div
            className='suguru-hint'
            role='status'
            aria-label={t('games.suguru.hints')}
            aria-live='polite'
          >
            {result.collisions.size > 0 && (
              <p role='alert'>{t('games.suguru.conflict')}</p>
            )}
            {result.duplicates.size > 0 && (
              <p role='alert'>{t('games.suguru.duplicate')}</p>
            )}
            {!result.collisions.size && !result.duplicates.size && (
              <p>
                {result.solved
                  ? t('games.suguru.ready')
                  : t('games.suguru.instructions')}
              </p>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='suguru-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.suguru.again') : t('games.suguru.leave')}
      </button>
    </section>
  );
}

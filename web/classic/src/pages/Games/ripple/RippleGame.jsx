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

function Pond() {
  const id = React.useId();
  return (
    <svg className='ripple-art' viewBox='0 0 640 212' aria-hidden='true'>
      <defs>
        <linearGradient id={id + 'glaze'} x2='0' y2='1'>
          <stop stopColor='#a1d9cc' />
          <stop offset='1' stopColor='#effaf2' />
        </linearGradient>
        <radialGradient id={id + 'drop'} cx='.3' cy='.25' r='.8'>
          <stop stopColor='#e4fff8' />
          <stop offset='.6' stopColor='#4db9bf' />
          <stop offset='1' stopColor='#126777' />
        </radialGradient>
        <g id={id + 'leaf'}>
          <path
            d='M0 0 47 15C36 33-6 36-33 24-75 5-45-30-6-31 25-34 60-18 52 7Z'
            fill='#408879'
          />
          <path
            d='M-42-12 0 0-14-27M-47 11 0 0 32-20M-15 25 0 0 19 23'
            stroke='#cde6ab'
            strokeWidth='1.5'
            opacity='.65'
            fill='none'
          />
          <ellipse cx='-21' cy='-3' rx='4.5' ry='3' fill='#f0ffef' />
        </g>
        <g id={id + 'koi'}>
          <path
            d='M-8-4Q-4-23 14-23L9-6M2 7Q12 23 21 19L14 6M-32 0Q-49-7-56-25L-51-7-65-6Q-46 6-32 4'
            fill='#d87c48'
          />
          <path
            d='M-39 0C-10 0-7-16 17-13 37-11 42 3 23 9 4 16-16 4-39 3Z'
            fill='#fff9eb'
          />
          <path
            d='M-34 0Q-15-2-8-6L-5 2-11 6-33 3M-3-8Q4-15 15-13L13-5 19 1 8 8 3 3Z'
            fill='#dc673a'
          />
          <path d='M21-10Q31-7 32-1L26 4 20-1Z' fill='#f7934a' />
          <circle cx='28' cy='-5' r='1.6' fill='#154450' />
          <circle cx='29' cy='4' r='1.6' fill='#154450' />
        </g>
      </defs>
      <rect width='640' height='212' fill={'url(#' + id + 'glaze)'} />
      <g fill='none' stroke='#fff' strokeWidth='1.7' opacity='.73'>
        {[34, 65, 104, 152, 207, 278, 367].map((rx) => (
          <ellipse key={rx} cx='320' cy='128' rx={rx} ry={rx * 0.255} />
        ))}
        <path d='M45 115h56m-30 6h81M434 40h55m-32 6h99M13 167h114m310-14h123m-100 7h154M200 45h45' />
      </g>
      <g stroke='#328e89' fill='none' strokeWidth='2'>
        <path
          d='M163 145a172 46 0 0 1 102-54M389 95a140 39 0 0 1 63 21M421 156a143 41 0 0 1-172 6'
          opacity='.42'
        />
        <ellipse cx='320' cy='128' rx='48' ry='13' />
        <ellipse cx='320' cy='128' rx='21' ry='6' />
      </g>
      <use
        href={'#' + id + 'leaf'}
        transform='translate(47 39) rotate(18) scale(1.42)'
      />
      <use
        href={'#' + id + 'leaf'}
        transform='translate(131 63) rotate(140) scale(.68)'
      />
      <use
        href={'#' + id + 'leaf'}
        transform='translate(599 164) rotate(-25) scale(1.28)'
      />
      <use
        href={'#' + id + 'leaf'}
        transform='translate(519 181) rotate(-93) scale(.57)'
      />
      <use
        href={'#' + id + 'koi'}
        transform='translate(162 158) rotate(-34) scale(1.16)'
      />
      <use
        href={'#' + id + 'koi'}
        transform='translate(490 86) rotate(154) scale(.84)'
      />
      <g fill={'url(#' + id + 'drop)'} stroke='#fff' strokeWidth='1.5'>
        <path d='M320 31C316 45 294 68 294 84a26 26 0 0 0 52 0C346 68 324 45 320 31Z' />
        <circle cx='358' cy='75' r='5.5' />
        <circle cx='280' cy='99' r='7' />
      </g>
      <path
        d='M302 85q0 10 10 15'
        stroke='white'
        strokeWidth='4'
        fill='none'
        strokeLinecap='round'
      />
    </svg>
  );
}

export default function RippleGame({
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
  const names = useMemo(() => getGameLevelNames(t).ripple, [t]);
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
        setError(response?.error || t('games.ripple.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.ripple.invalid'));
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
    <section className='ripple-stage ripple-intro'>
      <Pond />
      <h1>{t('games.ripple.name')}</h1>
      <p>{t('games.ripple.description')}</p>
      <div
        className='ripple-levels'
        role='group'
        aria-label={t('games.ripple.levelLabel')}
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
      <div className='ripple-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.ripple.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.ripple.cancel')}
            </button>
            <button
              type='button'
              className='ripple-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.ripple.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.ripple.resume')}
              </button>
            )}
            <button
              type='button'
              className='ripple-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.ripple.loading') : t('games.ripple.start')}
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
  const result = useMemo(() => analyze(puzzle, marks.grid), [puzzle, marks]);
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
      setMessage(response?.error || t('games.ripple.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.ripple.retry'));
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
      className='ripple-stage ripple-play'
      aria-label={t('games.ripple.board')}
    >
      <header className='ripple-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.ripple.progress', {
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
        <div className='ripple-message' role='status'>
          <b>{t('games.ripple.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='ripple-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.ripple.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.ripple.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !dirty}
              onClick={() => change({ type: 'reset', clues: puzzle.clues })}
            >
              <RotateCcw size={17} />
              {t('games.ripple.reset')}
            </button>
            <button
              type='button'
              className='ripple-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.ripple.submitting')
                : retry
                  ? t('games.ripple.retry')
                  : t('games.ripple.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='ripple-hint' aria-live='polite'>
            {result.ripples.size > 0 && (
              <p role='alert'>{t('games.ripple.conflict')}</p>
            )}
            {result.duplicates.size > 0 && (
              <p role='alert'>{t('games.ripple.duplicate')}</p>
            )}
            {!result.ripples.size && !result.duplicates.size && (
              <p>
                {result.solved
                  ? t('games.ripple.ready')
                  : t('games.ripple.instructions')}
              </p>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='ripple-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.ripple.again') : t('games.ripple.leave')}
      </button>
    </section>
  );
}

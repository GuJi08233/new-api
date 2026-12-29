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

// Two regions, with a single orthogonal path through all five digits.
function PaperLandscape() {
  const id = React.useId();
  return (
    <svg className='nanro-art' viewBox='0 0 640 218' aria-hidden='true'>
      <defs>
        <linearGradient id={id + 'mist'} x2='0' y2='1'>
          <stop stopColor='#a96426' stopOpacity='.46' />
          <stop offset='1' stopColor='#c68b41' stopOpacity='0' />
        </linearGradient>
        <linearGradient id={id + 'amber'} x2='.35' y2='1'>
          <stop stopColor='#ffe9ac' />
          <stop offset='1' stopColor='#eba640' />
        </linearGradient>
      </defs>
      <circle cx='468' cy='78' r='51' fill='#e69b35' opacity='.75' />
      <g fill={'url(#' + id + 'mist)'}>
        <path d='M0 112 53 88 72 94 131 55 201 111 250 127 362 95 416 125 492 85 518 99 561 60 640 106V212H0Z' />
        <path d='M0 93 48 120 72 106 165 153 245 130 402 166 527 113 560 121 640 88V212H0Z' />
        <path d='M0 133 90 165 126 156 304 194 440 170 496 176 640 122V218H0Z' />
      </g>
      <path
        d='M117 30q10-3 15 6 3-9 14-11m6 24q7-3 12 3 2-6 9-8M508 46q7-2 10 4 2-7 10-8'
        fill='none'
        stroke='currentColor'
        strokeLinecap='round'
        strokeWidth='2'
      />
      <g
        transform='translate(196 52) rotate(-5 124 62)'
        fontFamily='Georgia,serif'
        fontSize='40'
        textAnchor='middle'
        fontWeight='700'
      >
        <rect
          y='7'
          width='248'
          height='126'
          rx='11'
          fill='#713709'
          opacity='.24'
        />
        <rect width='248' height='126' rx='11' fill='#613512' />
        {[3, 3, 2, 2, 0, 3, 0, 0].map((v, i) => (
          <g
            key={i}
            transform={`translate(${5 + (i % 4) * 59 + (i % 4 > 1 ? 3 : 0)} ${5 + Math.floor(i / 4) * 59})`}
          >
            <rect
              width='57'
              height='57'
              rx='5'
              fill={
                v === 3 ? 'url(#' + id + 'amber)' : v ? '#ffecc5' : '#fff9e9'
              }
            />
            <text x='28' y='42' fill={v ? '#62320e' : '#bc9862'}>
              {v || '×'}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}

// Suppress compatibility mouse events from a pinch, including a long
// press on a cell. Keep keyboard activation available after the gesture.
export function NanroControls({ children }) {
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

export default function NanroGame({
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
  const names = useMemo(() => getGameLevelNames(t).nanro, [t]);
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
        setError(response?.error || t('games.nanro.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.nanro.invalid'));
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
    <section className='nanro-stage nanro-intro'>
      <PaperLandscape />
      <h1>{t('games.nanro.name')}</h1>
      <p>{t('games.nanro.description')}</p>
      <div
        className='nanro-levels'
        role='group'
        aria-label={t('games.nanro.levelLabel')}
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
      <div className='nanro-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.nanro.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.nanro.cancel')}
            </button>
            <button
              type='button'
              className='nanro-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.nanro.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.nanro.resume')}
              </button>
            )}
            <button
              type='button'
              className='nanro-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.nanro.loading') : t('games.nanro.start')}
            </button>
          </>
        )}
      </div>
      {verification}
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

// The history stores grid and crosses together, including resets.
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
    next = { grid: action.clues, crosses: blank(action.clues.length) };
  } else {
    const { r, c, value, cross } = action;
    const mark = cross && !marks.crosses[r][c] ? 1 : 0;
    if (marks.grid[r][c] === value && marks.crosses[r][c] === mark)
      return state;
    const grid = marks.grid.slice(),
      crosses = marks.crosses.slice();
    grid[r] = grid[r].slice();
    crosses[r] = crosses[r].slice();
    grid[r][c] = value;
    crosses[r][c] = mark;
    next = { grid, crosses };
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
        : { grid: puzzle.clues, crosses: blank(size) },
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
    row.some((v, c) => v !== puzzle.clues[r][c] || marks.crosses[r][c]),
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
      setMessage(response?.error || t('games.nanro.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.nanro.retry'));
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
      className='nanro-stage nanro-play'
      aria-label={t('games.nanro.board')}
    >
      <header className='nanro-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.nanro.progress', {
            complete: result.complete,
            total: result.sizes.length,
          })}
        </span>
      </header>
      <Board
        puzzle={puzzle}
        marks={marks}
        result={result}
        change={change}
        locked={locked}
        dirty={dirty}
      />
      {receipt ? (
        <div className='nanro-message' role='status'>
          <b>{t('games.nanro.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='nanro-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.nanro.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.nanro.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !dirty}
              onClick={() => change({ type: 'reset', clues: puzzle.clues })}
            >
              <RotateCcw size={17} />
              {t('games.nanro.reset')}
            </button>
            <button
              type='button'
              className='nanro-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.nanro.submitting')
                : retry
                  ? t('games.nanro.retry')
                  : t('games.nanro.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div
            className='nanro-hint'
            role='status'
            aria-label={t('games.nanro.hints')}
            aria-live='polite'
          >
            {result.mixed.size > 0 && (
              <p role='alert'>{t('games.nanro.mixed')}</p>
            )}
            {result.over.size > 0 && (
              <p role='alert'>{t('games.nanro.over')}</p>
            )}
            {result.touching.size > 0 && (
              <p role='alert'>{t('games.nanro.touching')}</p>
            )}
            {result.blocks.size > 0 && (
              <p role='alert'>{t('games.nanro.block')}</p>
            )}
            {dirty && result.parts > 1 && (
              <p role='alert'>
                {t('games.nanro.split', { count: result.parts })}
              </p>
            )}
            {result.consistent && (!dirty || result.parts === 1) && (
              <p>
                {result.solved
                  ? t('games.nanro.ready')
                  : t('games.nanro.instructions')}
              </p>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='nanro-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.nanro.again') : t('games.nanro.leave')}
      </button>
    </section>
  );
}

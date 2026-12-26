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
import {
  Check,
  Redo2,
  Play,
  RotateCcw,
  Undo2,
  Repeat2,
  Eraser,
  Waves,
  Mountain,
} from 'lucide-react';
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

// The three reefs form one diagonal chain. The little chart introduces
// the same gold number and bridges that appear on the playable board.
function IslandChart() {
  const id = React.useId();
  return (
    <svg className='aquapelago-art' viewBox='0 0 640 222' aria-hidden='true'>
      <defs>
        <linearGradient id={id + 'lagoon'} x1='.3' y1='0' x2='.5' y2='1'>
          <stop stopColor='#007888' />
          <stop offset='.58' stopColor='#40c6bf' />
          <stop offset='1' stopColor='#f8fbf4' />
        </linearGradient>
        <pattern
          id={id + 'waves'}
          width='114'
          height='56'
          patternUnits='userSpaceOnUse'
        >
          <path
            d='M6 24q6 4 12 0t12 0m28 18q6 4 12 0t12 0M88 9h14M30 50h8'
            stroke='#cdffef'
            strokeWidth='1.7'
            strokeLinecap='round'
            fill='none'
          />
        </pattern>
        <g id={id + 'reef'}>
          <ellipse cy='25' rx='69' ry='27' fill='#057685' opacity='.38' />
          <path
            d='M-65 18q3-18 47-19 64-4 79 13t-32 23q-77 11-94-17'
            fill='#e2fff0'
          />
          <path
            d='M-56 19l6-20 16-12 18-30 29 2 17 19 13 4 12 36-22 10-37 6-31-4Z'
            fill='#15374c'
          />
          <path
            d='M-56 19l6-20 16-12 18-30 2 37-21 36Zm42-25 27-35 4 39 16 30-37 6Z'
            fill='#2c5766'
          />
          <path d='M30-22 17-2l16 30 22-10-12-36Z' fill='#0b2638' />
          <path
            d='M-44-5l10-10 18-29 29 2 17 18 15 7-6 5-14-3-13-11-25 5-19 14Z'
            fill='#11795f'
          />
          <path d='M-34-15l18-29 29 2 17 18-21-8-25 4Z' fill='#add773' />
          <path
            d='M-69 23h19m18 11h31m36-3h25'
            fill='none'
            stroke='#fff'
            strokeWidth='2.4'
            strokeLinecap='round'
          />
        </g>
      </defs>
      <path fill={'url(#' + id + 'lagoon)'} d='M0 0h640v222H0z' />
      <path fill={'url(#' + id + 'waves)'} opacity='.51' d='M0 0h640v205H0z' />
      <g fill='none' stroke='#baf9d9' opacity='.48'>
        <path d='M-15 91C70 103 69 18 166 43S283-9 362-10M-16 100C71 116 71 30 165 52S296-6 384-3M454 214c-13-81 117-116 196-83m-182 90c-15-80 113-110 182-81' />
        <circle cx='555' cy='55' r='25' />
        <circle cx='555' cy='55' r='29' strokeDasharray='2 4' />
        <path d='M555 22v66m-33-33h66' />
      </g>
      <path d='m544 72 7-20 15-14-7 20Z' fill='#fff6c2' />
      <path d='m544 72 11-17 4 3Z' fill='#fc8159' />
      <path
        d='M186 139 320 64l134 75'
        stroke='#174657'
        strokeWidth='10'
        fill='none'
      />
      <path
        d='M186 139 320 64l134 75'
        stroke='#ffda85'
        strokeWidth='6'
        strokeDasharray='3 2'
        fill='none'
      />
      <use href={'#' + id + 'reef'} transform='translate(186 142) scale(.93)' />
      <use href={'#' + id + 'reef'} transform='translate(454 142) scale(.93)' />
      <use href={'#' + id + 'reef'} transform='translate(320 71) scale(1.24)' />
      <g transform='translate(320 63)'>
        <rect
          x='-23'
          y='-28'
          width='46'
          height='50'
          rx='12'
          stroke='#ffdb7d'
          strokeWidth='2'
          fill='#0d293d'
        />
        <text
          y='11'
          textAnchor='middle'
          fontSize='38'
          fontWeight='bold'
          fill='#ffdb7d'
        >
          3
        </text>
      </g>
      <g transform='translate(83 109) rotate(-9)'>
        <path d='M-23 0h46L12 10h-25Z' fill='#b44d32' />
        <path d='M-20-4 0-41v37Z' fill='#fffce5' />
        <path d='M4-34 20-4H4Z' fill='#ffb14d' />
        <path
          d='M-30 10h50m-52 5h21'
          stroke='#fff'
          strokeWidth='2'
          strokeLinecap='round'
        />
      </g>
      <path
        d='M284 161q7-4 13 4 4-10 14-9m23-15q5-3 10 3 4-8 11-7m-32 39q4-3 9 2 3-6 10-6'
        stroke='#165262'
        strokeWidth='2.5'
        strokeLinecap='round'
        fill='none'
      />
    </svg>
  );
}

export default function AquapelagoGame({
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
  const names = useMemo(() => getGameLevelNames(t).aquapelago, [t]);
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
        setError(response?.error || t('games.aquapelago.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.aquapelago.invalid'));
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
    <section className='aquapelago-stage aquapelago-intro'>
      <IslandChart />
      <h1>{t('games.aquapelago.name')}</h1>
      <p>{t('games.aquapelago.description')}</p>
      <div
        className='aquapelago-levels'
        role='group'
        aria-label={t('games.aquapelago.levelLabel')}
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
      <div className='aquapelago-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.aquapelago.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.aquapelago.cancel')}
            </button>
            <button
              type='button'
              className='aquapelago-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.aquapelago.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.aquapelago.resume')}
              </button>
            )}
            <button
              type='button'
              className='aquapelago-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy
                ? t('games.aquapelago.loading')
                : t('games.aquapelago.start')}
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
  const [tool, setTool] = useState(null);
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [message, setMessage] = useState('');
  const [receipt, setReceipt] = useState(null);
  const submitting = useRef(false);
  const focusCell = useRef(null);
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
    if (action.type !== 'paint')
      focusCell.current?.focus({ preventScroll: true });
    setMessage('');
    if (!action.continueStroke) onEdit?.();
  };
  const submit = async () => {
    if (!result.solved || submitting.current || sending || receipt) return;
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
      setMessage(response?.error || t('games.aquapelago.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.aquapelago.retry'));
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
      className='aquapelago-stage aquapelago-play'
      aria-label={t('games.aquapelago.board')}
    >
      <header className='aquapelago-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.aquapelago.progress', {
            filled: size * size - result.unknown,
            total: size * size,
          })}
        </span>
      </header>
      <div
        className='aquapelago-tools'
        role='group'
        aria-label={t('games.aquapelago.controls')}
      >
        {[
          [null, Repeat2, t('games.aquapelago.auto')],
          [2, Mountain, t('games.aquapelago.reefPen')],
          [1, Waves, t('games.aquapelago.seaPen')],
          [0, Eraser, t('games.aquapelago.eraser')],
        ].map(([value, Icon, label]) => (
          <button
            key={label}
            type='button'
            disabled={locked}
            aria-pressed={tool === value}
            onClick={() => {
              setTool(value);
              focusCell.current?.focus({ preventScroll: true });
            }}
          >
            <Icon size={17} />
            {label}
          </button>
        ))}
      </div>
      <Board
        focusCell={focusCell}
        tool={tool}
        puzzle={puzzle}
        marks={marks}
        result={result}
        change={change}
        locked={locked}
      />
      {receipt ? (
        <div className='aquapelago-message' role='status'>
          <b>{t('games.aquapelago.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='aquapelago-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.aquapelago.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.aquapelago.redo')}
            </button>
            <button
              type='button'
              disabled={
                locked ||
                !marks.some((row, r) =>
                  row.some((v, c) => v && !puzzle.clues[r][c]),
                )
              }
              onClick={() => change({ type: 'reset', puzzle })}
            >
              <RotateCcw size={17} />
              {t('games.aquapelago.reset')}
            </button>
            <button
              type='button'
              className='aquapelago-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.aquapelago.submitting')
                : retry
                  ? t('games.aquapelago.retry')
                  : t('games.aquapelago.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='aquapelago-hint' aria-live='polite'>
            {!!result.squares.size && (
              <p role='alert'>{t('games.aquapelago.squareError')}</p>
            )}
            {!!result.islands.size && (
              <p role='alert'>{t('games.aquapelago.islands')}</p>
            )}
            {!!result.touching.size && (
              <p role='alert'>{t('games.aquapelago.touchError')}</p>
            )}
            {!!result.chains.size && (
              <p role='alert'>{t('games.aquapelago.chainError')}</p>
            )}
            {!result.invalid.size && (
              <p>
                {result.solved
                  ? t('games.aquapelago.ready')
                  : t('games.aquapelago.instructions')}
              </p>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='aquapelago-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.aquapelago.again') : t('games.aquapelago.leave')}
      </button>
    </section>
  );
}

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
  answer,
  LEVELS,
  validMarks,
  validReceipt,
  validSession,
} from './engine';
import { useMounted } from './useKurodokoStorage';
import { skillResultMessage } from '../common/skillRules';

// In the example the upper and right ink stones each hide one square.
function InkLandscape() {
  const id = React.useId();
  return (
    <svg className='kurodoko-art' viewBox='0 0 640 216' aria-hidden='true'>
      <defs>
        <linearGradient id={id + 'mist'} x2='0' y2='1'>
          <stop stopColor='#38605b' />
          <stop offset='1' stopColor='#b2c3b6' stopOpacity='0' />
        </linearGradient>
        <radialGradient id={id + 'ink'} cx='.32' cy='.24' r='.75'>
          <stop stopColor='#50615f' />
          <stop offset='.8' stopColor='#172723' />
          <stop offset='1' stopColor='#0d1916' />
        </radialGradient>
      </defs>
      <circle cx='484' cy='67' r='34' fill='#d56445' opacity='.86' />
      <path
        fill={`url(#${id}mist)`}
        opacity='.32'
        d='M0 74 26 92 68 56 87 66 119 38 139 61 150 59 209 115 281 147 391 123 421 86 438 94 471 71 487 84 502 79 547 54 581 89 600 81 640 115V202H0Z'
      />
      <path
        fill={`url(#${id}mist)`}
        opacity='.58'
        d='M0 85 31 114 56 107 92 132 145 83 160 92 188 71 199 78 212 71 251 109 278 173H0ZM640 66 626 73 608 55 589 62 555 93 538 91 488 121 475 113 427 148 392 160V195H640Z'
      />
      <path
        fill={`url(#${id}mist)`}
        d='M0 111 31 98 68 127 88 129 126 151 177 164 199 193H0ZM640 101 611 125 582 115 553 142 530 141 497 165 454 179 422 199H640Z'
      />
      <g stroke='#4a615b' fill='none' strokeLinecap='round' strokeWidth='1.7'>
        <path d='M169 41q8 0 12 6 2-7 11-9M196 26q6 1 8 5 3-5 8-5M200 52q4 1 7 4 3-5 8-5' />
        <path
          opacity='.35'
          d='M71 177h105m-50 6h70m-21 11h50m212-27h107m-32 5h60m-131 17h71'
        />
      </g>
      <g transform='translate(240 26)'>
        <rect
          x='1'
          y='6'
          width='160'
          height='160'
          fill='#254138'
          opacity='.12'
        />
        <rect
          width='160'
          height='160'
          rx='3'
          fill='#fffdf2'
          stroke='#465c51'
          strokeWidth='2'
        />
        <path d='M0 64h128v32H0zM64 32h32v128H64z' fill='#bbdfcf' />
        <path
          d='M32 0v160M64 0v160M96 0v160M128 0v160M0 32h160M0 64h160M0 96h160M0 128h160'
          stroke='#637568'
          strokeOpacity='.5'
        />
        <path
          d='M3 80h122M80 35v122'
          stroke='#308171'
          strokeWidth='2'
          strokeDasharray='2 4'
        />
        <rect x='64' y='64' width='32' height='32' fill='#236959' />
        <g fill={`url(#${id}ink)`}>
          <circle cx='80' cy='16' r='13' />
          <circle cx='144' cy='80' r='13' />
          <circle cx='16' cy='48' r='13' />
          <circle cx='48' cy='144' r='13' />
          <circle cx='112' cy='112' r='13' />
        </g>
        <g
          textAnchor='middle'
          fill='#203c35'
          fontFamily='Georgia,serif'
          fontSize='21'
          fontWeight='bold'
        >
          <text x='80' y='87' fill='white'>
            7
          </text>
          <text x='48' y='55'>
            7
          </text>
          <text x='112' y='55'>
            6
          </text>
          <text x='16' y='119'>
            5
          </text>
          <text x='144' y='151'>
            4
          </text>
        </g>
      </g>
    </svg>
  );
}

export default function KurodokoGame({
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
  const names = useMemo(() => getGameLevelNames(t).kurodoko, [t]);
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
        setError(response?.error || t('games.kurodoko.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.kurodoko.invalid'));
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
    <section className='kurodoko-stage kurodoko-intro'>
      <InkLandscape />
      <h1>{t('games.kurodoko.name')}</h1>
      <p>{t('games.kurodoko.description')}</p>
      <div
        className='kurodoko-levels'
        role='group'
        aria-label={t('games.kurodoko.levelLabel')}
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
      <div className='kurodoko-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.kurodoko.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.kurodoko.cancel')}
            </button>
            <button
              type='button'
              className='kurodoko-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.kurodoko.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.kurodoko.resume')}
              </button>
            )}
            <button
              type='button'
              className='kurodoko-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.kurodoko.loading') : t('games.kurodoko.start')}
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
  const next = action.type === 'reset' ? blank(n) : marks.slice();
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
      marks: validMarks(puzzle, initial) ? initial : blank(size),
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
      const payload = { session_id: id, grid: answer(marks) };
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
      setMessage(response?.error || t('games.kurodoko.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.kurodoko.retry'));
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
      className='kurodoko-stage kurodoko-play'
      aria-label={t('games.kurodoko.board')}
    >
      <header className='kurodoko-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.kurodoko.progress', {
            met: result.met,
            total: result.total,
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
        <div className='kurodoko-message' role='status'>
          <b>{t('games.kurodoko.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='kurodoko-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.kurodoko.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.kurodoko.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !marks.some((row) => row.some(Boolean))}
              onClick={() => change({ type: 'reset' })}
            >
              <RotateCcw size={17} />
              {t('games.kurodoko.reset')}
            </button>
            <button
              type='button'
              className='kurodoko-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.kurodoko.submitting')
                : retry
                  ? t('games.kurodoko.retry')
                  : t('games.kurodoko.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='kurodoko-hint' aria-live='polite'>
            {!!result.adjacent.size && (
              <p role='alert'>{t('games.kurodoko.adjacent')}</p>
            )}
            {!!result.islands.size && (
              <p role='alert'>{t('games.kurodoko.islands')}</p>
            )}
            {!result.adjacent.size && !result.islands.size && (
              <p>
                {result.solved
                  ? t('games.kurodoko.ready')
                  : t('games.kurodoko.instructions')}
              </p>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='kurodoko-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.kurodoko.again') : t('games.kurodoko.leave')}
      </button>
    </section>
  );
}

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
  CircleDot,
  Square,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import Board from './Board';
import {
  analyze,
  BLACK,
  DOT,
  initialMarks,
  LEVELS,
  validMarks,
  validReceipt,
  validSession,
} from './engine';
import { useMounted } from '../common/usePuzzleStorage';
import { skillResultMessage } from '../common/skillRules';

// The central five touches a bent island of three twice and a domino once.
function IslandStudy() {
  const id = React.useId();
  return (
    <svg className='kurotto-art' aria-hidden='true' viewBox='0 0 640 212'>
      <defs>
        <linearGradient id={id + 'stone'} x2='.25' y2='1'>
          <stop stopColor='#233932' />
          <stop offset='1' stopColor='#070e10' />
        </linearGradient>
        <linearGradient id={id + 'porcelain'} x2='.18' y2='1'>
          <stop stopColor='#fffef0' />
          <stop offset='1' stopColor='#d9e4cf' />
        </linearGradient>
      </defs>
      <g fill='none' stroke='#97d6ae' strokeWidth='1' opacity='.32'>
        {Array.from({ length: 12 }, (_, i) => (
          <path
            key={i}
            transform={`translate(0 ${7 * i})`}
            d='M-12 22Q84 -30 153 46T334 70T477 40T652 14'
          />
        ))}
      </g>
      <g fill='#f2cb81'>
        <path d='m112 64 3 9 10 4-10 3-3 10-3-10-10-3 10-4zm402 54 4 12 12 4-12 4-4 12-4-12-12-4 12-4z' />
        <circle cx='493' cy='67' r='3' />
        <circle cx='143' cy='133' r='2' />
      </g>
      <g transform='translate(166 30) rotate(-4 154 66)'>
        <rect
          x='-9'
          y='-1'
          width='326'
          height='151'
          rx='13'
          fill='#071f1c'
          stroke='#bd974e'
        />
        <rect
          x='-9'
          y='-9'
          width='326'
          height='151'
          rx='13'
          fill='#164c40'
          stroke='#efcb7d'
          strokeWidth='2'
        />
        {['.##..·0', '.#5##.·', '·..·...'].map((line, r) =>
          [...line].map((cell, c) => (
            <g key={r * 7 + c} transform={`translate(${c * 44} ${r * 44})`}>
              <rect
                width='43'
                height='43'
                rx='3'
                fill={`url(#${id}${cell === '#' ? 'stone' : 'porcelain'})`}
              />
              {cell === '#' && (
                <path
                  d='M4 38V4H38'
                  fill='none'
                  stroke='#79ad93'
                  opacity='.6'
                />
              )}
              {cell === '·' && (
                <circle cx='21.5' cy='21.5' r='4' fill='#6b9182' />
              )}
              {(cell === '0' || cell === '5') && (
                <>
                  <circle
                    cx='21.5'
                    cy='21.5'
                    r='17'
                    stroke='#b68636'
                    strokeWidth='2'
                    fill='#fff9de'
                  />
                  <text
                    x='21.5'
                    y='29'
                    textAnchor='middle'
                    fontWeight='bold'
                    fontSize='22'
                    fill='#165745'
                  >
                    {cell}
                  </text>
                </>
              )}
            </g>
          )),
        )}
      </g>
    </svg>
  );
}

export default function KurottoGame({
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
  const names = useMemo(() => getGameLevelNames(t).kurotto, [t]);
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
        setError(response?.error || t('games.kurotto.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.kurotto.invalid'));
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
    <section className='kurotto-stage kurotto-intro'>
      <IslandStudy />
      <h1>{t('games.kurotto.name')}</h1>
      <p>{t('games.kurotto.description')}</p>
      <div
        className='kurotto-levels'
        role='group'
        aria-label={t('games.kurotto.levelLabel')}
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
      <div className='kurotto-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.kurotto.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.kurotto.cancel')}
            </button>
            <button
              type='button'
              className='kurotto-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.kurotto.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.kurotto.resume')}
              </button>
            )}
            <button
              type='button'
              className='kurotto-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.kurotto.loading') : t('games.kurotto.start')}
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
      setMessage(response?.error || t('games.kurotto.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.kurotto.retry'));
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
      className='kurotto-stage kurotto-play'
      aria-label={t('games.kurotto.board')}
    >
      <header className='kurotto-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.kurotto.progress', {
            filled: result.satisfied,
            total: result.circles.size,
          })}
        </span>
      </header>
      <div
        className='kurotto-tools'
        role='group'
        aria-label={t('games.kurotto.controls')}
      >
        {[
          [null, Repeat2, t('games.kurotto.auto')],
          [BLACK, Square, t('games.kurotto.blackPen')],
          [DOT, CircleDot, t('games.kurotto.dotPen')],
          [0, Eraser, t('games.kurotto.eraser')],
        ].map(([value, Icon, label]) => (
          <button
            key={label}
            type='button'
            disabled={locked}
            aria-pressed={tool === value}
            onClick={() => setTool(value)}
          >
            <Icon size={17} fill={value === BLACK ? 'currentColor' : 'none'} />
            {label}
          </button>
        ))}
      </div>
      <Board
        tool={tool}
        puzzle={puzzle}
        marks={marks}
        result={result}
        change={change}
        locked={locked}
      />
      {receipt ? (
        <div className='kurotto-message' role='status'>
          <b>{t('games.kurotto.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='kurotto-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.kurotto.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.kurotto.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !marks.some((row) => row.some(Boolean))}
              onClick={() => change({ type: 'reset', puzzle })}
            >
              <RotateCcw size={17} />
              {t('games.kurotto.reset')}
            </button>
            <button
              type='button'
              className='kurotto-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.kurotto.submitting')
                : retry
                  ? t('games.kurotto.retry')
                  : t('games.kurotto.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='kurotto-hint' aria-live='polite'>
            {result.excess ? (
              <p role='alert'>{t('games.kurotto.excess')}</p>
            ) : (
              <p>
                {result.solved
                  ? t('games.kurotto.ready')
                  : t('games.kurotto.instructions')}
              </p>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='kurotto-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.kurotto.again') : t('games.kurotto.leave')}
      </button>
    </section>
  );
}

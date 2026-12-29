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

// Four interlocking rulers on a drafting grid, each with a legal clue.
function SashiganeExample() {
  const id = React.useId();
  return (
    <svg aria-hidden='true' viewBox='0 0 640 220' className='sashigane-art'>
      <defs>
        <pattern id={id} width='22' height='22' patternUnits='userSpaceOnUse'>
          <path
            d='M22 0H0V22'
            stroke='#9bdad7'
            strokeOpacity='.22'
            fill='none'
          />
        </pattern>
      </defs>
      <rect width='640' height='220' fill={`url(#${id})`} />
      <g stroke='#8cd6d6' fill='none' opacity='.7' strokeWidth='1.5'>
        <path d='M64 42h48m-24-24v48M528 178h48m-24-24v48M122 172h22m-11-11v22M496 40h22m-11-11v22' />
        <circle cx='88' cy='42' r='14' />
        <circle cx='552' cy='178' r='14' />
      </g>
      <g transform='translate(164 58) rotate(-6 156 52)'>
        <rect x='-6' y='2' width='324' height='116' rx='8' fill='#071f32' />
        <rect x='-6' y='-6' width='324' height='116' rx='8' fill='#fff9e5' />
        <path d='M0 0H104V52H52V104H0Z' fill='#7bd8bd' />
        <path d='M104 0H156V104H52V52H104Z' fill='#ffce76' />
        <path d='M156 0H208V52H260V104H156Z' fill='#96cff8' />
        <path d='M208 0H312V104H260V52H208Z' fill='#fff4d7' />
        <g fill='none' stroke='#163c4e'>
          <path
            d='M52 0V104M104 0V104M208 0V104M260 0V104M0 52H312'
            strokeWidth='1.2'
            opacity='.45'
          />
          <path
            d='M0 0H312V104H0ZM156 0V104M104 0V52H52V104M208 0V52H260V104'
            strokeWidth='4'
          />
          <g strokeWidth='3'>
            <circle cx='26' cy='26' r='18' />
            <circle cx='182' cy='78' r='18' />
            <path
              d='M130 13v26m-10-10 10 10 10-10M26 91V65m-10 10 10-10 10 10M221 26h26m-10-10 10 10-10 10'
              strokeLinejoin='round'
              strokeLinecap='round'
            />
          </g>
        </g>
        <text
          x='26'
          y='34'
          fill='#133345'
          fontSize='23'
          fontWeight='bold'
          textAnchor='middle'
        >
          3
        </text>
      </g>
    </svg>
  );
}

export default function SashiganeGame({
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
  const names = useMemo(() => getGameLevelNames(t).sashigane, [t]);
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
        setError(response?.error || t('games.sashigane.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.sashigane.invalid'));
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
    <section className='sashigane-stage sashigane-intro'>
      <SashiganeExample />
      <h1>{t('games.sashigane.name')}</h1>
      <p>{t('games.sashigane.description')}</p>
      <div
        className='sashigane-levels'
        role='group'
        aria-label={t('games.sashigane.levelLabel')}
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
      <div className='sashigane-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.sashigane.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.sashigane.cancel')}
            </button>
            <button
              type='button'
              className='sashigane-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.sashigane.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.sashigane.resume')}
              </button>
            )}
            <button
              type='button'
              className='sashigane-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.sashigane.loading') : t('games.sashigane.start')}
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
  const n = marks.vEdges.length;
  const next =
    action.type === 'reset'
      ? initialMarks(action.puzzle)
      : { hEdges: marks.hEdges.slice(), vEdges: marks.vEdges.slice() };
  if (action.type === 'paint') {
    for (const edge of action.edges) {
      const i = edge >> 1,
        r = Math.floor(i / n),
        c = i % n,
        key = edge & 1 ? 'vEdges' : 'hEdges';
      if (next[key][r] === marks[key][r]) next[key][r] = marks[key][r].slice();
      next[key][r][c] = action.value;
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
      setMessage(response?.error || t('games.sashigane.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.sashigane.retry'));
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
      className='sashigane-stage sashigane-play'
      aria-label={t('games.sashigane.board')}
    >
      <header className='sashigane-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.sashigane.progress', {
            filled: result.satisfied,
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
        <div className='sashigane-message' role='status'>
          <b>{t('games.sashigane.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='sashigane-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.sashigane.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.sashigane.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !result.walls}
              onClick={() => change({ type: 'reset', puzzle })}
            >
              <RotateCcw size={17} />
              {t('games.sashigane.reset')}
            </button>
            <button
              type='button'
              className='sashigane-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.sashigane.submitting')
                : retry
                  ? t('games.sashigane.retry')
                  : t('games.sashigane.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='sashigane-hint' aria-live='polite'>
            {result.solved ? (
              <p>{t('games.sashigane.ready')}</p>
            ) : (
              result.walls > 0 && (
                <p role='alert'>{t('games.sashigane.violation')}</p>
              )
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='sashigane-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.sashigane.again') : t('games.sashigane.leave')}
      </button>
    </section>
  );
}

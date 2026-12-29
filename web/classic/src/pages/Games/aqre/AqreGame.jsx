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

// A connected solution with a zero clue and runs of at most three.
function AqreExample() {
  const id = React.useId();
  return (
    <svg className='aqre-art' aria-hidden='true' viewBox='0 0 640 212'>
      <defs>
        <linearGradient id={id + 'ink'} x2='.28' y2='1'>
          <stop stopColor='#274e5a' />
          <stop offset='1' stopColor='#0a222e' />
        </linearGradient>
        <linearGradient id={id + 'paper'} x2='.35' y2='1'>
          <stop stopColor='#fffce6' />
          <stop offset='1' stopColor='#f3d59c' />
        </linearGradient>
      </defs>
      <g fill='none' stroke='#ffd794' opacity='.25'>
        {Array.from({ length: 12 }, (_, i) => (
          <path
            key={i}
            transform={`translate(0 ${i * 8})`}
            d='M-20 22Q80 -28 154 45T333 70T481 40T660 14'
          />
        ))}
      </g>
      <g fill='#ffda88'>
        <path d='m100 64 3 9 10 4-10 3-3 10-3-10-10-3 10-4zm425 54 4 12 12 4-12 4-4 12-4-12-12-4 12-4z' />
        <circle cx='498' cy='64' r='3' />
        <circle cx='125' cy='144' r='2' />
      </g>
      <g transform='translate(166 34) rotate(-5 154 66)'>
        <rect x='-11' y='-3' width='330' height='154' rx='12' fill='#091924' />
        <rect
          x='-11'
          y='-11'
          width='330'
          height='154'
          rx='12'
          stroke='#ffdf98'
          strokeWidth='2'
          fill='#488387'
        />
        {['.##.#..', '..###..', '...###.'].map((line, r) =>
          [...line].map((cell, c) => (
            <g
              key={r * 7 + c}
              transform={`translate(${44 * c + 1} ${44 * r + 1})`}
            >
              <rect
                width='42'
                height='42'
                rx='2'
                fill={`url(#${id}${cell === '#' ? 'ink' : 'paper'})`}
              />
            </g>
          )),
        )}
        <path
          d='M0 88H132V44H220V0M220 44H308M220 44V132M88 0V44H132M44 88V132'
          stroke='#07191f'
          strokeWidth='4'
          fill='none'
        />
        {[
          [0, 0, 2],
          [2, 0, 2],
          [5, 0, 0],
          [1, 2, 4],
          [5, 1, 1],
        ].map(([c, r, num]) => (
          <g
            key={r * 7 + c}
            transform={`translate(${44 * c + 14} ${44 * r + 14})`}
          >
            <rect
              x='-10'
              y='-10'
              width='20'
              height='20'
              rx='5'
              fill='#c6f3cd'
            />
            <text
              y='6'
              fontSize='17'
              fontWeight='bold'
              textAnchor='middle'
              fill='#135232'
            >
              {num}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}

export default function AqreGame({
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
  const names = useMemo(() => getGameLevelNames(t).aqre, [t]);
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
        setError(response?.error || t('games.aqre.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.aqre.invalid'));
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
    <section className='aqre-stage aqre-intro'>
      <AqreExample />
      <h1>{t('games.aqre.name')}</h1>
      <p>{t('games.aqre.description')}</p>
      <div
        className='aqre-levels'
        role='group'
        aria-label={t('games.aqre.levelLabel')}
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
      <div className='aqre-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.aqre.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.aqre.cancel')}
            </button>
            <button
              type='button'
              className='aqre-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.aqre.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.aqre.resume')}
              </button>
            )}
            <button
              type='button'
              className='aqre-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.aqre.loading') : t('games.aqre.start')}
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
      setMessage(response?.error || t('games.aqre.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.aqre.retry'));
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
      className='aqre-stage aqre-play'
      aria-label={t('games.aqre.board')}
    >
      <header className='aqre-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.aqre.progress', {
            filled: result.satisfied,
            total: result.total,
          })}
        </span>
      </header>
      <div
        className='aqre-tools'
        role='group'
        aria-label={t('games.aqre.controls')}
      >
        {[
          [null, Repeat2, t('games.aqre.auto')],
          [BLACK, Square, t('games.aqre.blackPen')],
          [DOT, CircleDot, t('games.aqre.dotPen')],
          [0, Eraser, t('games.aqre.eraser')],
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
        <div className='aqre-message' role='status'>
          <b>{t('games.aqre.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='aqre-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.aqre.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.aqre.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !marks.some((row) => row.some(Boolean))}
              onClick={() => change({ type: 'reset', puzzle })}
            >
              <RotateCcw size={17} />
              {t('games.aqre.reset')}
            </button>
            <button
              type='button'
              className='aqre-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.aqre.submitting')
                : retry
                  ? t('games.aqre.retry')
                  : t('games.aqre.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='aqre-hint' aria-live='polite'>
            {result.invalid.size ||
            (result.disconnected && result.satisfied === result.total) ? (
              <p role='alert'>{t('games.aqre.violation')}</p>
            ) : result.excess ? (
              <p role='alert'>{t('games.aqre.excess')}</p>
            ) : (
              <p>
                {result.solved
                  ? t('games.aqre.ready')
                  : t('games.aqre.instructions')}
              </p>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='aqre-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.aqre.again') : t('games.aqre.leave')}
      </button>
    </section>
  );
}

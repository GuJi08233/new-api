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

// The miniature is itself a solved 5×5 board. The middle single touches
// two length-two bars and the right-hand length-three bar meets the top one.
function BambooStudy() {
  return (
    <svg className='nuribou-art' aria-hidden='true' viewBox='0 0 640 212'>
      <circle cx='478' cy='71' r='40' fill='#ecc783' />
      <path
        d='M0 152 Q80 74 144 121 T298 127 L403 113 Q456 122 522 91 T640 112 V212 H0Z'
        fill='#90ae90'
        opacity='.52'
      />
      <path
        d='M0 165 Q150 110 239 169 T488 135 Q560 86 640 143 V212 H0Z'
        fill='#435f52'
      />
      <path
        d='M0 167 Q86 132 187 176 T404 170 Q552 117 640 155 V212 H0Z'
        fill='#183f39'
      />
      <g stroke='#f4dfa3' strokeWidth='1.2' strokeLinecap='round' opacity='.65'>
        <path d='M426 103h59m11 0h57m-98 7h53m-345 30h51m-80 5h44' />
      </g>
      {[
        'translate(34 0)',
        'translate(99 -6) scale(.8)',
        'translate(612 76) scale(-.72 .72)',
      ].map((transform) => (
        <g key={transform} transform={transform} fill='#102e2b'>
          <path d='M0 240 36 -8h17L19 240z' />
          <path d='m40 36 6 1-2 9-6-1zM17 129l22 3-1 4-22-3z' fill='#77907a' />
          <path
            d='M27 133q44-62 110-56M42 40q50-8 95 21'
            fill='none'
            stroke='#102e2b'
            strokeWidth='4'
          />
          <path d='M62 97q1-35 23-49-3 32-23 49m14-7q48 4 57 43-24-9-57-43m26-10q49-26 77-16-49 21-77 16m-3-2q52 3 74 28-32-4-74-28M76 39q25-36 60-35-29 26-60 35m13 3q49-6 85 24-44-5-85-24' />
        </g>
      ))}
      <g transform='translate(235 20) rotate(-4 85 85)'>
        <rect
          x='-8'
          y='-8'
          width='186'
          height='186'
          rx='12'
          fill='#173c31'
          stroke='#eabc73'
          strokeWidth='2'
        />
        <rect width='170' height='170' rx='5' fill='#fff6db' />
        <path
          d='M34 0v170M68 0v170M102 0v170M136 0v170M0 34h170M0 68h170M0 102h170M0 136h170'
          stroke='#be9c61'
          strokeOpacity='.55'
        />
        <g fill='#122d28'>
          <rect x='71' y='3' width='28' height='62' rx='6' />
          <rect x='37' y='71' width='28' height='28' rx='6' />
          <rect x='3' y='105' width='28' height='62' rx='6' />
          <rect x='105' y='71' width='28' height='96' rx='6' />
        </g>
        <path
          d='M77 9v50M43 77v16M9 111v50M111 77v84'
          stroke='#47665c'
          strokeWidth='3'
          strokeLinecap='round'
        />
        <path
          d='M71 34h28M3 136h28M105 102h28m-28 34h28'
          stroke='#aac09a'
          strokeWidth='2'
        />
        <g
          fill='#995a1f'
          fontFamily='Georgia,serif'
          fontSize='25'
          fontWeight='bold'
          textAnchor='middle'
        >
          <text x='51' y='25'>
            5
          </text>
          <text x='153' y='59'>
            7
          </text>
          <text x='85' y='127'>
            5
          </text>
        </g>
      </g>
    </svg>
  );
}

export default function NuribouGame({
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
  const names = useMemo(() => getGameLevelNames(t).nuribou, [t]);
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
        setError(response?.error || t('games.nuribou.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.nuribou.invalid'));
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
    <section className='nuribou-stage nuribou-intro'>
      <BambooStudy />
      <h1>{t('games.nuribou.name')}</h1>
      <p>{t('games.nuribou.description')}</p>
      <div
        className='nuribou-levels'
        role='group'
        aria-label={t('games.nuribou.levelLabel')}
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
      <div className='nuribou-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.nuribou.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.nuribou.cancel')}
            </button>
            <button
              type='button'
              className='nuribou-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.nuribou.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.nuribou.resume')}
              </button>
            )}
            <button
              type='button'
              className='nuribou-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.nuribou.loading') : t('games.nuribou.start')}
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
      setMessage(response?.error || t('games.nuribou.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.nuribou.retry'));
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
      className='nuribou-stage nuribou-play'
      aria-label={t('games.nuribou.board')}
    >
      <header className='nuribou-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.nuribou.progress', {
            filled: result.satisfied,
            total: result.total,
          })}
        </span>
      </header>
      <div
        className='nuribou-tools'
        role='group'
        aria-label={t('games.nuribou.controls')}
      >
        {[
          [null, Repeat2, t('games.nuribou.auto')],
          [BLACK, Square, t('games.nuribou.blackPen')],
          [DOT, CircleDot, t('games.nuribou.dotPen')],
          [0, Eraser, t('games.nuribou.eraser')],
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
        <div className='nuribou-message' role='status'>
          <b>{t('games.nuribou.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='nuribou-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.nuribou.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.nuribou.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !marks.some((row) => row.some(Boolean))}
              onClick={() => change({ type: 'reset', puzzle })}
            >
              <RotateCcw size={17} />
              {t('games.nuribou.reset')}
            </button>
            <button
              type='button'
              className='nuribou-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.nuribou.submitting')
                : retry
                  ? t('games.nuribou.retry')
                  : t('games.nuribou.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='nuribou-hint' aria-live='polite'>
            {result.errors.has('bend') && (
              <p role='alert'>{t('games.nuribou.bend')}</p>
            )}
            {result.errors.has('equal') && (
              <p role='alert'>{t('games.nuribou.equal')}</p>
            )}
            {result.errors.has('area') && (
              <p role='alert'>{t('games.nuribou.area')}</p>
            )}
            {!result.errors.size && (
              <p>
                {result.solved
                  ? t('games.nuribou.ready')
                  : t('games.nuribou.instructions')}
              </p>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='nuribou-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.nuribou.again') : t('games.nuribou.leave')}
      </button>
    </section>
  );
}

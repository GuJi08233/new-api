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

// A small worked example on the chart. The numbered cape at the top
// opens straight down for three cells before the reef stops it.
function CapeLandscape() {
  const id = React.useId();
  return (
    <svg className='nurimisaki-art' viewBox='0 0 640 224' aria-hidden='true'>
      <defs>
        <linearGradient id={id + 'sky'} x2='0' y2='1'>
          <stop stopColor='#bce2e5' />
          <stop offset='.63' stopColor='#ffdfae' />
          <stop offset='1' stopColor='#fffcf5' />
        </linearGradient>
        <linearGradient id={id + 'sea'} x2='0' y2='1'>
          <stop stopColor='#41979b' />
          <stop offset='.54' stopColor='#85cbc9' />
          <stop offset='1' stopColor='#fffcf5' />
        </linearGradient>
      </defs>
      <path fill={`url(#${id}sky)`} d='M0 0h640v224H0z' />
      <circle cx='493' cy='83' r='34' fill='#fff3c4' />
      <path
        d='M0 137L67 82l37 5 50 42 52-15 47 22 123-12 59 5 57-17 45 7 55-36 48-8v79H0Z'
        fill='#75a1a3'
        opacity='.6'
      />
      <path fill={`url(#${id}sea)`} d='M0 137h640v87H0z' />
      <g fill='#1b4657'>
        <path d='M0 66l46 16 34-7 28 12 8 38 19 13 26 4 15 14H0Zm640 27-33-1-47 21-12 30-27 4-9 10h128Z' />
        <path d='M43 182l13-10 22-2 13 12Zm92-12 9-6h11l4 6Zm402 13 17-14 23 4 11 10Z' />
      </g>
      <path
        d='M0 61l46 15 34-8 28 13v9L77 80l-31 7L0 73Zm640 27-37-1-41 22-5 10 51-21 32 2Z'
        fill='#407e74'
      />
      <path d='M64 75l5-36h12l6 36Z' fill='#fff9ec' />
      <path d='M66 56h18l1 8H65Zm1-15v-8l8-6 8 6v8Z' fill='#db6848' />
      <path stroke='#173949' strokeWidth='2' d='M65 41h20M75 26v-5m-7 11h14' />
      <path
        d='M163 59q8-2 12 4 3-9 12-9m16-13q7-1 9 5 4-7 10-6m188 44q8-2 12 4 3-9 12-9'
        fill='none'
        stroke='#254f60'
        strokeWidth='2.4'
        strokeLinecap='round'
      />
      <path
        d='M4 157h179m-131 7h47m-60 19h61m27-12h42m32-17h19m235-11h61m-36 6h19m-59 15h49m31 20h81m-30-14h52'
        stroke='white'
        strokeWidth='2'
        opacity='.8'
      />
      <g transform='translate(232 22)'>
        <rect
          x='-5'
          y='-4'
          width='186'
          height='186'
          rx='10'
          fill='#174353'
          opacity='.18'
        />
        <rect
          x='-3'
          y='-4'
          width='182'
          height='182'
          rx='9'
          fill='#fffdf6'
          stroke='#225469'
          strokeWidth='2'
        />
        <path fill='#b2e6de' d='M44 0h44v132H44z' />
        <path
          d='M44 0v176M88 0v176M132 0v176M0 44h176M0 88h176M0 132h176'
          stroke='#7ba2a4'
        />
        <g fill='#172f43'>
          <rect x='3' y='3' width='38' height='38' rx='6' />
          <rect x='91' y='3' width='38' height='38' rx='6' />
          <rect x='91' y='47' width='38' height='38' rx='6' />
          <rect x='3' y='91' width='38' height='38' rx='6' />
          <rect x='47' y='135' width='38' height='38' rx='6' />
          <rect x='3' y='135' width='38' height='38' rx='6' />
          <rect x='91' y='135' width='38' height='38' rx='6' />
        </g>
        <g stroke='#08636e' strokeWidth='3' fill='#fffefa'>
          <circle cx='66' cy='22' r='16' />
          <circle cx='154' cy='22' r='16' />
          <circle cx='22' cy='66' r='16' />
          <circle cx='154' cy='154' r='16' />
          <path d='M66 43v67' strokeDasharray='4 4' />
        </g>
        <text
          x='66'
          y='30'
          fill='#153e54'
          textAnchor='middle'
          fontSize='24'
          fontWeight='bold'
        >
          3
        </text>
      </g>
    </svg>
  );
}

export default function NurimisakiGame({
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
  const names = useMemo(() => getGameLevelNames(t).nurimisaki, [t]);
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
        setError(response?.error || t('games.nurimisaki.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.nurimisaki.invalid'));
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
    <section className='nurimisaki-stage nurimisaki-intro'>
      <CapeLandscape />
      <h1>{t('games.nurimisaki.name')}</h1>
      <p>{t('games.nurimisaki.description')}</p>
      <div
        className='nurimisaki-levels'
        role='group'
        aria-label={t('games.nurimisaki.levelLabel')}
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
      <div className='nurimisaki-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.nurimisaki.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.nurimisaki.cancel')}
            </button>
            <button
              type='button'
              className='nurimisaki-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.nurimisaki.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.nurimisaki.resume')}
              </button>
            )}
            <button
              type='button'
              className='nurimisaki-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy
                ? t('games.nurimisaki.loading')
                : t('games.nurimisaki.start')}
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
      setMessage(response?.error || t('games.nurimisaki.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.nurimisaki.retry'));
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
      className='nurimisaki-stage nurimisaki-play'
      aria-label={t('games.nurimisaki.board')}
    >
      <header className='nurimisaki-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.nurimisaki.progress', {
            filled: size * size - result.unknown,
            total: size * size,
          })}
        </span>
      </header>
      <div
        className='nurimisaki-tools'
        role='group'
        aria-label={t('games.nurimisaki.controls')}
      >
        {[
          [null, Repeat2, t('games.nurimisaki.auto')],
          [2, Mountain, t('games.nurimisaki.reefPen')],
          [1, Waves, t('games.nurimisaki.seaPen')],
          [0, Eraser, t('games.nurimisaki.eraser')],
        ].map(([value, Icon, label]) => (
          <button
            key={label}
            type='button'
            disabled={locked}
            aria-pressed={tool === value}
            onClick={() => setTool(value)}
          >
            <Icon size={17} />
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
        <div className='nurimisaki-message' role='status'>
          <b>{t('games.nurimisaki.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='nurimisaki-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.nurimisaki.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.nurimisaki.redo')}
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
              {t('games.nurimisaki.reset')}
            </button>
            <button
              type='button'
              className='nurimisaki-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.nurimisaki.submitting')
                : retry
                  ? t('games.nurimisaki.retry')
                  : t('games.nurimisaki.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='nurimisaki-hint' aria-live='polite'>
            {!!result.squares.size && (
              <p role='alert'>{t('games.nurimisaki.squareError')}</p>
            )}
            {!!result.islands.size && (
              <p role='alert'>{t('games.nurimisaki.islands')}</p>
            )}
            {!!result.capes.size && (
              <p role='alert'>{t('games.nurimisaki.capeError')}</p>
            )}
            {!!result.rays.size && (
              <p role='alert'>{t('games.nurimisaki.rayError')}</p>
            )}
            {!result.invalid.size && (
              <p>
                {result.solved
                  ? t('games.nurimisaki.ready')
                  : t('games.nurimisaki.instructions')}
              </p>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='nurimisaki-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.nurimisaki.again') : t('games.nurimisaki.leave')}
      </button>
    </section>
  );
}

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

// The route in the illustration crosses both pearls and leaves the triangle
// on the short branch above the goal.
function BambooMaze() {
  const id = React.useId();
  return (
    <svg className='nurimaze-art' viewBox='0 0 640 220' aria-hidden='true'>
      <defs>
        <linearGradient id={id + 'sky'} x1='0' y1='1' x2='0' y2='0'>
          <stop stopColor='#c3dbb8' />
          <stop offset='1' stopColor='#468884' />
        </linearGradient>
        <linearGradient id={id + 'jade'} x2='.2' y2='1'>
          <stop stopColor='#265255' />
          <stop offset='1' stopColor='#102d34' />
        </linearGradient>
        <g id={id + 'bamboo'}>
          <path
            d='M6 240 20 135l-2-6 3-3L39 0'
            stroke='currentColor'
            strokeWidth='12'
            fill='none'
          />
          <path
            d='M15 154Q41 70 116 62M34 108Q33 70 5 44'
            fill='none'
            stroke='currentColor'
            strokeWidth='2.5'
          />
          <path
            d='M54 87q12-35 41-53-12 35-41 53M77 73q41-29 75-17-42 15-75 17M90 69q38 3 58 28-38-5-58-28M47 97q30 10 37 41-28-15-37-41M41 99q9 35-19 59l19-59M26 80Q1 69-5 39q27 12 31 41'
            fill='currentColor'
          />
        </g>
      </defs>
      <rect width='640' height='220' fill={`url(#${id}sky)`} />
      <circle cx='487' cy='53' r='36' fill='#ffedbd' />
      <path
        fill='#508881'
        d='M0 133 72 69l53 38 43-18 163 46 117-59 19 9 63-43 110 46v132H0z'
      />
      <path
        fill='#2c6462'
        d='M0 103q41-36 118 31t187 25q68-43 136-29t199-44v134H0z'
      />
      <path fill='#17494a' d='M0 124q117 22 190 63t252-2q44-18 198-62v97H0z' />
      {[
        ['translate(92 -47) rotate(8)', 0.35],
        ['translate(551 -55) rotate(-6)', 0.48],
        ['translate(645 -20) scale(-1.15 1.15)', 1],
        ['translate(38 -2)', 0.85],
        ['translate(0 -63) rotate(15) scale(1.4)', 1],
      ].map(([transform, opacity]) => (
        <use
          key={transform}
          href={'#' + id + 'bamboo'}
          transform={transform}
          color='#0e393b'
          opacity={opacity}
        />
      ))}
      <g transform='translate(166 42) rotate(-4 154 66)'>
        <rect x='-11' y='-2' width='330' height='154' rx='11' fill='#071f23' />
        <rect
          x='-11'
          y='-11'
          width='330'
          height='154'
          rx='11'
          stroke='#d4bc7f'
          strokeWidth='2'
          fill='#2b5351'
        />
        <rect width='308' height='132' fill='#f5f5df' />
        {['S.O.#.T', '###.#.#', '....O.G'].map((row, r) =>
          [...row].map((v, c) => (
            <rect
              key={r * 7 + c}
              x={44 * c}
              y={44 * r}
              width='44'
              height='44'
              stroke='#93a697'
              fill={v === '#' ? `url(#${id}jade)` : 'none'}
            />
          )),
        )}
        <path
          d='M0 44H132V88H0M88 0V44M176 0V88H308M220 0V88M264 44H308M264 44V88M88 88V132M220 88V132'
          stroke='#163436'
          fill='none'
          strokeWidth='4'
        />
        <path
          d='M22 22H154V110H286'
          stroke='#10826c'
          strokeWidth='7'
          strokeLinecap='round'
          strokeLinejoin='round'
          fill='none'
        />
        {[
          [110, 22],
          [198, 110],
        ].map(([x, y]) => (
          <circle
            key={x}
            cx={x}
            cy={y}
            r='12'
            stroke='#075446'
            strokeWidth='4'
            fill='#fdffdc'
          />
        ))}
        <path
          d='M286 9l14 25h-28z'
          fill='#ffe0a6'
          stroke='#993810'
          strokeWidth='3'
          strokeLinejoin='round'
        />
        {[
          [22, 22, 'S'],
          [286, 110, 'G'],
        ].map(([x, y, label]) => (
          <g key={label} transform={`translate(${x} ${y})`}>
            <rect
              x='-16'
              y='-16'
              width='32'
              height='32'
              rx='8'
              fill={label === 'S' ? '#065447' : '#964412'}
            />
            <text
              textAnchor='middle'
              fontSize='22'
              fontWeight='bold'
              y='8'
              fill='white'
            >
              {label}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}

export default function NurimazeGame({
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
  const names = useMemo(() => getGameLevelNames(t).nurimaze, [t]);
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
        setError(response?.error || t('games.nurimaze.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.nurimaze.invalid'));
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
    <section className='nurimaze-stage nurimaze-intro'>
      <BambooMaze />
      <h1>{t('games.nurimaze.name')}</h1>
      <p>{t('games.nurimaze.description')}</p>
      <div
        className='nurimaze-levels'
        role='group'
        aria-label={t('games.nurimaze.levelLabel')}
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
      <div className='nurimaze-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.nurimaze.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.nurimaze.cancel')}
            </button>
            <button
              type='button'
              className='nurimaze-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.nurimaze.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.nurimaze.resume')}
              </button>
            )}
            <button
              type='button'
              className='nurimaze-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.nurimaze.loading') : t('games.nurimaze.start')}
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
  const restored = useMemo(
    () => (validMarks(puzzle, saved) ? saved : null),
    [puzzle, saved],
  );
  const [{ marks, past, future }, dispatch] = useReducer(
    editHistory,
    restored,
    (initial) => ({
      past: [],
      marks: initial ?? initialMarks(puzzle),
      future: [],
    }),
  );
  const [tool, setTool] = useState(null);
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [message, setMessage] = useState(() =>
    saved != null && !restored ? t('games.nurimaze.storage') : '',
  );
  const [receipt, setReceipt] = useState(null);
  const submitting = useRef(false);
  const locked = sending || retry || !!receipt;
  const edited = marks.some((row) => row.some(Boolean));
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
      setMessage(response?.error || t('games.nurimaze.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.nurimaze.retry'));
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
      className='nurimaze-stage nurimaze-play'
      aria-label={t('games.nurimaze.board')}
    >
      <header className='nurimaze-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.nurimaze.progress', {
            filled: edited ? result.satisfied : 0,
            total: result.total,
          })}
        </span>
      </header>
      <div
        className='nurimaze-tools'
        role='group'
        aria-label={t('games.nurimaze.controls')}
      >
        {[
          [null, Repeat2, t('games.nurimaze.auto')],
          [BLACK, Square, t('games.nurimaze.blackPen')],
          [DOT, CircleDot, t('games.nurimaze.dotPen')],
          [0, Eraser, t('games.nurimaze.eraser')],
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
        <div className='nurimaze-message' role='status'>
          <b>{t('games.nurimaze.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='nurimaze-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.nurimaze.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.nurimaze.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !edited}
              onClick={() => change({ type: 'reset', puzzle })}
            >
              <RotateCcw size={17} />
              {t('games.nurimaze.reset')}
            </button>
            <button
              type='button'
              className='nurimaze-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.nurimaze.submitting')
                : retry
                  ? t('games.nurimaze.retry')
                  : t('games.nurimaze.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='nurimaze-hint' aria-live='polite'>
            {result.solved ? (
              <p>{t('games.nurimaze.ready')}</p>
            ) : !edited ? (
              <p>{t('games.nurimaze.instructions')}</p>
            ) : (
              <p role='alert'>
                {[
                  result.blocks.size > 0 && t('games.nurimaze.block'),
                  result.loops.size > 0 && t('games.nurimaze.loop'),
                  result.disconnected && t('games.nurimaze.split'),
                  result.missed.size > 0 && t('games.nurimaze.missed'),
                  result.forbidden.size > 0 && t('games.nurimaze.forbidden'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='nurimaze-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.nurimaze.again') : t('games.nurimaze.leave')}
      </button>
    </section>
  );
}

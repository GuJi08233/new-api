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

// A complete miniature puzzle on a lacquer tray. The two unnumbered
// pieces demonstrate legal corner links before the first round.
function MochiTray() {
  const id = React.useId();
  return (
    <svg className='mochikoro-art' aria-hidden='true' viewBox='0 0 640 230'>
      <defs>
        <linearGradient id={id + 'tray'} x2='.45' y2='1'>
          <stop stopColor='#931f40' />
          <stop offset='1' stopColor='#40172a' />
        </linearGradient>
        <radialGradient id={id + 'rice'} cx='.38' cy='.25' r='.9'>
          <stop stopColor='#fffff7' />
          <stop offset='.7' stopColor='#fff3da' />
          <stop offset='1' stopColor='#e5b996' />
        </radialGradient>
        <linearGradient id={id + 'bean'} x2='.25' y2='1'>
          <stop stopColor='#934757' />
          <stop offset='.42' stopColor='#632739' />
          <stop offset='1' stopColor='#311327' />
        </linearGradient>
        <pattern
          id={id + 'waves'}
          width='64'
          height='32'
          patternUnits='userSpaceOnUse'
        >
          <g fill='none' stroke='#e9c78d' strokeWidth='1.1'>
            {[0, 1].map((i) => (
              <g key={i} transform={`translate(${32 * i} ${16 * i})`}>
                <path d='M-32 32a32 32 0 0 1 64 0m-57 0a25 25 0 0 1 50 0m-43 0a18 18 0 0 1 36 0m-29 0a11 11 0 0 1 22 0' />
              </g>
            ))}
          </g>
        </pattern>
        <g id={id + 'blossom'}>
          {[0, 72, 144, 216, 288].map((angle) => (
            <path
              key={angle}
              transform={`rotate(${angle})`}
              d='M0 0C-22-11-11-30 0-22 11-30 22-11 0 0'
              fill='#ffd4cc'
              stroke='#d98a85'
            />
          ))}
          <circle r='6' fill='#f0b04a' />
        </g>
      </defs>
      <rect width='640' height='230' fill={`url(#${id}waves)`} opacity='.16' />
      <path
        d='M0 216Q132 209 154 60M81 187q-13-59-48-99M550 30q26 94 90 116'
        fill='none'
        stroke='#d8b485'
        strokeWidth='4'
      />
      <g fill='#809764'>
        <path d='M90 179Q65 86 123 53Q138 119 90 179M91 175q32-58 85-40-28 38-85 40M528 150q71-24 76-74-70 22-76 74' />
      </g>
      <use
        href={'#' + id + 'blossom'}
        transform='translate(54 121) rotate(-14)'
      />
      <use
        href={'#' + id + 'blossom'}
        transform='translate(153 64) scale(.7)'
      />
      <use
        href={'#' + id + 'blossom'}
        transform='translate(569 76) rotate(15) scale(1.25)'
      />
      <use
        href={'#' + id + 'blossom'}
        transform='translate(601 155) scale(.64)'
      />
      <g transform='translate(194 31) rotate(-5 126 84)'>
        <rect x='-14' y='-7' width='280' height='196' rx='19' fill='#291121' />
        <rect
          x='-14'
          y='-14'
          width='280'
          height='196'
          rx='19'
          fill={`url(#${id}tray)`}
          stroke='#ecc380'
          strokeWidth='2'
        />
        <rect
          x='-8'
          y='-8'
          width='268'
          height='184'
          rx='13'
          fill='#462033'
          stroke='#ce965a'
        />
        {['4.##2.', '..#.##', '##1#..', '..##.4'].map((line, r) =>
          [...line].map((cell, c) => (
            <g
              key={r * 6 + c}
              transform={`translate(${c * 42 + 1} ${r * 42 + 1})`}
            >
              <rect
                width='40'
                height='40'
                rx='8'
                fill={`url(#${id}${cell === '#' ? 'bean' : 'rice'})`}
              />
              <path
                d='M4 13Q3 4 13 4'
                stroke='#fff8d7'
                opacity='.48'
                fill='none'
                strokeWidth='2'
                strokeLinecap='round'
              />
              {cell !== '.' && cell !== '#' && (
                <>
                  <circle
                    cx='20'
                    cy='20'
                    r='14'
                    fill='#ffe3a0'
                    stroke='#c89637'
                  />
                  <text
                    x='20'
                    y='27'
                    textAnchor='middle'
                    fill='#703422'
                    fontSize='21'
                    fontWeight='bold'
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

export default function MochikoroGame({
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
  const names = useMemo(() => getGameLevelNames(t).mochikoro, [t]);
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
        setError(response?.error || t('games.mochikoro.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.mochikoro.invalid'));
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
    <section className='mochikoro-stage mochikoro-intro'>
      <MochiTray />
      <h1>{t('games.mochikoro.name')}</h1>
      <p>{t('games.mochikoro.description')}</p>
      <div
        className='mochikoro-levels'
        role='group'
        aria-label={t('games.mochikoro.levelLabel')}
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
      <div className='mochikoro-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.mochikoro.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.mochikoro.cancel')}
            </button>
            <button
              type='button'
              className='mochikoro-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.mochikoro.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.mochikoro.resume')}
              </button>
            )}
            <button
              type='button'
              className='mochikoro-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.mochikoro.loading') : t('games.mochikoro.start')}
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
  const started = marks.some((row) => row.some(Boolean));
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
      setMessage(response?.error || t('games.mochikoro.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.mochikoro.retry'));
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
      className='mochikoro-stage mochikoro-play'
      aria-label={t('games.mochikoro.board')}
    >
      <header className='mochikoro-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.mochikoro.progress', {
            filled: result.satisfied,
            total: result.total,
          })}
        </span>
      </header>
      <div
        className='mochikoro-tools'
        role='group'
        aria-label={t('games.mochikoro.controls')}
      >
        {[
          [null, Repeat2, t('games.mochikoro.auto')],
          [BLACK, Square, t('games.mochikoro.blackPen')],
          [DOT, CircleDot, t('games.mochikoro.dotPen')],
          [0, Eraser, t('games.mochikoro.eraser')],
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
        started={started}
        tool={tool}
        puzzle={puzzle}
        marks={marks}
        result={result}
        change={change}
        locked={locked}
      />
      {receipt ? (
        <div className='mochikoro-message' role='status'>
          <b>{t('games.mochikoro.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='mochikoro-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.mochikoro.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.mochikoro.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !started}
              onClick={() => change({ type: 'reset', puzzle })}
            >
              <RotateCcw size={17} />
              {t('games.mochikoro.reset')}
            </button>
            <button
              type='button'
              className='mochikoro-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.mochikoro.submitting')
                : retry
                  ? t('games.mochikoro.retry')
                  : t('games.mochikoro.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='mochikoro-hint' aria-live='polite'>
            {!started || result.solved ? (
              <p>
                {result.solved
                  ? t('games.mochikoro.ready')
                  : t('games.mochikoro.instructions')}
              </p>
            ) : (
              <>
                {result.pools.size > 0 && (
                  <p role='alert'>{t('games.mochikoro.pool')}</p>
                )}
                {result.disconnected && (
                  <p role='alert'>{t('games.mochikoro.split')}</p>
                )}
                {result.islands.some((i) => i.status === 'corner') && (
                  <p role='alert'>{t('games.mochikoro.corner')}</p>
                )}
                {result.islands.some((i) => i.status === 'multiple') && (
                  <p role='alert'>{t('games.mochikoro.multiple')}</p>
                )}
                {result.islands.some((i) => i.status === 'over') && (
                  <p role='alert'>{t('games.mochikoro.over')}</p>
                )}
                {!result.invalid.size && <p>{t('games.mochikoro.under')}</p>}
              </>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='mochikoro-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.mochikoro.again') : t('games.mochikoro.leave')}
      </button>
    </section>
  );
}

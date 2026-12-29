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

// Miniature solved board. The corner 3 is a white L, while the 4 is cocoa.
function ChocolateTray() {
  const id = React.useId().replaceAll(':', '');
  return (
    <svg className='chocobanana-art' aria-hidden='true' viewBox='0 0 640 228'>
      <defs>
        <linearGradient id={id + 'cocoa'} x2='.32' y2='1'>
          <stop stopColor='#ae6745' />
          <stop offset='.42' stopColor='#6b3323' />
          <stop offset='1' stopColor='#361815' />
        </linearGradient>
        <linearGradient id={id + 'fruit'} x2='.45' y2='1'>
          <stop stopColor='#fff9b0' />
          <stop offset='.55' stopColor='#ffd340' />
          <stop offset='1' stopColor='#ec9021' />
        </linearGradient>
        <g id={id + 'leaf'}>
          <path
            d='M0 0 Q20 -56 122 -42 Q100 -12 68 -7 L72 -16 L60 -6 Q25 4 0 0'
            fill='#648978'
          />
          <path
            d='M0 0 Q51 -29 112 -39 M37 -16 L57 -34 M60 -24 L87 -20'
            stroke='#9ab083'
            strokeWidth='2'
            fill='none'
          />
        </g>
        <g id={id + 'tile'}>
          <rect width='40' height='40' rx='5' fill='#341917' />
          <path d='M1 35V5Q1 1 5 1H35L29 9H9Z' fill='#c48761' />
          <rect
            x='5'
            y='5'
            width='30'
            height='29'
            rx='4'
            fill={`url(#${id}cocoa)`}
            stroke='#562718'
          />
          <path
            d='M8 27V10Q8 8 10 8H28'
            fill='none'
            stroke='#f8b17f'
            opacity='.5'
          />
        </g>
      </defs>
      <circle cx='320' cy='126' r='255' fill='#ffcf6d' opacity='.12' />
      <circle cx='320' cy='126' r='195' fill='#ffe5a1' opacity='.11' />
      <use
        href={'#' + id + 'leaf'}
        transform='translate(111 71) rotate(187) scale(1.3)'
      />
      <use
        href={'#' + id + 'leaf'}
        transform='translate(570 196) rotate(-40) scale(1.6)'
      />
      <use
        href={'#' + id + 'leaf'}
        transform='translate(474 83) rotate(-10) scale(1.3)'
      />
      <use
        href={'#' + id + 'leaf'}
        transform='translate(138 156) rotate(162)'
      />
      <g transform='translate(39 113) rotate(-22)'>
        <rect width='82' height='82' rx='6' fill='#2d1714' />
        <use href={'#' + id + 'tile'} />
        <use href={'#' + id + 'tile'} x='41' />
        <use href={'#' + id + 'tile'} y='41' />
        <use href={'#' + id + 'tile'} x='41' y='41' />
      </g>
      <g transform='translate(199 31) rotate(4 123 82)'>
        <rect x='-13' y='-8' width='272' height='190' rx='16' fill='#301615' />
        <rect
          x='-12'
          y='-13'
          width='270'
          height='190'
          rx='15'
          fill='#bc7c48'
          stroke='#ffe0a2'
          strokeWidth='2'
        />
        <rect x='-6' y='-7' width='258' height='178' rx='10' fill='#593024' />
        {['3.2#..', '.1....', '#..4#.', '...##.'].map((line, r) =>
          [...line].map((v, c) => {
            const cocoa = v !== '.' && v !== '3';
            return (
              <g key={r * 6 + c} transform={`translate(${41 * c} ${41 * r})`}>
                {cocoa ? (
                  <use href={'#' + id + 'tile'} />
                ) : (
                  <rect width='40' height='40' rx='5' fill='#fff1be' />
                )}
                {v === '.' && <circle cx='20' cy='20' r='4' fill='#db9830' />}
                {v !== '.' && v !== '#' && (
                  <text
                    x='20'
                    y='28'
                    textAnchor='middle'
                    fill={cocoa ? '#fff4dc' : '#522514'}
                    fontSize='24'
                    fontWeight='bold'
                  >
                    {v}
                  </text>
                )}
              </g>
            );
          }),
        )}
      </g>
      <g transform='translate(459 87) rotate(-12)'>
        <path
          d='M1 61Q91 108 128 5L140 2Q150 78 73 102Q18 111 0 68Z'
          fill={`url(#${id}fruit)`}
          stroke='#ffe088'
          strokeWidth='2'
        />
        <path
          d='M8 68Q85 112 134 11'
          fill='none'
          stroke='#fff4a0'
          strokeWidth='3'
        />
        <path
          d='M70 103Q14 112 -1 68Q-4 57 7 62Q35 76 67 69Q76 70 70 78T76 91T70 103'
          fill={`url(#${id}cocoa)`}
        />
        <path
          d='M13 71l4 4m9 7 7-3m10 11 6 3m0-13 7-2'
          stroke='#ffc26e'
          strokeWidth='3'
          strokeLinecap='round'
        />
        <path d='M126 6l-1-15 13-2 3 15Z' fill='#cd8a38' />
      </g>
      <path
        d='M144 37l3 9 9 3-9 3-3 9-3-9-9-3 9-3zm330 6 3 8 8 3-8 3-3 8-3-8-8-3 8-3zM154 177l4 9 9 4-9 3-4 10-3-10-10-3 10-4z'
        fill='#ffda88'
      />
    </svg>
  );
}

export default function ChocobananaGame({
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
  const names = useMemo(() => getGameLevelNames(t).chocobanana, [t]);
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
        setError(response?.error || t('games.chocobanana.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.chocobanana.invalid'));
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
    <section className='chocobanana-stage chocobanana-intro'>
      <ChocolateTray />
      <h1>{t('games.chocobanana.name')}</h1>
      <p>{t('games.chocobanana.description')}</p>
      <div
        className='chocobanana-levels'
        role='group'
        aria-label={t('games.chocobanana.levelLabel')}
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
      <div className='chocobanana-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.chocobanana.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.chocobanana.cancel')}
            </button>
            <button
              type='button'
              className='chocobanana-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.chocobanana.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.chocobanana.resume')}
              </button>
            )}
            <button
              type='button'
              className='chocobanana-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy
                ? t('games.chocobanana.loading')
                : t('games.chocobanana.start')}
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
  const [painting, setPainting] = useState(false);
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [message, setMessage] = useState('');
  const [receipt, setReceipt] = useState(null);
  const submitting = useRef(false);
  const locked = sending || retry || !!receipt;
  // Undo, reset and submit must see a complete stroke, including when
  // another input device operates the toolbar while capture is held.
  const controlsLocked = locked || painting;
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
      setMessage(response?.error || t('games.chocobanana.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.chocobanana.retry'));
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
      className='chocobanana-stage chocobanana-play'
      aria-label={t('games.chocobanana.board')}
    >
      <header className='chocobanana-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.chocobanana.progress', {
            filled: result.satisfied,
            total: result.total,
          })}
        </span>
      </header>
      <div
        className='chocobanana-tools'
        role='group'
        aria-label={t('games.chocobanana.controls')}
      >
        {[
          [null, Repeat2, t('games.chocobanana.auto')],
          [BLACK, Square, t('games.chocobanana.blackPen')],
          [DOT, CircleDot, t('games.chocobanana.dotPen')],
          [0, Eraser, t('games.chocobanana.eraser')],
        ].map(([value, Icon, label]) => (
          <button
            key={label}
            type='button'
            disabled={controlsLocked}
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
        setPainting={setPainting}
        locked={locked}
      />
      {receipt ? (
        <div className='chocobanana-message' role='status'>
          <b>{t('games.chocobanana.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='chocobanana-toolbar'>
            <button
              type='button'
              disabled={!past.length || controlsLocked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.chocobanana.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || controlsLocked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.chocobanana.redo')}
            </button>
            <button
              type='button'
              disabled={controlsLocked || !started}
              onClick={() => change({ type: 'reset', puzzle })}
            >
              <RotateCcw size={17} />
              {t('games.chocobanana.reset')}
            </button>
            <button
              type='button'
              className='chocobanana-primary'
              disabled={!result.solved || sending || painting}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.chocobanana.submitting')
                : retry
                  ? t('games.chocobanana.retry')
                  : t('games.chocobanana.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='chocobanana-hint' aria-live='polite'>
            {!started || result.solved ? (
              <p>
                {result.solved
                  ? t('games.chocobanana.ready')
                  : t('games.chocobanana.instructions')}
              </p>
            ) : (
              <>
                {result.blackShape && (
                  <p role='alert'>{t('games.chocobanana.blackShape')}</p>
                )}
                {result.whiteShape && (
                  <p role='alert'>{t('games.chocobanana.whiteShape')}</p>
                )}
                {result.over && (
                  <p role='alert'>{t('games.chocobanana.over')}</p>
                )}
                {result.under && (
                  <p role='alert'>{t('games.chocobanana.under')}</p>
                )}
              </>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='chocobanana-leave'
        disabled={sending || painting}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.chocobanana.again') : t('games.chocobanana.leave')}
      </button>
    </section>
  );
}

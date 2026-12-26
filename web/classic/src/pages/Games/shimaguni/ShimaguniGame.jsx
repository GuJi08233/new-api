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
  useId,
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
  Trees,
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

// Two reefs meet along a chart boundary. The flags show their unequal areas.
function Archipelago() {
  const id = useId();
  return (
    <svg
      aria-hidden='true'
      className='shimaguni-art'
      viewBox='0 0 680 272'
      fill='none'
    >
      <defs>
        <radialGradient id={id + 'sea'} cx='.48' cy='.7' r='.72'>
          <stop stopColor='#56decf' />
          <stop offset='.58' stopColor='#139db9' />
          <stop offset='1' stopColor='#095580' />
        </radialGradient>
        <linearGradient id={id + 'canopy'} x2='.25' y2='1'>
          <stop stopColor='#c4e973' />
          <stop offset='1' stopColor='#24af70' />
        </linearGradient>
        <pattern
          id={id + 'ripples'}
          width='104'
          height='62'
          patternUnits='userSpaceOnUse'
        >
          <path
            d='M8 14q7 4 14 0t14 0m22 32q9 4 18 0t18 0m-36-34h4M17 41h8'
            stroke='#eafffe'
            strokeOpacity='.34'
            strokeWidth='2.5'
            strokeLinecap='round'
          />
        </pattern>
        <g id={id + 'palm'} strokeLinecap='round'>
          <path d='M0 0Q6 -20 -2 -37' stroke='#855631' strokeWidth='6' />
          <path
            d='M-2 -37Q-24 -58 -37 -27Q-18 -39 -2 -37Q-17 -36 -17 -13Q-6 -28 -2 -37Q13 -26 27 -21Q19 -42 -2 -37'
            fill='#06633d'
          />
          <path
            d='M-2 -37Q-24 -63 -37 -44Q-15 -43 -2 -37Q-2 -71 16 -63Q2 -54 -2 -37Q18 -59 31 -37Q19 -43 -2 -37'
            fill='#118749'
          />
          <circle cx='-4' cy='-35' r='4' fill='#fac753' />
        </g>
      </defs>
      <path fill={`url(#${id}sea)`} d='M0 0H680V272H0Z' />
      <path fill={`url(#${id}ripples)`} d='M0 0H680V272H0Z' />
      <path
        d='M-8 189Q98 255 109 151T252 53M425 213Q602 276 604 150'
        stroke='#e0ffff'
        strokeDasharray='6 9'
        strokeWidth='2'
        strokeLinecap='round'
      />
      <g strokeLinecap='round' strokeLinejoin='round'>
        {['M180 90H340V170H260V225H180Z', 'M340 90H492V170H340Z'].map(
          (d, i) => (
            <g key={i}>
              <path d={d} stroke='#baffeb' strokeWidth='22' opacity='.42' />
              <path
                d={d}
                transform='translate(0 9)'
                fill='#086275'
                stroke='#096d74'
                strokeWidth='11'
              />
              <path d={d} fill='#f3d590' stroke='#fff2bf' strokeWidth='10' />
              <path
                d={d}
                transform='translate(0 -6)'
                fill='#15875e'
                stroke='#15875e'
                strokeWidth='5'
              />
              <path
                d={d}
                transform='translate(0 -12)'
                fill={`url(#${id}canopy)`}
                stroke='#c3ef8b'
                strokeWidth='4'
              />
            </g>
          ),
        )}
        <path d='M341 -5V275' stroke='#063c55' strokeWidth='6' />
        <path
          d='M260 80V163M183 159H258M415 80V155'
          stroke='#077d52'
          strokeDasharray='5 6'
          strokeWidth='2'
        />
        <use href={'#' + id + 'palm'} transform='translate(296 121)' />
        <use
          href={'#' + id + 'palm'}
          transform='translate(218 189) scale(.79)'
        />
        <use
          href={'#' + id + 'palm'}
          transform='translate(460 124) scale(1.2)'
        />
        {[202, 368].map((x, i) => (
          <g key={x}>
            <path d={`M${x} 113V39`} stroke='#593b29' strokeWidth='5' />
            <path d={`M${x} 40h45l-8 16 8 17h-45Z`} fill='#ffe498' />
            <text
              x={x + 19}
              y='66'
              fill='#523311'
              fontSize='27'
              fontWeight='bold'
              textAnchor='middle'
            >
              {3 - i}
            </text>
          </g>
        ))}
        <g transform='translate(545 181) rotate(9)'>
          <path d='M-24 1H26L15 12H-14Z' fill='#ba5b33' />
          <path d='M2 -4V-49L-20 -4Z' fill='#fffcde' />
          <path d='M7 -4V-38L25 -4Z' fill='#ffc768' />
          <path d='M-29 14q12 -6 24 0t24 0' stroke='#a6fbfc' strokeWidth='3' />
        </g>
        <g transform='translate(76 69)' stroke='#aef2eb'>
          <circle r='28' />
          <circle r='23' strokeDasharray='1 5' />
          <path
            d='M0 -37L5 -5L34 0L5 5L0 37L-5 5L-34 0L-5 -5Z'
            fill='#d1ffed'
          />
          <path d='M0 0V-37L5 -5Z' fill='#ffb64c' />
        </g>
      </g>
    </svg>
  );
}

export default function ShimaguniGame({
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
  const names = useMemo(() => getGameLevelNames(t).shimaguni, [t]);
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
        setError(response?.error || t('games.shimaguni.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.shimaguni.invalid'));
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
    <section className='shimaguni-stage shimaguni-intro'>
      <Archipelago />
      <h1>{t('games.shimaguni.name')}</h1>
      <p>{t('games.shimaguni.description')}</p>
      <div
        className='shimaguni-levels'
        role='group'
        aria-label={t('games.shimaguni.levelLabel')}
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
      <div className='shimaguni-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.shimaguni.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.shimaguni.cancel')}
            </button>
            <button
              type='button'
              className='shimaguni-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.shimaguni.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.shimaguni.resume')}
              </button>
            )}
            <button
              type='button'
              className='shimaguni-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.shimaguni.loading') : t('games.shimaguni.start')}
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
      setMessage(response?.error || t('games.shimaguni.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.shimaguni.retry'));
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
      className='shimaguni-stage shimaguni-play'
      aria-label={t('games.shimaguni.board')}
    >
      <header className='shimaguni-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.shimaguni.progress', {
            filled: result.satisfied,
            total: puzzle.clues.length,
          })}
        </span>
      </header>
      <div
        className='shimaguni-tools'
        role='group'
        aria-label={t('games.shimaguni.controls')}
      >
        {[
          [null, Repeat2, t('games.shimaguni.auto')],
          [BLACK, Trees, t('games.shimaguni.blackPen')],
          [DOT, Waves, t('games.shimaguni.dotPen')],
          [0, Eraser, t('games.shimaguni.eraser')],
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
        <div className='shimaguni-message' role='status'>
          <b>{t('games.shimaguni.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='shimaguni-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.shimaguni.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.shimaguni.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !marks.some((row) => row.some(Boolean))}
              onClick={() => change({ type: 'reset', puzzle })}
            >
              <RotateCcw size={17} />
              {t('games.shimaguni.reset')}
            </button>
            <button
              type='button'
              className='shimaguni-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.shimaguni.submitting')
                : retry
                  ? t('games.shimaguni.retry')
                  : t('games.shimaguni.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='shimaguni-hint' aria-live='polite'>
            {result.split.size > 0 && (
              <p role='alert'>{t('games.shimaguni.split')}</p>
            )}
            {result.touching.size > 0 && (
              <p role='alert'>{t('games.shimaguni.touching')}</p>
            )}
            {result.excess > 0 ? (
              <p role='alert'>{t('games.shimaguni.excess')}</p>
            ) : (
              !result.split.size &&
              !result.touching.size && (
                <p>
                  {result.solved
                    ? t('games.shimaguni.ready')
                    : t('games.shimaguni.instructions')}
                </p>
              )
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='shimaguni-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.shimaguni.again') : t('games.shimaguni.leave')}
      </button>
    </section>
  );
}

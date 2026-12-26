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
  Footprints,
  Landmark,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import Board from './Board';
import {
  analyze,
  PIECES,
  BANKS,
  toGrid,
  initialMarks,
  LEVELS,
  validMarks,
  validReceipt,
  validSession,
} from './engine';
import { useMounted } from '../common/usePuzzleStorage';
import { skillResultMessage } from '../common/skillRules';

// A garden terrace with limestone arcades, cypresses and a T on its plinth.
function Garden() {
  const id = React.useId();
  return (
    <svg className='statuepark-art' viewBox='0 0 640 208' aria-hidden='true'>
      <defs>
        <linearGradient id={id + 'sky'} x2='0' y2='1'>
          <stop stopColor='#adcac0' />
          <stop offset='.75' stopColor='#fff1c6' />
        </linearGradient>
        <linearGradient id={id + 'limestone'}>
          <stop stopColor='#dfcca4' />
          <stop offset='.38' stopColor='#fff5d3' />
          <stop offset='1' stopColor='#c3a77b' />
        </linearGradient>
        <g id={id + 'tree'}>
          <path d='M0 0Q-29-6 0-105Q28-6 0 0' fill='#285647' />
          <path d='M0-105Q-29-6 0 0L-5-21l5-14-4-5 5-16-4-6Z' fill='#5f8058' />
          <path d='M0 6V-35' stroke='#254f3e' strokeWidth='3' />
        </g>
        <g id={id + 'arc'}>
          <path d='M0 0v-117h84V0h-12v-62a30 30 0 0 0-60 0V0' fill='#b59d79' />
          <path d='M-6 0v-117h84V0h-10v-64a32 32 0 0 0-64 0V0' fill='#f3dfb8' />
          <path
            d='M-6-111h84M-6-105h84M32-106l2 11h6l2-11'
            stroke='#c6ab80'
            strokeWidth='3'
          />
          <path
            d='M-10-66H11v5h-21zm3 6H8V0H-7zm-3 54h21v6h-21z'
            fill={'url(#' + id + 'limestone)'}
          />
        </g>
      </defs>
      <rect width='640' height='208' fill={'url(#' + id + 'sky)'} />
      <circle cx='420' cy='65' r='42' fill='#fff9d7' />
      <path
        fill='#a6b394'
        d='M0 86Q90 63 177 90T350 100Q480 46 640 100V200H0Z'
      />
      <path
        fill='#849b7a'
        d='M0 105Q70 113 138 90T302 105T485 96T640 90V208H0Z'
      />
      <path
        d='M216 39q6-2 11 4 3-9 10-11m5 21q4-2 9 2 3-7 8-8m-67 14q3-3 9 0 0-6 7-7'
        stroke='#45675a'
        strokeWidth='2'
        fill='none'
        strokeLinecap='round'
      />
      {[0, 1].map((side) => (
        <g
          key={side}
          transform={side ? 'translate(640) scale(-1 1)' : undefined}
        >
          {[26, 69, 117, 195, 219].map((x, i) => (
            <use
              key={x}
              href={'#' + id + 'tree'}
              transform={`translate(${x} 139) scale(${[1.5, 0.68, 1.18, 1, 0.65][i]})`}
            />
          ))}
          <path
            d='M0 115Q16 85 40 101Q68 74 92 110Q132 98 167 122Q199 95 238 123Q264 105 316 128L330 184H0Z'
            fill='#426952'
          />
          <use href={'#' + id + 'arc'} x='-12' y='142' />
          <use href={'#' + id + 'arc'} x='72' y='142' />
          <use
            href={'#' + id + 'tree'}
            transform='translate(159 153) scale(1.32)'
          />
          <path d='M0 131h282v17H0' fill='#284f3f' />
          <path d='M0 132h280' stroke='#8d9954' strokeWidth='4' />
        </g>
      ))}
      <path fill='#ebd6ae' d='M0 148H640V208H0Z' />
      <path
        d='M0 172h640M0 198h640M241 148l-86 60m129-60-33 60m144-60 81 60m-124-60 31 60'
        stroke='#caaf88'
        strokeWidth='2'
      />
      <path d='M0 150h201l-148 58H0zm640 0H433l155 58h52z' fill='#647f50' />
      <path d='M252 183h138l71-22H315' fill='#9d815e' opacity='.55' />
      <path d='M253 160h131v22H253z' fill={'url(#' + id + 'limestone)'} />
      <path d='M264 145h108v16H264z' fill='#c0aa86' />
      <path d='M258 138h120v14H258z' fill='#f9e6bb' />
      <path d='M258 138l17-8h120l-17 8' fill='#fef3cf' />
      <path d='M378 138l17-8v14l-11 6v32h-6z' fill='#a18969' />
      <path d='M264 52l18-9h108v36l-36 17v32l-18 9-36-31z' fill='#23343b' />
      <path d='M264 52l18-9h108l-18 9' fill='#92a2a1' />
      <path
        d='M264 52h108v36h-36v49h-36V88h-36Z'
        fill='#515e68'
        stroke='#75848c'
        strokeWidth='1.5'
      />
      <path d='M300 52v36h36V52m-36 54h36' stroke='#303e46' />
      <circle
        cx='318'
        cy='70'
        r='10'
        fill='#171e22'
        stroke='#fff9d8'
        strokeWidth='3'
      />
      <circle
        cx='216'
        cy='182'
        r='8'
        fill='#fffbea'
        stroke='#48483f'
        strokeWidth='3'
      />
      {[0, 1].map((side) => (
        <g
          key={side}
          transform={side ? 'translate(640) scale(-1 1)' : undefined}
        >
          <path
            d='M0 164Q10 125 47 159Q87 117 124 163L59 208H0'
            fill='#2a5745'
          />
          <path d='M0 203Q48 165 92 195Q124 170 150 208H0' fill='#193d34' />
          {[14, 44, 69, 83, 101, 123].map((x, i) => (
            <circle
              key={x}
              cx={x}
              cy={189 - ((i * 11) % 25)}
              r={(i % 3) + 2.5}
              fill='#e8b16a'
            />
          ))}
        </g>
      ))}
    </svg>
  );
}

function Bank({ bank, counts }) {
  const { t } = useTranslation();
  return (
    <ul className='statuepark-bank' aria-label={t('games.statuepark.bank')}>
      {bank.map((id) => {
        const count = counts?.get(id) ?? 0;
        const coords = PIECES[id].match(/../g);
        const w = Math.max(...coords.map((pair) => +pair[1])) + 1;
        const h = Math.max(...coords.map((pair) => +pair[0])) + 1;
        return (
          <li
            key={id}
            data-piece={id}
            data-count={count}
            aria-label={
              count > 1
                ? t('games.statuepark.repeated', { id })
                : count
                  ? t('games.statuepark.placed', { id })
                  : id
            }
          >
            <svg viewBox='0 0 44 34' aria-hidden='true'>
              {coords.map(([r, c]) => (
                <rect
                  key={r + c}
                  x={22 - w * 5 + c * 10}
                  y={17 - h * 5 + r * 10}
                  width='9.4'
                  height='9.4'
                  rx='1.3'
                  fill='currentColor'
                />
              ))}
            </svg>
            <span>
              {id}
              {count === 1 ? (
                <Check size={14} strokeWidth={3} />
              ) : count > 1 ? (
                ' !'
              ) : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export default function StatueParkGame({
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
  const names = useMemo(() => getGameLevelNames(t).statuepark, [t]);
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
        setError(response?.error || t('games.statuepark.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.statuepark.invalid'));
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
    <section className='statuepark-stage statuepark-intro'>
      <Garden />
      <h1>{t('games.statuepark.name')}</h1>
      <p>{t('games.statuepark.description')}</p>
      <div
        className='statuepark-levels'
        role='group'
        aria-label={t('games.statuepark.levelLabel')}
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
      <Bank bank={BANKS[level - 1]} />
      <div className='statuepark-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.statuepark.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.statuepark.cancel')}
            </button>
            <button
              type='button'
              className='statuepark-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.statuepark.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.statuepark.resume')}
              </button>
            )}
            <button
              type='button'
              className='statuepark-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy
                ? t('games.statuepark.loading')
                : t('games.statuepark.start')}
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
  const focusCell = useRef(null);
  const stroke = useRef(null);
  const locked = sending || retry || !!receipt;
  const result = useMemo(() => analyze(puzzle, marks), [puzzle, marks]);
  const reward =
    receipt && skillResultMessage(receipt, t, symbol, { byLevel: true });
  useLayoutEffect(() => {
    onProgress?.(id, marks);
  }, [id, marks, onProgress]);

  const change = (action) => {
    if (locked || submitting.current) return;
    // A second input must not split a captured drag into unrelated edits.
    if (stroke.current && action.type !== 'paint') return;
    dispatch(action);
    if (action.type !== 'paint')
      focusCell.current?.focus({ preventScroll: true });
    setMessage('');
    if (!action.continueStroke) onEdit?.();
  };
  const submit = async () => {
    if (
      stroke.current ||
      !result.solved ||
      submitting.current ||
      sending ||
      receipt
    )
      return;
    submitting.current = true;
    setSending(true);
    setMessage('');
    try {
      const payload = { session_id: id, grid: toGrid(marks) };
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
      setMessage(response?.error || t('games.statuepark.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.statuepark.retry'));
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
      className='statuepark-stage statuepark-play'
      aria-label={t('games.statuepark.board')}
    >
      <header className='statuepark-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.statuepark.progress', {
            filled: result.matched,
            total: puzzle.bank.length,
          })}
        </span>
      </header>
      <Bank bank={puzzle.bank} counts={result.counts} />
      <div
        className='statuepark-tools'
        role='group'
        aria-label={t('games.statuepark.controls')}
      >
        {[
          [null, Repeat2, t('games.statuepark.auto')],
          [1, Landmark, t('games.statuepark.black')],
          [2, Footprints, t('games.statuepark.white')],
          [0, Eraser, t('games.statuepark.eraser')],
        ].map(([value, Icon, label]) => (
          <button
            key={label}
            type='button'
            disabled={locked}
            aria-pressed={tool === value}
            onClick={() => {
              if (stroke.current) return;
              setTool(value);
              focusCell.current?.focus({ preventScroll: true });
            }}
          >
            <Icon size={17} />
            {label}
          </button>
        ))}
      </div>
      <Board
        focusCell={focusCell}
        stroke={stroke}
        tool={tool}
        puzzle={puzzle}
        marks={marks}
        result={result}
        change={change}
        locked={locked}
      />
      {receipt ? (
        <div className='statuepark-message' role='status'>
          <b>{t('games.statuepark.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='statuepark-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.statuepark.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.statuepark.redo')}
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
              {t('games.statuepark.reset')}
            </button>
            <button
              type='button'
              className='statuepark-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.statuepark.submitting')
                : retry
                  ? t('games.statuepark.retry')
                  : t('games.statuepark.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='statuepark-hint' aria-live='polite'>
            {result.duplicate && (
              <p role='alert'>{t('games.statuepark.duplicate')}</p>
            )}
            {result.illegal && (
              <p role='alert'>{t('games.statuepark.illegal')}</p>
            )}
            {!!result.isolated.size && (
              <p role='alert'>{t('games.statuepark.isolated')}</p>
            )}
            {!result.invalid.size && (
              <p>
                {result.solved
                  ? t('games.statuepark.ready')
                  : t('games.statuepark.instructions')}
              </p>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='statuepark-leave'
        disabled={sending}
        onClick={() => {
          if (!stroke.current && !submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.statuepark.again') : t('games.statuepark.leave')}
      </button>
    </section>
  );
}

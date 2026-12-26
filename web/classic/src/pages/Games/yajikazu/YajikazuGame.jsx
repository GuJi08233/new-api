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
  blank,
  answer,
  LEVELS,
  validMarks,
  validReceipt,
  validSession,
} from './engine';
import { useMounted } from '../common/usePuzzleStorage';
import { skillResultMessage } from '../common/skillRules';

// A white 2 sees both ink marks, including the one past the other arrow.
const bamboo = (
  <svg className='yajikazu-art' viewBox='0 0 680 218' aria-hidden='true'>
    <circle cx='400' cy='97' r='81' fill='#e68154' opacity='.82' />
    <g fill='#faf1d8' opacity='.7'>
      <path d='M297 44h195v5H297zM396 54h74v3h-74zM238 71h163v6H238zM332 84h89v2h-89z' />
    </g>
    <g fill='#577a59' opacity='.28'>
      <path d='M0 154Q53 146 94 129T197 148T335 161Q431 173 525 117T680 94V211H0Z' />
      <path d='M0 69Q95 81 211 148T510 171Q618 142 680 128V215H0Z' />
    </g>
    <g fill='#26594e'>
      <path d='M24 212 61 0H76L42 212ZM77 212 104 67l5-1-19 146ZM680 66Q624 83 568 179L560 174Q614 81 680 52Z' />
      <path d='M48 102Q104 11 198 25 124 32 48 108M90 61Q104 14 156 0 136 30 90 61M114 47Q161 40 178 100 141 82 114 47M144 35Q201 21 230 62 185 61 144 35M46 145Q121 83 176 119 109 110 46 145M107 116Q142 128 150 178 115 155 107 116M612 114Q554 46 512 59 545 66 612 114M578 84Q538 75 516 108 550 109 578 84M568 77Q546 49 561 14 584 42 568 77M617 103Q584 57 618 21 627 68 617 103M599 130Q655 95 678 112 648 142 599 130' />
      <path d='M203 194h280v5H203z' opacity='.4' />
    </g>
    <g stroke='#fff6cf' strokeWidth='3'>
      <path d='m48 61 23 4m-37 72 25 4M615 100l11 10' />
    </g>
    <g transform='translate(206 66) rotate(-5 134 60)'>
      <path stroke='#805032' strokeWidth='6' d='M-6 13h280M-6 104h280' />
      {[0, 1, 2, 3].map((i) => (
        <g key={i} transform={'translate(' + i * 67 + ' 0)'}>
          <rect width='65' height='118' rx='6' y='5' fill='#946232' />
          <rect
            width='65'
            height='118'
            rx='6'
            fill='#f9db94'
            stroke='#b77a39'
            strokeWidth='2'
          />
          <path d='M6 3v111M58 6v106' stroke='#fff0c4' strokeWidth='3' />
          <path d='M0 13h65M0 104h65' stroke='#784825' strokeWidth='5' />
          <path
            d='M10 8v10m45-10v10M10 99v10m45-10v10'
            stroke='#dbbd7a'
            strokeWidth='4'
          />
          {i % 2 === 1 ? (
            <rect x='5' y='31' width='55' height='55' rx='6' fill='#203b36' />
          ) : (
            <g fill='#204639'>
              {i === 0 && (
                <circle
                  cx='32.5'
                  cy='59'
                  r='29'
                  fill='#fff2c6'
                  stroke='#27826a'
                  strokeWidth='3'
                />
              )}
              <path
                d='M10 59h20m-7-7 7 7-7 7m-9-11 4 4-4 4'
                stroke='#9d472b'
                fill='none'
                strokeWidth='3'
                strokeLinecap='round'
              />
              <text
                x='34'
                y='69'
                fontFamily='Georgia,serif'
                fontWeight='bold'
                fontSize='31'
              >
                {i === 0 ? 2 : 1}
              </text>
            </g>
          )}
        </g>
      ))}
    </g>
  </svg>
);

export default function YajikazuGame({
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
  const names = useMemo(() => getGameLevelNames(t).yajikazu, [t]);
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
        setError(response?.error || t('games.yajikazu.invalid'));
        return;
      }
      setLevel(puzzle.level);
      const saved = resume ? response.marks : null;
      if (saved != null && !validMarks(puzzle, saved))
        setError(t('games.yajikazu.storage'));
      setRound({ puzzle, saved });
    } catch {
      if (mounted.current) setError(t('games.yajikazu.invalid'));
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
        warning={error}
        name={names[level - 1]}
        onProgress={onProgress}
        onFinish={onFinish}
        onEdit={onEdit}
        onLeave={() => {
          onLeave?.(round.puzzle.session_id);
          setError('');
          setRound(null);
        }}
        symbol={symbol}
      />
    );

  return (
    <section className='yajikazu-stage yajikazu-intro'>
      {bamboo}
      <h1>{t('games.yajikazu.name')}</h1>
      <p>{t('games.yajikazu.description')}</p>
      <div
        className='yajikazu-levels'
        role='group'
        aria-label={t('games.yajikazu.levelLabel')}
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
      <div className='yajikazu-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.yajikazu.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.yajikazu.cancel')}
            </button>
            <button
              type='button'
              className='yajikazu-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.yajikazu.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.yajikazu.resume')}
              </button>
            )}
            <button
              type='button'
              className='yajikazu-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.yajikazu.loading') : t('games.yajikazu.start')}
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
  const next = action.type === 'reset' ? blank(n) : marks.slice();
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
  warning,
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
      marks: validMarks(puzzle, initial) ? initial : blank(size),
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
      const payload = { session_id: id, grid: answer(marks) };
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
      setMessage(response?.error || t('games.yajikazu.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.yajikazu.retry'));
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
      className='yajikazu-stage yajikazu-play'
      aria-label={t('games.yajikazu.board', { size })}
    >
      <header className='yajikazu-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.yajikazu.progress', {
            met: result.met,
            total: result.total,
          })}
        </span>
      </header>
      {warning && <p role='alert'>{warning}</p>}
      <Board
        puzzle={puzzle}
        marks={marks}
        result={result}
        change={change}
        locked={locked}
      />
      {!receipt && (
        <p className='yajikazu-notes'>{t('games.yajikazu.notes')}</p>
      )}
      {receipt ? (
        <div className='yajikazu-message' role='status'>
          <b>{t('games.yajikazu.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='yajikazu-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.yajikazu.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.yajikazu.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !marks.some((row) => row.some(Boolean))}
              onClick={() => change({ type: 'reset' })}
            >
              <RotateCcw size={17} />
              {t('games.yajikazu.reset')}
            </button>
            <button
              type='button'
              className='yajikazu-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.yajikazu.submitting')
                : retry
                  ? t('games.yajikazu.retry')
                  : t('games.yajikazu.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='yajikazu-hint' aria-live='polite'>
            {!!result.adjacent.size && (
              <p role='alert'>{t('games.yajikazu.adjacent')}</p>
            )}
            {!!result.islands.size && (
              <p role='alert'>{t('games.yajikazu.islands')}</p>
            )}
            {!!result.conflicts.size && (
              <p role='alert'>{t('games.yajikazu.conflict')}</p>
            )}
            {!result.adjacent.size &&
              !result.islands.size &&
              !result.conflicts.size && (
                <p>
                  {result.solved
                    ? t('games.yajikazu.ready')
                    : t('games.yajikazu.instructions')}
                </p>
              )}
          </div>
        </>
      )}
      <button
        type='button'
        className='yajikazu-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.yajikazu.again') : t('games.yajikazu.leave')}
      </button>
    </section>
  );
}

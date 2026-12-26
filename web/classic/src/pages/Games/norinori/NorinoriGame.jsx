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

// A solved four-region miniature. Each domino straddles a wall.
function Woodblock() {
  const id = React.useId();
  return (
    <svg className='norinori-art' viewBox='0 0 640 214' aria-hidden='true'>
      <defs>
        <pattern
          id={id + 'hatch'}
          width='5'
          height='5'
          patternUnits='userSpaceOnUse'
          patternTransform='rotate(32)'
        >
          <path d='M0 0v5' stroke='#f6eacb' strokeWidth='1.3' />
        </pattern>
        <g id={id + 'pine'} fill='#254745'>
          <path d='M0 0l-2-38 4 1 1 37M0-18l-17-9 16 5 16-12z' />
          <path d='M1-58l-12 16 5-1-10 8 16-3 16 3-11-9 6 1zM0-38l-23 14 14-2-21 12 26-4 30 4-17-12 12 2z' />
        </g>
      </defs>
      <circle cx='478' cy='64' r='43' fill='#d55f3d' />
      <path
        d='M395 59h80m-35 6h55m-9-18h104m-76 6h45M57 85h78m-48 7h95'
        stroke='#fff9e8'
        strokeWidth='3'
      />
      <path
        fill='#cad0b8'
        d='M0 104l49-14 30 6 86-55 41 28 22-7 102 67 108-37 37 9 62-29 60 21 43-8v93H0z'
      />
      <path fill='#fdf3da' d='M126 66l39-25 41 28-26-9 3 7-18-10-13 9 4-7z' />
      <path
        fill='#819d90'
        d='M0 118l18-12 68 27 59-29 30 6 74-22 87 42 89-12 54-29 62 25 99-7v68H0z'
      />
      <path
        fill={`url(#${id}hatch)`}
        d='M0 118l18-12 68 27 59-29 30 6 74-22v73H0zM425 118l54-29 62 25 99-7v48H425z'
      />
      <path fill='#f8efda' d='M0 160q150-29 264-17t376-19v90H0z' />
      <path
        d='M12 162h200m-132 10h79m-36 11h93m203-22h131m-104 8h167m-88 10h63'
        stroke='#a0b2a1'
        strokeWidth='2'
      />
      <path
        d='M70 43q8 0 13 6 3-7 12-9m5-10q7 0 11 5 3-6 10-8m-5 30q5 0 8 4 3-4 9-6'
        stroke='#314b46'
        strokeWidth='2.4'
        fill='none'
      />
      <g fill='#254745'>
        <path d='M0 127l11-6 31 5 24 16 55 17H0zM540 153l40-14 26-1 34-8v23z' />
        <use
          href={'#' + id + 'pine'}
          transform='translate(36 137) scale(1.3)'
        />
        <use
          href={'#' + id + 'pine'}
          transform='translate(64 145) scale(.77)'
        />
        <use
          href={'#' + id + 'pine'}
          transform='translate(593 144) scale(.95)'
        />
        <use
          href={'#' + id + 'pine'}
          transform='translate(620 138) scale(1.45)'
        />
      </g>
      <g transform='translate(240 24) rotate(-5 80 80)'>
        <rect x='-6' y='-3' width='172' height='174' rx='4' fill='#74452f' />
        <rect
          x='-5'
          y='-5'
          width='170'
          height='170'
          rx='3'
          fill='#ffe7ac'
          stroke='#985f3b'
          strokeWidth='3'
        />
        <path d='M0 0h120v40H80v40H40V40H0z' fill='#d6e4dd' />
        <path d='M120 0h40v120H80V40h40z' fill='#f8d7b0' />
        <path d='M0 40h40v40h40v40H40v40H0z' fill='#e7dfef' />
        <path d='M40 120h120v40H40z' fill='#fff5d3' />
        <path
          d='M40 0v160M80 0v160M120 0v160M0 40h160M0 80h160M0 120h160'
          stroke='#948a72'
        />
        <path
          d='M0 0h160v160H0zM0 40h40v40h40V40h40V0M80 80v40m-40 40v-40h120'
          fill='none'
          stroke='#473626'
          strokeWidth='3.5'
        />
        <g fill='#192c38'>
          <rect x='6' y='6' width='28' height='68' rx='7' />
          <rect x='86' y='6' width='68' height='28' rx='7' />
          <rect x='126' y='86' width='28' height='68' rx='7' />
          <rect x='6' y='126' width='68' height='28' rx='7' />
        </g>
        <path
          d='M6 40h28M120 6v28M126 120h28M40 126v28'
          stroke='#ffecca'
          strokeWidth='2'
          strokeDasharray='3 3'
        />
        <g fill='#327368'>
          <circle cx='60' cy='60' r='4' />
          <circle cx='100' cy='100' r='4' />
        </g>
      </g>
    </svg>
  );
}

export default function NorinoriGame({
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
  const names = useMemo(() => getGameLevelNames(t).norinori, [t]);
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
        setError(response?.error || t('games.norinori.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.norinori.invalid'));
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
    <section className='norinori-stage norinori-intro'>
      <Woodblock />
      <h1>{t('games.norinori.name')}</h1>
      <p>{t('games.norinori.description')}</p>
      <div
        className='norinori-levels'
        role='group'
        aria-label={t('games.norinori.levelLabel')}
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
      <div className='norinori-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.norinori.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.norinori.cancel')}
            </button>
            <button
              type='button'
              className='norinori-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.norinori.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.norinori.resume')}
              </button>
            )}
            <button
              type='button'
              className='norinori-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.norinori.loading') : t('games.norinori.start')}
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
  const over = result.counts.some((count) => count > 2);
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
      setMessage(response?.error || t('games.norinori.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.norinori.retry'));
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
      className='norinori-stage norinori-play'
      aria-label={t('games.norinori.board')}
    >
      <header className='norinori-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.norinori.progress', {
            met: result.met,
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
        <div className='norinori-message' role='status'>
          <b>{t('games.norinori.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='norinori-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.norinori.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.norinori.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !marks.some((row) => row.some(Boolean))}
              onClick={() => change({ type: 'reset' })}
            >
              <RotateCcw size={17} />
              {t('games.norinori.reset')}
            </button>
            <button
              type='button'
              className='norinori-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.norinori.submitting')
                : retry
                  ? t('games.norinori.retry')
                  : t('games.norinori.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='norinori-hint' aria-live='polite'>
            {!!result.singles.size && (
              <p role='alert'>{t('games.norinori.singles')}</p>
            )}
            {!!result.clusters.size && (
              <p role='alert'>{t('games.norinori.clusters')}</p>
            )}
            {over && <p role='alert'>{t('games.norinori.over')}</p>}
            {!over && !result.singles.size && !result.clusters.size && (
              <p>
                {result.solved
                  ? t('games.norinori.ready')
                  : t('games.norinori.instructions')}
              </p>
            )}
          </div>
        </>
      )}
      <button
        type='button'
        className='norinori-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.norinori.again') : t('games.norinori.leave')}
      </button>
    </section>
  );
}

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
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import Board from './Board';
import {
  analyze,
  LEVELS,
  validMarks,
  validReceipt,
  validSession,
} from './engine';
import { useMounted } from '../common/usePuzzleStorage';
import { YinyangIcon } from '../common/GameIcons';
import { skillResultMessage } from '../common/skillRules';

function Taiji() {
  const id = React.useId();
  return (
    <svg className='yinyang-art' viewBox='0 0 640 220' aria-hidden='true'>
      <defs>
        <linearGradient id={id + 'waves'} x2='0' y2='1'>
          <stop stopColor='#337367' stopOpacity='.6' />
          <stop offset='1' stopColor='#568978' stopOpacity='0' />
        </linearGradient>
        <path
          id={id + 'cloud'}
          d='M0 22h72c14 0 13-16 4-16-7 0-7 10 0 10h36c12 0 13 14 1 14H44c-17 0-17-24 0-24 10 0 12 10 5 10H18'
        />
      </defs>
      <g fill='none' stroke='#b0884a' strokeWidth='1.25'>
        <circle cx='320' cy='106' r='96' opacity='.55' />
        <circle
          cx='320'
          cy='106'
          r='91'
          strokeDasharray='1 5.5'
          strokeWidth='4'
        />
        <path d='M190 106h36m188 0h36' />
        <path d='m190 102 4 4-4 4-4-4zm260 0 4 4-4 4-4-4z' fill='#b0884a' />
        <use href={'#' + id + 'cloud'} x='64' y='56' />
        <use
          href={'#' + id + 'cloud'}
          transform='translate(576 34) scale(-1 1)'
        />
      </g>
      <YinyangIcon size={170} x={235} y={21} />
      <g fill='none' stroke={'url(#' + id + 'waves)'} strokeWidth='1.4'>
        {Array.from({ length: 14 }, (_, i) => (
          <path
            key={i}
            transform={`translate(0 ${i * 5})`}
            d='M-8 82Q68 150 130 133T268 186M648 117Q578 89 486 146T365 190'
          />
        ))}
      </g>
    </svg>
  );
}

export default function YinyangGame({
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
  const names = useMemo(() => getGameLevelNames(t).yinyang, [t]);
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
        setError(response?.error || t('games.yinyang.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.yinyang.invalid'));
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
    <section className='yinyang-stage yinyang-intro'>
      <Taiji />
      <h1>{t('games.yinyang.name')}</h1>
      <p>{t('games.yinyang.description')}</p>
      <div
        className='yinyang-levels'
        role='group'
        aria-label={t('games.yinyang.levelLabel')}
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
      <div className='yinyang-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.yinyang.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.yinyang.cancel')}
            </button>
            <button
              type='button'
              className='yinyang-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.yinyang.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.yinyang.resume')}
              </button>
            )}
            <button
              type='button'
              className='yinyang-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.yinyang.loading') : t('games.yinyang.start')}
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
  const next = action.type === 'reset' ? action.clues : marks.slice();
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
      marks: validMarks(puzzle, initial) ? initial : puzzle.clues,
      future: [],
    }),
  );
  const [brush, setBrush] = useState(null);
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
      setMessage(response?.error || t('games.yinyang.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.yinyang.retry'));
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
      className='yinyang-stage yinyang-play'
      aria-label={t('games.yinyang.board')}
    >
      <header className='yinyang-round-head'>
        <b>
          {name} · {size} × {size}
        </b>
        <span>
          {t('games.yinyang.progress', {
            filled: result.white + result.black,
            total: size * size,
          })}
        </span>
      </header>
      {!receipt && (
        <div
          className='yinyang-brushes'
          role='group'
          aria-label={t('games.yinyang.brushes')}
        >
          {[
            [null, <Repeat2 size={17} />, t('games.yinyang.toggle')],
            [
              1,
              <i className='yinyang-pearl' data-value='1' />,
              t('games.yinyang.whitePen'),
            ],
            [
              2,
              <i className='yinyang-pearl' data-value='2' />,
              t('games.yinyang.blackPen'),
            ],
            [0, <Eraser size={17} />, t('games.yinyang.erase')],
          ].map(([tool, icon, label]) => (
            <button
              type='button'
              key={label}
              disabled={locked}
              aria-pressed={brush === tool}
              onClick={() => setBrush(tool)}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>
      )}
      <Board
        brush={brush}
        puzzle={puzzle}
        marks={marks}
        result={result}
        change={change}
        locked={locked}
      />
      {receipt ? (
        <div className='yinyang-message' role='status'>
          <b>{t('games.yinyang.solved')}</b>
          <p>{reward.text}</p>
          {reward.note && <p>{reward.note}</p>}
        </div>
      ) : (
        <>
          <div className='yinyang-toolbar'>
            <button
              type='button'
              disabled={!past.length || locked}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.yinyang.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.yinyang.redo')}
            </button>
            <button
              type='button'
              disabled={
                locked ||
                !marks.some((row, r) =>
                  row.some((v, c) => v !== puzzle.clues[r][c]),
                )
              }
              onClick={() => change({ type: 'reset', clues: puzzle.clues })}
            >
              <RotateCcw size={17} />
              {t('games.yinyang.reset')}
            </button>
            <button
              type='button'
              className='yinyang-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.yinyang.submitting')
                : retry
                  ? t('games.yinyang.retry')
                  : t('games.yinyang.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <div className='yinyang-hint' aria-live='polite'>
            {!!result.blocks.size && (
              <p role='alert'>{t('games.yinyang.block')}</p>
            )}
            {!!result.whiteIslands.size && (
              <p role='alert'>{t('games.yinyang.whiteIsland')}</p>
            )}
            {!!result.blackIslands.size && (
              <p role='alert'>{t('games.yinyang.blackIsland')}</p>
            )}
            {!result.blocks.size &&
              !result.whiteIslands.size &&
              !result.blackIslands.size && (
                <p>
                  {result.solved
                    ? t('games.yinyang.ready')
                    : t('games.yinyang.instructions')}
                </p>
              )}
          </div>
        </>
      )}
      <button
        type='button'
        className='yinyang-leave'
        disabled={sending}
        onClick={() => {
          if (!submitting.current) onLeave();
        }}
      >
        {receipt ? t('games.yinyang.again') : t('games.yinyang.leave')}
      </button>
    </section>
  );
}

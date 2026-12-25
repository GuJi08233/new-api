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
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  Check,
  ChevronLeft,
  Play,
  RotateCcw,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { QueensCrown } from '../common/GameIcons';
import { skillResultMessage } from '../common/skillRules';
import { playSound } from '../common/sound';
import { analyze, SIZES, validMarks, validSession } from './engine';

const DIRECTIONS = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};

// Block a second click even before React renders the disabled button.
// A late response belongs only to the component that started the request.
function useRoundRequest() {
  const [busy, setBusy] = useState(false);
  const pending = useRef(null);
  useLayoutEffect(
    () => () => {
      pending.current = null;
    },
    [],
  );
  const run = async (request, receive) => {
    if (pending.current) return;
    const token = {};
    pending.current = token;
    setBusy(true);
    let response;
    try {
      response = await request();
    } catch {
      response = { network: true };
    }
    if (pending.current !== token) return;
    pending.current = null;
    setBusy(false);
    receive(response ?? {});
  };
  return [busy, run];
}

export default function QueensGame({
  ready,
  verification,
  onStart,
  onResume,
  resumeId = 0,
  onProgress,
  onFinish,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).queens, [t]);
  const [difficulty, setDifficulty] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, request] = useRoundRequest();
  const [replaceId, setReplaceId] = useState(null);
  const confirm = !!onResume && replaceId === resumeId;
  const [error, setError] = useState('');

  const begin = async (resume) => {
    if (busy || (resume ? !onResume : !ready)) return;
    if (!resume && onResume && !confirm) {
      setReplaceId(resumeId);
      return;
    }
    setReplaceId(null);
    setError('');
    return request(
      () => (resume ? onResume() : onStart(difficulty)),
      (response) => {
        const puzzle = response.data;
        if (
          !validSession(puzzle) ||
          (!resume && SIZES[difficulty - 1] !== puzzle.size)
        ) {
          setError(response.error || t('games.queens.invalid'));
          return;
        }
        setDifficulty(SIZES.indexOf(puzzle.size) + 1);
        setRound({ puzzle, saved: resume ? response.marks : null });
      },
    );
  };

  if (round)
    return (
      <Round
        {...round}
        name={names[difficulty - 1]}
        onProgress={onProgress}
        onFinish={onFinish}
        onLeave={() => {
          onLeave?.(round.puzzle.session_id);
          setRound(null);
        }}
        symbol={symbol}
      />
    );

  return (
    <section className='queens-stage queens-intro'>
      <div className='queens-art' aria-hidden='true'>
        <Sparkles size={28} />
        <div className='queens-sample'>
          {[0, 0, 1, 1, 0, 0, 0, 1, 2, 3, 3, 1, 2, 2, 3, 3].map((color, i) => (
            <span key={i} data-color={color}>
              {[1, 7, 8, 14].includes(i) ? (
                <QueensCrown size={28} />
              ) : [0, 5, 10, 13].includes(i) ? (
                '×'
              ) : (
                ''
              )}
            </span>
          ))}
        </div>
        <Sparkles size={20} />
      </div>
      <h1>{t('games.queens.name')}</h1>
      <p>{t('games.queens.description')}</p>
      <div
        className='queens-levels'
        role='group'
        aria-label={t('games.queens.score')}
      >
        {names.map((name, i) => (
          <button
            key={i}
            type='button'
            aria-pressed={difficulty === i + 1}
            disabled={busy || confirm}
            onClick={() => setDifficulty(i + 1)}
          >
            <strong>
              {SIZES[i]}×{SIZES[i]}
            </strong>
            {name}
          </button>
        ))}
      </div>
      <div className='queens-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.queens.newPrompt')}</p>
            <button type='button' onClick={() => setReplaceId(null)}>
              {t('games.queens.cancel')}
            </button>
            <button
              type='button'
              className='queens-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.queens.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.queens.resume')}
              </button>
            )}
            <button
              type='button'
              className='queens-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={16} fill='currentColor' />
              {busy ? t('games.queens.loading') : t('games.queens.start')}
            </button>
          </>
        )}
      </div>
      {verification}
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

// Reduce taps against the latest board even when multiple events are batched.
function editBoard(state, action) {
  const { marks, history, selected } = state;
  const i = action.index ?? selected;
  if (action.type === 'select') return { ...state, selected: i };
  if (action.type === 'undo') {
    if (!history.length) return state;
    return { ...history.at(-1), history: history.slice(0, -1) };
  }
  if (action.type === 'clear' && !marks[i]) return state;
  const next = marks.slice();
  if (action.type === 'reset') next.fill(0);
  else if (action.type === 'clear') next[i] = 0;
  else next[i] = marks[i] === 0 ? -1 : marks[i] === -1 ? 1 : 0;
  return {
    selected: i,
    marks: next,
    history: [...history.slice(-99), { marks, selected: i }],
  };
}

function Round({ puzzle, saved, name, onProgress, onFinish, onLeave, symbol }) {
  const { t } = useTranslation();
  const { size: n, session_id: sessionId, regions } = puzzle;
  // 0 = blank, -1 = excluded, 1 = crown.
  const [{ marks, history, selected }, dispatch] = useReducer(
    editBoard,
    saved,
    (initial) => ({
      marks: validMarks(initial, n) ? initial : Array(n * n).fill(0),
      history: [],
      selected: 0,
    }),
  );
  const [busy, request] = useRoundRequest();
  const [retry, setRetry] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const board = useRef(null);
  const focusCell = useRef(null);
  const [compact, setCompact] = useState(false);
  const locked = busy || retry || !!result;
  const grid = useMemo(
    () =>
      regions.map((row, r) =>
        row.map((_, c) => (marks[r * n + c] === 1 ? 1 : 0)),
      ),
    [regions, n, marks],
  );
  const { conflicts, violations, count, solved } = useMemo(
    () => analyze(puzzle, grid),
    [puzzle, grid],
  );
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });

  useEffect(() => {
    if (!result) onProgress?.(sessionId, marks);
  }, [onProgress, sessionId, marks, result]);

  // Below 8 × 44 px, keep the entire board visible. The narrower half
  // becomes one large zoom target until the player switches sides.
  useLayoutEffect(() => {
    const element = board.current;
    if (!element) return;
    const measure = () => setCompact(element.clientWidth < n * 44);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      if (typeof window === 'undefined') return;
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(([entry]) => {
      if (board.current === element)
        setCompact(entry.contentRect.width < n * 44);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [n]);
  useLayoutEffect(() => {
    focusCell.current?.focus({ preventScroll: true });
  }, [selected, marks]);
  const split = Math.ceil(n / 2);
  const right = selected % n >= split;

  const zoom = (event) => {
    if (locked) return;
    const first = right ? 0 : split;
    let index = Math.floor(selected / n) * n + first;
    if (event?.detail > 0) {
      const { left, top, width, height } =
        event.currentTarget.getBoundingClientRect();
      const cols = right ? split : n - split;
      const row = Math.min(
        n - 1,
        Math.max(0, Math.floor(((event.clientY - top) * n) / height)),
      );
      const col = Math.min(
        cols - 1,
        Math.max(0, Math.floor(((event.clientX - left) * cols) / width)),
      );
      index = row * n + first + col;
    }
    dispatch({ type: 'select', index });
  };
  const update = (type, index) => {
    if (locked) return;
    if (type === 'cycle') playSound(marks[index] === -1 ? 'place' : 'move');
    dispatch({ type, index });
    setError('');
  };
  const onKeyDown = (event) => {
    if (locked || event.altKey || event.isComposing) return;
    const key = event.key;
    if (event.metaKey || event.ctrlKey) {
      if (key.toLowerCase() !== 'z' || event.shiftKey) return;
      update('undo');
    } else if (Object.hasOwn(DIRECTIONS, key)) {
      const [dr, dc] = DIRECTIONS[key];
      const r = Math.floor(selected / n) + dr;
      const c = (selected % n) + dc;
      if (r >= 0 && r < n && c >= 0 && c < n) update('select', r * n + c);
    } else if (key === 'Backspace' || key === 'Delete') {
      update('clear');
    } else if (key === 'Enter' || key === ' ') {
      if (!event.repeat) update('cycle', selected);
    } else return;
    event.preventDefault();
  };
  const finish = () => {
    if (!solved || busy || result) return;
    setError('');
    return request(
      () => onFinish({ session_id: sessionId, grid }),
      (response) => {
        if (response.data?.session_id === sessionId) {
          setResult(response.data);
          return;
        }
        setRetry(!!(response.data || response.network || response.limited));
        setError(response.error || t('games.queens.retry'));
      },
    );
  };
  const ruleNames = {
    row: t('games.queens.rowConflict'),
    column: t('games.queens.columnConflict'),
    region: t('games.queens.regionConflict'),
    touch: t('games.queens.touchConflict'),
  };
  const labels = {
    0: t('games.queens.empty'),
    '-1': t('games.queens.excluded'),
    1: t('games.queens.crown'),
  };
  return (
    <section
      className='queens-stage queens-round'
      aria-label={t('games.queens.board')}
    >
      <div className='queens-play' style={{ '--n': n }}>
        <header className='queens-stats'>
          <button
            type='button'
            disabled={busy}
            onClick={onLeave}
            aria-label={t('games.queens.back')}
          >
            <ChevronLeft size={20} />
          </button>
          <strong>
            {name} · {n}×{n}
          </strong>
          <span aria-live='polite'>
            <QueensCrown size={24} />
            {count} / {n}
          </span>
        </header>
        <div
          className='queens-board'
          ref={board}
          role='group'
          aria-label={t('games.queens.board')}
          style={
            compact
              ? {
                  gridTemplateColumns: right
                    ? `repeat(${split}, 1fr) repeat(${n - split}, 44px)`
                    : `repeat(${split}, 44px) repeat(${n - split}, 1fr)`,
                }
              : undefined
          }
        >
          {marks.map((mark, i) => {
            const r = Math.floor(i / n);
            const c = i % n;
            const id = regions[r][c];
            const conflict = conflicts.has(i);
            const preview = compact && (right ? c < split : c >= split);
            const tile = {
              'data-color': id,
              className: [
                'queens-cell',
                c && id !== regions[r][c - 1] && 'edge-left',
                r && id !== regions[r - 1][c] && 'edge-top',
                conflict && 'is-conflict',
              ]
                .filter(Boolean)
                .join(' '),
            };
            const piece =
              mark === 1 ? (
                <QueensCrown size='72%' />
              ) : mark === -1 ? (
                <span aria-hidden='true'>×</span>
              ) : null;
            if (preview)
              return (
                <span key={i} {...tile} aria-hidden='true'>
                  {piece}
                </span>
              );
            return (
              <button
                key={i}
                {...tile}
                type='button'
                ref={i === selected ? focusCell : null}
                tabIndex={i === selected ? 0 : -1}
                disabled={locked}
                aria-invalid={conflict}
                aria-label={t('games.queens.cell', {
                  row: r + 1,
                  col: c + 1,
                  region: id + 1,
                  mark: labels[mark],
                })}
                onClick={() => update('cycle', i)}
                onKeyDown={onKeyDown}
              >
                {piece}
              </button>
            );
          })}
          {compact && (
            <button
              type='button'
              disabled={locked}
              className='queens-zoom'
              style={{
                gridColumn: right ? `1 / span ${split}` : `${split + 1} / -1`,
              }}
              aria-label={t('games.queens.zoom')}
              onClick={zoom}
            />
          )}
        </div>
        {result ? (
          <div className='queens-result' role='status'>
            <strong>
              <Check size={20} />
              {t('games.queens.solved')}
            </strong>
            <p>{message.text}</p>
            {message.note && <p>{message.note}</p>}
            <button type='button' className='queens-primary' onClick={onLeave}>
              {t('games.queens.again')}
            </button>
          </div>
        ) : (
          <>
            <div className='queens-feedback' role='status'>
              {violations.size
                ? [...violations].map((rule) => (
                    <b key={rule}>{ruleNames[rule]}</b>
                  ))
                : solved
                  ? t('games.queens.solved')
                  : t('games.queens.cycle')}
            </div>
            {compact && (
              <p className='queens-zoom-hint'>{t('games.queens.zoom')}</p>
            )}
            <div className='queens-actions'>
              <button
                type='button'
                disabled={locked || !history.length}
                onClick={() => update('undo')}
              >
                <Undo2 size={17} />
                {t('games.queens.undo')}
              </button>
              <button
                type='button'
                disabled={locked || !marks.some(Boolean)}
                onClick={() => update('reset')}
              >
                <RotateCcw size={17} />
                {t('games.queens.reset')}
              </button>
              {solved && (
                <button
                  type='button'
                  className='queens-primary'
                  disabled={busy}
                  onClick={finish}
                >
                  <Check size={18} />
                  {busy
                    ? t('games.queens.submitting')
                    : retry
                      ? t('games.queens.retry')
                      : t('games.queens.finish')}
                </button>
              )}
            </div>
            {error && <p role='alert'>{error}</p>}
          </>
        )}
      </div>
    </section>
  );
}

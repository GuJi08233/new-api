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
  useRef,
  useState,
} from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Redo2,
  Play,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import { useMounted } from '../common/usePuzzleStorage';
import { analyze, SIZES, restoreMarks, validSession } from './engine';

function FloorPlan() {
  const grid = React.useId();
  return (
    <svg
      className='hw-plan'
      viewBox='0 0 400 198'
      fill='none'
      aria-hidden='true'
    >
      <defs>
        <pattern
          id={grid}
          x='80'
          y='23'
          width='30'
          height='30'
          patternUnits='userSpaceOnUse'
        >
          <path d='M30 0H0V30' stroke='#5a939b' strokeWidth='1.4' />
        </pattern>
      </defs>
      <g stroke='#7baeb8' strokeWidth='1'>
        <path d='M68 9h264M80 3v186M320 3v186M58 23h286M58 173h286M67 13v170M333 13v170' />
        <path d='m76 13 8-8m232 8 8-8M63 27l8-8m-8 158 8-8m258 8 8-8m-8-142 8-8' />
      </g>
      <rect x='80' y='23' width='240' height='150' fill='#fff5d8' />
      <rect x='80' y='23' width='240' height='150' fill={`url(#${grid})`} />
      <path
        d='M114 27h22v22h-22zM234 27h22v22h-22zM144 87h22v22h-22zM204 87h22v22h-22zM294 57h22v22h-22zM84 147h22v22H84zM264 147h22v22h-22z'
        fill='#163347'
      />
      <path
        d='M80 23h240v150H80zM170 23v90H80M80 53h90M170 83h90V23M260 83v30h60M140 113v60M140 143h90V83M230 143v30'
        stroke='#163347'
        strokeWidth='4'
      />
      <g fill='#c45430' fontWeight='800' fontSize='17'>
        <text x='87' y='44'>
          1
        </text>
        <text x='177' y='44'>
          1
        </text>
        <text x='87' y='75'>
          1
        </text>
        <text x='267' y='44'>
          1
        </text>
        <text x='148' y='135'>
          0
        </text>
      </g>
      <g fill='#23898a'>
        <circle cx='95' cy='98' r='4' />
        <circle cx='185' cy='68' r='4' />
        <circle cx='245' cy='128' r='4' />
        <circle cx='125' cy='158' r='4' />
      </g>
      <g transform='translate(41 57) rotate(30)' stroke='#aedddd'>
        <circle r='18' />
        <path d='M0-25 6 12 0 6-6 12Z' />
        <path d='M0-25V6L-6 12Z' fill='#aedddd' />
      </g>
      <g transform='translate(361 85) rotate(18)'>
        <rect x='-7' y='-7' width='14' height='82' rx='2' fill='#ffb663' />
        <path d='M1-7h5v82H1zM-7 5H7v6H-7z' fill='#e07845' />
        <path d='M-7 75 0 94 7 75Z' fill='#ffe8c8' />
        <path d='M-2.5 87 0 94 2.5 87Z' fill='#62818d' />
      </g>
    </svg>
  );
}

export default function HeyawakeGame({
  ready,
  verification,
  onStart,
  onResume,
  ...props
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).heyawake, [t]);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const opening = useRef(false);
  const mounted = useMounted();

  const begin = async (resume) => {
    if (opening.current || busy || (resume ? !onResume : !ready)) return;
    if (!resume && onResume && !confirm) {
      setConfirm(true);
      return;
    }
    opening.current = true;
    setBusy(true);
    setConfirm(false);
    setError('');
    try {
      const response = resume ? await onResume() : await onStart(level);
      if (!mounted.current) return;
      const puzzle = response.data;
      if (!validSession(puzzle) || (!resume && puzzle.level !== level)) {
        setError(response.error || t('games.heyawake.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.heyawake.invalid'));
    } finally {
      opening.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  if (round)
    return (
      <Round
        {...props}
        {...round}
        name={names[level - 1]}
        onLeave={() => {
          props.onLeave?.();
          setRound(null);
        }}
      />
    );

  return (
    <section className='hw-stage hw-intro'>
      <FloorPlan />
      <h1>{t('games.heyawake.name')}</h1>
      <p>{t('games.heyawake.description')}</p>
      <div
        className='hw-levels'
        role='group'
        aria-label={t('games.heyawake.change')}
      >
        {names.map((name, i) => (
          <button
            key={i}
            type='button'
            disabled={busy || confirm}
            aria-pressed={level === i + 1}
            onClick={() => setLevel(i + 1)}
          >
            <span className='hw-rank' aria-hidden='true'>
              {String(i + 1).padStart(2, '0')}
            </span>
            {name}
            <small>
              {SIZES[i]} × {SIZES[i]}
            </small>
          </button>
        ))}
      </div>
      <div className='hw-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.heyawake.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.heyawake.cancel')}
            </button>
            <button
              type='button'
              className='hw-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.heyawake.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.heyawake.resume')}
              </button>
            )}
            <button
              type='button'
              className='hw-primary'
              disabled={!ready || busy}
              onClick={() => begin(false)}
            >
              <Play size={16} fill='currentColor' />
              {busy ? t('games.heyawake.loading') : t('games.heyawake.start')}
            </button>
          </>
        )}
      </div>
      {verification}
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

const arrows = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};

function Board({ puzzle, marks, stats, locked, apply, travel }) {
  const { t } = useTranslation();
  const { size: n, rooms } = puzzle;
  const field = useRef(null),
    board = useRef(null),
    buttons = useRef([]);
  const drag = useRef(null),
    focusNext = useRef(true);
  const [width, setWidth] = useState(n * 54);
  const [selected, select] = useState(0);
  const [start, setStart] = useState(0);
  const visible = Math.min(n, Math.max(2, Math.floor(width / 44)));
  const unit = Math.max(44, Math.min(66, Math.floor(width / visible)));
  const first = Math.max(
    0,
    (selected % n) + 1 - visible,
    Math.min(selected % n, start, n - visible),
  );
  const end = first + visible;
  useLayoutEffect(() => {
    const node = field.current;
    const measure = () => {
      if (node?.clientWidth) setWidth(node.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      globalThis.window?.addEventListener('resize', measure);
      return () => globalThis.window?.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    drag.current = null;
  }, [first, visible, locked]);
  useLayoutEffect(() => {
    if (!focusNext.current) return;
    buttons.current[selected]?.focus({ preventScroll: true });
    focusNext.current = false;
  }, [selected, first, visible, locked]);

  const page = (delta) => {
    const left = Math.max(
      0,
      Math.min(n - visible, first + delta * (visible - 1)),
    );
    setStart(left);
    select(selected + left - first);
    focusNext.current = true;
  };
  const keyDown = (event, i) => {
    if (locked || event.altKey || event.isComposing) return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (key !== 'z' && key !== 'y') return;
      travel(key === 'y' || event.shiftKey ? 1 : -1);
    } else if (Object.hasOwn(arrows, event.key)) {
      const [dy, dx] = arrows[event.key];
      const y = Math.floor(i / n) + dy,
        x = (i % n) + dx;
      if (y >= 0 && y < n && x >= 0 && x < n) {
        focusNext.current = true;
        select(y * n + x);
        setStart(Math.min(x, Math.max(first, x - visible + 1)));
      }
    } else if ([' ', 'enter', 'x', '0'].includes(key)) {
      if (!event.repeat)
        apply([i], key === '0' ? 0 : key === 'x' ? 2 : (marks[i] + 1) % 3);
    } else return;
    event.preventDefault();
    drag.current = null;
  };
  const begin = (event, i) => {
    if (locked || event.button !== 0 || event.isPrimary === false) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const value = (marks[i] + 1) % 3;
    drag.current = {
      id: event.pointerId,
      value,
      last: i,
      rect: board.current.getBoundingClientRect(),
    };
    apply([i], value);
  };
  const paint = (event) => {
    const stroke = drag.current;
    if (!stroke || event.pointerId !== stroke.id || locked) return;
    const x = Math.floor((event.clientX - stroke.rect.left) / unit) + first;
    const y = Math.floor((event.clientY - stroke.rect.top) / unit);
    if (x < first || x >= end || y < 0 || y >= n) return;
    // Interpolate skipped cells in one update, even for fast swipes.
    const fromX = stroke.last % n,
      fromY = Math.floor(stroke.last / n);
    const steps = Math.max(Math.abs(x - fromX), Math.abs(y - fromY));
    if (!steps) return;
    const cells = [];
    for (let i = 1; i <= steps; i++) {
      const r = Math.round(fromY + ((y - fromY) * i) / steps);
      const c = Math.round(fromX + ((x - fromX) * i) / steps);
      cells.push(r * n + c);
    }
    stroke.last = y * n + x;
    apply(cells, stroke.value, true);
  };
  const stop = (event) => {
    if (event.pointerId === drag.current?.id) drag.current = null;
  };
  const labels = [
    t('games.heyawake.blank'),
    t('games.heyawake.black'),
    t('games.heyawake.dot'),
  ];
  return (
    <div className='hw-field' ref={field}>
      {visible < n && (
        <div className='hw-nav'>
          <button
            type='button'
            disabled={!first}
            aria-label={t('games.heyawake.prev')}
            onClick={() => page(-1)}
          >
            <ChevronLeft size={18} />
          </button>
          <svg
            aria-hidden='true'
            viewBox={`0 0 ${n * 10} ${n * 10}`}
            width='72'
            height='72'
          >
            <rect width='100%' height='100%' fill='#fdf6dc' />
            {rooms.map((r, k) => (
              <rect
                key={k}
                x={r.col * 10}
                y={r.row * 10}
                width={r.width * 10}
                height={r.height * 10}
                stroke='#375263'
                fill='none'
              />
            ))}
            {marks.map(
              (m, i) =>
                m === 1 && (
                  <rect
                    key={i}
                    x={(i % n) * 10 + 1}
                    y={Math.floor(i / n) * 10 + 1}
                    width='8'
                    height='8'
                    fill='#142c3d'
                  />
                ),
            )}
            <rect
              x={first * 10 + 1}
              y='1'
              width={visible * 10 - 2}
              height={n * 10 - 2}
              stroke='#dc6832'
              strokeWidth='2'
              fill='#ffac5633'
            />
          </svg>
          <span>
            {t('games.heyawake.range', {
              first: first + 1,
              last: end,
              total: n,
            })}
          </span>
          <button
            type='button'
            disabled={end === n}
            aria-label={t('games.heyawake.next')}
            onClick={() => page(1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
      <div
        ref={board}
        className='hw-board'
        role='group'
        aria-label={t('games.heyawake.board', { size: n })}
        style={{
          '--cell': unit + 'px',
          gridTemplateColumns: `repeat(${visible}, var(--cell))`,
        }}
        onPointerMove={paint}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
      >
        {marks.map((mark, i) => {
          const r = Math.floor(i / n),
            c = i % n;
          if (c < first || c >= end) return null;
          const k = stats.owner[i],
            room = rooms[k];
          const clue = room.row === r && room.col === c && room.clue >= 0;
          const label = t('games.heyawake.cell', {
            row: r + 1,
            col: c + 1,
            mark: labels[mark],
          });
          const count =
            room.clue < 0
              ? ''
              : t('games.heyawake.count', {
                  black: stats.counts[k],
                  clue: room.clue,
                });
          const classes = [
            'hw-cell',
            mark === 1 && 'hw-black',
            mark === 2 && 'hw-dot',
            room.row === r && 'hw-top',
            room.col === c && 'hw-left',
            stats.adjacent.has(i) && 'hw-adjacent',
            stats.over.has(k) && 'hw-over',
            stats.islands.has(i) && 'hw-island',
            stats.horizontal.has(i) && 'hw-horizontal',
            stats.vertical.has(i) && 'hw-vertical',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={i}
              ref={(node) => {
                buttons.current[i] = node;
              }}
              type='button'
              data-cell={i}
              data-mark={mark}
              className={classes}
              aria-label={count ? label + ' · ' + count : label}
              aria-disabled={locked}
              tabIndex={selected === i ? 0 : -1}
              onFocus={() => select(i)}
              onKeyDown={(e) => keyDown(e, i)}
              onPointerDown={(e) => begin(e, i)}
              onClick={(e) => {
                if (!locked && !e.detail) apply([i], (mark + 1) % 3);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                if (locked) return;
                e.currentTarget.focus({ preventScroll: true });
                apply([i], mark === 2 ? 0 : 2);
              }}
            >
              {clue && (
                <b className={stats.counts[k] === room.clue ? 'hw-met' : ''}>
                  {room.clue}
                </b>
              )}
              <i aria-hidden='true' />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Round({
  puzzle,
  saved,
  name,
  symbol,
  onProgress,
  onEdit,
  onFinish,
  onLeave,
}) {
  const { t } = useTranslation();
  const id = puzzle.session_id;
  const [history, setHistory] = useState(() => ({
    steps: [restoreMarks(puzzle, saved)],
    index: 0,
  }));
  const marks = history.steps[history.index];
  const stats = useMemo(() => analyze(puzzle, marks), [puzzle, marks]);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const mounted = useMounted(),
    sending = useRef(false),
    editing = useRef(false);
  const locked = busy || retry || !!result;
  useLayoutEffect(() => {
    editing.current = false;
  }, [history]);
  useEffect(() => {
    if (!result) onProgress?.(id, marks);
  }, [id, marks, result, onProgress]);

  const apply = (cells, value, extend = false) => {
    if (locked || sending.current) return;
    editing.current = true;
    setError('');
    if (!extend) onEdit?.(value === 2);
    setHistory(({ steps, index }) => {
      const next = steps[index].slice();
      if (!cells) next.fill(0);
      else for (const i of cells) next[i] = value;
      // Replace the end of the current stroke and drop any redo branch.
      const past = steps.slice(
        Math.max(0, index - 99),
        index + (extend ? 0 : 1),
      );
      return { steps: [...past, next], index: past.length };
    });
  };
  const travel = (delta) => {
    if (locked || sending.current) return;
    editing.current = true;
    setError('');
    setHistory(({ steps, index }) => ({
      steps,
      index: Math.max(0, Math.min(index + delta, steps.length - 1)),
    }));
  };
  const finish = async () => {
    if (sending.current || editing.current || busy || result || !stats.solved)
      return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await onFinish(
        { session_id: id, grid: stats.grid },
        { retry },
      );
      if (!mounted.current) return;
      if (response.expired) {
        onLeave();
        return;
      }
      if (
        response.data?.session_id === id &&
        response.data.score === puzzle.level
      ) {
        setResult(response.data);
      } else {
        setRetry(
          !!(
            response.network ||
            response.auth ||
            response.limited ||
            response.data
          ),
        );
        setError(response.error || t('games.heyawake.retry'));
      }
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.heyawake.retry'));
      }
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  const issues = [
    stats.adjacent.size > 0 && t('games.heyawake.adjacent'),
    stats.over.size > 0 && t('games.heyawake.excess'),
    stats.islands.size > 0 && t('games.heyawake.islands'),
    (stats.horizontal.size > 0 || stats.vertical.size > 0) &&
      t('games.heyawake.span'),
  ].filter(Boolean);
  return (
    <section className='hw-stage hw-play'>
      <header className='hw-stats'>
        <button
          type='button'
          disabled={busy || !!result}
          aria-label={t('games.heyawake.change')}
          onClick={() => {
            if (!sending.current) onLeave();
          }}
        >
          <ChevronLeft size={17} />
          {name} · {puzzle.size}×{puzzle.size}
        </button>
        <strong role='status'>
          {t('games.heyawake.matched', {
            count: stats.matched,
            total: stats.total,
          })}
        </strong>
      </header>
      <Board {...{ puzzle, marks, stats, locked, apply, travel }} />
      {result ? (
        <div className='hw-result' role='status'>
          <strong>
            <Check size={20} />
            {t('games.heyawake.solved')}
          </strong>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
          <button type='button' className='hw-primary' onClick={onLeave}>
            {t('games.heyawake.again')}
          </button>
        </div>
      ) : (
        <>
          <div className='hw-tools'>
            <button
              type='button'
              disabled={locked || !history.index}
              onClick={() => travel(-1)}
            >
              <Undo2 size={17} />
              {t('games.heyawake.undo')}
            </button>
            <button
              type='button'
              disabled={locked || history.index === history.steps.length - 1}
              onClick={() => travel(1)}
            >
              <Redo2 size={17} />
              {t('games.heyawake.redo')}
            </button>
            <button
              type='button'
              disabled={locked || !marks.some(Boolean)}
              onClick={() => apply(null, 0)}
            >
              <RotateCcw size={16} />
              {t('games.heyawake.reset')}
            </button>
          </div>
          {stats.solved ? (
            <button
              type='button'
              className='hw-primary'
              disabled={busy}
              onClick={finish}
            >
              <Check size={18} />
              {busy
                ? t('games.heyawake.submitting')
                : retry
                  ? t('games.heyawake.retry')
                  : t('games.heyawake.finish')}
            </button>
          ) : (
            <div className='hw-feedback' role='status'>
              {issues.length
                ? issues.map((issue) => <span key={issue}>{issue}</span>)
                : t('games.heyawake.incomplete')}
            </div>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}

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
  ListChecks,
  Pencil,
  Play,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import {
  analyze,
  deck,
  edgeIndex,
  LEVELS,
  pairsFrom,
  validMarks,
  validSession,
} from './engine';
import { useMounted } from './useDominosaStorage';

const pips = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8]];

function DominoFan() {
  return (
    <div className='dm-fan' aria-hidden='true'>
      {[
        [3, 2],
        [5, 1],
        [4, 3],
      ].map(([a, b]) => (
        <div className='dm-tile' key={a}>
          {[a, b].map((n) => (
            <span key={n}>
              {pips[n].map((i) => (
                <i
                  key={i}
                  style={{
                    gridColumn: (i % 3) + 1,
                    gridRow: Math.floor(i / 3) + 1,
                  }}
                />
              ))}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

export default function DominosaGame({
  ready,
  verification,
  onStart,
  onResume,
  ...props
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).dominosa, [t]);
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
        setError(response.error || t('games.dominosa.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.dominosa.invalid'));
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
    <section className='dm-stage dm-intro'>
      <DominoFan />
      <h1>{t('games.dominosa.name')}</h1>
      <p>{t('games.dominosa.description')}</p>
      <div
        className='dm-levels'
        role='group'
        aria-label={t('games.dominosa.change')}
      >
        {names.map((name, i) => (
          <button
            key={i}
            type='button'
            disabled={busy || confirm}
            aria-pressed={level === i + 1}
            onClick={() => setLevel(i + 1)}
          >
            <span aria-hidden='true' className='dm-dots'>
              {'●'.repeat(i + 1)}
            </span>
            {name}
            <small>
              {LEVELS[i].rows}×{LEVELS[i].cols}
            </small>
          </button>
        ))}
      </div>
      <div className='dm-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.dominosa.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.dominosa.cancel')}
            </button>
            <button
              type='button'
              className='dm-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.dominosa.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.dominosa.resume')}
              </button>
            )}
            <button
              type='button'
              className='dm-primary'
              disabled={!ready || busy}
              onClick={() => begin(false)}
            >
              <Play size={16} fill='currentColor' />
              {busy ? t('games.dominosa.loading') : t('games.dominosa.start')}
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
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

// A seam is an alternate shortcut on the two full-size cell buttons.
// Use the rendered rectangle so zoom and compact columns need no offsets.
function seamNeighbor(event, i, cols, rows, from, end) {
  if (
    !event?.currentTarget?.getBoundingClientRect ||
    (event.detail === 0 && event.type === 'click')
  )
    return null;
  const rect = event.currentTarget.getBoundingClientRect();
  const x = event.clientX - rect.left,
    y = event.clientY - rect.top;
  const distance = Math.min(x, y, rect.width - x, rect.height - y);
  if (distance > Math.min(11, rect.width * 0.2)) return null;
  const c = i % cols;
  if (distance === x) return c > from ? i - 1 : null;
  if (distance === y) return i >= cols ? i - cols : null;
  if (distance === rect.width - x) return c < end - 1 ? i + 1 : null;
  return i + cols < rows * cols ? i + cols : null;
}

function Checklist({ n, counts }) {
  const { t } = useTranslation();
  const tiles = useMemo(() => deck(n), [n]);
  const used = tiles.filter(([a, b]) => counts.get(a + '-' + b) === 1).length;
  return (
    <section className='dm-list'>
      <h2>
        <ListChecks size={21} />
        {t('games.dominosa.checklist')}
        <b>
          {used}/{tiles.length}
        </b>
      </h2>
      <progress
        value={used}
        max={tiles.length}
        aria-label={t('games.dominosa.checklist')}
      />
      <div className='dm-matrix' style={{ '--values': n + 1 }}>
        {tiles.map(([a, b]) => {
          const key = a + '-' + b,
            count = counts.get(key) ?? 0;
          return (
            <span
              key={key}
              data-tile={key}
              data-count={count}
              style={{ gridRow: b + 1, gridColumn: a + 1 }}
              className={
                count === 1 ? 'dm-used' : count > 1 ? 'dm-duplicate' : ''
              }
              role='img'
              aria-label={t('games.dominosa.tile', { a, b, uses: count })}
            >
              {a}
              <i />
              {b}
              {count === 1 ? (
                <Check size={13} strokeWidth={3} />
              ) : count > 1 ? (
                <b>×{count}</b>
              ) : null}
            </span>
          );
        })}
      </div>
      <p>{t('games.dominosa.checklistHint')}</p>
    </section>
  );
}

function Board({
  puzzle,
  marks,
  stats,
  locked,
  apply,
  undo,
  anchor,
  cancel,
  togglePen,
}) {
  const { t } = useTranslation();
  const { cols: n, rows, grid } = puzzle;
  const { mates, conflicts } = stats;
  const field = useRef(null);
  const cells = useRef([]);
  const focusNext = useRef('initial');
  const [visible, setVisible] = useState(n);
  const [first, setFirst] = useState(0);
  const [selected, setSelected] = useState(0);
  const col = selected % n;
  const from = Math.max(col - visible + 1, Math.min(first, col, n - visible));
  const end = from + visible;
  useLayoutEffect(() => {
    const node = field.current;
    if (!node) return;
    const resize = () =>
      setVisible(
        Math.max(
          1,
          Math.min(
            n,
            Math.floor(
              (node.getBoundingClientRect?.().width ?? node.clientWidth) / 44,
            ),
          ),
        ),
      );
    resize();
    if (typeof ResizeObserver === 'undefined') {
      if (typeof window === 'undefined') return;
      window.addEventListener('resize', resize);
      return () => window.removeEventListener('resize', resize);
    }
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    return () => observer.disconnect();
  }, [n]);
  useLayoutEffect(() => {
    if (!focusNext.current) return;
    const cell = cells.current[selected];
    cell?.focus({ preventScroll: true });
    if (focusNext.current === 'arrow')
      cell?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    focusNext.current = false;
  }, [selected, from]);

  const select = (index) => {
    setSelected(index);
    setFirst(Math.max((index % n) - visible + 1, Math.min(from, index % n)));
  };
  const page = (step) => {
    const next = Math.max(
      0,
      Math.min(n - visible, from + step * Math.max(visible - 1, 1)),
    );
    focusNext.current = locked ? false : 'page';
    setFirst(next);
    setSelected(
      selected - col + Math.min(next + visible - 1, Math.max(next, col)),
    );
  };
  const keyDown = (e, i) => {
    if (locked || e.altKey || e.isComposing) return;
    const key = e.key;
    const lower = key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && lower !== 'z') return;
    if (Object.hasOwn(arrows, key)) {
      const [dy, dx] = arrows[key];
      const r = Math.floor(i / n) + dy,
        c = (i % n) + dx;
      if (grid[r]?.[c] !== undefined) {
        focusNext.current = 'arrow';
        select(r * n + c);
      }
    } else if (lower === 'z' && !e.shiftKey) undo();
    else if (key === 'Escape') cancel();
    else if (lower === 'x') {
      if (!e.repeat) {
        if (anchor === null) togglePen();
        else apply(i, null, true);
      }
    } else if (key === ' ' || key === 'Enter') {
      if (!e.repeat) apply(i);
    } else return;
    e.preventDefault();
  };

  return (
    <div className='dm-field' ref={field}>
      {visible < n && (
        <div className='dm-nav'>
          <button
            type='button'
            aria-label={t('games.dominosa.left')}
            disabled={!from}
            onClick={() => page(-1)}
          >
            <ChevronLeft />
          </button>
          <span role='status'>
            {t('games.dominosa.range', { from: from + 1, to: end })}
          </span>
          <button
            type='button'
            aria-label={t('games.dominosa.right')}
            disabled={end === n}
            onClick={() => page(1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
      <div
        className='dm-board'
        role='group'
        aria-label={t('games.dominosa.board')}
        style={{ '--visible': visible }}
      >
        {grid.map((row, r) =>
          row.slice(from, end).map((value, j) => {
            const c = from + j,
              i = r * n + c,
              mate = mates[i];
            const direction =
              mate === -1
                ? ''
                : mate === i + 1
                  ? 'right'
                  : mate === i - 1
                    ? 'left'
                    : mate > i
                      ? 'down'
                      : 'up';
            const barredRight = marks[2 * i] === -1,
              barredDown = marks[2 * i + 1] === -1;
            const label = [
              t('games.dominosa.cell', { row: r + 1, col: c + 1, value }),
              mate !== -1 &&
                t('games.dominosa.joined', {
                  row: Math.floor(mate / n) + 1,
                  col: (mate % n) + 1,
                }),
              barredRight && t('games.dominosa.barRight'),
              barredDown && t('games.dominosa.barDown'),
              anchor === i && t('games.dominosa.selected'),
            ]
              .filter(Boolean)
              .join(', ');
            return (
              <button
                key={i}
                type='button'
                className='dm-cell'
                data-cell={i}
                data-join={direction}
                data-selected={anchor === i}
                ref={(node) => {
                  cells.current[i] = node;
                }}
                aria-label={label}
                aria-pressed={mate !== -1}
                aria-invalid={conflicts.has(i)}
                tabIndex={selected === i ? 0 : -1}
                disabled={locked}
                onFocus={() => select(i)}
                onClick={(event) => {
                  select(i);
                  apply(
                    i,
                    anchor === null
                      ? seamNeighbor(event, i, n, rows, from, end)
                      : null,
                  );
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  select(i);
                  const next = seamNeighbor(event, i, n, rows, from, end);
                  if (next !== null || anchor !== null) apply(i, next, true);
                }}
                onKeyDown={(event) => keyDown(event, i)}
              >
                <span aria-hidden='true'>{value}</span>
                {barredRight && c + 1 < end && (
                  <b className='dm-x-right' aria-hidden='true'>
                    ×
                  </b>
                )}
                {barredDown && (
                  <b className='dm-x-down' aria-hidden='true'>
                    ×
                  </b>
                )}
              </button>
            );
          }),
        )}
      </div>
    </div>
  );
}

// Apply one atomic edit to the latest history, even for batched taps.
function edit(state, command, puzzle) {
  const { history, anchor } = state;
  const marks = history.at(-1);
  if (command === 'cancel') return { history, anchor: null };
  if (command === 'undo')
    return {
      history: history.length > 1 ? history.slice(0, -1) : history,
      anchor: null,
    };
  if (command === 'reset') {
    return {
      history: [...history.slice(-99), marks.map(() => 0)],
      anchor: null,
    };
  }
  const { i, neighbor, bar } = command;
  const other = neighbor ?? anchor;
  if (other === null || other === i)
    return { history, anchor: other === i ? null : i };
  const edge = edgeIndex(i, other, puzzle.cols);
  if (edge < 0) return { history, anchor: i };
  // Removing a cross is a separate edit, so it cannot accidentally join
  // cells. Never silently displace another tile.
  const next = marks.slice();
  if (bar) next[edge] = marks[edge] === -1 ? 0 : -1;
  else next[edge] = marks[edge] ? 0 : 1;
  if (!validMarks(next, puzzle))
    return { history, anchor: null, occupied: true };
  return { history: [...history.slice(-99), next], anchor: null };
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
  const { session_id: id, rows, cols, n } = puzzle;
  const [state, setState] = useState(() => ({
    history: [
      validMarks(saved, puzzle) ? saved : Array(2 * rows * cols).fill(0),
    ],
    anchor: null,
  }));
  const { history, anchor, occupied } = state;
  const marks = history.at(-1);
  const [pen, setPen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const mounted = useMounted();
  const sending = useRef(false);
  const editing = useRef(false);
  const locked = !!result || busy || retry;
  const pairs = useMemo(() => pairsFrom(marks, cols), [marks, cols]);
  const stats = useMemo(() => analyze(puzzle, pairs), [puzzle, pairs]);
  useLayoutEffect(() => {
    editing.current = false;
  }, [state]);
  useEffect(() => {
    if (!result) onProgress?.(id, marks);
  }, [id, marks, onProgress, result]);

  const dispatch = (command) => {
    if (locked || sending.current) return;
    editing.current = true;
    setState((previous) => edit(previous, command, puzzle));
    setError('');
  };
  const apply = (i, neighbor = null, bar = pen) => {
    if (locked || sending.current) return;
    dispatch({ i, neighbor, bar });
    onEdit?.(bar);
  };
  const togglePen = () => {
    if (locked || sending.current) return;
    setPen((previous) => !previous);
    dispatch('cancel');
  };
  const finish = async () => {
    if (sending.current || editing.current || busy || result || !stats.solved)
      return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await onFinish({ session_id: id, pairs });
      if (!mounted.current) return;
      if (
        response.data?.session_id === id &&
        response.data.score === puzzle.level
      ) {
        setResult(response.data);
      } else {
        setRetry(
          !!(
            response.network ||
            response.limited ||
            response.auth ||
            response.data
          ),
        );
        setError(response.error || t('games.dominosa.retry'));
      }
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.dominosa.retry'));
      }
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });

  return (
    <div className='dm-play'>
      <section className='dm-stage dm-desk'>
        <header className='dm-stats'>
          <button
            type='button'
            aria-label={t('games.dominosa.change')}
            disabled={busy || !!result}
            onClick={() => {
              if (!sending.current) onLeave();
            }}
          >
            <ChevronLeft size={18} />
            {name} · {rows}×{cols}
          </button>
          <strong role='status'>
            {t('games.dominosa.placed', {
              placed: pairs.length,
              total: (rows * cols) / 2,
            })}
          </strong>
        </header>
        <Board
          puzzle={puzzle}
          marks={marks}
          stats={stats}
          locked={locked}
          apply={apply}
          undo={() => dispatch('undo')}
          anchor={anchor}
          cancel={() => dispatch('cancel')}
          togglePen={togglePen}
        />
        {result ? (
          <div className='dm-result' role='status'>
            <strong>
              <Check />
              {t('games.dominosa.solved')}
            </strong>
            <p>{message.text}</p>
            {message.note && <p>{message.note}</p>}
            <button className='dm-primary' type='button' onClick={onLeave}>
              {t('games.dominosa.again')}
            </button>
          </div>
        ) : (
          <>
            <div className='dm-tools'>
              <button
                type='button'
                disabled={locked}
                aria-pressed={pen}
                onClick={togglePen}
              >
                <Pencil size={17} />
                {t('games.dominosa.pen')}
              </button>
              <button
                type='button'
                disabled={locked || history.length === 1}
                onClick={() => dispatch('undo')}
              >
                <Undo2 size={18} />
                {t('games.dominosa.undo')}
              </button>
              <button
                type='button'
                disabled={locked || !marks.some(Boolean)}
                onClick={() => dispatch('reset')}
              >
                <RotateCcw size={17} />
                {t('games.dominosa.reset')}
              </button>
            </div>
            {stats.solved ? (
              <button
                type='button'
                className='dm-primary'
                disabled={busy}
                onClick={finish}
              >
                <Check size={18} />
                {busy
                  ? t('games.dominosa.submitting')
                  : retry
                    ? t('games.dominosa.retry')
                    : t('games.dominosa.finish')}
              </button>
            ) : stats.conflicts.size ? (
              <p role='alert'>{t('games.dominosa.duplicate')}</p>
            ) : occupied ? (
              <p role='alert'>{t('games.dominosa.occupied')}</p>
            ) : (
              <p role='status'>
                {pen
                  ? t('games.dominosa.markHint')
                  : anchor !== null
                    ? t('games.dominosa.next')
                    : t('games.dominosa.connect')}
              </p>
            )}
            {error && <p role='alert'>{error}</p>}
          </>
        )}
      </section>
      <Checklist n={n} counts={stats.counts} />
    </div>
  );
}

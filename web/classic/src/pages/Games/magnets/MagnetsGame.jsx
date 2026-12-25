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
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Play,
  RotateCcw,
  Undo2,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import { MagnetsIcon } from '../common/GameIcons';
import {
  analyze,
  blank,
  edit,
  LEVELS,
  validMarks,
  validPuzzle,
} from './engine';
import { useMounted } from './useMagnetsDraft';

function FieldLines() {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox='0 0 320 154' className='magnets-art' aria-hidden='true'>
      <defs>
        <linearGradient id={id}>
          <stop stopColor='#ff6c63' />
          <stop offset='.47' stopColor='#ffcdae' />
          <stop offset='1' stopColor='#5ea7ff' />
        </linearGradient>
      </defs>
      <g stroke={`url(#${id})`} fill='none' strokeWidth='1.5'>
        {[0, 1, 2, 3, 4].map((i) => (
          <path
            key={i}
            opacity={1 - i * 0.15}
            d={`M132 52 C${128 - i * 18} ${-3 + i * 6} ${192 + i * 18} ${-3 + i * 6} 188 52 C${252 + i * 28} 129 ${68 - i * 28} 129 132 52`}
          />
        ))}
        <path
          strokeDasharray='2 5'
          d='M120 47C0 -45 1 139 134 133M200 47C320 -45 319 139 186 133'
        />
        <path
          d='M50 78h16m-8-8v16M251 78h16M38 101h8m-4-4v8M274 101h8'
          strokeWidth='3'
          strokeLinecap='round'
        />
      </g>
      <g transform='rotate(-26 160 84)'>
        <MagnetsIcon x='101' y='25' size={118} />
      </g>
    </svg>
  );
}

export default function MagnetsGame({
  ready,
  verification,
  onStart,
  onResume,
  onOpen,
  onProgress,
  onEdit,
  onFinish,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).magnets, [t]);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const mounted = useMounted();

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
      const puzzle = response.data;
      if (
        !validPuzzle(puzzle) ||
        !Number.isSafeInteger(puzzle.session_id) ||
        puzzle.session_id <= 0 ||
        (!resume && puzzle.level !== level)
      ) {
        setError(response.error || t('games.magnets.invalid'));
        return;
      }
      onOpen?.(puzzle.session_id);
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.magnets.invalid'));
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
        onEdit={onEdit}
        onFinish={onFinish}
        onLeave={() => {
          onLeave?.(round.puzzle.session_id);
          setRound(null);
        }}
        symbol={symbol}
      />
    );

  return (
    <section className='magnets-stage magnets-intro'>
      <FieldLines />
      <h1>{t('games.magnets.name')}</h1>
      <p>{t('games.magnets.description')}</p>
      <div
        className='magnets-levels'
        role='group'
        aria-label={t('games.magnets.levelLabel')}
      >
        {names.map((name, i) => (
          <button
            type='button'
            key={name}
            disabled={busy || confirm}
            aria-pressed={level === i + 1}
            onClick={() => setLevel(i + 1)}
          >
            <strong>{LEVELS[i].join(' × ')}</strong>
            {name}
          </button>
        ))}
      </div>
      <div className='magnets-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.magnets.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.magnets.cancel')}
            </button>
            <button
              type='button'
              className='magnets-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.magnets.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.magnets.resume')}
              </button>
            )}
            <button
              type='button'
              className='magnets-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.magnets.loading') : t('games.magnets.start')}
            </button>
          </>
        )}
      </div>
      {verification}
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

function Clue({ axis, target, value, label, selected }) {
  const state =
    target < 0
      ? 'hidden'
      : value === target
        ? 'met'
        : value > target
          ? 'over'
          : 'open';
  return (
    <span
      role='img'
      className='magnets-clue'
      data-axis={axis}
      data-state={state}
      data-selected={selected}
      aria-label={label}
      title={label}
    >
      {target < 0 ? (
        '?'
      ) : (
        <>
          <small>{value}/</small>
          {target}
        </>
      )}
    </span>
  );
}

const arrows = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};

function Board({ puzzle, marks, status, locked, apply, undo }) {
  const { t } = useTranslation();
  const { rows, cols, dominoes } = puzzle;
  const { counts, conflicts } = status;
  const frame = useRef(null);
  const cells = useRef([]);
  const focusPending = useRef(true);
  const [capacity, setCapacity] = useState(cols);
  const [selected, setSelected] = useState(0);
  const [offset, setOffset] = useState(0);
  const shown = Math.min(cols, capacity);
  const last = cols - shown;
  const selectedCol = selected % cols;
  // Keep the focused column visible on resize, including at the right edge.
  const left = Math.max(
    0,
    selectedCol - shown + 1,
    Math.min(offset, selectedCol, last),
  );
  const columns = Array.from({ length: shown }, (_, i) => i + left);
  const slots = useMemo(() => {
    const result = [];
    dominoes.forEach(([a, b], slot) => {
      result[a] = { slot, mate: b };
      result[b] = { slot, mate: a };
    });
    return result;
  }, [dominoes]);

  useLayoutEffect(() => {
    if (!frame.current) return;
    // Two 30px rails stay in view beside the 44px minimum tap targets.
    const measure = () =>
      setCapacity(
        Math.max(1, Math.floor((frame.current.clientWidth - 60) / 44)),
      );
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!focusPending.current) return;
    cells.current[selected]?.focus({ preventScroll: true });
    focusPending.current = false;
  }, [selected, left]);

  const selectCell = (i) => {
    // A resize can move the visible window. Anchor it before changing focus.
    setOffset(left);
    setSelected(i);
  };
  const shift = (direction) => {
    // Overlap one column so every horizontal slot fits in at least one view.
    const start = Math.min(
      last,
      Math.max(0, left + direction * Math.max(shown - 1, 1)),
    );
    setOffset(start);
    setSelected(selected + start - left);
  };
  const keyDown = (event, r, c) => {
    if (locked || event.isComposing || event.altKey) return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (key !== 'z' || event.shiftKey) return;
      undo();
    } else if (Object.hasOwn(arrows, event.key)) {
      const [dy, dx] = arrows[event.key];
      const y = r + dy,
        x = c + dx;
      if (x >= 0 && x < cols && y >= 0 && y < rows) {
        focusPending.current = true;
        if (x < left) setOffset(Math.max(0, x - shown + 2));
        else if (x >= left + shown) setOffset(Math.min(last, x - 1));
        else setOffset(left);
        setSelected(y * cols + x);
      }
    } else if (['x', '+', '-', 'backspace', 'delete', '0'].includes(key)) {
      if (!event.repeat)
        apply(
          r * cols + c,
          key === 'x' ? 'mark' : key === '+' || key === '-' ? key : 'erase',
        );
    } else return;
    event.preventDefault();
  };

  const hidden = t('games.magnets.hidden');
  const states = [
    t('games.magnets.negative'),
    t('games.magnets.empty'),
    t('games.magnets.positive'),
    t('games.magnets.excluded'),
  ];
  const labels = {};
  for (const [axis, values] of Object.entries(counts)) {
    labels[axis] = values.map((value, i) => {
      const target = puzzle[axis][i];
      const args = {
        index: i + 1,
        pole: axis.endsWith('pos') ? states[2] : states[0],
        value,
        target: target < 0 ? hidden : target,
      };
      return axis.startsWith('row')
        ? t('games.magnets.row', args)
        : t('games.magnets.column', args);
    });
  }
  const clue = (axis, i) => (
    <Clue
      axis={axis}
      key={axis + i}
      label={labels[axis][i]}
      value={counts[axis][i]}
      target={puzzle[axis][i]}
      selected={
        axis.startsWith('row')
          ? Math.floor(selected / cols) === i
          : selected % cols === i
      }
    />
  );
  return (
    <div className='magnets-window' ref={frame}>
      {last > 0 && (
        <div className='magnets-pages'>
          <button
            type='button'
            aria-label={t('games.magnets.previous')}
            disabled={!left}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={19} />
          </button>
          <div role='status'>
            {t('games.magnets.range', {
              first: left + 1,
              last: left + shown,
              total: cols,
            })}
            <div className='magnets-overview' aria-hidden='true'>
              {counts.col_pos.map((_, i) => (
                <i key={i} data-visible={columns.includes(i)} />
              ))}
            </div>
          </div>
          <button
            type='button'
            aria-label={t('games.magnets.next')}
            disabled={left === last}
            onClick={() => shift(1)}
          >
            <ChevronRight size={19} />
          </button>
        </div>
      )}
      <div className='magnets-board' style={{ '--shown': shown }}>
        <b className='magnets-plus' aria-hidden='true'>
          +
        </b>
        {columns.map((c) => clue('col_pos', c))}
        <i className='magnets-screw' aria-hidden='true' />
        {marks.map((row, r) => (
          <React.Fragment key={r}>
            {clue('row_pos', r)}
            {columns.map((c) => {
              const i = r * cols + c;
              const { slot, mate } = slots[i];
              const end =
                mate === i + 1
                  ? 'left'
                  : mate === i - 1
                    ? 'right'
                    : mate > i
                      ? 'top'
                      : 'bottom';
              const outside =
                mate % cols < left
                  ? '‹'
                  : mate % cols >= left + shown
                    ? '›'
                    : '';
              const value = row[c];
              const invalid = conflicts.has(i);
              const label = [
                t('games.magnets.cell', {
                  row: r + 1,
                  col: c + 1,
                  slot: slot + 1,
                }),
                states[value + 1],
                labels.row_pos[r],
                labels.row_neg[r],
                labels.col_pos[c],
                labels.col_neg[c],
              ];
              if (invalid) label.push(t('games.magnets.violation'));
              return (
                <button
                  type='button'
                  key={i}
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  className='magnets-cell'
                  data-index={i}
                  data-end={end}
                  data-pole={value}
                  data-selected={!locked && slots[selected].slot === slot}
                  aria-label={label.join(', ')}
                  aria-invalid={invalid}
                  tabIndex={i === selected ? 0 : -1}
                  disabled={locked}
                  onFocus={() => selectCell(i)}
                  onClick={() => {
                    selectCell(i);
                    apply(i);
                  }}
                  onKeyDown={(event) => keyDown(event, r, c)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    selectCell(i);
                    apply(i, 'mark');
                  }}
                >
                  <span aria-hidden='true'>
                    {['−', '·', '+', '×'][value + 1]}
                  </span>
                  {outside && <i aria-hidden='true'>{outside}</i>}
                </button>
              );
            })}
            {clue('row_neg', r)}
          </React.Fragment>
        ))}
        <i className='magnets-screw' aria-hidden='true' />
        {columns.map((c) => clue('col_neg', c))}
        <b className='magnets-minus' aria-hidden='true'>
          −
        </b>
      </div>
    </div>
  );
}

function Round({
  puzzle,
  saved,
  name,
  onProgress,
  onEdit,
  onFinish,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const { rows, cols, session_id: sessionId } = puzzle;
  const [history, setHistory] = useState(() => [
    validMarks(saved, puzzle) ? saved : blank(rows, cols),
  ]);
  const marks = history.at(-1);
  const status = useMemo(() => analyze(puzzle, marks), [puzzle, marks]);
  const { grid, matched, total, conflicts, over, solved } = status;
  const [marking, setMarking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const editing = useRef(false);
  const mounted = useMounted();
  const locked = busy || retry || !!result;

  useLayoutEffect(() => {
    editing.current = false;
  }, [history]);
  useEffect(() => {
    if (!result) onProgress?.(sessionId, marks);
  }, [marks, sessionId, onProgress, result]);

  const apply = (index, action = marking ? 'mark' : 'cycle') => {
    if (locked || inFlight.current) return;
    editing.current = true;
    setError('');
    setHistory((past) => [
      ...past.slice(-100),
      action === 'reset'
        ? blank(rows, cols)
        : edit(puzzle, past.at(-1), index, action),
    ]);
    onEdit?.(action);
  };
  const undo = () => {
    if (locked || inFlight.current) return;
    if (history.length > 1) editing.current = true;
    setHistory((past) => (past.length > 1 ? past.slice(0, -1) : past));
    setError('');
  };

  const finish = async () => {
    if (editing.current || inFlight.current || busy || result || !solved)
      return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await onFinish({ session_id: sessionId, grid });
      if (!mounted.current) return;
      setRetry(!!(response.network || response.limited));
      if (response.data) setResult(response.data);
      else setError(response.error || t('games.magnets.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.magnets.retry'));
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  return (
    <section
      className='magnets-stage magnets-play'
      aria-label={t('games.magnets.board')}
    >
      <header className='magnets-stats'>
        <button
          type='button'
          disabled={busy || !!result}
          aria-label={t('games.magnets.change')}
          onClick={() => {
            if (!inFlight.current) onLeave();
          }}
        >
          <ChevronLeft size={18} />
          {name} · {rows}×{cols}
        </button>
        <span role='status'>
          {t('games.magnets.matched')}{' '}
          <b>
            {matched}/{total}
          </b>
        </span>
      </header>
      <div className='magnets-meter' aria-hidden='true'>
        <div style={{ width: (matched / total) * 100 + '%' }} />
      </div>
      <Board {...{ puzzle, marks, status, locked, apply, undo }} />
      {result ? (
        <div role='status' className='magnets-result'>
          <strong>
            <Check size={22} />
            {t('games.magnets.solved')}
          </strong>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
          <button type='button' className='magnets-primary' onClick={onLeave}>
            {t('games.magnets.again')}
          </button>
        </div>
      ) : (
        <>
          <div className='magnets-toolbar'>
            <button
              type='button'
              disabled={locked}
              aria-pressed={marking}
              onClick={() => setMarking((prev) => !prev)}
            >
              <X size={17} />
              {t('games.magnets.mark')}
            </button>
            <button
              type='button'
              disabled={locked || history.length === 1}
              onClick={undo}
            >
              <Undo2 size={17} />
              {t('games.magnets.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !marks.some((row) => row.some(Boolean))}
              onClick={() => apply(null, 'reset')}
            >
              <RotateCcw size={17} />
              {t('games.magnets.reset')}
            </button>
          </div>
          {solved ? (
            <button
              type='button'
              className='magnets-primary'
              disabled={busy}
              onClick={finish}
            >
              <Check size={18} />
              {busy
                ? t('games.magnets.submitting')
                : retry
                  ? t('games.magnets.retry')
                  : t('games.magnets.finish')}
            </button>
          ) : (
            <p
              role='status'
              className='magnets-hint'
              data-warning={!!(conflicts.size || over)}
            >
              {conflicts.size
                ? t('games.magnets.violation')
                : over
                  ? t('games.magnets.over')
                  : marking
                    ? t('games.magnets.markHint')
                    : t('games.magnets.cycle')}
            </p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}

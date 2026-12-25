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
  Anchor,
  LockKeyhole,
  Radar as RadarIcon,
  Waves,
  Play,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import {
  analyze,
  SIZES,
  FLEETS,
  initialMarks,
  restoreMarks,
  fillWater,
  validSession,
} from './engine';
import { useMounted } from './useBattleshipStorage';

function Radar() {
  const id = React.useId();
  return (
    <svg
      className='bs-art'
      viewBox='0 0 420 182'
      fill='none'
      aria-hidden='true'
    >
      <defs>
        <linearGradient id={id + 'hull'} x2='.22' y2='1'>
          <stop stopColor='#edffff' />
          <stop offset='1' stopColor='#6eabc9' />
        </linearGradient>
        <linearGradient id={id + 'sweep'} x1='.82' y1='.8' x2='.15' y2='.2'>
          <stop stopColor='#4fffd6' stopOpacity='.6' />
          <stop offset='1' stopColor='#4fffd6' stopOpacity='0' />
        </linearGradient>
      </defs>
      <g stroke='#43cabd' opacity='.6'>
        {[32, 57, 81].map((r) => (
          <circle key={r} cx='210' cy='91' r={r} />
        ))}
        <circle
          cx='210'
          cy='91'
          r='86'
          strokeWidth='4'
          strokeDasharray='1 9.8'
        />
        <path
          d='M15 91h390M210 1v180M143 25l134 132M143 157 277 25'
          strokeDasharray='3 4'
        />
        <path
          d='M38 56V31h26m292 0h26v25M38 125v25h26m292 0h26v-25'
          strokeWidth='2'
        />
      </g>
      <path d='M210 91V10a81 81 0 0 1 75 50Z' fill={`url(#${id}sweep)`} />
      <path d='m210 91 75-31' stroke='#63ffda' strokeWidth='2' />
      <g fill='#ffce75'>
        <circle cx='268' cy='55' r='3.6' />
        <circle cx='137' cy='71' r='3' />
        <circle cx='106' cy='45' r='2.5' />
        <circle cx='329' cy='70' r='2' />
      </g>
      <g stroke='#8fe6ef' strokeWidth='1.5'>
        <path d='M195 83V32m-10 16h20m-20 25 10-29 10 29m-33 23V59m-6 4h12' />
        <path d='m110 95 76-32m21 4 96 30' opacity='.6' />
      </g>
      <path
        d='M195 33q5-4 10 0t12-1l-4 6 4 4q-5 4-12 0t-10 0Z'
        fill='#ff9866'
      />
      <g fill={`url(#${id}hull)`}>
        <path d='M107 112V99h13v-7h29V80h12v9h20V65h28v18h11v10h15v11h42v12Z' />
        <path d='m235 100 3-10h17l7 10m5 4 3-10h16l6 10' />
      </g>
      <path
        d='M185 71h20m-20 7h20m-80 19h18m11-13h5'
        stroke='#21506d'
        strokeWidth='4'
        strokeDasharray='4 2'
      />
      <path
        d='m252 92 27-10m4 15 27-9M121 99l-24-9'
        stroke='#a7d4e1'
        strokeWidth='4'
      />
      <path d='M80 105h144l115-8-28 36H104Z' fill={`url(#${id}hull)`} />
      <path d='m97 122 229-9-16 21H106Z' fill='#30638b' />
      <path d='m101 128 218-6-10 12H107Z' fill='#f48163' />
      <path
        d='M113 114h44m123-5 32-2'
        stroke='#14415e'
        strokeWidth='4'
        strokeDasharray='5 5'
      />
      <g strokeLinecap='round'>
        <path
          d='m42 132 26-2 36 4 90-3 41 3 48-2 29 2 40-4 30 1'
          stroke='#74fce5'
          strokeWidth='3'
        />
        <path
          d='M77 142h74m14 0h39m23 0h102m-177 9h36m12 0h56m-50 9h21'
          stroke='#47b6c6'
          strokeWidth='2'
        />
      </g>
    </svg>
  );
}

function Hull({ type, axis }) {
  if (type === 'water')
    return (
      <svg aria-hidden='true' viewBox='0 0 44 44' className='bs-wave'>
        <path
          d='M9 22q6-7 13 0t13 0'
          fill='none'
          stroke='currentColor'
          strokeWidth='3'
          strokeLinecap='round'
        />
      </svg>
    );
  if (type === 'sub')
    return <span className='bs-hull bs-sub' aria-hidden='true' />;
  if (type === 'mid')
    return <span aria-hidden='true' className={'bs-hull bs-mid ' + axis} />;
  return <span aria-hidden='true' className={'bs-hull bs-end bs-' + type} />;
}

function Fleet({ stats }) {
  const { t } = useTranslation();
  const labels = [
    null,
    t('games.battleship.sub'),
    t('games.battleship.destroyer'),
    t('games.battleship.cruiser'),
    t('games.battleship.battleship'),
  ];
  const lengths = [4, 3, 2, 1].filter((len) => stats.targets[len]);
  return (
    <div
      className='bs-fleet'
      role='group'
      aria-label={t('games.battleship.fleet')}
      style={{ '--kinds': lengths.length }}
    >
      {lengths.map((len) => {
        const target = stats.targets[len],
          value = stats.deployed[len];
        return (
          <div
            key={len}
            className={
              value === target ? 'is-met' : value > target ? 'is-over' : ''
            }
          >
            <small>{labels[len]}</small>
            <div>
              <span className='bs-mini' aria-hidden='true'>
                {Array.from({ length: len }, (_, i) => (
                  <i key={i} />
                ))}
              </span>
              <b>
                {value}/{target}
              </b>
            </div>
            <progress
              max={target}
              value={Math.min(value, target)}
              aria-label={labels[len]}
              aria-valuetext={value + '/' + target}
            />
          </div>
        );
      })}
    </div>
  );
}

export default function BattleshipGame({
  ready,
  verification,
  onStart,
  onResume,
  ...props
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).battleship, [t]);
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
        setError(response.error || t('games.battleship.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.battleship.invalid'));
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
    <section className='bs-stage bs-intro'>
      <Radar />
      <h1>{t('games.battleship.name')}</h1>
      <p>{t('games.battleship.description')}</p>
      <div
        className='bs-levels'
        role='group'
        aria-label={t('games.battleship.change')}
      >
        {names.map((name, i) => (
          <button
            key={i}
            type='button'
            disabled={busy || confirm}
            aria-pressed={level === i + 1}
            onClick={() => setLevel(i + 1)}
          >
            <span className='bs-rank' aria-hidden='true'>
              {'▰'.repeat(i + 1)}
            </span>
            {name}
            <small>
              {SIZES[i]}×{SIZES[i]} · {FLEETS[i].length} <Anchor size={13} />
            </small>
          </button>
        ))}
      </div>
      <div className='bs-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.battleship.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.battleship.cancel')}
            </button>
            <button
              type='button'
              className='bs-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.battleship.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.battleship.resume')}
              </button>
            )}
            <button
              type='button'
              className='bs-primary'
              disabled={!ready || busy}
              onClick={() => begin(false)}
            >
              <Play size={16} fill='currentColor' />
              {busy
                ? t('games.battleship.loading')
                : t('games.battleship.start')}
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

function Counter({ label, value, target }) {
  return (
    <span
      role='img'
      aria-label={label}
      title={label}
      className={
        'bs-counter ' +
        (value === target ? 'is-met' : value > target ? 'is-over' : '')
      }
    >
      <span>
        {value}/{target}
      </span>
    </span>
  );
}

// The viewport slices columns only. Every command, ref and label uses the
// original board index, including when an arrow crosses a slice boundary.
function Board({ puzzle, marks, stats, locked, apply, undo }) {
  const { t } = useTranslation();
  const { size: n } = puzzle;
  const { rows, cols, shapes, fixed, conflicts } = stats;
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
              ((node.getBoundingClientRect?.().width ?? node.clientWidth) -
                36) /
                44,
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
    const next = Math.max(0, Math.min(n - visible, from + step * visible));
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
      if (r >= 0 && c >= 0 && r < n && c < n) {
        focusNext.current = 'arrow';
        select(r * n + c);
      }
    } else if (lower === 'z' && !e.shiftKey) undo();
    else if (lower === 'x' || key === ' ' || key === 'Enter') {
      if (!e.repeat) apply(i, lower === 'x' ? true : undefined);
    } else return;
    e.preventDefault();
  };

  const rowLabels = rows.map((value, i) =>
    t('games.battleship.row', {
      index: i + 1,
      value,
      target: puzzle.row_clues[i],
    }),
  );
  const colLabels = cols.map((value, i) =>
    t('games.battleship.column', {
      index: i + 1,
      value,
      target: puzzle.col_clues[i],
    }),
  );
  const labels = {
    water: t('games.battleship.water'),
    sub: t('games.battleship.sub'),
    mid: t('games.battleship.mid'),
    north: t('games.battleship.north'),
    south: t('games.battleship.south'),
    east: t('games.battleship.east'),
    west: t('games.battleship.west'),
    empty: t('games.battleship.empty'),
  };
  return (
    <div className='bs-field' ref={field}>
      {visible < n && (
        <div className='bs-nav'>
          <button
            type='button'
            aria-label={t('games.battleship.left')}
            disabled={!from}
            onClick={() => page(-1)}
          >
            <ChevronLeft />
          </button>
          <div className='bs-overview' aria-hidden='true'>
            {marks.map((m, i) => (
              <span
                key={i}
                data-inside={i % n >= from && i % n < end}
                data-ship={m === 1}
                data-error={conflicts.has(i)}
              />
            ))}
          </div>
          <span role='status'>
            {t('games.battleship.range', { from: from + 1, to: end })}
          </span>
          <button
            type='button'
            aria-label={t('games.battleship.right')}
            disabled={end === n}
            onClick={() => page(1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
      <div
        className='bs-board'
        role='group'
        aria-label={t('games.battleship.board')}
        style={{ '--visible': visible }}
      >
        <RadarIcon size={20} aria-hidden='true' />
        {cols.slice(from, end).map((value, j) => (
          <Counter
            key={from + j}
            label={colLabels[j + from]}
            value={value}
            target={puzzle.col_clues[j + from]}
          />
        ))}
        {rows.map((value, r) => (
          <React.Fragment key={'r' + r}>
            <Counter
              value={value}
              target={puzzle.row_clues[r]}
              label={rowLabels[r]}
            />
            {cols.slice(from, end).map((_, j) => {
              const c = j + from,
                i = r * n + c;
              const type = fixed[i] || (marks[i] === 0 ? 'empty' : shapes[i]);
              const axis =
                marks[i - n] === 1 || marks[i + n] === 1
                  ? 'vertical'
                  : (c > 0 && marks[i - 1] === 1) ||
                      (c < n - 1 && marks[i + 1] === 1)
                    ? 'horizontal'
                    : '';
              const label = t('games.battleship.cell', {
                row: r + 1,
                col: c + 1,
                mark: labels[type],
              });
              return (
                <button
                  key={c}
                  type='button'
                  data-cell={i}
                  className='bs-cell'
                  data-fixed={fixed[i]}
                  data-type={type}
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  aria-label={[
                    label,
                    fixed[i] && t('games.battleship.fixed'),
                    rowLabels[r],
                    colLabels[c],
                  ]
                    .filter(Boolean)
                    .join(', ')}
                  aria-pressed={marks[i] === 1}
                  aria-disabled={!!fixed[i] || locked}
                  aria-invalid={conflicts.has(i)}
                  tabIndex={selected === i ? 0 : -1}
                  disabled={locked}
                  onFocus={() => select(i)}
                  onClick={() => {
                    select(i);
                    apply(i);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (locked) return;
                    e.currentTarget?.focus({ preventScroll: true });
                    select(i);
                    apply(i, true);
                  }}
                  onKeyDown={(e) => keyDown(e, i)}
                >
                  {type !== 'empty' && <Hull type={type} axis={axis} />}
                  {fixed[i] && <LockKeyhole size={11} aria-hidden='true' />}
                </button>
              );
            })}
          </React.Fragment>
        ))}
      </div>
      <div className='bs-legend'>
        <LockKeyhole size={13} />
        {t('games.battleship.fixed')}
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
  const { session_id: id, size: n } = puzzle;
  const [history, setHistory] = useState(() => [restoreMarks(puzzle, saved)]);
  const marks = history.at(-1);
  const base = useMemo(() => initialMarks(puzzle), [puzzle]);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const mounted = useMounted();
  const sending = useRef(false);
  const editing = useRef(false);
  const locked = !!result || busy || retry;
  const { grid, stats, filled } = useMemo(() => {
    const grid = puzzle.row_clues.map((_, r) =>
      puzzle.col_clues.map((_, c) => Number(marks[r * n + c] === 1)),
    );
    const stats = analyze(puzzle, grid, marks);
    return { grid, stats, filled: fillWater(puzzle, marks, stats) };
  }, [marks, puzzle]);
  useLayoutEffect(() => {
    editing.current = false;
  }, [history]);
  useEffect(() => {
    if (!result) onProgress?.(id, marks);
  }, [id, marks, onProgress, result]);

  const edit = (update, water = false) => {
    if (locked || sending.current) return;
    editing.current = true;
    setHistory((past) => [...past.slice(-100), update(past.at(-1))]);
    setError('');
    onEdit?.(water);
  };
  const apply = (i, water = false) => {
    if (stats.fixed[i] || (water && marks[i] === -1)) return;
    edit((current) => {
      const next = [...current];
      next[i] = water || current[i] === 1 ? -1 : current[i] + 1;
      return next;
    }, water);
  };
  const undo = () => {
    if (locked || sending.current) return;
    if (history.length > 1) editing.current = true;
    setHistory((past) => (past.length > 1 ? past.slice(0, -1) : past));
    setError('');
  };
  const finish = async () => {
    if (sending.current || editing.current || busy || result || !stats.solved)
      return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await onFinish({ session_id: id, grid });
      if (!mounted.current) return;
      if (
        response.data?.session_id === id &&
        response.data.score === puzzle.level
      ) {
        setResult(response.data);
      } else {
        setRetry(!!(response.network || response.limited || response.data));
        setError(response.error || t('games.battleship.retry'));
      }
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.battleship.retry'));
      }
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  const { violations } = stats;
  return (
    <section className='bs-stage bs-play' style={{ '--n': n }}>
      <header className='bs-stats'>
        <button
          type='button'
          aria-label={t('games.battleship.change')}
          disabled={busy || !!result}
          onClick={() => {
            if (!sending.current) onLeave();
          }}
        >
          <ChevronLeft size={18} />
          {name} · {n}×{n}
        </button>
        <strong role='status'>
          <Anchor size={16} /> {stats.count}/{stats.total}
        </strong>
      </header>
      <Fleet stats={stats} />
      <Board
        puzzle={puzzle}
        marks={marks}
        stats={stats}
        locked={locked}
        apply={apply}
        undo={undo}
      />
      {result ? (
        <div className='bs-result' role='status'>
          <strong>
            <Check />
            {t('games.battleship.solved')}
          </strong>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
          <button className='bs-primary' type='button' onClick={onLeave}>
            {t('games.battleship.again')}
          </button>
        </div>
      ) : (
        <>
          <div className='bs-tools'>
            <button
              type='button'
              disabled={locked || !filled.some((m, i) => m !== marks[i])}
              onClick={() => edit(() => filled, true)}
            >
              <Waves size={18} />
              {t('games.battleship.fill')}
            </button>
            <button
              type='button'
              disabled={locked || history.length === 1}
              onClick={undo}
            >
              <Undo2 size={18} />
              {t('games.battleship.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !marks.some((v, i) => v !== base[i])}
              onClick={() => edit(() => base)}
            >
              <RotateCcw size={17} />
              {t('games.battleship.reset')}
            </button>
          </div>
          {stats.solved ? (
            <button
              type='button'
              className='bs-primary'
              disabled={busy}
              onClick={finish}
            >
              <Check size={18} />
              {busy
                ? t('games.battleship.submitting')
                : retry
                  ? t('games.battleship.retry')
                  : t('games.battleship.finish')}
            </button>
          ) : violations.size ? (
            <p role='alert'>
              {violations.has('touch')
                ? t('games.battleship.touchConflict')
                : violations.has('long')
                  ? t('games.battleship.longConflict')
                  : violations.has('hint')
                    ? t('games.battleship.hintConflict')
                    : violations.has('over')
                      ? t('games.battleship.overConflict')
                      : t('games.battleship.fleetConflict')}
            </p>
          ) : (
            <p role='status'>{t('games.battleship.cycle')}</p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}

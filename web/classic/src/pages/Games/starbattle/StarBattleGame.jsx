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
  Pencil,
  Play,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import { analyze, SIZES, TARGETS, validMarks, validSession } from './engine';
import { useMounted } from './useStarBattleStorage';

function GoldStar({ x, y, size }) {
  return (
    <svg
      aria-hidden='true'
      className='sb-star'
      viewBox='0 0 40 40'
      x={x}
      y={y}
      width={size}
      height={size}
    >
      <path
        d='M20 2 26 13.6 39 16l-9.5 9.2 2 13L20 32l-11.6 6.2 2.1-13L1 16l13-2.4Z'
        fill='#de7221'
      />
      <path
        d='M20 1 26 13l13 1.7-9.7 9.1 2.5 12.9L20 30.4 8.2 36.7l2.5-12.9L1 14.7 14 13Z'
        fill='#ffcc43'
        stroke='#fff1aa'
        strokeLinejoin='round'
      />
      <path d='M20 1v19L1 14.7 14 13Z' fill='#fff9bd' />
      <path d='M20 20 26 13l13 1.7-9.7 9.1 2.5 12.9Z' fill='#ffad29' />
      <path d='M20 20v10.4L8.2 36.7Z' fill='#ff9b2f' />
      <path d='m20 20 11.8 16.7L20 30.4Z' fill='#ffe985' />
      <path d='M20 20 10.7 23.8 1 14.7Z' fill='#ffe065' />
    </svg>
  );
}

function Constellation() {
  return (
    <svg
      className='sb-art'
      viewBox='0 0 360 158'
      fill='none'
      aria-hidden='true'
    >
      <g stroke='#a8bcff' strokeOpacity='.48'>
        <ellipse
          cx='180'
          cy='79'
          rx='122'
          ry='41'
          transform='rotate(-17 180 79)'
        />
        <ellipse
          cx='180'
          cy='79'
          rx='142'
          ry='52'
          strokeDasharray='2 5'
          transform='rotate(-17 180 79)'
        />
        <circle cx='180' cy='79' r='74' strokeDasharray='3 7' />
        <path d='m12 74 37-25 27 14 31-41 59 55 77 25 44-44 29 15 29-23' />
        <path d='M66 114 109 128 166 77 234 15 287 58' strokeDasharray='3 4' />
      </g>
      <g fill='#dafaff'>
        {[
          [12, 74],
          [49, 49],
          [76, 63],
          [107, 22],
          [287, 58],
          [316, 73],
          [345, 50],
          [109, 128],
          [234, 15],
          [66, 114],
        ].map(([x, y], i) => (
          <circle key={x} cx={x} cy={y} r={i % 2 ? 3 : 1.8} />
        ))}
        <path d='m92 81 3 10 10 3-10 3-3 10-3-10-10-3 10-3Zm171-56 2 7 7 2-7 2-2 7-2-7-7-2 7-2Z' />
        <circle cx='228' cy='56' r='2' />
        <circle cx='304' cy='99' r='2' />
      </g>
      <GoldStar x={116} y={25} size={99} />
      <GoldStar x={214} y={73} size={56} />
      <path
        d='M75 120C111 141 272 90 295 50'
        stroke='#a2f5ff'
        strokeWidth='2'
        strokeLinecap='round'
      />
      <path
        d='m122 26 2.6 9.4L134 38l-9.4 2.6L122 50l-2.6-9.4L110 38l9.4-2.6Zm76 90 1.8 6.2L206 124l-6.2 1.8L198 132l-1.8-6.2L190 124l6.2-1.8Z'
        fill='#fff7c4'
      />
    </svg>
  );
}

export default function StarBattleGame({
  ready,
  verification,
  onStart,
  onResume,
  ...props
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).starbattle, [t]);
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
        setError(response.error || t('games.starbattle.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.starbattle.invalid'));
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
    <section className='sb-stage sb-intro'>
      <Constellation />
      <h1>{t('games.starbattle.name')}</h1>
      <p>{t('games.starbattle.description')}</p>
      <div
        className='sb-levels'
        role='group'
        aria-label={t('games.starbattle.change')}
      >
        {names.map((name, i) => (
          <button
            key={i}
            type='button'
            disabled={busy || confirm}
            aria-pressed={level === i + 1}
            onClick={() => setLevel(i + 1)}
          >
            <span aria-hidden='true'>{'★'.repeat(TARGETS[i])}</span>
            {name}
            <small>
              {SIZES[i]}×{SIZES[i]} · {TARGETS[i]}★
            </small>
          </button>
        ))}
      </div>
      <div className='sb-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.starbattle.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.starbattle.cancel')}
            </button>
            <button
              type='button'
              className='sb-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.starbattle.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.starbattle.resume')}
              </button>
            )}
            <button
              type='button'
              className='sb-primary'
              disabled={!ready || busy}
              onClick={() => begin(false)}
            >
              <Play size={16} fill='currentColor' />
              {busy
                ? t('games.starbattle.loading')
                : t('games.starbattle.start')}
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

function Counter({ label, value, target, zone }) {
  return (
    <span
      role='img'
      aria-label={label}
      title={label}
      data-zone={zone}
      className={
        'sb-counter ' +
        (value === target ? 'is-met' : value > target ? 'is-over' : '')
      }
    >
      {zone !== undefined && <b>{zone + 1}</b>}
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
  const { size: n, stars_per_unit: k, regions } = puzzle;
  const { rows, cols, zones, conflicts } = stats;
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
      if (regions[r]?.[c] !== undefined) {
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
    t('games.starbattle.row', { index: i + 1, value, target: k }),
  );
  const colLabels = cols.map((value, i) =>
    t('games.starbattle.column', { index: i + 1, value, target: k }),
  );
  const zoneLabels = zones.map((value, i) =>
    t('games.starbattle.region', { index: i + 1, value, target: k }),
  );
  const labels = [
    t('games.starbattle.excluded'),
    t('games.starbattle.empty'),
    t('games.starbattle.star'),
  ];
  return (
    <div className='sb-field' ref={field}>
      {visible < n && (
        <div className='sb-nav'>
          <button
            type='button'
            aria-label={t('games.starbattle.left')}
            disabled={!from}
            onClick={() => page(-1)}
          >
            <ChevronLeft />
          </button>
          <div className='sb-overview' aria-hidden='true'>
            {regions.flat().map((id, i) => (
              <span
                key={i}
                data-zone={id}
                data-inside={i % n >= from && i % n < end}
                data-error={conflicts.has(i)}
              >
                {marks[i] === 1 ? '★' : marks[i] === -1 ? '×' : ''}
              </span>
            ))}
          </div>
          <span role='status'>
            {t('games.starbattle.range', { from: from + 1, to: end })}
          </span>
          <button
            type='button'
            aria-label={t('games.starbattle.right')}
            disabled={end === n}
            onClick={() => page(1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
      <div
        className='sb-board'
        role='group'
        aria-label={t('games.starbattle.board')}
        style={{ '--visible': visible }}
      >
        <b className='sb-quota'>{k}★</b>
        {cols.slice(from, end).map((value, j) => (
          <Counter
            key={j + from}
            label={colLabels[j + from]}
            value={value}
            target={k}
          />
        ))}
        {regions.map((row, r) => (
          <React.Fragment key={'r' + r}>
            <Counter value={rows[r]} target={k} label={rowLabels[r]} />
            {row.slice(from, end).map((id, j) => {
              const c = j + from,
                i = r * n + c,
                mark = marks[i];
              const invalid = conflicts.has(i);
              return (
                <button
                  key={c}
                  type='button'
                  data-zone={id}
                  data-cell={i}
                  className={[
                    'sb-cell',
                    regions[r - 1]?.[c] !== id && 'wall-top',
                    regions[r + 1]?.[c] !== id && 'wall-bottom',
                    row[c - 1] !== id && 'wall-left',
                    row[c + 1] !== id && 'wall-right',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  aria-label={[
                    t('games.starbattle.cell', {
                      row: r + 1,
                      col: c + 1,
                      mark: labels[mark + 1],
                    }),
                    rowLabels[r],
                    colLabels[c],
                    zoneLabels[id],
                  ].join(', ')}
                  aria-pressed={mark === 1}
                  aria-invalid={invalid}
                  tabIndex={selected === i ? 0 : -1}
                  disabled={locked}
                  onFocus={() => select(i)}
                  onClick={() => {
                    select(i);
                    apply(i);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    select(i);
                    apply(i, true);
                  }}
                  onKeyDown={(e) => keyDown(e, i)}
                >
                  <small aria-hidden='true'>{id + 1}</small>
                  {mark === 1 ? (
                    <GoldStar size='70%' />
                  ) : mark === -1 ? (
                    <span aria-hidden='true'>×</span>
                  ) : null}
                </button>
              );
            })}
          </React.Fragment>
        ))}
      </div>
      <div className='sb-regions'>
        {zones.map((value, id) => (
          <Counter
            key={id}
            zone={id}
            label={zoneLabels[id]}
            value={value}
            target={k}
          />
        ))}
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
  const { session_id: id, size: n, stars_per_unit: k } = puzzle;
  const [history, setHistory] = useState(() => [
    validMarks(saved, n) ? saved : Array(n * n).fill(0),
  ]);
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
  const { grid, stats } = useMemo(() => {
    const grid = puzzle.regions.map((row, r) =>
      row.map((_, c) => Number(marks[r * n + c] === 1)),
    );
    return { grid, stats: analyze(puzzle, grid) };
  }, [marks, puzzle]);
  useLayoutEffect(() => {
    editing.current = false;
  }, [history]);
  useEffect(() => {
    if (!result) onProgress?.(id, marks);
  }, [id, marks, onProgress, result]);

  const apply = (i, mark = pen) => {
    if (locked || sending.current) return;
    editing.current = true;
    setHistory((past) => {
      const next = [...past.at(-1)];
      if (i === null) next.fill(0);
      else if (mark) next[i] = next[i] === -1 ? 0 : -1;
      else next[i] = next[i] === 1 ? -1 : next[i] + 1;
      return [...past.slice(-100), next];
    });
    setError('');
    onEdit?.(mark);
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
        setError(response.error || t('games.starbattle.retry'));
      }
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.starbattle.retry'));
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
    <section className='sb-stage sb-play' style={{ '--n': n }}>
      <header className='sb-stats'>
        <button
          type='button'
          aria-label={t('games.starbattle.change')}
          disabled={busy || !!result}
          onClick={() => {
            if (!sending.current) onLeave();
          }}
        >
          <ChevronLeft size={18} />
          {name} · {n}×{n}
        </button>
        <strong role='status'>
          ★ {stats.count}/{n * k}
        </strong>
      </header>
      <Board
        puzzle={puzzle}
        marks={marks}
        stats={stats}
        locked={locked}
        apply={apply}
        undo={undo}
      />
      {result ? (
        <div className='sb-result' role='status'>
          <strong>
            <Check />
            {t('games.starbattle.solved')}
          </strong>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
          <button className='sb-primary' type='button' onClick={onLeave}>
            {t('games.starbattle.again')}
          </button>
        </div>
      ) : (
        <>
          <div className='sb-tools'>
            <button
              type='button'
              disabled={locked}
              aria-pressed={pen}
              onClick={() => setPen(!pen)}
            >
              <Pencil size={17} />
              {t('games.starbattle.pen')}
            </button>
            <button
              type='button'
              disabled={locked || history.length === 1}
              onClick={undo}
            >
              <Undo2 size={18} />
              {t('games.starbattle.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !marks.some(Boolean)}
              onClick={() => apply(null)}
            >
              <RotateCcw size={17} />
              {t('games.starbattle.reset')}
            </button>
          </div>
          {stats.solved ? (
            <button
              type='button'
              className='sb-primary'
              disabled={busy}
              onClick={finish}
            >
              <Check size={18} />
              {busy
                ? t('games.starbattle.submitting')
                : retry
                  ? t('games.starbattle.retry')
                  : t('games.starbattle.finish')}
            </button>
          ) : violations.size ? (
            <p role='alert'>
              {violations.has('touch') && t('games.starbattle.touchConflict')}{' '}
              {violations.size > Number(violations.has('touch')) &&
                t('games.starbattle.overConflict')}
            </p>
          ) : (
            <p role='status'>
              {pen
                ? t('games.starbattle.penHint')
                : t('games.starbattle.cycle')}
            </p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}

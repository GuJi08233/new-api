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
  CircleDot,
  Minus,
  Play,
  RotateCcw,
  Star,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import { useMounted } from '../common/usePuzzleStorage';
import {
  analyze,
  SIZES,
  edgesFor,
  initialMarks,
  restoreMarks,
  validSession,
} from './engine';

function StarChart() {
  const id = React.useId();
  return (
    <svg
      className='gx-chart'
      viewBox='0 0 440 200'
      fill='none'
      aria-hidden='true'
    >
      <defs>
        <radialGradient id={id + 'dust'}>
          <stop stopColor='#fff4ca' />
          <stop offset='.12' stopColor='#ffb479' />
          <stop offset='.36' stopColor='#fe81bc' stopOpacity='.55' />
          <stop offset='.7' stopColor='#785dfa' stopOpacity='.38' />
          <stop offset='1' stopColor='#554ddb' stopOpacity='0' />
        </radialGradient>
        <linearGradient id={id + 'spiral'} x1='0' x2='1' y2='.3'>
          <stop stopColor='#6f81ff' stopOpacity='.1' />
          <stop offset='.3' stopColor='#6ecaff' />
          <stop offset='.72' stopColor='#c595ff' />
          <stop offset='1' stopColor='#ffdda1' />
        </linearGradient>
        <path id={id + 'star'} d='M0-10Q1-1 8 0Q1 1 0 10Q-1 1-8 0Q-1-1 0-10Z' />
      </defs>
      <g transform='translate(220 100)'>
        <g stroke='#9cafff' opacity='.36'>
          <circle r='87' strokeDasharray='1 5' strokeWidth='4' />
          <circle r='81' />
          <path
            d='M-205 0h410M0-100v200M-100-62 100 62'
            strokeDasharray='2 5'
          />
          <ellipse rx='180' ry='45' transform='rotate(-16)' />
        </g>
        <g transform='rotate(-19)'>
          <ellipse rx='180' ry='82' fill={`url(#${id}dust)`} />
          {[0, 180].map((turn) => (
            <g key={turn} transform={`rotate(${turn})`}>
              <path
                d='M-151 24C-168-39-19-78 66-41C119-18 80 23 1 2C83 7 58-34-14-32C-94-30-143-6-151 24Z'
                fill={`url(#${id}spiral)`}
                opacity='.84'
              />
              <path
                d='M-167 12C-127-71 57-80 98-29C121 2 70 30 25 21'
                stroke={`url(#${id}spiral)`}
                strokeWidth='2'
                strokeLinecap='round'
                strokeDasharray='.2 5'
              />
              <path
                d='M-117 6C-82-35 51-28 18-9M-147-8C-111-40-18-59 48-39'
                stroke='#fbe1ff'
                opacity='.7'
              />
              <path
                d='M-94-19Q-59-40-20-34L-42-5Z'
                stroke='#e5efff'
                strokeWidth='.7'
              />
              <circle cx='-94' cy='-19' r='3' fill='#c2faff' />
              <circle cx='-20' cy='-34' r='2.5' fill='#fff' />
              <circle cx='-42' cy='-5' r='2' fill='#fff' />
            </g>
          ))}
        </g>
        <circle r='35' fill={`url(#${id}dust)`} />
        <circle r='17' stroke='#fff1aa' strokeWidth='1.5' />
        <use href={'#' + id + 'star'} transform='scale(3.4)' fill='#fff9c8' />
        {[
          [148, 24],
          [-153, -42],
          [114, -77],
          [-102, 62],
          [185, -16],
          [-181, 22],
        ].map(([x, y], i) => (
          <use
            key={x}
            href={'#' + id + 'star'}
            x={x}
            y={y}
            fill={i % 2 ? '#91f5ff' : '#ffce8a'}
          />
        ))}
      </g>
    </svg>
  );
}

export default function GalaxiesGame({
  ready,
  verification,
  onStart,
  onResume,
  ...props
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).galaxies, [t]);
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
        setError(response.error || t('games.galaxies.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.galaxies.invalid'));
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
    <section className='gx-stage gx-intro'>
      <StarChart />
      <h1>{t('games.galaxies.name')}</h1>
      <p>{t('games.galaxies.description')}</p>
      <div
        className='gx-levels'
        role='group'
        aria-label={t('games.galaxies.change')}
      >
        {names.map((name, i) => (
          <button
            key={i}
            type='button'
            disabled={busy || confirm}
            aria-pressed={level === i + 1}
            onClick={() => setLevel(i + 1)}
          >
            <span className='gx-rank' aria-hidden='true'>
              {'✦'.repeat(i + 1)}
            </span>
            {name}
            <small>
              {SIZES[i]} × {SIZES[i]}
            </small>
          </button>
        ))}
      </div>
      <div className='gx-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.galaxies.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.galaxies.cancel')}
            </button>
            <button
              type='button'
              className='gx-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.galaxies.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.galaxies.resume')}
              </button>
            )}
            <button
              type='button'
              className='gx-primary'
              disabled={!ready || busy}
              onClick={() => begin(false)}
            >
              <Play size={16} fill='currentColor' />
              {busy ? t('games.galaxies.loading') : t('games.galaxies.start')}
            </button>
          </>
        )}
      </div>
      {verification}
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

function edgeIndex(n, r, c, vertical) {
  return vertical ? r * (n - 1) + c : n * (n - 1) + r * n + c;
}

const arrows = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

function Overview({ puzzle, stats, edges, marks, first, visible }) {
  const n = puzzle.size;
  return (
    <svg
      className='gx-overview'
      viewBox={`0 0 ${n * 12} ${n * 12}`}
      aria-hidden='true'
    >
      {stats.cells.map((cell, i) => (
        <rect
          key={i}
          x={(i % n) * 12}
          y={Math.floor(i / n) * 12}
          width='12'
          height='12'
          fill={cell.status === 'lit' ? '#966741' : '#323153'}
        />
      ))}
      {edges.map(
        ({ i, r, c, vertical }) =>
          marks[i] === 1 && (
            <path
              key={i}
              stroke='#c2f6ff'
              strokeWidth='1.5'
              d={
                vertical
                  ? `M${12 * (c + 1)} ${12 * r}v12`
                  : `M${12 * c} ${12 * (r + 1)}h12`
              }
            />
          ),
      )}
      {puzzle.centers.map(([y, x], i) => (
        <circle
          key={i}
          cx={6 * (x + 1)}
          cy={6 * (y + 1)}
          r='2.2'
          fill='#ffda87'
        />
      ))}
      <rect
        x={first * 12 + 1}
        y='1'
        width={visible * 12 - 2}
        height={n * 12 - 2}
        fill='#92caff22'
        stroke='#95f5ff'
        strokeWidth='2'
      />
    </svg>
  );
}

function Board({ puzzle, marks, stats, locked, tool, apply, undo }) {
  const { t } = useTranslation();
  const n = puzzle.size;
  const edges = useMemo(() => edgesFor(puzzle), [puzzle]);
  const field = useRef(null),
    board = useRef(null),
    buttons = useRef([]);
  const drag = useRef(null),
    focusNext = useRef('initial');
  const [width, setWidth] = useState(n * 72);
  const [selected, select] = useState(0);
  const [start, setStart] = useState(0);
  const visible = Math.max(2, Math.min(n, Math.floor(width / 64)));
  const unit = Math.max(64, Math.min(78, Math.floor(width / visible)));
  const edge = edges[selected];
  const first = Math.max(
    0,
    edge.c + Number(edge.vertical) + 1 - visible,
    Math.min(edge.c, start, n - visible),
  );
  const end = first + visible;
  useLayoutEffect(() => {
    const node = field.current;
    if (!node) return;
    const measure = () => {
      const w = node.clientWidth;
      if (w) setWidth(w);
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
    if (!focusNext.current) return;
    const target = buttons.current[selected];
    target?.focus({ preventScroll: true });
    if (focusNext.current === 'arrow')
      target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    focusNext.current = false;
  }, [selected, first]);

  const move = (r, c, vertical, from = first) => {
    if (
      r < 0 ||
      c < 0 ||
      r >= n - Number(!vertical) ||
      c >= n - Number(vertical)
    )
      return;
    const i = edgeIndex(n, r, c, vertical);
    // Paging can keep the selected boundary in the overlapping column.
    // Focus only after the new slice commits so onFocus sees its origin.
    focusNext.current = from === first ? 'arrow' : 'page';
    setStart(from);
    select(i);
  };
  const page = (step) => {
    const next = Math.max(
      0,
      Math.min(n - visible, first + step * (visible - 1)),
    );
    move(
      edge.r,
      Math.min(
        next + visible - 1 - Number(edge.vertical),
        Math.max(next, edge.c),
      ),
      edge.vertical,
      next,
    );
  };
  const keyDown = (event, { r, c, vertical, i, fixed }) => {
    if (locked || event.altKey || event.isComposing) return;
    const { key } = event,
      lower = key.toLowerCase();
    if ((event.metaKey || event.ctrlKey) && lower !== 'z') return;
    if (Object.hasOwn(arrows, key)) {
      const [dy, dx] = arrows[key];
      move(r + dy, c + dx, vertical);
    } else if (lower === 'r') {
      if (!event.repeat)
        move(
          Math.min(r, n - 1 - Number(vertical)),
          Math.min(c, n - 1 - Number(!vertical)),
          !vertical,
        );
    } else if (lower === 'z' && !event.shiftKey) undo();
    else if (key === ' ' || key === 'Enter' || lower === 'x') {
      if (!event.repeat && !fixed) apply(i, lower === 'x' ? -1 : tool);
    } else return;
    event.preventDefault();
  };

  const beginStroke = (event, { i, fixed }) => {
    if (locked || fixed || event.button !== 0 || event.isPrimary === false)
      return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointer: event.pointerId,
      value: marks[i] === tool ? 0 : tool,
      last: i,
      x: event.clientX,
      y: event.clientY,
      rect: board.current.getBoundingClientRect(),
    };
    apply(i, tool);
  };
  const paint = (event) => {
    const stroke = drag.current;
    if (!stroke || stroke.pointer !== event.pointerId || locked) return;
    // Sample the actual segment, including skipped edges on fast strokes.
    // Ignore ambiguous points right at grid intersections.
    const dx = event.clientX - stroke.x,
      dy = event.clientY - stroke.y;
    const steps = Math.min(64, Math.ceil((Math.hypot(dx, dy) * 4) / unit));
    for (let j = 1; j <= steps; j++) {
      const x = (stroke.x + (dx * j) / steps - stroke.rect.left) / unit + first;
      const y = (stroke.y + (dy * j) / steps - stroke.rect.top) / unit;
      if (x < first || x >= end || y < 0 || y >= n) continue;
      const vx = Math.abs(x - Math.round(x)),
        vy = Math.abs(y - Math.round(y));
      if (Math.abs(vx - vy) < 0.13) continue;
      const vertical = vx < vy;
      const c = vertical ? Math.round(x) - 1 : Math.floor(x);
      const r = vertical ? Math.floor(y) : Math.round(y) - 1;
      if (
        c < first ||
        c + Number(vertical) >= end ||
        r < 0 ||
        r + Number(!vertical) >= n
      )
        continue;
      const i = edgeIndex(n, r, c, vertical);
      if (stroke.last === i || edges[i].fixed) continue;
      stroke.last = i;
      apply(i, stroke.value, true);
    }
    stroke.x = event.clientX;
    stroke.y = event.clientY;
  };
  const stop = (event) => {
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  };

  const labels = [t('games.galaxies.open'), t('games.galaxies.wall')];
  const stars = puzzle.centers
    .map(([y, x]) => [y / 2 + 1, x / 2 + 1].join(', '))
    .join(' · ');
  return (
    <div ref={field} className='gx-field'>
      {visible < n && (
        <div className='gx-nav'>
          <button
            type='button'
            disabled={!first}
            aria-label={t('games.galaxies.left')}
            onClick={() => page(-1)}
          >
            <ChevronLeft size={18} />
          </button>
          <Overview {...{ puzzle, stats, marks, edges, first, visible }} />
          <span role='status'>
            {t('games.galaxies.range', {
              first: first + 1,
              last: end,
              total: n,
            })}
          </span>
          <button
            type='button'
            disabled={end === n}
            aria-label={t('games.galaxies.right')}
            onClick={() => page(1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
      <div
        ref={board}
        className='gx-board'
        role='group'
        aria-label={t('games.galaxies.board', { stars })}
        style={{
          '--unit': unit + 'px',
          width: unit * visible,
          height: unit * n,
        }}
        onPointerMove={paint}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
      >
        {stats.cells.map(({ status, owner }, i) => {
          const c = i % n;
          if (c < first || c >= end) return null;
          return (
            <div
              key={i}
              data-status={status}
              className='gx-cell'
              aria-hidden='true'
              style={{
                left: (c - first) * unit,
                top: Math.floor(i / n) * unit,
                '--tone': (owner * 37) % 50,
              }}
            />
          );
        })}
        {edges.map((e) => {
          const { i, r, c, vertical, fixed } = e;
          if (c < first || c + Number(vertical) >= end) return null;
          const mark = fixed
            ? t('games.galaxies.fixed')
            : marks[i] === -1
              ? t('games.galaxies.dot')
              : labels[marks[i]];
          const position = { row: r + 1, col: c + 1, mark };
          return (
            <button
              type='button'
              key={'e' + i}
              className='gx-edge'
              ref={(node) => {
                buttons.current[i] = node;
              }}
              data-edge={i}
              data-vertical={vertical}
              data-mark={marks[i]}
              data-fixed={fixed}
              aria-disabled={fixed || locked}
              disabled={locked}
              aria-pressed={marks[i] !== 0}
              tabIndex={selected === i ? 0 : -1}
              aria-label={
                vertical
                  ? t('games.galaxies.vertical', position)
                  : t('games.galaxies.horizontal', position)
              }
              style={{
                left: (c - first + (vertical ? 1 : 0.5)) * unit,
                top: (r + (vertical ? 0.5 : 1)) * unit,
              }}
              onFocus={() => {
                setStart(first);
                select(i);
              }}
              onKeyDown={(event) => keyDown(event, e)}
              onPointerDown={(event) => beginStroke(event, e)}
              onClick={(event) => {
                if (!fixed && !event?.detail) apply(i, tool);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                if (!locked && !fixed && !drag.current) {
                  event.currentTarget?.focus({ preventScroll: true });
                  apply(i, -1);
                }
              }}
            >
              <i />
            </button>
          );
        })}
        {puzzle.centers.map(([y, x], k) => {
          const col = (x + 1) / 2;
          if (col < first || col > end) return null;
          const cell = Math.floor(y / 2) * n + Math.floor(x / 2);
          return (
            <span
              key={'s' + k}
              className='gx-star'
              data-lit={stats.cells[cell].status === 'lit'}
              aria-hidden='true'
              style={{ left: (col - first) * unit, top: ((y + 1) * unit) / 2 }}
            />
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
  const [history, setHistory] = useState(() => [restoreMarks(puzzle, saved)]);
  const marks = history.at(-1);
  const stats = useMemo(() => analyze(puzzle, marks), [puzzle, marks]);
  const [tool, setTool] = useState(1);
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

  const apply = (i, value, extend = false) => {
    if (locked || sending.current) return;
    editing.current = true;
    setError('');
    if (!extend) onEdit?.(value === -1);
    setHistory((past) => {
      const next = [...past.at(-1)];
      if (i === null) next.fill(0);
      else next[i] = !extend && next[i] === value ? 0 : value;
      return [...past.slice(-100, extend ? -1 : undefined), next];
    });
  };
  const undo = () => {
    if (locked || sending.current || history.length === 1) return;
    editing.current = true;
    setError('');
    setHistory((past) => (past.length > 1 ? past.slice(0, -1) : past));
  };
  const finish = async () => {
    if (sending.current || editing.current || busy || result || !stats.solved)
      return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await onFinish(
        {
          session_id: id,
          regions: stats.regions,
        },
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
        setError(response.error || t('games.galaxies.retry'));
      }
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.galaxies.retry'));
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
    <section className='gx-stage gx-play'>
      <header className='gx-stats'>
        <button
          type='button'
          disabled={busy || !!result}
          aria-label={t('games.galaxies.change')}
          onClick={() => {
            if (!sending.current) onLeave();
          }}
        >
          <ChevronLeft size={17} />
          {name} · {puzzle.size}×{puzzle.size}
        </button>
        <strong role='status'>
          <Star size={16} fill='currentColor' />
          {t('games.galaxies.lit', {
            count: stats.lit,
            total: puzzle.centers.length,
          })}
        </strong>
      </header>
      <Board {...{ puzzle, marks, stats, locked, tool, apply, undo }} />
      {result ? (
        <div className='gx-result' role='status'>
          <strong>
            <Check size={20} />
            {t('games.galaxies.solved')}
          </strong>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
          <button type='button' className='gx-primary' onClick={onLeave}>
            {t('games.galaxies.again')}
          </button>
        </div>
      ) : (
        <>
          <div className='gx-tools'>
            <button
              type='button'
              disabled={locked}
              aria-pressed={tool === 1}
              onClick={() => setTool(1)}
            >
              <Minus size={18} />
              {t('games.galaxies.wall')}
            </button>
            <button
              type='button'
              disabled={locked}
              aria-pressed={tool === -1}
              onClick={() => setTool(-1)}
            >
              <CircleDot size={16} />
              {t('games.galaxies.dot')}
            </button>
            <button
              type='button'
              disabled={locked || history.length === 1}
              onClick={undo}
            >
              <Undo2 size={17} />
              {t('games.galaxies.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !marks.some(Boolean)}
              onClick={() => apply(null, 0)}
            >
              <RotateCcw size={16} />
              {t('games.galaxies.reset')}
            </button>
          </div>
          {stats.solved ? (
            <button
              type='button'
              className='gx-primary'
              disabled={busy}
              onClick={finish}
            >
              <Check size={18} />
              {busy
                ? t('games.galaxies.submitting')
                : retry
                  ? t('games.galaxies.retry')
                  : t('games.galaxies.finish')}
            </button>
          ) : (
            <div className='gx-feedback' role='status'>
              {violations.has('missing') && (
                <p>{t('games.galaxies.missing')}</p>
              )}
              {violations.has('asymmetric') && (
                <p>{t('games.galaxies.asymmetric')}</p>
              )}
              {violations.has('multiple') && (
                <p>{t('games.galaxies.multiple')}</p>
              )}
            </div>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}

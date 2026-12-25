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
  Droplet,
  Play,
  RotateCcw,
  Undo2,
  Waves,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import { analyze, blank, edit, SIZES, validMarks, validPuzzle } from './engine';
import { useMounted } from './useAquariumDraft';

// A cutaway of three independent tanks. No part of a live round is used here.
function GlassTanks() {
  const id = useId().replace(/:/g, '');
  return (
    <svg
      className='aq-art'
      viewBox='0 0 300 160'
      fill='none'
      aria-hidden='true'
    >
      <defs>
        <linearGradient id={id + 'water'} x2='0' y2='1'>
          <stop stopColor='#70ffed' />
          <stop offset='.3' stopColor='#19c3f8' />
          <stop offset='1' stopColor='#265bdf' />
        </linearGradient>
        <linearGradient id={id + 'glass'} x2='1' y2='1'>
          <stop stopColor='#bcfeff' stopOpacity='.25' />
          <stop offset='.47' stopColor='#548af3' stopOpacity='.08' />
          <stop offset='1' stopColor='#54c8f9' stopOpacity='.25' />
        </linearGradient>
      </defs>
      <g strokeLinecap='round' strokeLinejoin='round'>
        <path
          d='M46 142h208M26 142h10m225 0h12'
          stroke='#4dcbe8'
          strokeOpacity='.55'
          strokeWidth='2'
        />
        <rect
          x='60'
          y='33'
          width='180'
          height='108'
          rx='8'
          fill={`url(#${id}glass)`}
        />
        <g fill={`url(#${id}water)`}>
          <path d='M62 70q12-4 23 0t23 0t22 0v33H94v35H69q-7 0-7-7Z' />
          <path d='M98 106q14-4 24 0t24 0t18 0v32H98Z' />
          <path d='M168 70q12-4 23 0t23 0t24 0v61q0 7-7 7h-63Z' />
        </g>
        <path
          d='M96 34v106m36-106v106m36-106v106m36-106v106M60 69h180M60 105h180'
          stroke='#c3ffff'
          strokeOpacity='.36'
        />
        <g stroke='#a7eeff' strokeWidth='3'>
          <rect x='60' y='33' width='180' height='108' rx='8' />
          <path d='M132 33v72H96v36m72-108v108' />
        </g>
        <g stroke='#fff' strokeWidth='3'>
          <path d='M68 55V44q0-4 4-4h12M231 109v16q0 6-6 6h-5' opacity='.75' />
          <path
            d='M147 9c-2 6-11 13-11 21a11 11 0 1 0 22 0c0-8-8-15-11-21Z'
            transform='translate(3 -5)'
            fill={`url(#${id}water)`}
            stroke='#93fcff'
            strokeWidth='1.5'
          />
          <path d='M144 25q0 4 4 5' />
        </g>
        <g fill='#e2ffff'>
          <circle cx='75' cy='83' r='3.5' />
          <circle cx='82' cy='94' r='2' />
          <circle cx='115' cy='121' r='3' />
          <circle cx='207' cy='87' r='3.5' />
          <circle cx='218' cy='80' r='2' />
          <circle cx='187' cy='116' r='2.5' />
        </g>
        <g stroke='#59e7ec'>
          <circle cx='34' cy='98' r='6' />
          <circle cx='25' cy='79' r='2' />
          <circle cx='272' cy='66' r='4' />
        </g>
        <path
          d='m40 28 2 9 9 2-9 2-2 9-2-9-9-2 9-2Zm219 61 1.8 7.2L268 98l-7.2 1.8L259 107l-1.8-7.2L250 98l7.2-1.8Z'
          fill='#ffdd93'
        />
      </g>
    </svg>
  );
}

export default function AquariumGame({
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
  const names = useMemo(() => getGameLevelNames(t).aquarium, [t]);
  const [difficulty, setDifficulty] = useState(1);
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
      const response = resume ? await onResume() : await onStart(difficulty);
      if (!mounted.current) return;
      const puzzle = response.data;
      if (
        !validPuzzle(puzzle) ||
        !Number.isSafeInteger(puzzle.session_id) ||
        puzzle.session_id <= 0 ||
        (!resume && puzzle.size !== SIZES[difficulty - 1])
      ) {
        setError(response.error || t('games.aquarium.invalid'));
        return;
      }
      onOpen?.(puzzle.session_id);
      setDifficulty(SIZES.indexOf(puzzle.size) + 1);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.aquarium.invalid'));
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
        name={names[difficulty - 1]}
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
    <section className='aq-stage aq-intro'>
      <GlassTanks />
      <h1>{t('games.aquarium.name')}</h1>
      <p>{t('games.aquarium.description')}</p>
      <div
        className='aq-levels'
        role='group'
        aria-label={t('games.aquarium.levelLabel')}
      >
        {names.map((name, i) => (
          <button
            type='button'
            key={name}
            disabled={busy || confirm}
            aria-pressed={difficulty === i + 1}
            onClick={() => setDifficulty(i + 1)}
          >
            <strong>
              {SIZES[i]}×{SIZES[i]}
            </strong>
            {name}
          </button>
        ))}
      </div>
      <div className='aq-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.aquarium.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.aquarium.cancel')}
            </button>
            <button
              type='button'
              className='aq-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.aquarium.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.aquarium.resume')}
              </button>
            )}
            <button
              type='button'
              className='aq-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.aquarium.loading') : t('games.aquarium.start')}
            </button>
          </>
        )}
      </div>
      {verification}
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

function Clue({ axis, label, value, target }) {
  return (
    <span
      role='img'
      aria-label={label}
      title={label}
      className={`aq-clue aq-${axis} ${value === target ? 'is-met' : value > target ? 'is-over' : ''}`}
    >
      <span>{value}/</span>
      <b>{target}</b>
    </span>
  );
}

const arrows = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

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
  const {
    size: n,
    tanks,
    row_clues,
    col_clues,
    session_id: sessionId,
  } = puzzle;
  const [history, setHistory] = useState(() => [
    validMarks(saved, n) ? saved : blank(n),
  ]);
  const marks = history.at(-1);
  const [tool, setTool] = useState('level');
  const [selected, setSelected] = useState(0);
  const cells = useRef([]);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [retry, setRetry] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const mounted = useMounted();
  const editing = useRef(false);
  useLayoutEffect(() => {
    editing.current = false;
  }, [history]);
  const locked = busy || retry || !!result;
  const { grid, rows, cols, waterlines, conflicts, matched, solved } = useMemo(
    () => analyze(puzzle, marks),
    [puzzle, marks],
  );
  useEffect(() => {
    cells.current[0]?.focus({ preventScroll: true });
  }, []);
  const positions = useMemo(
    () =>
      tanks.map((row, r) =>
        row.map((id, c) =>
          t('games.aquarium.cell', { row: r + 1, col: c + 1, tank: id + 1 }),
        ),
      ),
    [tanks, t],
  );
  const rowLabels = rows.map((value, i) =>
    t('games.aquarium.row', { index: i + 1, value, target: row_clues[i] }),
  );
  const columnLabels = cols.map((value, i) =>
    t('games.aquarium.column', { index: i + 1, value, target: col_clues[i] }),
  );
  const waterStates = [
    t('games.aquarium.marked'),
    t('games.aquarium.empty'),
    t('games.aquarium.filled'),
  ];
  const violation = t('games.aquarium.violation');
  const tools = [
    ['level', Waves, t('games.aquarium.level')],
    ['water', Droplet, t('games.aquarium.water')],
    ['mark', X, t('games.aquarium.mark')],
  ];
  useEffect(() => {
    if (!result) onProgress?.(sessionId, marks);
  }, [sessionId, marks, onProgress, result]);

  const apply = (r, c, action = tool) => {
    if (inFlight.current || locked) return;
    setSelected(r * n + c);
    if (action !== 'erase' || marks[r][c]) editing.current = true;
    // Batched inputs must edit the last queued board, including after undo.
    setHistory((past) => {
      const current = past.at(-1);
      if (action === 'erase' && !current[r][c]) return past;
      return [...past.slice(-100), edit(tanks, current, r, c, action)];
    });
    setError('');
    onEdit?.(action);
  };
  const undo = () => {
    if (inFlight.current || locked) return;
    if (history.length > 1) editing.current = true;
    setHistory((past) => (past.length > 1 ? past.slice(0, -1) : past));
    setError('');
  };
  const keyDown = (event, r, c) => {
    if (locked || event.altKey || event.isComposing) return;
    const key = event.key;
    if (event.metaKey || event.ctrlKey) {
      if (key.toLowerCase() !== 'z' || event.shiftKey) return;
      undo();
    } else if (Object.hasOwn(arrows, key)) {
      const [dy, dx] = arrows[key];
      if (tanks[r + dy]?.[c + dx] !== undefined) {
        const i = (r + dy) * n + c + dx;
        setSelected(i);
        cells.current[i]?.focus();
      }
    } else if (key === 'Backspace' || key === 'Delete' || key === '0') {
      apply(r, c, 'erase');
    } else if (['x', 'w', 'l'].includes(key.toLowerCase())) {
      if (!event.repeat)
        apply(r, c, { x: 'mark', w: 'water', l: 'level' }[key.toLowerCase()]);
    } else return; // Native buttons handle Enter and Space.
    event.preventDefault();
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
      else setError(response.error || t('games.aquarium.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.aquarium.retry'));
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  const selectedTank = tanks[Math.floor(selected / n)][selected % n];
  return (
    <section
      className='aq-stage aq-play'
      aria-label={t('games.aquarium.board')}
      style={{ '--n': n }}
    >
      <header className='aq-stats'>
        <button
          type='button'
          disabled={busy || !!result}
          onClick={() => {
            if (!inFlight.current) onLeave();
          }}
          aria-label={t('games.aquarium.change')}
        >
          <ChevronLeft size={18} />
          {name} · {n}×{n}
        </button>
        <span role='status'>
          {t('games.aquarium.matched')}{' '}
          <b>
            {matched}/{2 * n}
          </b>
        </span>
      </header>
      <div className='aq-board' data-size={n}>
        <span className='aq-corner' aria-hidden='true'>
          <Droplet size={19} />
        </span>
        {col_clues.map((target, c) => (
          <Clue
            key={c}
            axis='column'
            label={columnLabels[c]}
            value={cols[c]}
            target={target}
          />
        ))}
        {tanks.map((row, r) => (
          <React.Fragment key={r}>
            <Clue
              axis='row'
              label={rowLabels[r]}
              value={rows[r]}
              target={row_clues[r]}
            />
            {row.map((id, c) => {
              const i = r * n + c,
                value = marks[r][c];
              const invalid = conflicts.has(id);
              const label = [
                positions[r][c],
                waterStates[value + 1],
                rowLabels[r],
                columnLabels[c],
              ];
              if (invalid) label.push(violation);
              return (
                <button
                  type='button'
                  key={c}
                  ref={(node) => {
                    cells.current[i] = node;
                  }}
                  className={[
                    'aq-cell',
                    value === 1 && 'is-wet',
                    value === -1 && 'is-marked',
                    value === 1 && r === waterlines[id] && 'is-surface',
                    id === selectedTank && !locked && 'is-active',
                    tanks[r - 1]?.[c] !== id && 'wall-top',
                    tanks[r + 1]?.[c] !== id && 'wall-bottom',
                    row[c - 1] !== id && 'wall-left',
                    row[c + 1] !== id && 'wall-right',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  aria-label={label.join(', ')}
                  aria-pressed={value === 1}
                  aria-invalid={invalid}
                  tabIndex={i === selected ? 0 : -1}
                  disabled={locked}
                  onFocus={() => setSelected(i)}
                  onClick={() => apply(r, c)}
                  onKeyDown={(e) => keyDown(e, r, c)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    apply(r, c, 'mark');
                  }}
                >
                  {value === -1 && <span aria-hidden='true'>×</span>}
                </button>
              );
            })}
          </React.Fragment>
        ))}
      </div>
      {result ? (
        <div role='status' className='aq-result'>
          <strong>
            <Check size={22} />
            {t('games.aquarium.solved')}
          </strong>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
          <button type='button' className='aq-primary' onClick={onLeave}>
            {t('games.aquarium.again')}
          </button>
        </div>
      ) : (
        <>
          <div
            className='aq-toolbar'
            role='group'
            aria-label={t('games.aquarium.tools')}
          >
            {tools.map(([id, Icon, label]) => (
              <button
                key={id}
                type='button'
                disabled={locked}
                aria-pressed={id === tool}
                onClick={() => setTool(id)}
              >
                <Icon size={20} />
                {label}
              </button>
            ))}
            <button
              type='button'
              disabled={locked || history.length === 1}
              onClick={undo}
            >
              <Undo2 size={19} />
              {t('games.aquarium.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !marks.some((row) => row.some(Boolean))}
              onClick={() => {
                if (inFlight.current || locked) return;
                editing.current = true;
                setHistory((past) => [...past.slice(-100), blank(n)]);
                setError('');
              }}
            >
              <RotateCcw size={18} />
              {t('games.aquarium.reset')}
            </button>
          </div>
          {solved ? (
            <button
              type='button'
              className='aq-primary'
              disabled={busy}
              onClick={finish}
            >
              <Check size={18} />
              {busy
                ? t('games.aquarium.submitting')
                : retry
                  ? t('games.aquarium.retry')
                  : t('games.aquarium.finish')}
            </button>
          ) : (
            <p
              className='aq-hint'
              role='status'
              data-warning={!!conflicts.size}
            >
              {conflicts.size
                ? violation
                : tool === 'level'
                  ? t('games.aquarium.levelHint')
                  : tool === 'mark'
                    ? t('games.aquarium.markHint')
                    : t('games.aquarium.waterHint')}
            </p>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}

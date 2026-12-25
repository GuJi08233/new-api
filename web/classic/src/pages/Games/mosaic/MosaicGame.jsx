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
  Maximize2,
  Minimize2,
  Play,
  RotateCcw,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import {
  analyze,
  BLACK,
  CROSS,
  EMPTY,
  neighborhood,
  SIZES,
  validDraftGrid,
  validPuzzle,
} from './engine';

export default function MosaicGame({
  ready,
  verification,
  onStart,
  onResume,
  onProgress,
  onFinish,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).mosaic, [t]);
  const [difficulty, setDifficulty] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');

  const begin = async (resume) => {
    if (busy || (resume ? !onResume : !ready)) return;
    if (!resume && onResume && !confirm) {
      setConfirm(true);
      return;
    }
    setBusy(true);
    setConfirm(false);
    setError('');
    try {
      const response = resume ? await onResume() : await onStart(difficulty);
      const { session_id, size, clues } = response.data ?? {};
      const puzzle = {
        session_id,
        size,
        clues,
        difficulty: SIZES.indexOf(size) + 1,
      };
      if (
        !validPuzzle(puzzle) ||
        !Number.isSafeInteger(puzzle.session_id) ||
        puzzle.session_id <= 0 ||
        (response.data.difficulty !== undefined &&
          response.data.difficulty !== puzzle.difficulty) ||
        (!resume && puzzle.difficulty !== difficulty)
      ) {
        setError(response.error || t('games.mosaic.invalid'));
        return;
      }
      setDifficulty(puzzle.difficulty);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } finally {
      setBusy(false);
    }
  };

  if (round)
    return (
      <Round
        puzzle={round.puzzle}
        saved={round.saved}
        name={names[difficulty - 1]}
        onProgress={onProgress}
        onFinish={onFinish}
        onLeave={(marks) => {
          onLeave?.(round.puzzle.session_id, marks);
          setRound(null);
        }}
        symbol={symbol}
      />
    );

  return (
    <section className='mosaic-stage mosaic-intro'>
      <div
        className='mosaic-example'
        role='img'
        aria-label={t('games.mosaic.example')}
      >
        <b>2</b>
        <i>×</i>
        <b />
        <i />
        <b>5</b>
        <i />
        <b />
        <i>×</i>
        <b>2</b>
      </div>
      <h1>{t('games.mosaic.name')}</h1>
      <p>{t('games.mosaic.description')}</p>
      <div
        className='mosaic-levels'
        role='group'
        aria-label={t('games.mosaic.levelLabel')}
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
      <p aria-live='polite'>
        {t('games.mosaic.levelHint', { size: SIZES[difficulty - 1] })}
      </p>
      <div className='mosaic-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.mosaic.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.mosaic.cancel')}
            </button>
            <button
              type='button'
              className='mosaic-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.mosaic.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.mosaic.resume')}
              </button>
            )}
            <button
              type='button'
              className='mosaic-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.mosaic.loading') : t('games.mosaic.start')}
            </button>
          </>
        )}
      </div>
      {verification}
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

function Round({ puzzle, saved, name, onProgress, onFinish, onLeave, symbol }) {
  const { t } = useTranslation();
  const { session_id: id, size: n, clues } = puzzle;
  const [grid, setGrid] = useState(() =>
    validDraftGrid(puzzle, saved?.grid) ? saved.grid : Array(n * n).fill(EMPTY),
  );
  const [history, setHistory] = useState([]);
  const [mode, setMode] = useState(BLACK);
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [overview, setOverview] = useState(false);
  const locked = busy || retry || !!result || overview;
  const { counts, matched, total, excess, solved } = useMemo(
    () => analyze(puzzle, grid),
    [puzzle, grid],
  );
  const peers = neighborhood(n, selected);
  const activeCell = useRef(null);
  const board = useRef(null);
  const [columns, setColumns] = useState(n);
  const [offset, setOffset] = useState(0);
  const col = selected % n;
  const columnStep = Math.max(1, columns - 2);
  const first = Math.min(Math.max(offset, col - columns + 1), col, n - columns);

  // Below 9 × 44px show overlapping sets of columns with a full-board
  // overview. Resizing and keyboard navigation keep the focus in view.
  useLayoutEffect(() => {
    if (!board.current) return;
    const resize = (width) => {
      const visible = Math.max(1, Math.min(n, Math.floor(width / 44)));
      setColumns(visible);
      if (visible === n) setOverview(false);
    };
    const measure = () => resize(board.current.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      if (typeof window === 'undefined') return;
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(([entry]) =>
      resize(entry.contentRect.width),
    );
    observer.observe(board.current);
    return () => observer.disconnect();
  }, [n]);

  useLayoutEffect(() => {
    activeCell.current?.focus({ preventScroll: true });
  }, [selected, grid, overview]);

  useEffect(() => {
    if (!result) onProgress?.(id, { grid });
  }, [id, grid, onProgress, result]);

  const select = (index) => {
    const x = index % n;
    setSelected(index);
    setOffset(Math.min(x, Math.max(first, x - columns + 1)));
  };

  const change = (next, index) => {
    if (locked) return;
    setHistory((past) => [...past.slice(-99), { grid, index }]);
    select(index);
    setGrid(next);
    setError('');
  };

  const edit = (i, tool) => {
    if (locked || (tool === EMPTY && grid[i] === EMPTY)) return;
    const next = grid.slice();
    next[i] = grid[i] === tool ? EMPTY : tool;
    change(next, i);
  };

  const undo = () => {
    if (locked || !history.length) return;
    const previous = history.at(-1);
    select(previous.index);
    setGrid(previous.grid);
    setHistory((past) => past.slice(0, -1));
    setError('');
  };

  const onKeyDown = (event) => {
    if (locked || event.altKey || event.isComposing) return;
    const key = event.key.toLowerCase();
    if (event.metaKey || event.ctrlKey) {
      if (key !== 'z' || event.shiftKey) return;
      undo();
    } else {
      switch (key) {
        case 'arrowleft':
          if (col > 0) select(selected - 1);
          break;
        case 'arrowright':
          if (col < n - 1) select(selected + 1);
          break;
        case 'arrowup':
          if (selected >= n) select(selected - n);
          break;
        case 'arrowdown':
          if (selected + n < grid.length) select(selected + n);
          break;
        case 'delete':
        case 'backspace':
          edit(selected, EMPTY);
          break;
        case 'x':
          if (!event.repeat) edit(selected, CROSS);
          break;
        case ' ':
        case 'enter':
          if (!event.repeat) edit(selected, mode);
          break;
        default:
          return;
      }
    }
    event.preventDefault();
  };

  const finish = async () => {
    if (!solved || busy || result) return;
    setBusy(true);
    setError('');
    try {
      const response = await onFinish({
        session_id: id,
        difficulty: puzzle.difficulty,
        grid: grid.map((cell) => (cell === BLACK ? 1 : 0)),
      });
      setRetry(!!(response.network || response.limited));
      if (response.data) setResult(response.data);
      else setError(response.error || t('games.mosaic.retry'));
    } finally {
      setBusy(false);
    }
  };

  const positions = useMemo(
    () =>
      clues.map((_, i) =>
        t('games.mosaic.cell', {
          row: Math.floor(i / n) + 1,
          col: (i % n) + 1,
        }),
      ),
    [clues, n, t],
  );
  const marks = [
    t('games.mosaic.blank'),
    t('games.mosaic.black'),
    t('games.mosaic.marked'),
  ];
  const columnLabel = t('games.mosaic.columns', {
    from: first + 1,
    to: first + columns,
    size: n,
  });
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });

  const cells = grid.map((value, i) => {
    if (!overview && (i % n < first || i % n >= first + columns)) return null;
    const clue = clues[i];
    const active = selected === i && !result;
    const over = counts[i] > clue;
    const satisfied = counts[i] === clue;
    const className = [
      'mosaic-cell',
      value === BLACK && 'is-black',
      value === CROSS && 'is-cross',
      peers.includes(i) && !result && 'is-peer',
      active && 'is-active',
      over && 'is-over',
      satisfied && 'is-satisfied',
    ]
      .filter(Boolean)
      .join(' ');
    const content = (
      <>
        {clue >= 0 && <b>{clue}</b>}
        {value === CROSS && <span aria-hidden='true'>×</span>}
      </>
    );
    // The whole preview is one zoom button, never a grid of tiny edit targets.
    if (overview)
      return (
        <span key={i} className={className} aria-hidden='true'>
          {content}
        </span>
      );
    const label = [positions[i], marks[value]];
    if (clue >= 0)
      label.push(
        t('games.mosaic.clue', { clue, ink: counts[i] }),
        over
          ? t('games.mosaic.over')
          : satisfied
            ? t('games.mosaic.satisfied')
            : t('games.mosaic.under'),
      );
    return (
      <button
        type='button'
        key={i}
        className={className}
        disabled={locked}
        ref={active ? activeCell : null}
        tabIndex={active ? 0 : -1}
        aria-label={label.join(', ')}
        aria-pressed={value === BLACK}
        aria-invalid={over}
        onClick={() => edit(i, mode)}
        onContextMenu={(e) => {
          e.preventDefault();
          edit(i, CROSS);
        }}
      >
        {content}
      </button>
    );
  });

  return (
    <section className='mosaic-stage' aria-label={t('games.mosaic.board')}>
      <div className='mosaic-play' style={{ '--n': n, '--columns': columns }}>
        <header className='mosaic-stats'>
          <button
            type='button'
            disabled={busy || retry || !!result}
            onClick={() => onLeave({ grid })}
            aria-label={t('games.mosaic.change')}
          >
            <ChevronLeft size={16} />
            {name}
          </button>
          <span>
            {t('games.mosaic.matched')}{' '}
            <b>
              {matched}/{total}
            </b>
          </span>
          <span role='status' className={excess ? 'has-errors' : ''}>
            {t('games.mosaic.excess')} <b>{excess}</b>
          </span>
        </header>
        <progress
          value={matched}
          max={total}
          aria-label={t('games.mosaic.matched')}
        />
        {columns < n && (
          <div className='mosaic-navigation'>
            <button
              type='button'
              disabled={overview || !first}
              aria-label={t('games.mosaic.left')}
              onClick={() =>
                select(selected - col + Math.max(0, first - columnStep))
              }
            >
              <ChevronLeft size={20} />
            </button>
            <button
              type='button'
              className='mosaic-zoom'
              aria-pressed={overview}
              aria-label={t('games.mosaic.board')}
              onClick={() => setOverview((visible) => !visible)}
            >
              <span className='mosaic-map' aria-hidden='true'>
                {grid.map((v, i) => (
                  <i key={i} className={v === BLACK ? 'ink' : ''} />
                ))}
                <span
                  style={{
                    left: (first / n) * 100 + '%',
                    width: (columns / n) * 100 + '%',
                  }}
                />
              </span>
              <span aria-live='polite'>{columnLabel}</span>
              {overview ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
            <button
              type='button'
              disabled={overview || first + columns === n}
              aria-label={t('games.mosaic.right')}
              onClick={() =>
                select(
                  selected -
                    col +
                    Math.min(n - 1, first + columns - 1 + columnStep),
                )
              }
            >
              <ChevronRight size={20} />
            </button>
          </div>
        )}
        <div
          className='mosaic-board'
          ref={board}
          onKeyDown={onKeyDown}
          role='group'
          aria-label={t('games.mosaic.board')}
        >
          {overview ? (
            <button
              type='button'
              className='mosaic-overview'
              aria-label={columnLabel}
              onClick={() => setOverview(false)}
            >
              {cells}
            </button>
          ) : (
            cells
          )}
        </div>
        {result ? (
          <div className='mosaic-result' role='status'>
            <strong>
              <Check size={21} />
              {t('games.mosaic.solved')}
            </strong>
            <p>{message.text}</p>
            {message.note && <p>{message.note}</p>}
            <button
              type='button'
              className='mosaic-primary'
              onClick={() => onLeave()}
            >
              {t('games.mosaic.again')}
            </button>
          </div>
        ) : (
          <>
            <div
              className='mosaic-toolbar'
              role='group'
              aria-label={t('games.mosaic.tools')}
            >
              <button
                type='button'
                aria-pressed={mode === BLACK}
                disabled={locked}
                onClick={() => setMode(BLACK)}
              >
                <Square size={16} fill='currentColor' />
                {t('games.mosaic.paint')}
              </button>
              <button
                type='button'
                aria-pressed={mode === CROSS}
                disabled={locked}
                onClick={() => setMode(CROSS)}
              >
                <X size={19} />
                {t('games.mosaic.cross')}
              </button>
              <button
                type='button'
                disabled={locked || !history.length}
                onClick={undo}
              >
                <Undo2 size={17} />
                {t('games.mosaic.undo')}
              </button>
              <button
                type='button'
                disabled={locked || !grid.some(Boolean)}
                onClick={() => change(Array(n * n).fill(EMPTY), selected)}
              >
                <RotateCcw size={17} />
                {t('games.mosaic.reset')}
              </button>
            </div>
            {solved ? (
              <button
                type='button'
                disabled={busy}
                className='mosaic-primary'
                onClick={finish}
              >
                <Check size={18} />
                {busy
                  ? t('games.mosaic.submitting')
                  : retry
                    ? t('games.mosaic.retry')
                    : t('games.mosaic.finish')}
              </button>
            ) : (
              <p className='mosaic-hint' role='status'>
                {clues[selected] >= 0
                  ? t('games.mosaic.clue', {
                      clue: clues[selected],
                      ink: counts[selected],
                    })
                  : mode === BLACK
                    ? t('games.mosaic.paintHint')
                    : t('games.mosaic.crossHint')}
              </p>
            )}
            {error && <p role='alert'>{error}</p>}
          </>
        )}
      </div>
    </section>
  );
}

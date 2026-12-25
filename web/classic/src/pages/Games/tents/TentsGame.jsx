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
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Leaf, Play, RotateCcw, Undo2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import {
  analyze,
  EMPTY,
  GRASS,
  TENT,
  validDraftGrid,
  validPuzzle,
  verify,
} from './engine';

export default function TentsGame({
  ready,
  verification,
  onStart,
  onResume,
  onProgress,
  onFinish,
  onAbandon,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).tents, [t]);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const mountedRef = useRef(true);
  const actionRef = useRef(false);

  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  const begin = async (resume) => {
    if (actionRef.current || busy || (resume ? !onResume : !ready)) return;
    if (!resume && onResume && !confirm) {
      setConfirm(true);
      return;
    }
    actionRef.current = true;
    setBusy(true);
    setConfirm(false);
    setError('');
    try {
      const response = resume ? await onResume() : await onStart(level);
      if (!mountedRef.current) return;
      const data = response.data ?? {};
      const puzzle = {
        session_id: data.session_id,
        level: data.level,
        size: data.size,
        trees: data.trees,
        row_clues: data.row_clues,
        col_clues: data.col_clues,
      };
      if (
        !validPuzzle(puzzle) ||
        !Number.isSafeInteger(puzzle.session_id) ||
        puzzle.session_id <= 0 ||
        (!resume && puzzle.level !== level)
      ) {
        setError(response.error || t('games.tents.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.grid : null });
    } catch {
      if (mountedRef.current) setError(t('games.tents.retry'));
    } finally {
      actionRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  if (round)
    return (
      <Round
        puzzle={round.puzzle}
        saved={round.saved}
        name={names[level - 1]}
        symbol={symbol}
        onProgress={onProgress}
        onFinish={onFinish}
        onAbandon={onAbandon}
        onLeave={(grid) => {
          onLeave?.(round.puzzle.session_id, grid);
          setRound(null);
        }}
      />
    );

  return (
    <section className='tents-stage tents-intro'>
      <div
        className='tents-example'
        role='img'
        aria-label={t('games.tents.board')}
      >
        <span>🌲</span>
        <span>⛺</span>
        <span>·</span>
        <span>·</span>
        <span>·</span>
        <span>🌲</span>
        <span>⛺</span>
        <span>·</span>
        <span>·</span>
        <span>·</span>
        <span>🌲</span>
        <span>⛺</span>
      </div>
      <h1>{t('games.tents.name')}</h1>
      <p>{t('games.tents.description')}</p>
      <div
        className='tents-levels'
        role='group'
        aria-label={t('games.tents.levelLabel')}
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
              {[6, 7, 8][index]}×{[6, 7, 8][index]}
            </strong>
            {name}
          </button>
        ))}
      </div>
      <p aria-live='polite'>
        {t('games.tents.levelHint', { size: [6, 7, 8][level - 1] })}
      </p>
      <div className='tents-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.tents.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.tents.cancel')}
            </button>
            <button
              type='button'
              className='tents-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.tents.start')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.tents.resume')}
              </button>
            )}
            <button
              type='button'
              className='tents-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />{' '}
              {busy ? t('games.tents.loading') : t('games.tents.start')}
            </button>
          </>
        )}
      </div>
      {verification}
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

function Round({
  puzzle,
  saved,
  name,
  symbol,
  onProgress,
  onFinish,
  onAbandon,
  onLeave,
}) {
  const { t } = useTranslation();
  const n = puzzle.size;
  const [grid, setGrid] = useState(() =>
    validDraftGrid(puzzle, saved?.grid) ? saved.grid : Array(n * n).fill(EMPTY),
  );
  const [history, setHistory] = useState([]);
  const [selected, setSelected] = useState(0);
  const [grassPen, setGrassPen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [abandonConfirm, setAbandonConfirm] = useState(false);
  const boardRef = useRef(null);
  const mountedRef = useRef(true);
  const actionRef = useRef(false);
  const stats = useMemo(() => analyze(puzzle, grid), [puzzle, grid]);
  const treeSet = useMemo(() => new Set(puzzle.trees), [puzzle.trees]);
  const locked = busy || !!result;

  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  useEffect(() => {
    onProgress?.(grid, puzzle.session_id);
  }, [grid, onProgress]);

  const update = (next) => {
    if (locked || next.every((value, i) => value === grid[i])) return;
    setHistory((previous) => [...previous.slice(-39), grid]);
    setGrid(next);
    setRetry(false);
  };
  const cycle = (cell, forceGrass = false) => {
    if (locked || treeSet.has(cell)) return;
    const next = grid.slice();
    next[cell] = forceGrass
      ? GRASS
      : next[cell] === EMPTY
        ? grassPen
          ? GRASS
          : TENT
        : next[cell] === TENT
          ? GRASS
          : EMPTY;
    update(next);
  };
  const undo = () => {
    if (locked || !history.length) return;
    const next = history[history.length - 1];
    setHistory((previous) => previous.slice(0, -1));
    setGrid(next);
  };
  const reset = () =>
    update(grid.map((_, cell) => (treeSet.has(cell) ? EMPTY : EMPTY)));
  const fill = () => {
    const next = grid.slice();
    for (let row = 0; row < n; row += 1) {
      if (stats.rowCounts[row] !== puzzle.row_clues[row]) continue;
      for (let col = 0; col < n; col += 1) {
        const cell = row * n + col;
        if (!treeSet.has(cell) && next[cell] === EMPTY) next[cell] = GRASS;
      }
    }
    for (let col = 0; col < n; col += 1) {
      if (stats.colCounts[col] !== puzzle.col_clues[col]) continue;
      for (let row = 0; row < n; row += 1) {
        const cell = row * n + col;
        if (!treeSet.has(cell) && next[cell] === EMPTY) next[cell] = GRASS;
      }
    }
    update(next);
  };
  const keyDown = (event) => {
    if (locked) return;
    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)
    ) {
      event.preventDefault();
      const row = Math.floor(selected / n);
      const col = selected % n;
      const delta = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
      }[event.key];
      setSelected(
        Math.max(0, Math.min(n - 1, row + delta[0])) * n +
          Math.max(0, Math.min(n - 1, col + delta[1])),
      );
    } else if (event.key === ' ' || event.key.toLowerCase() === 'x') {
      event.preventDefault();
      cycle(selected, event.key.toLowerCase() === 'x');
    } else if (event.key.toLowerCase() === 'z') {
      event.preventDefault();
      undo();
    }
  };
  const submit = async () => {
    if (actionRef.current || locked) return;
    actionRef.current = true;
    setBusy(true);
    setError('');
    const tents = grid.flatMap((value, cell) => (value === TENT ? [cell] : []));
    try {
      const response = await onFinish({
        session_id: puzzle.session_id,
        level: puzzle.level,
        size: n,
        tents,
      });
      if (!mountedRef.current) return;
      if (response?.data) setResult(response.data);
      else if (response?.network || response?.limited) setRetry(true);
      else setError(response?.error || t('games.tents.retry'));
    } catch {
      if (mountedRef.current) {
        setRetry(true);
        setError(t('games.tents.retry'));
      }
    } finally {
      actionRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };
  const abandon = async () => {
    if (actionRef.current || locked) return;
    actionRef.current = true;
    setBusy(true);
    try {
      const response = await onAbandon({ session_id: puzzle.session_id });
      if (!mountedRef.current) return;
      if (response?.data) setResult(response.data);
      else setError(response?.error || t('games.tents.retry'));
    } catch {
      if (mountedRef.current) setError(t('games.tents.retry'));
    } finally {
      actionRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  if (result)
    return (
      <section className='tents-stage tents-result'>
        <strong>
          <Check size={22} />{' '}
          {result.score > 0
            ? `${t('games.tents.solved')} · ${t('games.tents.won')}`
            : t('games.tents.abandon')}
        </strong>
        <p>{skillResultMessage(t, result, symbol)}</p>
        <button
          type='button'
          className='tents-primary'
          onClick={() => onLeave(grid)}
        >
          {t('games.tents.again')}
        </button>
      </section>
    );

  return (
    <section
      className='tents-stage tents-round'
      onKeyDown={keyDown}
      tabIndex={-1}
      ref={boardRef}
    >
      <div className='tents-round-head'>
        <div>
          <b>{name}</b>
          <span>{t('games.tents.elapsed')}</span>
        </div>
        <button
          type='button'
          onClick={() => setAbandonConfirm(true)}
          disabled={locked}
        >
          {t('games.tents.abandon')}
        </button>
      </div>
      <div
        className='tents-progress'
        aria-live='polite'
        aria-label={t('games.tents.progress')}
      >
        <span>
          {t('games.tents.rows')}{' '}
          <b>
            {stats.matchedRows}/{n}
          </b>
        </span>
        <span>
          {t('games.tents.columns')}{' '}
          <b>
            {stats.matchedCols}/{n}
          </b>
        </span>
        <span className={stats.collisions.length ? 'is-bad' : ''}>
          {t('games.tents.collision')} <b>{stats.collisions.length}</b>
        </span>
        <span className={stats.orphanTents.length ? 'is-bad' : ''}>
          {t('games.tents.orphan')} <b>{stats.orphanTents.length}</b>
        </span>
      </div>
      <div className='tents-board-wrap'>
        <div
          className='tents-board'
          style={{ '--tents-n': n }}
          role='grid'
          aria-label={t('games.tents.board')}
        >
          {grid.map((value, cell) => {
            const row = Math.floor(cell / n);
            const col = cell % n;
            const isTree = treeSet.has(cell);
            const bad =
              stats.collisions.includes(cell) ||
              stats.orphanTents.includes(cell);
            return (
              <button
                type='button'
                role='gridcell'
                key={cell}
                className={`tents-cell ${isTree ? 'is-tree' : value === TENT ? 'is-tent' : value === GRASS ? 'is-grass' : ''} ${bad ? 'is-bad' : ''} ${selected === cell ? 'is-selected' : ''}`}
                aria-label={t('games.tents.cell', {
                  row: row + 1,
                  col: col + 1,
                })}
                aria-selected={selected === cell}
                disabled={locked || isTree}
                onFocus={() => setSelected(cell)}
                onClick={() => {
                  setSelected(cell);
                  cycle(cell);
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setSelected(cell);
                  cycle(cell, true);
                }}
              >
                {isTree ? (
                  '🌲'
                ) : value === TENT ? (
                  '⛺'
                ) : value === GRASS ? (
                  <Leaf size={20} />
                ) : (
                  ''
                )}
              </button>
            );
          })}
          <div className='tents-row-clues' aria-hidden='true'>
            {puzzle.row_clues.map((clue, i) => (
              <b
                key={i}
                aria-label={
                  stats.rowCounts[i] > clue
                    ? t('games.tents.over')
                    : stats.rowCounts[i] === clue
                      ? t('games.tents.complete')
                      : t('games.tents.under')
                }
                className={
                  stats.rowCounts[i] > clue
                    ? 'is-bad'
                    : stats.rowCounts[i] === clue
                      ? 'is-ok'
                      : ''
                }
              >
                {clue}
              </b>
            ))}
          </div>
          <div className='tents-col-clues' aria-hidden='true'>
            {puzzle.col_clues.map((clue, i) => (
              <b
                key={i}
                aria-label={
                  stats.colCounts[i] > clue
                    ? t('games.tents.over')
                    : stats.colCounts[i] === clue
                      ? t('games.tents.complete')
                      : t('games.tents.under')
                }
                className={
                  stats.colCounts[i] > clue
                    ? 'is-bad'
                    : stats.colCounts[i] === clue
                      ? 'is-ok'
                      : ''
                }
              >
                {clue}
              </b>
            ))}
          </div>
        </div>
      </div>
      <div className='tents-toolbar'>
        <button
          type='button'
          onClick={() => setGrassPen((value) => !value)}
          aria-pressed={grassPen}
        >
          <Leaf size={17} />
          {grassPen ? t('games.tents.grassOn') : t('games.tents.grassOff')}
        </button>
        <button type='button' onClick={fill}>
          <Check size={17} />
          {t('games.tents.fill')}
        </button>
        <button type='button' onClick={undo} disabled={!history.length}>
          <Undo2 size={17} />
          {t('games.tents.undo')}
        </button>
        <button type='button' onClick={reset}>
          <RotateCcw size={17} />
          {t('games.tents.reset')}
        </button>
      </div>
      <p className='tents-hint'>
        {stats.collisions.length
          ? t('games.tents.collision')
          : stats.orphanTents.length
            ? t('games.tents.orphan')
            : t('games.tents.keyboard')}
      </p>
      <details className='tents-keyboard'>
        <summary>{t('games.tents.keyboard')}</summary>
        <p
          aria-label={`${t('games.tents.tree')} ${t('games.tents.tent')} ${t('games.tents.grass')} ${t('games.tents.empty')}`}
        >
          {t('games.tents.shortcutMove')} · {t('games.tents.shortcutSpace')} ·{' '}
          {t('games.tents.shortcutX')} · {t('games.tents.shortcutZ')}
        </p>
      </details>
      {abandonConfirm && (
        <div className='tents-confirm' role='alert'>
          <p>{t('games.tents.abandonPrompt')}</p>
          <button type='button' onClick={() => setAbandonConfirm(false)}>
            {t('games.tents.abandonCancel')}
          </button>
          <button type='button' className='tents-primary' onClick={abandon}>
            {t('games.tents.abandonConfirm')}
          </button>
        </div>
      )}
      {error && <p role='alert'>{retry ? t('games.tents.retry') : error}</p>}
      <button
        type='button'
        className='tents-submit'
        disabled={locked || !verify(puzzle, grid)}
        onClick={submit}
      >
        {busy
          ? t('games.tents.submitting')
          : retry
            ? t('games.tents.retry')
            : t('games.tents.finish')}
      </button>
    </section>
  );
}

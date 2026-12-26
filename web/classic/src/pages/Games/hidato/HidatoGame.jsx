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
import {
  Check,
  Play,
  RotateCcw,
  Undo2,
  Redo2,
  ChevronLeft,
  ChevronRight,
  Delete,
  ArrowDownUp,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { HidatoIcon } from '../common/GameIcons';
import {
  analyze,
  edit,
  LEVELS,
  validGrid,
  validSession,
  validReceipt,
} from './engine';
import { useMounted } from './useHidatoStorage';
import { skillResultMessage } from '../common/skillRules';

function SnakeArt() {
  return (
    <svg viewBox='0 0 320 150' className='hidato-art' aria-hidden='true'>
      <path d='M20 120C42 30 77 30 99 120s57 90 79 0 57-90 79 0' />
      <path d='M22 120h260' strokeDasharray='2 7' />
      <circle cx='20' cy='120' r='5' />
      <circle cx='178' cy='120' r='5' />
      <circle cx='277' cy='120' r='5' />
    </svg>
  );
}

export default function HidatoGame({
  ready,
  verification,
  onStart,
  onResume,
  onProgress,
  onFinish,
  onLeave,
  onEdit,
  symbol,
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).hidato, [t]);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const mounted = useMounted();
  const inFlight = useRef(false);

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
      const puzzle = response?.data;
      if (!validSession(puzzle) || (!resume && puzzle.level !== level)) {
        setError(response?.error || t('games.hidato.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.hidato.invalid'));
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
        onEdit={onEdit}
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
    <section className='hidato-stage hidato-intro'>
      <SnakeArt />
      <HidatoIcon size={58} />
      <h1>{t('games.hidato.name')}</h1>
      <p>{t('games.hidato.description')}</p>
      <div
        className='hidato-levels'
        role='group'
        aria-label={t('games.hidato.levelLabel')}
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
              {LEVELS[index].size} × {LEVELS[index].size}
            </strong>
            {name}
          </button>
        ))}
      </div>
      <div className='hidato-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.hidato.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.hidato.cancel')}
            </button>
            <button
              type='button'
              className='hidato-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.hidato.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.hidato.resume')}
              </button>
            )}
            <button
              type='button'
              className='hidato-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.hidato.loading') : t('games.hidato.start')}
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
  onEdit,
  onProgress,
  onFinish,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const { size, session_id: id, clues } = puzzle;
  const total = size * size;
  const mounted = useMounted();
  const [grid, setGrid] = useState(() => {
    if (!validGrid(saved, size)) return clues;
    return clues.map((row, r) => row.map((clue, c) => clue || saved[r][c]));
  });
  const [history, setHistory] = useState([]);
  const [future, setFuture] = useState([]);
  const [selected, setSelected] = useState(null);
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [message, setMessage] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [reverse, setReverse] = useState(false);
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const cells = useRef([]);
  const prefix = useRef(null);
  const submitting = useRef(false);
  const locked = sending || retry || !!receipt;
  const result = useMemo(() => analyze(puzzle, grid), [puzzle, grid]);
  const positions = new Map();
  grid.forEach((row, r) =>
    row.forEach((value, c) => {
      if (value && !result.duplicate.has(r * size + c))
        positions.set(value, { r, c });
    }),
  );
  const lines = [];
  let missing;
  for (let value = 1; value <= total; value++) {
    const a = positions.get(value);
    const b = positions.get(value + 1);
    if (!a && !missing) missing = value;
    if (a && b && Math.abs(a.r - b.r) <= 1 && Math.abs(a.c - b.c) <= 1)
      lines.push(
        <line
          key={value}
          x1={a.c + 0.5}
          y1={a.r + 0.5}
          x2={b.c + 0.5}
          y2={b.r + 0.5}
        />,
      );
  }
  const target =
    selected === null
      ? null
      : grid[Math.floor(selected / size)][selected % size];
  const editable =
    selected !== null &&
    !clues[Math.floor(selected / size)][selected % size] &&
    !locked;
  const adjacent = (r, c) =>
    selected !== null &&
    Math.max(
      Math.abs(Math.floor(selected / size) - r),
      Math.abs((selected % size) - c),
    ) === 1;

  useEffect(() => {
    onProgress?.(id, grid);
  }, [id, grid, onProgress]);

  const commit = (next) => {
    if (locked || submitting.current) return;
    prefix.current = null;
    setHistory((items) => [...items.slice(-99), grid]);
    setFuture([]);
    setGrid(next);
    setMessage('');
    onEdit?.();
  };
  const setCell = (index, value) => {
    if (index === null || locked || value < 0 || value > total) return;
    const r = Math.floor(index / size);
    const c = index % size;
    if (clues[r][c] || grid[r][c] === value) return;
    commit(edit(grid, r, c, value));
  };
  const select = (index) => {
    prefix.current = null;
    setSelected(index);
    cells.current[index]?.focus({ preventScroll: true });
  };
  const clickCell = (r, c, backward = false) => {
    if (locked) return;
    const index = r * size + c;
    if (target && !grid[r][c] && adjacent(r, c)) {
      setCell(index, target + (backward || reverse ? -1 : 1));
    }
    select(index);
  };
  const undo = () => {
    if (locked || !history.length) return;
    prefix.current = null;
    setFuture((items) => [grid, ...items]);
    setGrid(history[history.length - 1]);
    setHistory((items) => items.slice(0, -1));
    setMessage('');
  };
  const redo = () => {
    if (locked || !future.length) return;
    prefix.current = null;
    setHistory((items) => [...items, grid]);
    setGrid(future[0]);
    setFuture((items) => items.slice(1));
    setMessage('');
  };
  const keyDown = (event, r, c) => {
    if (locked || event.ctrlKey || event.metaKey || event.altKey) return;
    const index = r * size + c;
    const delta = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    }[event.key];
    if (delta) {
      event.preventDefault();
      const nr = Math.max(0, Math.min(size - 1, r + delta[0]));
      const nc = Math.max(0, Math.min(size - 1, c + delta[1]));
      select(nr * size + nc);
      return;
    }
    if (clues[r][c]) return;
    if (/^[0-9]$/.test(event.key)) {
      event.preventDefault();
      const digit = Number(event.key);
      const pair = prefix.current === index ? grid[r][c] * 10 + digit : 0;
      const value = pair > 0 && pair <= total ? pair : digit;
      setSelected(index);
      setCell(index, value);
      prefix.current = value > 0 && value * 10 <= total ? index : null;
    } else if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      setCell(index, 0);
    }
  };
  const submit = async () => {
    if (submitting.current || receipt || !result.solved || !mounted.current)
      return;
    submitting.current = true;
    setSending(true);
    setMessage('');
    const payload = { session_id: id, grid };
    try {
      const response = await onFinish(payload, retry);
      if (!mounted.current) return;
      if (!validReceipt(response?.data, payload)) {
        setRetry(
          !!(
            response?.network ||
            response?.limited ||
            response?.auth ||
            !response?.error
          ),
        );
        setMessage(response?.error || t('games.hidato.retry'));
        return;
      }
      setReceipt(response.data);
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.hidato.retry'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setSending(false);
    }
  };

  const first = expanded ? 1 : page * 10 + 1;
  const last = expanded ? total : Math.min(total, first + 9);
  const outcome =
    receipt && skillResultMessage(receipt, t, symbol, { byLevel: true });
  return (
    <section className='hidato-stage hidato-play'>
      <div className='hidato-round-head'>
        <span>{name}</span>
        <b>
          {result.filled} / {total}
        </b>
      </div>
      <div className='hidato-board-wrap'>
        <svg
          className='hidato-lines'
          viewBox={`0 0 ${size} ${size}`}
          aria-hidden='true'
        >
          {lines}
        </svg>
        <div
          className='hidato-board'
          style={{ '--hidato-size': size }}
          role='group'
          aria-label={t('games.hidato.board', { size })}
        >
          {grid.map((row, r) =>
            row.map((value, c) => {
              const index = r * size + c;
              const fixed = clues[r][c] !== 0;
              const duplicate = result.duplicate.has(index);
              const broken = result.broken.has(index);
              const nearby = !!target && !value && adjacent(r, c);
              const label = [
                t('games.hidato.cell', {
                  row: r + 1,
                  col: c + 1,
                  value: value || t('games.hidato.empty'),
                }),
                fixed && t('games.hidato.fixed'),
                nearby && t('games.hidato.adjacent'),
                duplicate && t('games.hidato.duplicate'),
                broken && t('games.hidato.broken'),
                locked && t('games.hidato.locked'),
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <button
                  key={index}
                  ref={(node) => {
                    cells.current[index] = node;
                  }}
                  type='button'
                  className='hidato-cell'
                  data-value={value}
                  data-fixed={fixed}
                  data-selected={selected === index}
                  data-nearby={nearby}
                  data-invalid={duplicate || broken}
                  aria-label={label}
                  aria-pressed={selected === index}
                  aria-invalid={duplicate || broken}
                  title={fixed ? t('games.hidato.clue', { value }) : undefined}
                  disabled={locked}
                  tabIndex={(selected ?? 0) === index ? 0 : -1}
                  onKeyDown={(event) => keyDown(event, r, c)}
                  onClick={() => clickCell(r, c)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    clickCell(r, c, true);
                  }}
                >
                  {value || ''}
                </button>
              );
            }),
          )}
        </div>
      </div>
      {outcome ? (
        <div className='hidato-message' role='status'>
          <b>{t('games.hidato.won')}</b>
          <p>{outcome.text}</p>
          {outcome.note && <p>{outcome.note}</p>}
        </div>
      ) : (
        <>
          <div className='hidato-status' role='status'>
            {result.solved ? (
              t('games.hidato.complete')
            ) : result.duplicate.size || result.broken.size ? (
              t('games.hidato.warning')
            ) : (
              <>
                <span>{t('games.hidato.hint')}</span>{' '}
                {t('games.hidato.next', { value: missing })}
              </>
            )}
          </div>
          <div className='hidato-tools'>
            <button
              type='button'
              aria-label={t('games.hidato.reverse')}
              title={t('games.hidato.reverse')}
              aria-pressed={reverse}
              disabled={locked}
              onClick={() => setReverse(!reverse)}
            >
              <ArrowDownUp size={16} />
              {t('games.hidato.step')} {reverse ? '−1' : '+1'}
            </button>
            <button
              type='button'
              aria-label={t('games.hidato.erase')}
              title={t('games.hidato.erase')}
              disabled={!editable || !target}
              onClick={() => setCell(selected, 0)}
            >
              <Delete size={18} />
            </button>
            <button
              type='button'
              disabled={locked}
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? t('games.hidato.back') : t('games.hidato.overview')}
            </button>
          </div>
          <div
            className='hidato-pad'
            role='group'
            aria-label={t('games.hidato.numberPad')}
          >
            {!expanded && (
              <button
                type='button'
                aria-label={t('games.hidato.left')}
                disabled={locked || first === 1}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft size={19} />
              </button>
            )}
            <div className='hidato-number-pad'>
              {Array.from(
                { length: last - first + 1 },
                (_, i) => first + i,
              ).map((value) => (
                <button
                  type='button'
                  key={value}
                  disabled={!editable}
                  data-used={positions.has(value)}
                  aria-label={`${t('games.hidato.fill')} ${value}`}
                  onClick={() => setCell(selected, value)}
                >
                  {value}
                </button>
              ))}
            </div>
            {!expanded && (
              <button
                type='button'
                aria-label={t('games.hidato.right')}
                disabled={locked || last === total}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight size={19} />
              </button>
            )}
          </div>
          <div className='hidato-toolbar'>
            <button
              type='button'
              disabled={!history.length || locked}
              onClick={undo}
            >
              <Undo2 size={17} />
              {t('games.hidato.undo')}
            </button>
            <button
              type='button'
              disabled={!future.length || locked}
              onClick={redo}
            >
              <Redo2 size={17} />
              {t('games.hidato.redo')}
            </button>
            <button
              type='button'
              disabled={
                locked ||
                grid.every((row, r) => row.every((v, c) => v === clues[r][c]))
              }
              onClick={() => {
                commit(clues);
                setSelected(null);
              }}
            >
              <RotateCcw size={17} />
              {t('games.hidato.reset')}
            </button>
            <button
              type='button'
              className='hidato-primary'
              disabled={!result.solved || sending}
              onClick={submit}
            >
              <Check size={17} />
              {sending
                ? t('games.hidato.submitting')
                : retry
                  ? t('games.hidato.retry')
                  : t('games.hidato.finish')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <p className='hidato-hint'>{t('games.hidato.click')}</p>
        </>
      )}
      <button
        type='button'
        className='hidato-leave'
        disabled={sending}
        onClick={onLeave}
      >
        {receipt ? t('games.hidato.again') : t('games.hidato.leave')}
      </button>
    </section>
  );
}

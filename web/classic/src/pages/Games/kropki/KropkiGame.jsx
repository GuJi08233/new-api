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
  Delete,
  Pencil,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import Board from './Board';
import {
  analyze,
  edit,
  LEVELS,
  validMarks,
  blankMarks,
  validSession,
  validReceipt,
} from './engine';
import { useMounted } from '../common/usePuzzleStorage';
import { skillResultMessage } from '../common/skillRules';

export default function KropkiGame({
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
  const names = useMemo(() => getGameLevelNames(t).kropki, [t]);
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
        setError(response?.error || t('games.kropki.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.marks : null });
    } catch {
      if (mounted.current) setError(t('games.kropki.invalid'));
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
    <section className='kropki-stage kropki-intro'>
      <div className='kropki-samples' aria-hidden='true'>
        <span>
          3<i className='kropki-pearl' data-dot='1' />4
        </span>
        <span>
          2<i className='kropki-pearl' data-dot='2' />4
        </span>
        <span>
          1<i className='kropki-gap' />3
        </span>
      </div>
      <h1>{t('games.kropki.name')}</h1>
      <p>{t('games.kropki.description')}</p>
      <div
        className='kropki-levels'
        role='group'
        aria-label={t('games.kropki.levelLabel')}
      >
        {names.map((name, index) => (
          <button
            type='button'
            key={index}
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
      <div className='kropki-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.kropki.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.kropki.cancel')}
            </button>
            <button
              type='button'
              className='kropki-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.kropki.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.kropki.resume')}
              </button>
            )}
            <button
              type='button'
              className='kropki-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.kropki.loading') : t('games.kropki.start')}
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
  const { size, session_id: id } = puzzle;
  const [marks, setMarks] = useState(() =>
    validMarks(saved, size) ? saved : blankMarks(size),
  );
  const [history, setHistory] = useState([]);
  const [future, setFuture] = useState([]);
  const [selected, setSelected] = useState(0);
  const [pencil, setPencil] = useState(false);
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [message, setMessage] = useState('');
  const [receipt, setReceipt] = useState(null);
  const mounted = useMounted();
  const submitting = useRef(false);
  const cells = useRef([]);
  const locked = sending || retry || !!receipt;
  const { grid } = marks;
  const result = useMemo(() => analyze(puzzle, grid), [puzzle, grid]);
  const digits = useMemo(
    () => Array.from({ length: size }, (_, i) => i + 1),
    [size],
  );
  const row = Math.floor(selected / size);
  const col = selected % size;

  useEffect(() => {
    onProgress?.(id, marks);
  }, [id, marks, onProgress]);

  const commit = (next) => {
    if (locked || submitting.current || next === marks) return;
    setHistory((items) => [...items.slice(-99), marks]);
    setFuture([]);
    setMarks(next);
    setMessage('');
    onEdit?.();
  };
  const enter = (digit) => {
    commit(edit(marks, row, col, digit, pencil));
  };
  const undo = () => {
    if (locked || submitting.current || !history.length) return;
    setFuture((items) => [...items, marks]);
    setMarks(history.at(-1));
    setHistory((items) => items.slice(0, -1));
    setMessage('');
  };
  const redo = () => {
    if (locked || submitting.current || !future.length) return;
    setHistory((items) => [...items, marks]);
    setMarks(future.at(-1));
    setFuture((items) => items.slice(0, -1));
    setMessage('');
  };
  const keyDown = (event) => {
    if (locked || event.altKey || event.metaKey || event.ctrlKey) return;
    const delta = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    }[event.key];
    if (delta) {
      event.preventDefault();
      const r = Math.max(0, Math.min(size - 1, row + delta[0]));
      const c = Math.max(0, Math.min(size - 1, col + delta[1]));
      const index = r * size + c;
      setSelected(index);
      cells.current[index]?.focus({ preventScroll: true });
    } else if (/^[1-6]$/.test(event.key) && Number(event.key) <= size) {
      event.preventDefault();
      if (!event.repeat) enter(Number(event.key));
    } else if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      enter(0);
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
      if (validReceipt(response?.data, payload)) {
        setReceipt(response.data);
        return;
      }
      setRetry(
        !!(
          response?.network ||
          response?.limited ||
          response?.auth ||
          !response?.error
        ),
      );
      setMessage(response?.error || t('games.kropki.retry'));
    } catch {
      if (mounted.current) {
        setRetry(true);
        setMessage(t('games.kropki.retry'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setSending(false);
    }
  };

  const outcome =
    receipt && skillResultMessage(receipt, t, symbol, { byLevel: true });
  return (
    <section className='kropki-stage' onKeyDown={keyDown}>
      <div className='kropki-toolbar'>
        <button
          type='button'
          aria-label={t('games.kropki.leave')}
          onClick={onLeave}
          disabled={sending}
        >
          <ChevronLeft size={18} />
          {name}
        </button>
        <span>
          {t('games.kropki.filled')}{' '}
          <b>
            {result.filled} / {size * size}
          </b>
        </span>
        <span
          className='kropki-status'
          role='status'
          data-error={!!result.conflicts.size}
        >
          {result.solved
            ? t('games.kropki.complete')
            : result.conflicts.size
              ? t('games.kropki.conflicts', { count: result.conflicts.size })
              : pencil
                ? t('games.kropki.pencil')
                : t('games.kropki.fill')}
        </span>
      </div>
      <Board
        size={size}
        digits={digits}
        marks={marks}
        selected={selected}
        onSelect={setSelected}
        result={result}
        cells={cells}
        locked={locked}
      />
      {outcome ? (
        <div className='kropki-outcome' role='status'>
          <h2>{t('games.kropki.won')}</h2>
          <p>{outcome.text}</p>
          {outcome.note && <p>{outcome.note}</p>}
          <button type='button' className='kropki-primary' onClick={onLeave}>
            {t('games.kropki.again')}
          </button>
        </div>
      ) : (
        <>
          <div
            className='kropki-pad'
            role='group'
            aria-label={t('games.kropki.numberPad')}
          >
            {digits.map((d) => (
              <button
                type='button'
                key={d}
                disabled={locked || (pencil && !!grid[row][col])}
                aria-pressed={
                  pencil
                    ? !!(marks.notes[row][col] & (1 << (d - 1)))
                    : grid[row][col] === d
                }
                onClick={() => enter(d)}
              >
                {d}
              </button>
            ))}
            <button
              type='button'
              aria-label={t('games.kropki.erase')}
              disabled={locked}
              onClick={() => enter(0)}
            >
              <Delete size={19} />
            </button>
          </div>
          <div className='kropki-tools'>
            <button
              type='button'
              aria-pressed={pencil}
              disabled={locked}
              onClick={() => setPencil((p) => !p)}
            >
              <Pencil size={16} />
              {t('games.kropki.pencil')}
            </button>
            <button
              type='button'
              disabled={locked || !history.length}
              onClick={undo}
            >
              <Undo2 size={16} />
              {t('games.kropki.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !future.length}
              onClick={redo}
            >
              <Redo2 size={16} />
              {t('games.kropki.redo')}
            </button>
            <button
              type='button'
              disabled={locked}
              onClick={() => commit(blankMarks(size))}
            >
              <RotateCcw size={16} />
              {t('games.kropki.reset')}
            </button>
          </div>
          {message && <p role='alert'>{message}</p>}
          <button
            type='button'
            className='kropki-primary'
            disabled={sending || !result.solved}
            onClick={submit}
          >
            <Check size={18} />
            {sending
              ? t('games.kropki.submitting')
              : retry
                ? t('games.kropki.retry')
                : t('games.kropki.finish')}
          </button>
        </>
      )}
    </section>
  );
}

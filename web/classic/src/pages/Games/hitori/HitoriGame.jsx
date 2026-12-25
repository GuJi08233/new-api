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
  ChevronLeft,
  CircleCheck,
  CircleAlert,
  Play,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import { analyze, BLACK, BLANK, CIRCLE, SIZES, validMarks } from './engine';
import { validReceipt, validRound } from './session';

const DIRECTIONS = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};

const landscape = (
  <svg
    className='hitori-landscape'
    viewBox='0 0 660 200'
    preserveAspectRatio='xMidYMid slice'
    aria-hidden='true'
  >
    <circle cx='444' cy='70' r='31' fill='#d36748' />
    <path
      fill='#cdd5c4'
      d='M0 70 50 88 91 56 115 63 153 43 177 55 196 81 212 78 257 119 366 143 467 76 499 86 540 54 578 66 602 49 660 68V200H0Z'
    />
    <path
      fill='#96b1a2'
      d='M0 100 40 76 86 105 115 97 150 124 200 105 248 142 322 171 412 118 458 128 490 106 517 112 581 74 620 81 660 52V200H0Z'
    />
    <path
      fill='#608e83'
      d='M0 62 56 98 99 115 120 134 166 127 219 159 393 174 446 143 486 151 532 119 563 130 628 86 660 112V200H0Z'
    />
    <path
      fill='#2e615b'
      d='M0 117 40 132 61 124 88 150 140 143 198 170 296 187 469 182 548 155 581 163 637 122 660 115V200H0Z'
    />
    <g fill='none' stroke='#405852' strokeWidth='1.8' strokeLinecap='round'>
      <path d='M211 43q9-1 13 6 2-10 13-13M185 63q6 0 10 4 2-7 9-8M243 60q6-1 9 3 2-6 9-8' />
    </g>
  </svg>
);

export default function HitoriGame({
  ready,
  verification,
  onStart,
  onResume,
  snapshot,
  onProgress,
  onFinish,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).hitori, [t]);
  const [difficulty, setDifficulty] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const starting = useRef(false);

  const begin = async (resume) => {
    if (starting.current || busy || (resume ? !onResume : !ready)) return;
    if (!resume && onResume && !confirm) {
      setConfirm(true);
      return;
    }
    starting.current = true;
    setBusy(true);
    setConfirm(false);
    setError('');
    try {
      const response = resume ? await onResume() : await onStart(difficulty);
      const puzzle = response?.data;
      if (!validRound(puzzle, resume ? undefined : difficulty)) {
        setError(
          typeof response?.error === 'string' && response.error
            ? response.error
            : t('games.hitori.invalid'),
        );
        return;
      }
      const saved =
        resume && validMarks(response.marks, puzzle.grid.length)
          ? response.marks
          : Array(puzzle.grid.length).fill(BLANK);
      setDifficulty(SIZES.indexOf(puzzle.size) + 1);
      setRound({ puzzle, saved });
      onProgress?.(puzzle.session_id, saved);
    } catch {
      setError(t('games.hitori.invalid'));
    } finally {
      starting.current = false;
      setBusy(false);
    }
  };

  if (round) {
    return (
      <Board
        puzzle={round.puzzle}
        saved={round.saved}
        snapshot={snapshot}
        name={names[difficulty - 1]}
        onProgress={onProgress}
        onFinish={onFinish}
        onLeave={() => {
          onLeave?.();
          setRound(null);
        }}
        symbol={symbol}
      />
    );
  }

  return (
    <section className='hitori-stage hitori-intro'>
      <div
        className='hitori-art'
        role='img'
        aria-label={t('games.hitori.example')}
      >
        {landscape}
        <div className='hitori-sample' aria-hidden='true'>
          <b className='is-circle'>2</b>
          <b>1</b>
          <b className='is-black'>2</b>
          <b>3</b>
          <b>2</b>
          <b>1</b>
          <b className='is-black'>3</b>
          <b>3</b>
          <b>2</b>
        </div>
      </div>
      <h1>{t('games.hitori.name')}</h1>
      <p>{t('games.hitori.description')}</p>
      <div
        className='hitori-levels'
        role='group'
        aria-label={t('games.hitori.levelLabel')}
      >
        {names.map((name, i) => (
          <button
            type='button'
            key={i}
            disabled={busy || confirm}
            aria-pressed={difficulty === i + 1}
            onClick={() => setDifficulty(i + 1)}
          >
            <strong>
              {SIZES[i]} × {SIZES[i]}
            </strong>
            {name}
          </button>
        ))}
      </div>
      <div className='hitori-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.hitori.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.hitori.cancel')}
            </button>
            <button
              type='button'
              className='hitori-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.hitori.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.hitori.resume')}
              </button>
            )}
            <button
              type='button'
              className='hitori-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={16} fill='currentColor' />
              {busy ? t('games.hitori.loading') : t('games.hitori.start')}
            </button>
          </>
        )}
      </div>
      {verification}
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

function Board({
  puzzle,
  saved,
  snapshot,
  name,
  onProgress,
  onFinish,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const { grid, size: n, session_id: sessionId } = puzzle;
  const [marks, setMarks] = useState(saved);
  const [history, setHistory] = useState([]);
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const focusCell = useRef(null);
  const sending = useRef(false);
  const lastSnapshot = useRef(snapshot);
  const locked = busy || retry || !!result;
  const { black, duplicates, adjacent, isolated, regions, solved } = useMemo(
    () => analyze(puzzle, marks),
    [puzzle, marks],
  );

  useEffect(() => {
    focusCell.current?.focus({ preventScroll: true });
  }, [selected, marks]);

  useEffect(() => {
    if (busy || result || lastSnapshot.current === snapshot) return;
    lastSnapshot.current = snapshot;
    const draft = snapshot?.value;
    if (draft?.session_id !== sessionId) {
      onLeave();
    } else if (!retry && validMarks(draft.marks, grid.length)) {
      // A move from another tab replaces the local undo history. Do not
      // echo it back into storage or change a pending submission.
      setHistory([]);
      setMarks(draft.marks);
      setError('');
    }
  }, [snapshot, busy, result, retry, sessionId, grid.length, onLeave]);

  const update = (next, i) => {
    if (locked || sending.current) return;
    setHistory((past) => [...past.slice(-99), { marks, selected: i }]);
    setMarks(next);
    onProgress?.(sessionId, next);
    setSelected(i);
    setError('');
  };
  const edit = (i, next = (marks[i] + 1) % 3) => {
    if (locked || marks[i] === next) return;
    const copy = marks.slice();
    copy[i] = next;
    update(copy, i);
  };
  const undo = () => {
    if (locked || sending.current || !history.length) return;
    const last = history.at(-1);
    setMarks(last.marks);
    onProgress?.(sessionId, last.marks);
    setSelected(last.selected);
    setHistory((past) => past.slice(0, -1));
    setError('');
  };

  const onKeyDown = (event) => {
    if (locked || event.altKey || event.isComposing) return;
    const key = event.key;
    if (event.metaKey || event.ctrlKey) {
      if (key.toLowerCase() !== 'z' || event.shiftKey) return;
      undo();
    } else if (Object.hasOwn(DIRECTIONS, key)) {
      const [dy, dx] = DIRECTIONS[key];
      const row = Math.floor(selected / n) + dy;
      const col = (selected % n) + dx;
      if (row >= 0 && row < n && col >= 0 && col < n)
        setSelected(row * n + col);
    } else if (key === 'Backspace' || key === 'Delete') {
      edit(selected, BLANK);
    } else if (key.toLowerCase() === 'b') {
      edit(selected, BLACK);
    } else if (key.toLowerCase() === 'o') {
      edit(selected, CIRCLE);
    } else if (key === ' ' || key === 'Enter') {
      if (!event.repeat) edit(selected);
    } else {
      return;
    }
    event.preventDefault();
  };

  const finish = async () => {
    if (sending.current || busy || result || !solved) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const payload = {
        session_id: sessionId,
        difficulty: SIZES.indexOf(n) + 1,
        cells: marks.map((mark) => Number(mark === BLACK)),
      };
      const response = await onFinish(payload);
      if (validReceipt(response?.data, payload)) {
        setResult(response.data);
        return;
      }
      const rejected = typeof response?.error === 'string' && response.error;
      setRetry(!rejected || !!(response.network || response.limited));
      setError(rejected || t('games.hitori.retry'));
    } catch {
      setRetry(true);
      setError(t('games.hitori.retry'));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  const positions = useMemo(
    () =>
      grid.map((digit, i) =>
        t('games.hitori.cell', {
          row: Math.floor(i / n) + 1,
          col: (i % n) + 1,
          digit,
        }),
      ),
    [grid, n, t],
  );
  const markNames = [
    t('games.hitori.undecided'),
    t('games.hitori.shaded'),
    t('games.hitori.circled'),
  ];
  const warnings = [
    t('games.hitori.duplicate'),
    t('games.hitori.touching'),
    t('games.hitori.isolated'),
  ];
  const checks = [
    [
      !duplicates.size,
      t('games.hitori.clean'),
      t('games.hitori.repeats', { total: duplicates.size }),
    ],
    [
      !adjacent.size,
      t('games.hitori.apart'),
      t('games.hitori.neighbors', { total: adjacent.size }),
    ],
    [
      regions === 1,
      t('games.hitori.joined'),
      t('games.hitori.split', { total: regions }),
    ],
  ];

  return (
    <section
      className='hitori-stage hitori-round'
      aria-label={t('games.hitori.board')}
    >
      <div className='hitori-play'>
        <header className='hitori-stats'>
          <button
            type='button'
            onClick={onLeave}
            disabled={locked}
            aria-label={t('games.hitori.change')}
          >
            <ChevronLeft size={16} />
            {name}
          </button>
          <b>
            {n} × {n}
          </b>
          <span>{t('games.hitori.blackCount', { total: black })}</span>
        </header>
        <div
          className='hitori-board'
          role='group'
          aria-label={t('games.hitori.board')}
          onKeyDown={onKeyDown}
          style={{ '--size': n }}
        >
          {grid.map((digit, i) => {
            const flags = [duplicates.has(i), adjacent.has(i), isolated.has(i)];
            const label = [
              positions[i],
              markNames[marks[i]],
              ...warnings.filter((_, j) => flags[j]),
            ];
            return (
              <button
                type='button'
                key={i}
                className={[
                  'hitori-cell',
                  marks[i] === BLACK && 'is-black',
                  marks[i] === CIRCLE && 'is-circle',
                  flags[0] && 'is-duplicate',
                  flags[1] && 'is-adjacent',
                  flags[2] && 'is-isolated',
                ]
                  .filter(Boolean)
                  .join(' ')}
                ref={selected === i ? focusCell : null}
                aria-label={label.join(', ')}
                aria-invalid={flags.some(Boolean)}
                tabIndex={selected === i ? 0 : -1}
                disabled={locked}
                onClick={() => edit(i)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  edit(i, marks[i] === CIRCLE ? BLANK : CIRCLE);
                }}
              >
                {digit}
              </button>
            );
          })}
        </div>
        <div className='hitori-checks' role='status' aria-atomic='true'>
          {checks.map(([ok, success, failure], i) => (
            <span key={i} className={ok ? 'is-ok' : 'is-warning'}>
              {ok ? <CircleCheck size={16} /> : <CircleAlert size={16} />}
              {ok ? success : failure}
            </span>
          ))}
        </div>
        {!solved && (
          <p className='hitori-guide'>
            {adjacent.size
              ? t('games.hitori.adjacentHint')
              : regions !== 1
                ? t('games.hitori.splitHint')
                : t('games.hitori.duplicateHint')}
          </p>
        )}
        {result ? (
          <div className='hitori-result' role='status'>
            <strong>
              <Check size={21} />
              {t('games.hitori.solved')}
            </strong>
            <p>{message.text}</p>
            {message.note && <p>{message.note}</p>}
            <button type='button' className='hitori-primary' onClick={onLeave}>
              {t('games.hitori.again')}
            </button>
          </div>
        ) : (
          <>
            <div className='hitori-actions'>
              <button
                type='button'
                disabled={locked || !history.length}
                onClick={undo}
              >
                <Undo2 size={17} />
                {t('games.hitori.undo')}
              </button>
              <button
                type='button'
                disabled={locked || !marks.some(Boolean)}
                onClick={() => update(Array(grid.length).fill(BLANK), selected)}
              >
                <RotateCcw size={17} />
                {t('games.hitori.reset')}
              </button>
              <button
                type='button'
                className='hitori-primary'
                disabled={busy || !solved}
                onClick={finish}
              >
                <Check size={17} />
                {busy
                  ? t('games.hitori.submitting')
                  : retry
                    ? t('games.hitori.retry')
                    : t('games.hitori.finish')}
              </button>
            </div>
            <p className='hitori-hint'>{t('games.hitori.cycle')}</p>
            {error && <p role='alert'>{error}</p>}
          </>
        )}
      </div>
    </section>
  );
}

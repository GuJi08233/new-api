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
  Eraser,
  Pencil,
  Play,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import { analyze, SIZES, validDraftGrid, validPuzzle } from './engine';

const SIGNS = { '<': '<', '>': '>', '^': '∧', v: '∨' };
const DIRECTIONS = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};

export default function FutoshikiGame({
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
  const names = useMemo(() => getGameLevelNames(t).futoshiki, [t]);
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
      const puzzle = response.data;
      if (
        !validPuzzle(puzzle) ||
        !Number.isSafeInteger(puzzle.session_id) ||
        puzzle.session_id <= 0 ||
        (!resume && puzzle.difficulty !== difficulty)
      ) {
        setError(response.error || t('games.futoshiki.invalid'));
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
        onLeave={() => {
          onLeave?.(round.puzzle.session_id);
          setRound(null);
        }}
        symbol={symbol}
      />
    );

  return (
    <section className='futo-stage futo-intro'>
      <div
        className='futo-example'
        role='img'
        aria-label={t('games.futoshiki.example')}
      >
        <b>1</b>
        <span>&lt;</span>
        <b>3</b>
        <span>∧</span>
        <i />
        <span>∨</span>
        <b>4</b>
        <span>&gt;</span>
        <b>2</b>
      </div>
      <h1>{t('games.futoshiki.name')}</h1>
      <p>{t('games.futoshiki.description')}</p>
      <div
        className='futo-levels'
        role='group'
        aria-label={t('games.futoshiki.levelLabel')}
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
        {t('games.futoshiki.rules', { size: SIZES[difficulty - 1] })}
      </p>
      <div className='futo-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.futoshiki.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.futoshiki.cancel')}
            </button>
            <button
              type='button'
              className='futo-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.futoshiki.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.futoshiki.resume')}
              </button>
            )}
            <button
              type='button'
              className='futo-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.futoshiki.loading') : t('games.futoshiki.start')}
            </button>
          </>
        )}
      </div>
      {verification}
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

// Pencil marks use one bit per candidate. Never restore notes on a fixed or
// filled square, or a draft which changes even one of the starting digits.
function draftFor(puzzle, saved) {
  const restore = validDraftGrid(puzzle, saved?.grid);
  const grid = restore ? saved.grid : puzzle.givens;
  const notes = grid.map((digit, i) => {
    const mask = restore && saved.notes?.[i];
    return !digit &&
      Number.isInteger(mask) &&
      mask > 0 &&
      mask < 1 << puzzle.size
      ? mask
      : 0;
  });
  const selected =
    restore &&
    Number.isInteger(saved.selected) &&
    puzzle.givens[saved.selected] === 0
      ? saved.selected
      : puzzle.givens.indexOf(0);
  return { grid, notes, selected };
}

function Round({ puzzle, saved, name, onProgress, onFinish, onLeave, symbol }) {
  const { t } = useTranslation();
  const { size: n, session_id: sessionId, givens } = puzzle;
  const [draft, setDraft] = useState(() => draftFor(puzzle, saved));
  const { grid, notes, selected } = draft;
  const [history, setHistory] = useState([]);
  const [pencil, setPencil] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const selectedCell = useRef(null);
  const analysis = useMemo(() => analyze(puzzle, grid), [puzzle, grid]);
  const { filled, total, conflicts, duplicates, edges, solved } = analysis;
  const digits = Array.from({ length: n }, (_, i) => i + 1);
  const locked = busy || retry || !!result;

  useEffect(() => {
    // Erase and undo can disable the button that was just pressed.
    // Keep keyboard input on the square after every edit.
    selectedCell.current?.focus({ preventScroll: true });
  }, [draft]);

  useEffect(() => {
    if (!result) onProgress?.(sessionId, draft);
  }, [sessionId, draft, onProgress, result]);

  const update = (next) => {
    if (locked) return;
    setHistory((past) => [...past.slice(-99), draft]);
    setDraft(next);
    setError('');
  };

  const edit = (digit) => {
    if (locked || givens[selected] || digit < 0 || digit > n) return;
    if (!digit && !grid[selected] && !notes[selected]) return;
    const nextGrid = grid.slice();
    const nextNotes = notes.slice();
    if (pencil && digit) {
      nextGrid[selected] = 0;
      nextNotes[selected] ^= 1 << (digit - 1);
    } else {
      nextGrid[selected] = grid[selected] === digit ? 0 : digit;
      nextNotes[selected] = 0;
      if (nextGrid[selected]) {
        // Committing a value clears that candidate in both lines. Undo
        // restores all affected marks in the same step.
        const bit = 1 << (digit - 1);
        for (let k = 0; k < n; k++) {
          nextNotes[Math.floor(selected / n) * n + k] &= ~bit;
          nextNotes[k * n + (selected % n)] &= ~bit;
        }
      }
    }
    update({ grid: nextGrid, notes: nextNotes, selected });
  };

  const undo = () => {
    if (locked || !history.length) return;
    setDraft(history.at(-1));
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
      let row = Math.floor(selected / n) + dy;
      let col = (selected % n) + dx;
      while (row >= 0 && row < n && col >= 0 && col < n) {
        const next = row * n + col;
        if (!givens[next]) {
          setDraft({ ...draft, selected: next });
          break;
        }
        row += dy;
        col += dx;
      }
    } else if (key === 'Backspace' || key === 'Delete' || key === '0') {
      edit(0);
    } else if (key.toLowerCase() === 'p') {
      if (!event.repeat) setPencil((on) => !on);
    } else if (/^[1-6]$/.test(key) && Number(key) <= n) {
      if (!event.repeat) edit(Number(key));
    } else {
      return;
    }
    event.preventDefault();
  };

  const finish = async () => {
    if (!solved || busy || result) return;
    setError('');
    setBusy(true);
    try {
      const response = await onFinish({
        session_id: sessionId,
        difficulty: puzzle.difficulty,
        grid,
      });
      setRetry(!!(response.network || response.limited));
      if (response.data) setResult(response.data);
      else setError(response.error || t('games.futoshiki.retry'));
    } finally {
      setBusy(false);
    }
  };
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  const positions = useMemo(
    () =>
      givens.map((_, i) =>
        t('games.futoshiki.cell', {
          row: Math.floor(i / n) + 1,
          col: (i % n) + 1,
        }),
      ),
    [givens, n, t],
  );
  const statusLabels = {
    pending: t('games.futoshiki.unchecked'),
    satisfied: t('games.futoshiki.satisfied'),
    violated: t('games.futoshiki.violation'),
  };

  return (
    <section
      className='futo-stage'
      onKeyDown={onKeyDown}
      aria-label={t('games.futoshiki.board')}
    >
      <div className='futo-play' style={{ '--n': n }}>
        <header className='futo-stats'>
          <button
            type='button'
            disabled={locked}
            onClick={onLeave}
            aria-label={t('games.futoshiki.change')}
          >
            <ChevronLeft size={16} />
            {name}
          </button>
          <span>
            {t('games.futoshiki.filled')}{' '}
            <b>
              {filled}/{total}
            </b>
          </span>
          <span role='status' className={conflicts.size ? 'has-conflicts' : ''}>
            {t('games.futoshiki.conflicts')} <b>{conflicts.size}</b>
          </span>
        </header>
        <progress
          value={filled}
          max={total}
          aria-label={t('games.futoshiki.progress')}
        />
        <div className='futo-board'>
          {grid.map((value, i) => {
            const active = i === selected && !result;
            const peer =
              Math.floor(selected / n) === Math.floor(i / n) ||
              selected % n === i % n;
            const marks = digits.filter((d) => notes[i] & (1 << (d - 1)));
            const label = [
              positions[i],
              value ||
                (marks.length
                  ? t('games.futoshiki.notes') + ' ' + marks.join(' ')
                  : t('games.futoshiki.empty')),
            ];
            if (givens[i]) label.push(t('games.futoshiki.given'));
            if (duplicates.has(i)) label.push(t('games.futoshiki.duplicate'));
            for (const { lo, hi, status } of edges) {
              if (i !== lo && i !== hi) continue;
              label.push(
                i === lo
                  ? t('games.futoshiki.smaller', { cell: positions[hi] })
                  : t('games.futoshiki.larger', { cell: positions[lo] }),
                statusLabels[status],
              );
            }
            return (
              <div className='futo-slot' key={i}>
                <button
                  type='button'
                  className={[
                    'futo-cell',
                    givens[i] && 'is-given',
                    peer && !result && 'is-peer',
                    conflicts.has(i) && 'is-conflict',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  ref={active ? selectedCell : null}
                  aria-pressed={active}
                  aria-label={label.join(', ')}
                  aria-invalid={conflicts.has(i)}
                  tabIndex={active ? 0 : -1}
                  disabled={locked || !!givens[i]}
                  onClick={() => {
                    if (!locked && !givens[i])
                      setDraft({ ...draft, selected: i });
                  }}
                >
                  {value ||
                    (marks.length > 0 && (
                      <span className='futo-notes'>
                        {digits.map((d) => (
                          <span key={d}>{marks.includes(d) ? d : ''}</span>
                        ))}
                      </span>
                    ))}
                </button>
                {edges
                  .filter((e) => e.cell === i)
                  .map(({ op, status }) => (
                    <span
                      key={op}
                      aria-hidden='true'
                      className={`futo-sign ${op === '^' || op === 'v' ? 'is-vertical' : 'is-horizontal'} is-${status}`}
                    >
                      {SIGNS[op]}
                    </span>
                  ))}
              </div>
            );
          })}
        </div>
        {result ? (
          <div className='futo-result' role='status'>
            <strong>
              <Check size={22} />
              {t('games.futoshiki.solved')}
            </strong>
            <p>{message.text}</p>
            {message.note && <p>{message.note}</p>}
            <button type='button' className='futo-primary' onClick={onLeave}>
              {t('games.futoshiki.again')}
            </button>
          </div>
        ) : (
          <>
            <div
              className='futo-keypad'
              role='group'
              aria-label={t('games.futoshiki.keypad')}
            >
              {digits.map((digit) => (
                <button
                  key={digit}
                  type='button'
                  disabled={locked}
                  onClick={() => edit(digit)}
                  aria-pressed={
                    pencil
                      ? !!(notes[selected] & (1 << (digit - 1)))
                      : grid[selected] === digit
                  }
                >
                  {digit}
                </button>
              ))}
            </div>
            <div className='futo-toolbar'>
              <button
                type='button'
                disabled={locked}
                aria-pressed={pencil}
                onClick={() => setPencil((on) => !on)}
              >
                <Pencil size={17} />
                {t('games.futoshiki.pencil')}
              </button>
              <button
                type='button'
                disabled={locked || !history.length}
                onClick={undo}
              >
                <Undo2 size={17} />
                {t('games.futoshiki.undo')}
              </button>
              <button
                type='button'
                disabled={locked || (!grid[selected] && !notes[selected])}
                onClick={() => edit(0)}
              >
                <Eraser size={17} />
                {t('games.futoshiki.erase')}
              </button>
              <button
                type='button'
                disabled={locked || (!filled && !notes.some(Boolean))}
                onClick={() => update(draftFor(puzzle))}
              >
                <RotateCcw size={17} />
                {t('games.futoshiki.reset')}
              </button>
            </div>
            {solved ? (
              <button
                type='button'
                className='futo-primary'
                disabled={busy}
                onClick={finish}
              >
                <Check size={18} />
                {busy
                  ? t('games.futoshiki.submitting')
                  : retry
                    ? t('games.futoshiki.retry')
                    : t('games.futoshiki.finish')}
              </button>
            ) : (
              <p className='futo-hint'>
                {pencil
                  ? t('games.futoshiki.pencilOn')
                  : t('games.futoshiki.rules', { size: n })}
              </p>
            )}
            {error && <p role='alert'>{error}</p>}
          </>
        )}
      </div>
    </section>
  );
}

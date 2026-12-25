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
import { initialDraft } from './draft';
import { analyze, SIZES, validPuzzle } from './engine';

const DIRECTIONS = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};

export default function SkyscrapersGame({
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
  const names = useMemo(() => getGameLevelNames(t).skyscrapers, [t]);
  const mountedRef = useRef(true);
  const beginRef = useRef(false);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const begin = async (resume) => {
    if (beginRef.current || busy || (resume ? !onResume : !ready)) return;
    if (!resume && onResume && !confirm) {
      setConfirm(true);
      return;
    }
    beginRef.current = true;
    setBusy(true);
    setConfirm(false);
    setError('');
    try {
      const response = resume ? await onResume() : await onStart(level);
      if (!mountedRef.current) return;
      const puzzle = response.data;
      if (
        !validPuzzle(puzzle) ||
        !Number.isSafeInteger(puzzle.session_id) ||
        puzzle.session_id <= 0 ||
        (!resume && puzzle.level !== level)
      ) {
        setError(response.error || t('games.skyscrapers.invalid'));
        return;
      }
      setLevel(puzzle.level);
      setRound({ puzzle, saved: resume ? response.draft : null });
    } finally {
      beginRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  if (round)
    return (
      <Round
        puzzle={round.puzzle}
        saved={round.saved}
        name={names[level - 1]}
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
    <section className='sky-stage sky-intro'>
      <div
        className='sky-intro-art'
        role='img'
        aria-label={t('games.skyscrapers.example')}
      >
        <span />
        <span />
        <span />
        <span />
        <span />
      </div>
      <h1>{t('games.skyscrapers.name')}</h1>
      <p>{t('games.skyscrapers.description')}</p>
      <div
        className='sky-levels'
        role='group'
        aria-label={t('games.skyscrapers.levelLabel')}
      >
        {names.map((name, i) => (
          <button
            type='button'
            key={name}
            disabled={busy || confirm}
            aria-pressed={level === i + 1}
            onClick={() => setLevel(i + 1)}
          >
            <strong>
              {SIZES[i]}×{SIZES[i]}
            </strong>
            {name}
          </button>
        ))}
      </div>
      <p aria-live='polite'>
        {t('games.skyscrapers.rules', { size: SIZES[level - 1] })}
      </p>
      <div className='sky-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.skyscrapers.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.skyscrapers.cancel')}
            </button>
            <button
              type='button'
              className='sky-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.skyscrapers.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.skyscrapers.resume')}
              </button>
            )}
            <button
              type='button'
              className='sky-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy
                ? t('games.skyscrapers.loading')
                : t('games.skyscrapers.start')}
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
  const mountedRef = useRef(true);
  const finishRef = useRef(false);
  const { size: n, session_id: sessionId, givens } = puzzle;
  const [draft, setDraft] = useState(() => initialDraft(puzzle, saved));
  const { grid, notes, selected } = draft;
  const [history, setHistory] = useState([]);
  const [pencil, setPencil] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const selectedCell = useRef(null);
  const analysis = useMemo(() => analyze(puzzle, grid), [puzzle, grid]);
  const { filled, total, conflicts, duplicates, clues, solved } = analysis;
  const digits = Array.from({ length: n }, (_, i) => i + 1);
  const locked = busy || retry || !!result;
  const clueAt = useMemo(() => {
    const map = new Map();
    for (const clue of clues) map.set(`${clue.side}:${clue.index}`, clue);
    return map;
  }, [clues]);

  useEffect(() => {
    selectedCell.current?.focus({ preventScroll: true });
  }, [draft]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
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
    if (!locked && history.length) {
      setDraft(history.at(-1));
      setHistory((past) => past.slice(0, -1));
      setError('');
    }
  };
  const onKeyDown = (event) => {
    if (locked || event.altKey || event.isComposing) return;
    const key = event.key;
    if (event.metaKey || event.ctrlKey) {
      if (key.toLowerCase() === 'z' && !event.shiftKey) undo();
      else return;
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
    } else if (key === 'Backspace' || key === 'Delete' || key === '0') edit(0);
    else if (key.toLowerCase() === 'p') {
      if (!event.repeat) setPencil((value) => !value);
    } else if (/^[1-6]$/.test(key) && Number(key) <= n) {
      if (!event.repeat) edit(Number(key));
    } else return;
    event.preventDefault();
  };
  const finish = async () => {
    if (finishRef.current || !solved || busy || result) return;
    finishRef.current = true;
    setError('');
    setBusy(true);
    try {
      const response = await onFinish({
        session_id: sessionId,
        level: puzzle.level,
        grid,
      });
      if (!mountedRef.current) return;
      setRetry(!!(response.network || response.limited));
      if (response.data) setResult(response.data);
      else setError(response.error || t('games.skyscrapers.retry'));
    } finally {
      finishRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  const statusLabels = {
    pending: t('games.skyscrapers.unchecked'),
    satisfied: t('games.skyscrapers.satisfied'),
    violated: t('games.skyscrapers.violation'),
  };
  const coordinate = (i) =>
    t('games.skyscrapers.cell', {
      row: Math.floor(i / n) + 1,
      col: (i % n) + 1,
    });
  const cellLabel = (i) =>
    `${coordinate(i)}, ${grid[i] || t('games.skyscrapers.empty')}${givens[i] ? `, ${t('games.skyscrapers.given')}` : ''}${duplicates.has(i) ? `, ${t('games.skyscrapers.duplicate')}` : ''}${notes[i] ? `, ${t('games.skyscrapers.notes')} ${digits.filter((digit) => notes[i] & (1 << (digit - 1))).join(', ')}` : ''}`;
  const clueCell = (side, index) => {
    const clue = clueAt.get(`${side}:${index}`);
    const arrow = { top: '↓', bottom: '↑', left: '→', right: '←' }[side];
    const label =
      clue &&
      `${arrow} ${clue.value}, ${coordinate(clue.cells[0])}, ${statusLabels[clue.status]}`;
    return (
      <span
        key={`${side}-${index}`}
        className={`sky-clue sky-${side} is-${clue?.status || 'hidden'}`}
        role={clue ? 'img' : undefined}
        aria-label={label}
        title={label}
      >
        {clue?.value}
      </span>
    );
  };

  return (
    <section
      className='sky-stage'
      onKeyDown={onKeyDown}
      aria-label={t('games.skyscrapers.board')}
    >
      <div className='sky-play' style={{ '--n': n }}>
        <header className='sky-stats'>
          <button
            type='button'
            disabled={locked}
            onClick={onLeave}
            aria-label={t('games.skyscrapers.change')}
          >
            <ChevronLeft size={16} />
            {name}
          </button>
          <span>
            {t('games.skyscrapers.filled')}{' '}
            <b>
              {filled}/{total}
            </b>
          </span>
          <span className={conflicts.size ? 'has-conflicts' : ''}>
            {t('games.skyscrapers.conflicts')} <b>{conflicts.size}</b>
          </span>
        </header>
        <progress
          value={filled}
          max={total}
          aria-label={t('games.skyscrapers.progress')}
        />
        <div className='sky-board'>
          <span className='sky-corner' />
          {Array.from({ length: n }, (_, i) => clueCell('top', i))}
          <span className='sky-corner' />
          {Array.from({ length: n }, (_, row) => (
            <React.Fragment key={row}>
              {clueCell('left', row)}
              {Array.from({ length: n }, (_, col) => {
                const i = row * n + col;
                const active = i === selected && !result;
                const peer =
                  Math.floor(selected / n) === row || selected % n === col;
                return (
                  <button
                    type='button'
                    key={i}
                    className={[
                      'sky-cell',
                      givens[i] && 'is-given',
                      peer && !result && 'is-peer',
                      conflicts.has(i) && 'is-conflict',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    ref={active ? selectedCell : null}
                    aria-pressed={active}
                    aria-label={cellLabel(i)}
                    aria-invalid={conflicts.has(i)}
                    tabIndex={active ? 0 : -1}
                    disabled={locked || !!givens[i]}
                    onClick={() =>
                      !locked &&
                      !givens[i] &&
                      setDraft({ ...draft, selected: i })
                    }
                  >
                    {grid[i] ||
                      (notes[i] > 0 && (
                        <span className='sky-notes'>
                          {digits.map((digit) => (
                            <i key={digit}>
                              {notes[i] & (1 << (digit - 1)) ? digit : ''}
                            </i>
                          ))}
                        </span>
                      ))}
                  </button>
                );
              })}
              {clueCell('right', row)}
            </React.Fragment>
          ))}
          <span className='sky-corner' />
          {Array.from({ length: n }, (_, i) => clueCell('bottom', i))}
          <span className='sky-corner' />
        </div>
        {result ? (
          <div className='sky-result' role='status'>
            <strong>
              <Check size={22} />
              {t('games.skyscrapers.solved')}
            </strong>
            <p>{message.text}</p>
            {message.note && <p>{message.note}</p>}
            <button type='button' className='sky-primary' onClick={onLeave}>
              {t('games.skyscrapers.again')}
            </button>
          </div>
        ) : (
          <>
            <div
              className='sky-keypad'
              role='group'
              aria-label={t('games.skyscrapers.keypad')}
            >
              {digits.map((digit) => (
                <button
                  type='button'
                  key={digit}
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
            <div className='sky-toolbar'>
              <button
                type='button'
                disabled={locked}
                aria-pressed={pencil}
                onClick={() => setPencil((value) => !value)}
              >
                <Pencil size={17} />
                {t('games.skyscrapers.pencil')}
              </button>
              <button
                type='button'
                disabled={locked || !history.length}
                onClick={undo}
              >
                <Undo2 size={17} />
                {t('games.skyscrapers.undo')}
              </button>
              <button
                type='button'
                disabled={locked || (!grid[selected] && !notes[selected])}
                onClick={() => edit(0)}
              >
                <Eraser size={17} />
                {t('games.skyscrapers.erase')}
              </button>
              <button
                type='button'
                disabled={locked || (!filled && !notes.some(Boolean))}
                onClick={() => update(initialDraft(puzzle))}
              >
                <RotateCcw size={17} />
                {t('games.skyscrapers.reset')}
              </button>
            </div>
            {solved ? (
              <button
                type='button'
                className='sky-primary sky-finish'
                disabled={busy}
                onClick={finish}
              >
                <Check size={18} />
                {busy
                  ? t('games.skyscrapers.submitting')
                  : retry
                    ? t('games.skyscrapers.retry')
                    : t('games.skyscrapers.finish')}
              </button>
            ) : (
              <p className='sky-hint'>
                {pencil
                  ? t('games.skyscrapers.pencilOn')
                  : t('games.skyscrapers.tip', { size: n })}
              </p>
            )}
            {error && <p role='alert'>{error}</p>}
          </>
        )}
      </div>
    </section>
  );
}

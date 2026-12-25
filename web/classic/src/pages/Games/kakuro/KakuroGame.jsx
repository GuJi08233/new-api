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

const EMPTY_NOTES = () => Array.from({ length: 10 }, () => false);
export default function KakuroGame({
  ready,
  onStart,
  onResume,
  onProgress,
  onFinish,
  onLeave,
  symbol,
  verification,
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).kakuro, [t]);
  const [difficulty, setDifficulty] = useState(1);
  const [round, setRound] = useState(null);
  const [grid, setGrid] = useState([]);
  const [notes, setNotes] = useState({});
  const [selected, setSelected] = useState(-1);
  const [history, setHistory] = useState([]);
  const [pencil, setPencil] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(false);
  const stage = useRef(null);

  useEffect(() => {
    if (round) stage.current?.focus({ preventScroll: true });
  }, [round]);

  useEffect(() => {
    if (round && !result)
      onProgress?.(round.session_id, { grid, notes, selected });
  }, [grid, notes, onProgress, result, round, selected]);

  const begin = async (resume) => {
    if (busy || (resume ? !onResume : !ready)) return;
    setBusy(true);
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
        setError(response.error || t('加载失败，请刷新重试'));
        return;
      }
      const saved = response.marks;
      const canRestore = resume && validDraftGrid(puzzle, saved?.grid);
      const nextGrid = canRestore
        ? saved.grid
        : Array(puzzle.size ** 2).fill(0);
      const nextNotes = {};
      if (canRestore) {
        for (const [i, cell] of puzzle.cells.entries()) {
          const marks = saved.notes?.[i];
          if (
            cell.kind === 'white' &&
            nextGrid[i] === 0 &&
            Array.isArray(marks) &&
            marks.length === 10 &&
            marks.every((mark) => typeof mark === 'boolean')
          )
            nextNotes[i] = marks;
        }
      }
      setGrid(nextGrid);
      setNotes(nextNotes);
      setSelected(
        canRestore &&
          Number.isInteger(saved.selected) &&
          puzzle.cells[saved.selected]?.kind === 'white'
          ? saved.selected
          : puzzle.cells.findIndex((cell) => cell.kind === 'white'),
      );
      setPencil(false);
      setHistory([]);
      setDifficulty(puzzle.difficulty);
      setRound(puzzle);
      setResult(null);
      setRetry(false);
    } finally {
      setBusy(false);
    }
  };

  const analysis = useMemo(() => round && analyze(round, grid), [round, grid]);
  const selectedRuns = new Set(
    analysis?.runs
      .filter((run) => run.cells.includes(selected))
      .flatMap((run) => run.cells),
  );
  const locked = busy || retry || !!result;

  const update = (nextGrid, nextNotes = notes, nextSelected = selected) => {
    setHistory((past) => [...past.slice(-99), { grid, notes, selected }]);
    setGrid(nextGrid);
    setNotes(nextNotes);
    setSelected(nextSelected);
    setError('');
  };

  const edit = (value) => {
    if (
      locked ||
      !round ||
      selected < 0 ||
      round.cells[selected]?.kind !== 'white'
    )
      return;
    const current = grid[selected] || 0;
    const nextGrid = grid.slice();
    const nextNotes = { ...notes };
    if (pencil && value > 0) {
      const marks = Array.isArray(nextNotes[selected])
        ? nextNotes[selected].slice()
        : EMPTY_NOTES();
      marks[value] = !marks[value];
      nextNotes[selected] = marks;
      if (current) nextGrid[selected] = 0;
    } else {
      nextGrid[selected] = current === value ? 0 : value;
      delete nextNotes[selected];
    }
    update(nextGrid, nextNotes);
  };

  const move = (rowDelta, colDelta) => {
    if (!round || selected < 0) return;
    const n = round.size;
    let row = Math.floor(selected / n),
      col = selected % n;
    for (let tries = 0; tries < n; tries += 1) {
      row = (row + rowDelta + n) % n;
      col = (col + colDelta + n) % n;
      const index = row * n + col;
      if (round.cells[index].kind === 'white') {
        setSelected(index);
        return;
      }
    }
  };

  const onKeyDown = (event) => {
    if (locked || event.ctrlKey || event.metaKey || event.altKey) return;
    if (/^[1-9]$/.test(event.key)) {
      event.preventDefault();
      edit(Number(event.key));
    } else if (
      event.key === '0' ||
      event.key === 'Backspace' ||
      event.key === 'Delete'
    ) {
      event.preventDefault();
      edit(0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      move(-1, 0);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      move(1, 0);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      move(0, -1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      move(0, 1);
    }
  };

  const undo = () => {
    if (locked || history.length === 0) return;
    const previous = history[history.length - 1];
    setHistory((past) => past.slice(0, -1));
    setGrid(previous.grid);
    setNotes(previous.notes);
    setSelected(previous.selected);
  };

  const reset = () => {
    if (locked || !round) return;
    update(Array(round.size ** 2).fill(0), {});
  };

  const finish = async () => {
    if (busy || result || !analysis?.solved) return;
    setBusy(true);
    setError('');
    try {
      const response = await onFinish({
        session_id: round.session_id,
        difficulty: round.difficulty,
        grid,
      });
      setRetry(!!(response.network || response.limited));
      if (!response.data) {
        setError(response.error || t('games.kakuro.retry'));
        return;
      }
      setResult(response.data);
    } finally {
      setBusy(false);
    }
  };

  const leave = () => {
    onLeave?.(round.session_id);
    setRound(null);
    setGrid([]);
    setNotes({});
    setHistory([]);
    setResult(null);
    setRetry(false);
    setError('');
  };

  if (!round)
    return (
      <section className='kakuro-stage kakuro-intro'>
        <div className='kakuro-mark' aria-hidden='true'>
          <span>Σ</span>
          <i>↘</i>
        </div>
        <h1>{t('games.kakuro.name')}</h1>
        <p>
          {t('games.kakuro.description')}
          <br />
          {t('games.kakuro.rules')}
        </p>
        <div className='kakuro-levels' role='group' aria-label={t('难度')}>
          {names.map((name, index) => (
            <button
              key={name}
              type='button'
              aria-pressed={difficulty === index + 1}
              disabled={busy}
              onClick={() => setDifficulty(index + 1)}
            >
              <strong>
                {SIZES[index]}×{SIZES[index]}
              </strong>
              {name}
            </button>
          ))}
        </div>
        {onResume && (
          <button
            className='kakuro-resume'
            type='button'
            disabled={busy}
            onClick={() => begin(true)}
          >
            {t('继续游戏')}
          </button>
        )}
        {verification}
        <button
          type='button'
          className='kakuro-primary'
          disabled={!ready || busy}
          onClick={() => begin(false)}
        >
          <Play size={16} fill='currentColor' />
          {busy ? t('加载中') : t('games.kakuro.start')}
        </button>
        {error && <p role='alert'>{error}</p>}
      </section>
    );

  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  return (
    <section
      ref={stage}
      className='kakuro-stage'
      onKeyDown={onKeyDown}
      tabIndex={0}
      aria-label={t('games.kakuro.board')}
    >
      <header className='kakuro-stats'>
        <button
          type='button'
          disabled={locked}
          onClick={leave}
          aria-label={t('games.kakuro.change')}
        >
          <ChevronLeft size={16} />
          {names[round.difficulty - 1]}
        </button>
        <span>
          {analysis.filled}/{analysis.total}
        </span>
        <span>
          {t('games.kakuro.conflicts')} <b>{analysis.conflicts.length}</b>
        </span>
      </header>
      <div className='kakuro-board-scroll'>
        <div className='kakuro-board' style={{ '--kakuro-size': round.size }}>
          {round.cells.map((cell, index) => {
            const value = grid[index];
            const conflict = analysis.conflicts.includes(index);
            if (cell.kind === 'black')
              return <div className='kakuro-cell is-black' key={index} />;
            if (cell.kind === 'clue')
              return (
                <div className='kakuro-cell is-clue' key={index}>
                  {cell.across && (
                    <span
                      className='kakuro-across'
                      aria-label={t('games.kakuro.acrossSum')}
                    >
                      {cell.across}
                    </span>
                  )}
                  {cell.down && (
                    <span
                      className='kakuro-down'
                      aria-label={t('games.kakuro.downSum')}
                    >
                      {cell.down}
                    </span>
                  )}
                </div>
              );
            const marks = notes[index];
            return (
              <button
                key={index}
                type='button'
                className={`kakuro-cell is-white${selected === index ? ' is-selected' : ''}${selectedRuns.has(index) ? ' is-run' : ''}${conflict ? ' is-conflict' : ''}`}
                aria-pressed={selected === index}
                aria-label={[
                  t('games.kakuro.cell', {
                    row: Math.floor(index / round.size) + 1,
                    col: (index % round.size) + 1,
                  }),
                  value ||
                    marks
                      ?.map((on, digit) => on && digit)
                      .filter(Boolean)
                      .join(' '),
                ]
                  .filter(Boolean)
                  .join(', ')}
                onClick={() => setSelected(index)}
                disabled={locked}
              >
                {value ||
                  (marks && (
                    <span className='kakuro-notes'>
                      {marks.slice(1).map((on, i) => (
                        <span key={i}>{on ? i + 1 : ''}</span>
                      ))}
                    </span>
                  ))}
              </button>
            );
          })}
        </div>
      </div>
      <div className='kakuro-toolbar'>
        <button
          type='button'
          onClick={() => setPencil((on) => !on)}
          disabled={locked}
          aria-pressed={pencil}
        >
          <Pencil size={17} />
          {t('games.kakuro.pencil')}
        </button>
        <button
          type='button'
          onClick={undo}
          disabled={locked || !history.length}
        >
          <Undo2 size={17} />
          {t('games.kakuro.undo')}
        </button>
        <button
          type='button'
          onClick={reset}
          disabled={locked || (!analysis.filled && !Object.keys(notes).length)}
        >
          <RotateCcw size={17} />
          {t('games.kakuro.reset')}
        </button>
        <button
          type='button'
          onClick={() => edit(0)}
          disabled={locked || selected < 0}
        >
          <Eraser size={17} />
          {t('games.kakuro.erase')}
        </button>
      </div>
      <div className='kakuro-keypad' aria-label={t('games.kakuro.keypad')}>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => (
          <button
            key={digit}
            type='button'
            onClick={() => edit(digit)}
            disabled={locked}
          >
            {digit}
          </button>
        ))}
      </div>
      {analysis.solved && !result && (
        <button
          className='kakuro-primary'
          type='button'
          onClick={finish}
          disabled={busy}
        >
          <Check size={17} />
          {retry ? t('games.kakuro.retry') : t('games.kakuro.finish')}
        </button>
      )}
      {error && <p role='alert'>{error}</p>}
      {result && (
        <div className='kakuro-result' role='status'>
          <strong>{t('games.kakuro.solved')}</strong>
          <p>{message.text}</p>
          {message.note && <p>{message.note}</p>}
          <button type='button' onClick={leave}>
            {t('games.kakuro.again')}
          </button>
        </div>
      )}
    </section>
  );
}

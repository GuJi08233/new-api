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
import { Check, Eraser, Flag, PencilLine, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { shouldIgnoreGameKey } from '../common/gameKeys';
import { feedback, verify } from './engine';

export const progressKey = 'game-kenken-progress';

function initialEntries({ session_id, size }, storage) {
  const { value } = storage.read(progressKey);
  const length = size * size;
  const valid = (items, max) =>
    Array.isArray(items) &&
    items.length === length &&
    items.every((v) => Number.isInteger(v) && v >= 0 && v <= max);
  if (
    value?.session_id === session_id &&
    valid(value.grid, size) &&
    valid(value.notes, (1 << size) - 1)
  ) {
    return { grid: value.grid, notes: value.notes };
  }
  return { grid: Array(length).fill(0), notes: Array(length).fill(0) };
}

export function Board({
  puzzle,
  grid,
  notes,
  selected,
  onSelect,
  status,
  locked,
  buttons,
}) {
  const { t } = useTranslation();
  const { size, cages } = puzzle;
  const owners = useMemo(() => {
    const cells = [];
    for (const cage of cages) {
      for (const index of cage.cells) cells[index] = cage;
    }
    return cells;
  }, [cages]);
  return (
    <div
      className='kenken-board'
      style={{ '--n': size }}
      role='group'
      aria-label={t('games.kenken.board')}
    >
      {grid.map((digit, i) => {
        const cage = owners[i];
        const clue = cage.target + cage.op;
        const row = Math.floor(i / size);
        const col = i % size;
        const conflict = status?.repeated.has(i) || status?.invalid.has(cage);
        const classes = ['kenken-cell'];
        if (row)
          classes.push(owners[i - size] === cage ? 'inner-top' : 'wall-top');
        if (col)
          classes.push(owners[i - 1] === cage ? 'inner-left' : 'wall-left');
        if (cage === owners[selected]) classes.push('is-cage');
        if (selected === i) classes.push('is-selected');
        if (status?.complete.has(cage)) classes.push('is-complete');
        if (conflict) classes.push('is-conflict');
        const marks = notes?.[i] || 0;
        const candidates = marks
          ? Array.from({ length: size }, (_, k) =>
              marks & (1 << k) ? k + 1 : '',
            )
          : [];
        const content = digit || candidates.filter(Boolean).join(' ');
        return (
          <button
            type='button'
            key={i}
            ref={
              buttons
                ? (node) => {
                    buttons.current[i] = node;
                  }
                : undefined
            }
            className={classes.join(' ')}
            aria-label={
              t('games.kenken.cell', { row: row + 1, col: col + 1, clue }) +
              (content ? ' · ' + content : '')
            }
            aria-pressed={selected === i}
            aria-invalid={!!conflict}
            aria-disabled={!onSelect || locked}
            tabIndex={onSelect && selected === i ? 0 : -1}
            onClick={() => !locked && onSelect?.(i)}
          >
            {cage.cells[0] === i && <span className='kenken-clue'>{clue}</span>}
            {digit > 0 && <span className='kenken-digit'>{digit}</span>}
            {!digit && marks > 0 && (
              <span className='kenken-marks'>
                {candidates.map((v, j) => (
                  <span key={j}>{v}</span>
                ))}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Round({ puzzle, storage, busy, submit, retry, children }) {
  const { t } = useTranslation();
  const { size, cages, session_id } = puzzle;
  const [entries, setEntries] = useState(() => initialEntries(puzzle, storage));
  const { grid, notes } = entries;
  const [selected, select] = useState(0);
  const [pencil, setPencil] = useState(false);
  const [history, setHistory] = useState([]);
  const [confirm, setConfirm] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const buttons = useRef([]);
  const locked = busy || confirm;
  const status = useMemo(() => feedback(puzzle, grid), [puzzle, grid]);
  const solved = grid.every(Boolean) && verify(puzzle, grid);
  const active = cages.find((cage) => cage.cells.includes(selected));
  const digits = Array.from({ length: size }, (_, i) => i + 1);

  useEffect(() => {
    buttons.current[0]?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const saved = storage.write(progressKey, { session_id, ...entries });
    setStorageFailed(!saved.ok);
  }, [session_id, entries, storage]);

  const write = (digit) => {
    if (locked) return;
    const next = { grid: grid.slice(), notes: notes.slice() };
    if (pencil && digit) {
      if (grid[selected]) return;
      next.notes[selected] ^= 1 << (digit - 1);
    } else {
      if (grid[selected] === digit && !notes[selected]) return;
      next.grid[selected] = digit;
      next.notes[selected] = 0;
      if (digit) {
        // Remove this candidate from its row and column. Undo restores both.
        const row = selected - (selected % size);
        for (let i = 0; i < size; i++) {
          next.notes[row + i] &= ~(1 << (digit - 1));
          next.notes[i * size + (selected % size)] &= ~(1 << (digit - 1));
        }
      }
    }
    setHistory([...history.slice(-99), { entries, selected }]);
    setEntries(next);
  };

  const undo = () => {
    if (locked || !history.length) return;
    const previous = history.at(-1);
    setHistory(history.slice(0, -1));
    setEntries(previous.entries);
    select(previous.selected);
    buttons.current[previous.selected]?.focus({ preventScroll: true });
  };

  const keyDown = (event) => {
    if (locked || shouldIgnoreGameKey(event) || event.altKey) return;
    const key = event.code || event.key;
    if (event.ctrlKey || event.metaKey) {
      if (key === 'KeyZ' && !event.shiftKey) {
        event.preventDefault();
        undo();
      }
      return;
    }
    const digit = /^(?:Digit|Numpad)?([0-9])$/.exec(key);
    if (digit && Number(digit[1]) <= size) write(Number(digit[1]));
    else if (key === 'Backspace' || key === 'Delete') write(0);
    else if (key === 'KeyN' || key === 'n') setPencil(!pencil);
    else {
      const col = selected % size;
      const moves = {
        ArrowUp: selected >= size ? -size : 0,
        ArrowDown: selected < grid.length - size ? size : 0,
        ArrowLeft: col > 0 ? -1 : 0,
        ArrowRight: col < size - 1 ? 1 : 0,
      };
      if (!Object.hasOwn(moves, key)) return;
      const next = selected + moves[key];
      select(next);
      buttons.current[next]?.focus();
    }
    event.preventDefault();
  };

  let message = t('games.kenken.progress', {
    done: status.complete.size,
    total: cages.length,
  });
  if (status.repeated.size) message = t('games.kenken.duplicate');
  else if (status.invalid.size) message = t('games.kenken.mismatch');
  else if (solved) message = t('games.kenken.ready');

  return (
    <div className='kenken-round' onKeyDown={keyDown}>
      {children}
      <Board
        puzzle={puzzle}
        grid={grid}
        notes={notes}
        selected={selected}
        status={status}
        onSelect={select}
        locked={locked}
        buttons={buttons}
      />
      <div
        className='kenken-status'
        role='status'
        data-error={!!(status.invalid.size || status.repeated.size)}
      >
        <strong>
          {active.target}
          {active.op}
        </strong>
        <span>{message}</span>
      </div>
      <div className='kenken-pad' style={{ '--n': size }}>
        {digits.map((d) => (
          <button
            type='button'
            key={d}
            disabled={locked}
            aria-pressed={
              pencil
                ? !!(notes[selected] & (1 << (d - 1)))
                : grid[selected] === d
            }
            onClick={() => write(d)}
          >
            {d}
          </button>
        ))}
      </div>
      <div className='kenken-tools'>
        <button
          type='button'
          aria-pressed={pencil}
          disabled={locked}
          onClick={() => setPencil(!pencil)}
        >
          <PencilLine size={17} />
          {t('笔记')}
        </button>
        <button
          type='button'
          disabled={locked || !history.length}
          onClick={undo}
        >
          <Undo2 size={17} />
          {t('撤销')}
        </button>
        <button type='button' disabled={locked} onClick={() => write(0)}>
          <Eraser size={17} />
          {t('擦除')}
        </button>
      </div>
      {confirm && (
        <p className='kenken-warning' role='alert'>
          {t('放弃后这一局按没有解出来结算，不发奖励。')}
        </p>
      )}
      <div className='kenken-actions'>
        <button
          type='button'
          disabled={busy}
          onClick={() => setConfirm(!confirm)}
        >
          {!confirm && <Flag size={15} />}
          {confirm ? t('取消') : t('放弃这一局')}
        </button>
        {confirm ? (
          <button
            className='kenken-danger'
            type='button'
            disabled={busy}
            onClick={() => submit(null)}
          >
            {t('放弃这一局')}
          </button>
        ) : (
          <button
            className='kenken-primary'
            type='button'
            disabled={busy || !solved}
            onClick={() => submit(grid)}
          >
            <Check size={18} />
            {busy ? t('正在结算…') : retry ? t('重新提交') : t('交卷')}
          </button>
        )}
      </div>
      {storageFailed && (
        <p className='kenken-warning'>
          {t(
            '浏览器无法保存游戏进度，请在本页完成结算，刷新或离开可能丢失进度',
          )}
        </p>
      )}
    </div>
  );
}

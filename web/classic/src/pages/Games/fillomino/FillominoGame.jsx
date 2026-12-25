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
  useLayoutEffect,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Play,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import { FillominoIcon } from '../common/GameIcons';
import { LEVELS, analyze, validSession, validMarks } from './engine';
import { useMounted } from './useFillominoDraft';

export default function FillominoGame({
  ready,
  verification,
  onStart,
  onResume,
  onOpen,
  onProgress,
  onFinish,
  onLeave,
  symbol,
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).fillomino, [t]);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const mounted = useMounted();
  const opening = useRef(false);

  const begin = async (resume) => {
    if (opening.current || (resume ? !onResume : !ready)) return;
    if (!resume && onResume && !confirm) {
      setConfirm(true);
      return;
    }
    opening.current = true;
    setBusy(true);
    setConfirm(false);
    setError('');
    try {
      const response = resume ? await onResume() : await onStart(level);
      if (!mounted.current) return;
      if (
        !validSession(response.data) ||
        (!resume && response.data.level !== level)
      ) {
        setError(response.error || t('games.fillomino.invalid'));
        return;
      }
      onOpen?.(response.data.session_id);
      setLevel(response.data.level);
      setRound({ puzzle: response.data, saved: resume ? response.grid : null });
    } catch {
      if (mounted.current) setError(t('games.fillomino.invalid'));
    } finally {
      opening.current = false;
      if (mounted.current) setBusy(false);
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
        onLeave={() => {
          onLeave?.(round.puzzle.session_id);
          setRound(null);
        }}
      />
    );

  return (
    <section className='fillomino-stage fillomino-intro'>
      <FillominoIcon size={112} />
      <h1>{t('games.fillomino.name')}</h1>
      <p>{t('games.fillomino.description')}</p>
      <div
        className='fillomino-levels'
        role='group'
        aria-label={t('games.fillomino.levelLabel')}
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
              {LEVELS[index].size}×{LEVELS[index].size}
            </strong>
            {name}
          </button>
        ))}
      </div>
      <div className='fillomino-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.fillomino.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.fillomino.cancel')}
            </button>
            <button
              type='button'
              className='fillomino-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.fillomino.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.fillomino.resume')}
              </button>
            )}
            <button
              type='button'
              className='fillomino-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy ? t('games.fillomino.loading') : t('games.fillomino.start')}
            </button>
          </>
        )}
      </div>
      {verification}
      {error && <p role='alert'>{error}</p>}
    </section>
  );
}

function Round({ puzzle, saved, name, symbol, onProgress, onFinish, onLeave }) {
  const { t } = useTranslation();
  const mounted = useMounted();
  const { size, clues } = puzzle;
  const [board, setBoard] = useState(() => {
    let grid = clues;
    if (validMarks(saved) && saved.length === size) {
      const restored = saved.map((row, r) =>
        row.map((value, c) => value || clues[r][c]),
      );
      if (validMarks(restored, puzzle)) grid = restored;
    }
    return { grid, history: [] };
  });
  const { grid, history } = board;
  const { states, solved, conflict } = useMemo(() => analyze(grid), [grid]);
  const [selected, setSelected] = useState([0, 0]);
  const [tool, setTool] = useState(1);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(false);
  const inFlight = useRef(false);
  const painting = useRef(null);
  const locked = sending || !!result || retry;
  const frame = useRef(null);
  const [capacity, setCapacity] = useState(size);
  const [offset, setOffset] = useState(0);
  const shown = Math.min(size, capacity);
  const left = Math.max(
    0,
    selected[1] - shown + 1,
    Math.min(offset, selected[1], size - shown),
  );

  // A narrow board pages across columns, never clipping or shrinking cells.
  useLayoutEffect(() => {
    const node = frame.current;
    if (!node) return;
    const measure = () =>
      setCapacity(Math.max(1, Math.floor((node.clientWidth - 6) / 44)));
    measure();
    if (typeof ResizeObserver === 'undefined') {
      if (typeof window === 'undefined') return;
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    onProgress?.(puzzle.session_id, grid);
  }, [grid, onProgress, puzzle.session_id]);

  const shift = (direction) => {
    const next = Math.max(0, Math.min(size - shown, left + direction));
    setOffset(next);
    setSelected(([r, c]) => [r, Math.min(next + shown - 1, Math.max(next, c))]);
  };

  const apply = (r, c, value, stroke = null) => {
    if (locked || inFlight.current) return;
    setSelected([r, c]);
    setOffset(left);
    if (clues[r][c]) return;
    setError('');
    setBoard((current) => {
      if (current.grid[r][c] === value) return current;
      const next = current.grid.slice();
      next[r] = next[r].slice();
      next[r][c] = value;
      return {
        grid: next,
        stroke,
        history:
          stroke && current.stroke === stroke
            ? current.history
            : [...current.history.slice(-49), current.grid],
      };
    });
  };

  const keyDown = (event) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const { key } = event;
    const [r, c] = selected;
    if (/^[1-9]$/.test(key) && Number(key) <= puzzle.max_digit && !locked) {
      setTool(Number(key));
      apply(r, c, Number(key));
    } else if (['0', 'Backspace', 'Delete'].includes(key)) {
      apply(r, c, 0);
    } else if (key === ' ' || key === 'Enter') {
      apply(r, c, tool);
    } else {
      const move = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
      }[key];
      if (!move) return;
      setOffset(left);
      setSelected([
        Math.max(0, Math.min(size - 1, r + move[0])),
        Math.max(0, Math.min(size - 1, c + move[1])),
      ]);
    }
    event.preventDefault();
  };

  const paint = (event, r, c) => {
    const stroke = painting.current;
    if (
      !stroke ||
      event.pointerId !== stroke.id ||
      stroke.last === r * size + c
    )
      return;
    stroke.last = r * size + c;
    apply(r, c, stroke.value, stroke);
  };
  const stopPainting = (event) => {
    if (painting.current?.id === event.pointerId) painting.current = null;
  };
  const submit = async () => {
    if (!solved || result || inFlight.current) return;
    inFlight.current = true;
    painting.current = null;
    setSending(true);
    setError('');
    try {
      const response = await onFinish({ session_id: puzzle.session_id, grid });
      if (!mounted.current) return;
      if (response?.data) {
        setResult(
          skillResultMessage(response.data, t, symbol, { byLevel: true }),
        );
      } else {
        setRetry(!!response?.network);
        setError(response?.error || t('games.fillomino.retry'));
      }
    } catch {
      if (mounted.current) {
        setRetry(true);
        setError(t('games.fillomino.retry'));
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setSending(false);
    }
  };

  return (
    <section className='fillomino-stage fillomino-round'>
      <header className='fillomino-round-head'>
        <div>
          <b>{t('games.fillomino.name')}</b>
          <span>{name}</span>
        </div>
        <button type='button' disabled={sending} onClick={onLeave}>
          {t('games.fillomino.leave')}
        </button>
      </header>
      <div className='fillomino-window' ref={frame}>
        {shown < size && (
          <div className='fillomino-pages'>
            <button
              type='button'
              aria-label={t('games.fillomino.previous')}
              disabled={!left}
              onClick={() => shift(-1)}
            >
              <ChevronLeft size={18} />
            </button>
            <span role='status'>
              {t('games.fillomino.range', {
                first: left + 1,
                last: left + shown,
                total: size,
              })}
            </span>
            <button
              type='button'
              aria-label={t('games.fillomino.next')}
              disabled={left + shown === size}
              onClick={() => shift(1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        )}
        <div
          className='fillomino-board'
          role='grid'
          aria-label={t('games.fillomino.board')}
          aria-rowcount={size}
          aria-colcount={size}
          aria-activedescendant={`fillomino-${selected[0]}-${selected[1]}`}
          onKeyDown={keyDown}
          tabIndex={0}
          style={{ '--fillomino-size': size, '--fillomino-columns': shown }}
          onPointerMove={(event) => {
            if (!painting.current) return;
            // Pointer capture (including implicit touch capture) retargets
            // moves to the first button. Hit-test the cell under the finger.
            const target = event.currentTarget.ownerDocument.elementFromPoint(
              event.clientX,
              event.clientY,
            );
            if (!target?.dataset?.cell || !event.currentTarget.contains(target))
              return;
            const cell = Number(target.dataset.cell);
            paint(event, Math.floor(cell / size), cell % size);
          }}
          onPointerUp={stopPainting}
          onPointerCancel={stopPainting}
          onLostPointerCapture={stopPainting}
        >
          {grid.map((row, r) => (
            <div key={r} role='row'>
              {row.slice(left, left + shown).map((value, index) => {
                const c = left + index;
                const clue = clues[r][c];
                const active = selected[0] === r && selected[1] === c;
                return (
                  <button
                    key={c}
                    type='button'
                    role='gridcell'
                    tabIndex={-1}
                    id={`fillomino-${r}-${c}`}
                    data-cell={r * size + c}
                    aria-colindex={c + 1}
                    className={`fillomino-cell ${states[r][c]} ${clue ? 'clue' : ''} ${active ? 'selected' : ''}`}
                    aria-selected={active}
                    aria-invalid={states[r][c] === 'over'}
                    aria-label={t('games.fillomino.cell', {
                      row: r + 1,
                      col: c + 1,
                      value: value || t('games.fillomino.empty'),
                    })}
                    disabled={!!clue || locked}
                    onClick={(event) => {
                      if (!event.detail) apply(r, c, tool);
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      if (event.nativeEvent?.pointerType !== 'touch')
                        apply(r, c, 0);
                    }}
                    onPointerDown={(event) => {
                      if (
                        event.button !== 0 ||
                        painting.current ||
                        clue ||
                        locked
                      )
                        return;
                      event.preventDefault();
                      event.currentTarget
                        .closest('[role=grid]')
                        .focus({ preventScroll: true });
                      event.currentTarget.setPointerCapture?.(event.pointerId);
                      painting.current = { id: event.pointerId, value: tool };
                      paint(event, r, c);
                    }}
                    onPointerEnter={(event) => paint(event, r, c)}
                  >
                    {value || ''}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {conflict && (
        <p role='alert' className='fillomino-conflict'>
          {t('games.fillomino.conflict')}
        </p>
      )}
      <div
        className='fillomino-tools'
        role='toolbar'
        aria-label={t('games.fillomino.tools')}
      >
        {Array.from({ length: puzzle.max_digit }, (_, i) => i + 1).map(
          (value) => (
            <button
              type='button'
              disabled={locked}
              key={value}
              className={tool === value ? 'active' : ''}
              aria-label={t('games.fillomino.number', { value })}
              aria-pressed={tool === value}
              onClick={() => setTool(value)}
            >
              {value}
            </button>
          ),
        )}
        <button
          type='button'
          disabled={locked}
          className={tool === 0 ? 'active' : ''}
          aria-label={t('games.fillomino.erase')}
          aria-pressed={tool === 0}
          onClick={() => setTool(0)}
        >
          <Eraser size={19} />
        </button>
      </div>
      <div className='fillomino-controls'>
        <button
          type='button'
          disabled={locked || !history.length}
          onClick={() => {
            setError('');
            setBoard({ grid: history.at(-1), history: history.slice(0, -1) });
          }}
        >
          <Undo2 size={18} />
          {t('games.fillomino.undo')}
        </button>
        <button
          type='button'
          disabled={locked || grid === clues}
          onClick={() => {
            setError('');
            setBoard({ grid: clues, history: [...history.slice(-49), grid] });
          }}
        >
          <RotateCcw size={18} />
          {t('games.fillomino.reset')}
        </button>
        <button
          type='button'
          className='fillomino-primary'
          disabled={!solved || sending || !!result}
          onClick={submit}
        >
          <Check size={18} />
          {retry ? t('games.fillomino.retry') : t('games.fillomino.submit')}
        </button>
      </div>
      {error && <p role='alert'>{error}</p>}
      {result && (
        <p className='fillomino-result' role='status'>
          {result.text} {result.note}
        </p>
      )}
    </section>
  );
}

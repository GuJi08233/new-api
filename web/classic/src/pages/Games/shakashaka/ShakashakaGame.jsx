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
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Redo2,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import { ShakashakaIcon } from '../common/GameIcons';
import { editDraft, initialDraft } from './draft';
import { verify, WHITE, SIZES } from './engine';

import { useMounted } from '../common/usePuzzleStorage';

export default function ShakashakaGame({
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
  const names = useMemo(() => getGameLevelNames(t).shakashaka, [t]);
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const mounted = useMounted();
  const opening = useRef(false);
  const begin = async (resume = false) => {
    if (
      !mounted.current ||
      opening.current ||
      (!resume && !ready) ||
      (resume && !onResume)
    )
      return;
    opening.current = true;
    setBusy(true);
    setError('');
    try {
      const response = resume ? await onResume() : await onStart(level);
      if (!mounted.current) return;
      if (response?.data) {
        setLevel(response.data.level);
        setRound({ puzzle: response.data, saved: response.draft });
      } else setError(response?.error || t('games.shakashaka.invalid'));
    } catch {
      if (mounted.current) setError(t('games.shakashaka.invalid'));
    } finally {
      opening.current = false;
      if (mounted.current) {
        setBusy(false);
        setConfirm(false);
      }
    }
  };
  if (round)
    return (
      <Round
        puzzle={round.puzzle}
        saved={round.saved}
        name={names[round.puzzle.level - 1]}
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
    <section className='shakashaka-stage shakashaka-intro'>
      <div className='shakashaka-intro-art' aria-hidden='true'>
        <ShakashakaIcon size={134} />
      </div>
      <h1>{t('games.shakashaka.name')}</h1>
      <p>{t('games.shakashaka.description')}</p>
      <div
        className='shakashaka-levels'
        role='group'
        aria-label={t('games.shakashaka.levelLabel')}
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
              {SIZES[index]}×{SIZES[index]}
            </strong>
            {name}
          </button>
        ))}
      </div>
      <div className='shakashaka-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.shakashaka.newPrompt')}</p>
            <button
              type='button'
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              {t('games.shakashaka.cancel')}
            </button>
            <button
              type='button'
              className='shakashaka-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              {t('games.shakashaka.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.shakashaka.resume')}
              </button>
            )}
            <button
              type='button'
              className='shakashaka-primary'
              disabled={busy || !ready}
              onClick={() => (onResume ? setConfirm(true) : begin(false))}
            >
              {busy
                ? t('games.shakashaka.loading')
                : t('games.shakashaka.start')}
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
  const [state, dispatch] = useReducer(editDraft, null, () => ({
    marks: initialDraft(puzzle, saved),
    history: [],
  }));
  const [tool, setTool] = useState(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const mounted = useMounted();
  const submitting = useRef(false);
  const locked = busy || uncertain || !!result;
  const solved = useMemo(
    () => verify(puzzle, state.marks),
    [puzzle, state.marks],
  );
  const labels = [
    t('games.shakashaka.empty'),
    t('games.shakashaka.nw'),
    t('games.shakashaka.ne'),
    t('games.shakashaka.se'),
    t('games.shakashaka.sw'),
  ];
  useEffect(() => {
    if (!result)
      onProgress?.(puzzle.session_id, { puzzle, marks: state.marks });
  }, [onProgress, puzzle, state.marks, result]);

  const submit = async () => {
    if (!mounted.current || !solved || submitting.current || result) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await onFinish({
        session_id: puzzle.session_id,
        level: puzzle.level,
        size: puzzle.size,
        marks: state.marks,
      });
      if (!mounted.current) return;
      if (response?.data?.session_id === puzzle.session_id)
        setResult(response.data);
      else {
        setUncertain(
          !!(response?.network || response?.auth || response?.limited),
        );
        setError(response?.error || t('games.shakashaka.pending'));
      }
    } catch {
      if (mounted.current) {
        setUncertain(true);
        setError(t('games.shakashaka.pending'));
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const change = (action) => {
    if (locked || submitting.current) return;
    setError('');
    dispatch(action);
  };
  const shortcut = (event) => {
    if (locked || !(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    event.preventDefault();
    change({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
  };
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  return (
    <section className='shakashaka-stage' onKeyDown={shortcut}>
      <div className='shakashaka-round'>
        <button type='button' disabled={busy} onClick={onLeave}>
          <ChevronLeft size={18} />
          {result ? t('games.shakashaka.again') : t('games.shakashaka.leave')}
        </button>
        <strong>
          {name} · {puzzle.size}×{puzzle.size}
        </strong>
      </div>
      <p className='shakashaka-status' role='status'>
        {solved ? t('games.shakashaka.solved') : t('games.shakashaka.hint')}
      </p>
      {result && (
        <div className='shakashaka-win' role='status'>
          <h2>
            <Check size={20} />
            {t('games.shakashaka.won')}
          </h2>
          {message?.text && <p>{message.text}</p>}
          {message?.note && <p>{message.note}</p>}
        </div>
      )}
      <Board
        puzzle={puzzle}
        marks={state.marks}
        locked={locked}
        tool={tool}
        labels={labels}
        change={change}
      />
      {!result && (
        <>
          <div
            className='shakashaka-tools'
            role='group'
            aria-label={t('games.shakashaka.tools')}
          >
            {[1, 2, 3, 4].map((value) => (
              <button
                type='button'
                key={value}
                disabled={locked}
                aria-pressed={tool === value}
                aria-label={labels[value]}
                title={labels[value]}
                onClick={() => setTool(tool === value ? null : value)}
              >
                <Triangle value={value} />
              </button>
            ))}
          </div>
          <div className='shakashaka-tools'>
            <button
              type='button'
              disabled={locked || !state.history.length}
              onClick={() => change({ type: 'undo' })}
            >
              <Undo2 size={17} />
              {t('games.shakashaka.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !state.future?.length}
              onClick={() => change({ type: 'redo' })}
            >
              <Redo2 size={17} />
              {t('games.shakashaka.redo')}
            </button>
            <button
              type='button'
              disabled={locked}
              onClick={() => change({ type: 'reset', puzzle })}
            >
              <RotateCcw size={17} />
              {t('games.shakashaka.reset')}
            </button>
          </div>
          {solved && (
            <button
              type='button'
              className='shakashaka-primary'
              disabled={busy}
              onClick={submit}
            >
              {busy
                ? t('games.shakashaka.loading')
                : t('games.shakashaka.finish')}
            </button>
          )}
          {error && <p role='alert'>{error}</p>}
        </>
      )}
    </section>
  );
}

// On narrow screens adjacent pages overlap by at least one column. The
// cursor always stays in view, including after a resize or keyboard move.
function Board({ puzzle, marks, locked, tool, labels, change }) {
  const { t } = useTranslation();
  const { size, walls } = puzzle;
  const frame = useRef(null);
  const selected = useRef(null);
  const moveFocus = useRef(false);
  const [span, setSpan] = useState(size);
  const [cursor, setCursor] = useState(walls.indexOf(WHITE));
  const [offset, setOffset] = useState(0);
  const col = cursor % size;
  const start = Math.max(0, col - span + 1, Math.min(offset, col, size - span));
  useLayoutEffect(() => {
    const node = frame.current;
    if (!node) return;
    const measure = () =>
      setSpan(
        Math.max(1, Math.min(size, Math.floor((node.clientWidth - 8) / 44))),
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [size]);
  useLayoutEffect(() => {
    if (moveFocus.current) selected.current?.focus();
    moveFocus.current = false;
  }, [cursor, start]);
  const page = (direction) => {
    const next = Math.max(
      0,
      Math.min(size - span, start + direction * Math.max(1, span - 1)),
    );
    setOffset(next);
    setCursor(cursor - col + Math.max(next, Math.min(col, next + span - 1)));
  };
  const edit = (index, value) => {
    if (locked || walls[index] !== WHITE) return;
    change({
      type: 'set',
      row: Math.floor(index / size),
      col: index % size,
      value,
    });
  };
  const keyboard = (event, index) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key;
    const steps = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -size,
      ArrowDown: size,
    };
    if (Object.hasOwn(steps, key)) {
      event.preventDefault();
      const next = index + steps[key];
      if (
        next < 0 ||
        next >= size * size ||
        Math.abs((next % size) - (index % size)) > 1
      )
        return;
      moveFocus.current = true;
      setOffset(start);
      setCursor(next);
    } else if (/^[0-4]$/.test(key) || key === 'Delete' || key === 'Backspace') {
      event.preventDefault();
      edit(index, Number(key) || 0);
    } else if (key === ' ' || key === 'Enter') {
      event.preventDefault();
      if (!event.repeat) edit(index, tool ?? undefined);
    }
  };
  return (
    <div className='shakashaka-frame' ref={frame}>
      {span < size && (
        <div className='shakashaka-tools'>
          <button
            type='button'
            aria-label={t('games.shakashaka.previous')}
            disabled={!start}
            onClick={() => page(-1)}
          >
            <ChevronLeft size={18} />
          </button>
          <span role='status'>
            {t('games.shakashaka.columns', {
              first: start + 1,
              last: start + span,
              total: size,
            })}
          </span>
          <button
            type='button'
            aria-label={t('games.shakashaka.next')}
            disabled={start + span === size}
            onClick={() => page(1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
      <div
        className='shakashaka-board'
        style={{ '--shakashaka-size': span }}
        role='group'
        aria-label={t('games.shakashaka.board')}
      >
        {walls.map((wall, index) => {
          const r = Math.floor(index / size),
            c = index % size;
          if (c < start || c >= start + span) return null;
          const value = marks[r][c];
          const over = wall >= 0 && countAround(puzzle, marks, r, c) > wall;
          const label =
            wall === WHITE
              ? labels[value]
              : wall < 0
                ? t('games.shakashaka.wall')
                : String(wall);
          return (
            <button
              key={index}
              type='button'
              ref={cursor === index ? selected : null}
              className={`shakashaka-cell ${wall !== WHITE ? 'shakashaka-wall' : ''} ${over ? 'shakashaka-over' : ''}`}
              aria-label={t('games.shakashaka.cell', {
                row: r + 1,
                col: c + 1,
                state: label,
              })}
              aria-invalid={over}
              aria-disabled={locked || wall !== WHITE}
              tabIndex={cursor === index ? 0 : -1}
              onFocus={() => {
                setOffset(start);
                setCursor(index);
              }}
              onKeyDown={(event) => keyboard(event, index)}
              onClick={() => {
                setOffset(start);
                setCursor(index);
                edit(index, tool ?? undefined);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                edit(index, 0);
              }}
            >
              {wall === WHITE ? (
                <Triangle value={value} />
              ) : wall >= 0 ? (
                wall
              ) : (
                ''
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function countAround(puzzle, marks, row, col) {
  return [
    [row - 1, col],
    [row + 1, col],
    [row, col - 1],
    [row, col + 1],
  ].reduce(
    (total, [r, c]) =>
      total +
      (r >= 0 && c >= 0 && r < puzzle.size && c < puzzle.size && marks[r][c] > 0
        ? 1
        : 0),
    0,
  );
}

function Triangle({ value }) {
  if (!value) return null;
  const points = {
    1: '0,0 100,0 0,100',
    2: '0,0 100,0 100,100',
    3: '100,0 100,100 0,100',
    4: '0,0 100,100 0,100',
  }[value];
  return (
    <svg viewBox='0 0 100 100' aria-hidden='true'>
      <polygon points={points} />
    </svg>
  );
}

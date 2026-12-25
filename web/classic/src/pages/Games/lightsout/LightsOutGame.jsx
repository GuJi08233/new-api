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
  Award,
  Check,
  ChevronLeft,
  Lightbulb,
  RotateCcw,
  Undo2,
  Zap,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import { LEVELS, MAX_MOVES, replay, validPuzzle } from './engine';

const DIRECTIONS = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

export default function LightsOutGame({
  ready,
  verification,
  onStart,
  onResume,
  onProgress,
  onFinish,
  onLeave,
  onPress,
  symbol,
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).lightsout, [t]);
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
    setConfirm(false);
    setError('');
    setBusy(true);
    try {
      const response = resume ? await onResume() : await onStart(difficulty);
      const level = resume ? response.difficulty : difficulty;
      const puzzle = { ...response.data, difficulty: level };
      if (
        !validPuzzle(puzzle) ||
        !Number.isSafeInteger(puzzle.session_id) ||
        puzzle.session_id <= 0
      ) {
        setError(response.error || t('games.lightsout.invalid'));
        return;
      }
      const moves =
        resume && replay(puzzle, response.moves) ? response.moves : [];
      setDifficulty(level);
      setRound({ puzzle, moves });
      onProgress?.(puzzle.session_id, level, moves);
    } finally {
      setBusy(false);
    }
  };

  if (round)
    return (
      <Round
        {...round}
        name={names[difficulty - 1]}
        onProgress={onProgress}
        onFinish={onFinish}
        onPress={onPress}
        onLeave={() => {
          onLeave?.();
          setRound(null);
        }}
        symbol={symbol}
      />
    );

  const { min, max } = LEVELS[difficulty - 1];
  return (
    <section className='lo-stage lo-intro'>
      <div className='lo-hero' aria-hidden='true'>
        <div className='lo-glyph'>
          {Array.from('0011001100111110011001100', (cell, i) => (
            <i key={i} className={cell === '1' ? 'lit' : ''} />
          ))}
        </div>
      </div>
      <h1>{t('games.lightsout.name')}</h1>
      <p>{t('games.lightsout.description')}</p>
      <div
        className='lo-levels'
        role='group'
        aria-label={t('games.lightsout.score')}
      >
        {names.map((label, i) => (
          <button
            type='button'
            key={i}
            disabled={busy || confirm}
            aria-pressed={difficulty === i + 1}
            onClick={() => setDifficulty(i + 1)}
          >
            <span className='lo-signal' aria-hidden='true'>
              {[0, 1, 2].map((n) => (
                <i key={n} className={i >= n ? 'lit' : ''} />
              ))}
            </span>
            {label}
            <small>
              {LEVELS[i].size} × {LEVELS[i].size}
            </small>
          </button>
        ))}
      </div>
      <p aria-live='polite'>{t('games.lightsout.range', { min, max })}</p>
      <div className='lo-actions'>
        {confirm ? (
          <>
            <p role='alert'>{t('games.lightsout.newPrompt')}</p>
            <button type='button' onClick={() => setConfirm(false)}>
              {t('games.lightsout.cancel')}
            </button>
            <button
              type='button'
              className='lo-primary'
              disabled={!ready}
              onClick={() => begin(false)}
            >
              {t('games.lightsout.confirm')}
            </button>
          </>
        ) : (
          <>
            {onResume && (
              <button type='button' disabled={busy} onClick={() => begin(true)}>
                {t('games.lightsout.resume')}
              </button>
            )}
            <button
              type='button'
              className='lo-primary'
              disabled={busy || !ready}
              onClick={() => begin(false)}
            >
              <Zap size={19} fill='currentColor' />
              {busy ? t('games.lightsout.loading') : t('games.lightsout.start')}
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
  moves: initialMoves,
  name,
  onProgress,
  onFinish,
  onLeave,
  onPress,
  symbol,
}) {
  const { t } = useTranslation();
  const { size, session_id: sessionId, difficulty, par } = puzzle;
  const [moves, setMoves] = useState(initialMoves);
  const [selected, setSelected] = useState(initialMoves.at(-1) ?? 0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const focusCell = useRef(null);
  const grid = useMemo(() => replay(puzzle, moves), [puzzle, moves]);
  const lit = grid.filter(Boolean).length;
  const solved = lit === 0;
  const full = moves.length >= MAX_MOVES;
  const locked = solved || busy || full;

  useEffect(() => {
    focusCell.current?.focus({ preventScroll: true });
  }, [selected, moves]);

  const finish = async (sequence) => {
    if (busy || result) return;
    setBusy(true);
    setError('');
    try {
      const response = await onFinish({
        session_id: sessionId,
        difficulty,
        moves: sequence,
      });
      if (response.data) setResult(response.data);
      else setError(response.error || t('games.lightsout.retry'));
    } finally {
      setBusy(false);
    }
  };

  const update = (next, cell) => {
    if (solved || busy) return;
    setSelected(cell);
    setMoves(next);
    onProgress?.(sessionId, difficulty, next);
    onPress?.();
    if (!replay(puzzle, next).includes(true)) finish(next);
  };

  const press = (i) => {
    if (!locked) update([...moves, i], i);
  };
  const onKeyDown = (event) => {
    if (
      locked ||
      event.isComposing ||
      event.metaKey ||
      event.altKey ||
      event.ctrlKey
    )
      return;
    const { key } = event;
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      if (!event.repeat) press(selected);
      return;
    }
    if (!Object.hasOwn(DIRECTIONS, key)) return;
    event.preventDefault();
    const [dy, dx] = DIRECTIONS[key];
    const row = Math.floor(selected / size) + dy;
    const col = (selected % size) + dx;
    if (row >= 0 && row < size && col >= 0 && col < size)
      setSelected(row * size + col);
  };
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  return (
    <section className='lo-stage'>
      <div className='lo-play'>
        <div className='lo-top'>
          <button
            type='button'
            aria-label={t('games.lightsout.change')}
            disabled={busy}
            onClick={onLeave}
          >
            <ChevronLeft size={17} />
            {name}
          </button>
          <span>
            {size} × {size}
          </span>
        </div>
        <div className='lo-stats' role='status' aria-atomic='true'>
          <div>
            <span>{t('games.lightsout.lit')}</span>
            <b>
              <Lightbulb size={20} />
              {lit}
            </b>
          </div>
          <div>
            <span>{t('games.lightsout.moves')}</span>
            <b>{result?.detail?.moves ?? moves.length}</b>
          </div>
          <div>
            <span>{t('games.lightsout.par')}</span>
            <b>{par}</b>
          </div>
        </div>
        <div
          className='lo-board'
          role='group'
          aria-label={t('games.lightsout.board')}
          style={{ '--lo-size': size }}
          onKeyDown={onKeyDown}
        >
          {grid.map((on, i) => (
            <button
              key={i}
              type='button'
              ref={i === selected ? focusCell : null}
              tabIndex={selected === i ? 0 : -1}
              className='lo-cell'
              aria-pressed={on}
              aria-label={t('games.lightsout.cell', {
                row: Math.floor(i / size) + 1,
                col: (i % size) + 1,
                state: on ? t('games.lightsout.on') : t('games.lightsout.off'),
              })}
              disabled={locked}
              onFocus={() => setSelected(i)}
              onClick={() => press(i)}
            >
              <span aria-hidden='true' />
            </button>
          ))}
        </div>
        {solved ? (
          <div className='lo-result' role='status'>
            <strong>
              <Check size={22} />
              {t('games.lightsout.solved')}
            </strong>
            {result?.detail?.par_master && (
              <span className='lo-badge'>
                <Award size={20} />
                {t('games.lightsout.master')}
              </span>
            )}
            {message && <p>{message.text}</p>}
            {message?.note && <p>{message.note}</p>}
            {error && <p role='alert'>{error}</p>}
            {result ? (
              <button type='button' className='lo-primary' onClick={onLeave}>
                {t('games.lightsout.again')}
              </button>
            ) : (
              <button
                type='button'
                className='lo-primary'
                disabled={busy}
                onClick={() => finish(moves)}
              >
                {busy
                  ? t('games.lightsout.submitting')
                  : t('games.lightsout.retry')}
              </button>
            )}
          </div>
        ) : (
          <>
            <div className='lo-actions'>
              <button
                type='button'
                disabled={!moves.length}
                onClick={() => update(moves.slice(0, -1), moves.at(-1))}
              >
                <Undo2 size={18} />
                {t('games.lightsout.undo')}
              </button>
              <button
                type='button'
                disabled={!moves.length}
                onClick={() => update([], 0)}
              >
                <RotateCcw size={17} />
                {t('games.lightsout.reset')}
              </button>
            </div>
            {full && (
              <p role='alert'>
                {t('games.lightsout.limit', { max: MAX_MOVES })}
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

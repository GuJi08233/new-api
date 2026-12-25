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

import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, Play, RotateCcw, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import { analyze, SIZES, validPuzzle } from './engine';

const example = (
  <svg className='nurikabe-example' viewBox='0 0 280 180' aria-hidden='true'>
    <rect x='10' y='10' width='260' height='160' rx='22' fill='#12354b' />
    {[0, 1, 2, 3, 4].map((row) =>
      [0, 1, 2, 3, 4, 5, 6].map((col) => {
        const land =
          (row === 0 && col < 3) ||
          (row === 1 && col === 0) ||
          (row === 2 && col > 3) ||
          (row === 3 && col === 5) ||
          (row === 4 && col > 3);
        return (
          <rect
            key={`${row}-${col}`}
            x={20 + col * 34}
            y={20 + row * 28}
            width='32'
            height='26'
            rx='6'
            fill={land ? '#f8e8b0' : '#164b65'}
            stroke={land ? '#ffd27b' : '#2c7890'}
          />
        );
      }),
    )}
    <g fill='#9c5c2b' fontSize='17' textAnchor='middle' fontWeight='800'>
      <text x='37' y='39'>
        3
      </text>
      <text x='207' y='95'>
        2
      </text>
      <text x='207' y='151'>
        2
      </text>
    </g>
    <path d='M123 28v132M157 28v132' stroke='#52b8c5' strokeOpacity='.25' />
  </svg>
);

function boardStateLabel(t, mark) {
  return [
    t('games.nurikabe.blank'),
    t('games.nurikabe.sea'),
    t('games.nurikabe.land'),
  ][mark];
}

export default function NurikabeGame({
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
  const names = useMemo(() => getGameLevelNames(t).nurikabe, [t]);
  const [difficulty, setDifficulty] = useState(1);
  const [round, setRound] = useState(null);
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [leaving, setLeaving] = useState(false);

  const marks = history[history.length - 1] || [];
  const analysis = round ? analyze(round, marks) : null;

  useEffect(() => {
    if (round && !result) onProgress?.(round.session_id, marks);
  }, [round, result, marks, onProgress]);

  const start = async (resume) => {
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
      const canRestore =
        resume &&
        Array.isArray(saved) &&
        saved.length === puzzle.size * puzzle.size &&
        saved.every((mark) => mark === 0 || mark === 1 || mark === 2);
      setHistory([
        canRestore ? saved : Array(puzzle.size * puzzle.size).fill(0),
      ]);
      setDifficulty(puzzle.difficulty);
      setRound(puzzle);
    } finally {
      setBusy(false);
    }
  };

  if (!round) {
    return (
      <section className='nurikabe-stage nurikabe-intro'>
        {example}
        <h1>{t('games.nurikabe.name')}</h1>
        <p>
          {t('games.nurikabe.description')}
          <br />
          {t('games.nurikabe.rules')}
        </p>
        <div className='nurikabe-levels' role='group' aria-label={t('难度')}>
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
            className='nurikabe-resume'
            type='button'
            disabled={busy}
            onClick={() => start(true)}
          >
            {t('继续游戏')}
          </button>
        )}
        {verification}
        <button
          className='nurikabe-primary'
          type='button'
          onClick={() => start(false)}
          disabled={!ready || busy}
        >
          <Play size={16} fill='currentColor' />
          {busy ? t('加载中') : t('games.nurikabe.start')}
        </button>
        {error && <p role='alert'>{error}</p>}
      </section>
    );
  }

  const locked = busy || leaving || !!result;
  const changed = marks.some(Boolean);
  const edit = (index, value) => {
    if (locked) return;
    setError('');
    setHistory((past) => {
      const next = past[past.length - 1].slice();
      if (index === 'reset') next.fill(0);
      else if (index === 'undo')
        return past.length > 1 ? past.slice(0, -1) : past;
      else next[index] = value === undefined ? (next[index] + 1) % 3 : value;
      return [...past.slice(-300), next];
    });
  };

  const moveFocus = (event, index) => {
    const row = Math.floor(index / round.size);
    const col = index % round.size;
    const next = {
      ArrowUp: row > 0 ? index - round.size : index,
      ArrowDown: row + 1 < round.size ? index + round.size : index,
      ArrowLeft: col > 0 ? index - 1 : index,
      ArrowRight: col + 1 < round.size ? index + 1 : index,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      event.currentTarget?.parentElement
        ?.querySelector(`[data-cell-index='${next}']`)
        ?.focus();
    }
  };

  const finish = async () => {
    if (busy || result || leaving || !analysis.solved) return;
    setBusy(true);
    setError('');
    const response = await onFinish({
      session_id: round.session_id,
      difficulty: round.difficulty,
      cells: marks.map((mark) => mark === 2),
    });
    setBusy(false);
    if (!response.data) {
      setError(response.error || t('games.nurikabe.retry'));
      return;
    }
    setResult(response.data);
  };

  const leave = () => {
    onLeave(round.session_id);
    setHistory([]);
    setRound(null);
    setResult(null);
    setLeaving(false);
    setError('');
  };

  let hint = t('games.nurikabe.tip');
  if (analysis.pool.length) hint = t('games.nurikabe.pool');
  else if (!analysis.seaConnected && analysis.black > 1)
    hint = t('games.nurikabe.disconnected');
  else if (analysis.solved) hint = t('games.nurikabe.solved');
  else if (!analysis.complete) hint = t('games.nurikabe.allMarked');
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });

  return (
    <section className='nurikabe-stage'>
      <header className='nurikabe-stats'>
        <button
          type='button'
          disabled={locked}
          onClick={() => (changed ? setLeaving(true) : leave())}
        >
          <ChevronLeft size={16} /> {names[round.difficulty - 1]}
        </button>
        <span>
          {t('games.nurikabe.islandsCount')}{' '}
          <b>{round.clues.filter((clue) => clue > 0).length}</b>
        </span>
        <span>
          {t('games.nurikabe.progress')}{' '}
          <b>
            {marks.filter(Boolean).length}/{marks.length}
          </b>
        </span>
      </header>
      {leaving && (
        <>
          <p role='alert'>{t('games.nurikabe.leavePrompt')}</p>
          <div className='nurikabe-actions'>
            <button type='button' onClick={() => setLeaving(false)}>
              {t('取消')}
            </button>
            <button type='button' onClick={leave}>
              {t('games.nurikabe.changeBoard')}
            </button>
          </div>
        </>
      )}
      <div className='nurikabe-board-wrap'>
        <div
          className='nurikabe-board'
          style={{ '--nurikabe-size': round.size }}
          role='grid'
          aria-label={t('games.nurikabe.board', { size: round.size })}
        >
          {marks.map((mark, index) => {
            const clue = round.clues[index];
            const state =
              clue > 0 && analysis.islandStates[index] === 'complete'
                ? 'complete'
                : '';
            const pool = analysis.pool.includes(index);
            return (
              <button
                key={index}
                type='button'
                role='gridcell'
                tabIndex={locked ? -1 : index === 0 ? 0 : -1}
                data-cell-index={index}
                data-state={mark}
                data-pool={pool}
                className={state}
                aria-label={t('games.nurikabe.cell', {
                  row: Math.floor(index / round.size) + 1,
                  col: (index % round.size) + 1,
                  state: boardStateLabel(t, mark),
                })}
                onClick={() => edit(index)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  edit(index, 2);
                }}
                onKeyDown={(event) => {
                  if (
                    [
                      'ArrowUp',
                      'ArrowDown',
                      'ArrowLeft',
                      'ArrowRight',
                    ].includes(event.key)
                  )
                    moveFocus(event, index);
                  else if (event.key === ' ' || event.key === 'Enter') {
                    event.preventDefault();
                    edit(index);
                  }
                }}
              >
                {clue > 0 && <span>{clue}</span>}
                {mark === 2 && <Check size={15} aria-hidden='true' />}
              </button>
            );
          })}
        </div>
      </div>
      {!leaving &&
        (message ? (
          <div className='nurikabe-result' role='status'>
            <strong>{t('games.nurikabe.won')}</strong>
            <p>
              {message.text} {message.note}
            </p>
            <button className='nurikabe-primary' type='button' onClick={leave}>
              {t('games.nurikabe.again')}
            </button>
          </div>
        ) : (
          <>
            <p
              className={analysis.solved && !error ? 'is-solved' : ''}
              role={error || analysis.pool.length ? 'alert' : 'status'}
            >
              {error || hint}
            </p>
            <div className='nurikabe-actions'>
              <button
                type='button'
                disabled={locked || history.length < 2}
                onClick={() => edit('undo')}
              >
                <Undo2 size={16} />
                {t('games.nurikabe.undo')}
              </button>
              <button
                type='button'
                disabled={locked || !changed}
                onClick={() => edit('reset')}
              >
                <RotateCcw size={16} />
                {t('games.nurikabe.reset')}
              </button>
              <button
                className='nurikabe-primary'
                type='button'
                disabled={busy || !analysis.solved}
                onClick={finish}
              >
                {busy ? t('提交中') : t('完成')}
              </button>
            </div>
          </>
        ))}
    </section>
  );
}

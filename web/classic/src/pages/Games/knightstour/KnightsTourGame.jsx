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
import { Award, Check, LayoutGrid, RotateCcw, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import {
  availableMoves,
  createGame,
  isComplete,
  move,
  positionKey,
  suggestMove,
  undo,
} from './engine';

function TourBoard({ game, targets, locked, onChoose, showTrail, hint }) {
  const { t } = useTranslation();
  const [cursor, setCursor] = useState(0);
  const viewport = useRef(null);
  const points =
    showTrail &&
    game.path
      .map(
        ([row, col]) =>
          `${(col + 0.5) * (100 / game.size)},${(row + 0.5) * (100 / game.size)}`,
      )
      .join(' ');

  useEffect(() => {
    const [row, col] = hint || game.current;
    const current = row * game.size + col;
    setCursor(current);
    viewport.current
      ?.querySelector(`[data-index="${current}"]`)
      ?.focus({ preventScroll: true });
  }, [game.current, game.size, hint]);

  function navigate(event, index) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!event.repeat)
        onChoose([Math.floor(index / game.size), index % game.size]);
      return;
    }
    const offsets = {
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
    };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    const row = Math.floor(index / game.size) + offset[0];
    const col = (index % game.size) + offset[1];
    if (row < 0 || row >= game.size || col < 0 || col >= game.size) return;
    const next = row * game.size + col;
    setCursor(next);
    viewport.current?.querySelector(`[data-index="${next}"]`)?.focus();
  }

  const targetSet = new Set(targets.map(positionKey));
  return (
    <div ref={viewport} className='kt-board-wrap'>
      <div
        className='kt-board'
        role='group'
        aria-label={t('games.knightstour.board')}
        style={{ '--kt-size': game.size }}
      >
        {showTrail && game.path.length > 1 && (
          <svg className='kt-trail' viewBox='0 0 100 100' aria-hidden='true'>
            <polyline
              points={points}
              fill='none'
              stroke='currentColor'
              strokeWidth='1.15'
              strokeLinecap='round'
              strokeLinejoin='round'
            />
          </svg>
        )}
        {game.visited.map((number, index) => {
          const row = Math.floor(index / game.size);
          const col = index % game.size;
          const position = [row, col];
          const target = targetSet.has(positionKey(position));
          const current = game.current[0] === row && game.current[1] === col;
          return (
            <button
              key={index}
              type='button'
              className={`kt-cell${(row + col) % 2 ? ' is-dark' : ''}${target ? ' is-target' : ''}${current ? ' is-current' : ''}`}
              data-index={index}
              data-target={target || undefined}
              data-hint={(hint?.[0] === row && hint[1] === col) || undefined}
              data-current={current || undefined}
              aria-label={t('games.knightstour.cell', {
                row: row + 1,
                col: col + 1,
                step:
                  number ||
                  (target
                    ? t('games.knightstour.legal')
                    : t('games.knightstour.unvisited')),
              })}
              aria-current={current ? 'step' : undefined}
              disabled={locked}
              tabIndex={cursor === index ? 0 : -1}
              onFocus={() => setCursor(index)}
              onKeyDown={(event) => navigate(event, index)}
              onClick={() => onChoose(position)}
            >
              {number > 0 ? (
                number
              ) : target ? (
                <span className='kt-dot' aria-hidden='true' />
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function KnightsTourGame({
  symbol,
  ready,
  verification,
  startRound,
  replay,
  result,
  onSettled,
}) {
  const { t } = useTranslation();
  const [difficulty, setDifficulty] = useState(1);
  const [game, setGame] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showTrail, setShowTrail] = useState(true);
  const [hint, setHint] = useState(null);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const names = useMemo(() => getGameLevelNames(t).knightstour, [t]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function request(send) {
    if (inFlight.current) return null;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      return await send();
    } catch {
      return { network: true, error: t('games.knightstour.retry') };
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function start() {
    if (!ready || inFlight.current) return;
    if (replay.hasPending()) {
      replay.release();
      return;
    }
    const response = await request(() => startRound(difficulty));
    if (!mounted.current || !response) return;
    const data = response.data;
    const initial =
      Number.isInteger(data?.start_r) && Number.isInteger(data?.start_c)
        ? createGame(difficulty, data.start_r, data.start_c)
        : null;
    if (
      !Number.isSafeInteger(data?.session_id) ||
      data.session_id <= 0 ||
      !initial ||
      data.difficulty !== difficulty ||
      data.size !== initial.size
    ) {
      setError(response.error || t('games.knightstour.retry'));
      return;
    }
    replay.beginSession(data.session_id);
    setGame({ ...initial, session_id: data.session_id });
  }

  async function finish(next) {
    const response = await request(() =>
      replay.send({
        session_id: next.session_id,
        difficulty: next.difficulty,
        start_r: next.start[0],
        start_c: next.start[1],
        steps: next.steps,
      }),
    );
    if (!mounted.current || !response) return;
    if (!response.network && !response.limited) setGame(null);
    if (response.data) onSettled(response.data);
    else setError(response.error || t('games.knightstour.retry'));
  }

  function choose(position) {
    if (!game || busy || inFlight.current || isComplete(game)) return;
    const next = move(game, position);
    if (next === game) return;
    restore(next);
    if (isComplete(next)) return finish(next);
  }

  function restore(next) {
    setHint(null);
    setError('');
    setGame(next);
  }
  function restart() {
    if (!game) return;
    const initial = createGame(game.difficulty, ...game.start);
    if (initial) restore({ ...initial, session_id: game.session_id });
  }
  function leave() {
    replay.release();
    restore(null);
  }

  if (!game) {
    const message =
      result && skillResultMessage(result, t, symbol, { byLevel: true });
    return (
      <section className='kt-card kt-lobby'>
        <div className='kt-mark' aria-hidden='true'>
          ♞
        </div>
        <h2>
          {result
            ? t('games.knightstour.complete')
            : t('games.knightstour.tagline')}
        </h2>
        {result ? (
          <div role='status'>
            <strong className='kt-badge'>
              <Award size={19} aria-hidden='true' />
              {result.detail?.closed_tour
                ? t('games.knightstour.closedBadge')
                : t('games.knightstour.finishedBadge')}
            </strong>
            <p>
              {names[result.score - 1]} · {message.text}
            </p>
            {message.note && <p>{message.note}</p>}
          </div>
        ) : (
          <p>{t('games.knightstour.how')}</p>
        )}
        <div
          className='kt-levels'
          role='group'
          aria-label={t('games.knightstour.difficulty')}
        >
          {names.map((name, index) => (
            <button
              type='button'
              key={name}
              disabled={busy}
              aria-pressed={difficulty === index + 1}
              className={difficulty === index + 1 ? 'is-selected' : ''}
              onClick={() => setDifficulty(index + 1)}
            >
              {name}
            </button>
          ))}
        </div>
        {verification}
        <button
          type='button'
          className='kt-start'
          disabled={!ready || busy}
          onClick={start}
        >
          {busy ? t('正在开局…') : t('games.knightstour.start')}
        </button>
        {error && (
          <p className='kt-status is-warning' role='status'>
            {error}
          </p>
        )}
      </section>
    );
  }

  const won = isComplete(game);
  const targets = won ? [] : availableMoves(game);
  const stuck = !targets.length && !won;
  const status = busy
    ? t('games.knightstour.submitting')
    : won
      ? t('games.knightstour.complete')
      : stuck
        ? t('games.knightstour.deadend')
        : t('games.knightstour.choose');
  return (
    <section className='kt-card kt-table'>
      <div className='kt-stats' aria-live='polite'>
        <span>
          {t('games.knightstour.progress')}{' '}
          <b>
            {game.path.length}/{game.size * game.size}
          </b>
        </span>
        <strong>{names[game.difficulty - 1]}</strong>
        <span>
          {t('games.knightstour.options')} <b>{targets.length}</b>
        </span>
      </div>
      <TourBoard
        game={game}
        showTrail={showTrail}
        hint={hint}
        targets={targets}
        locked={busy || won || stuck}
        onChoose={choose}
      />
      <p
        className={`kt-status${stuck || error ? ' is-warning' : ''}`}
        role='status'
      >
        {error || status}
      </p>
      <div className='kt-actions'>
        {won ? (
          <button type='button' disabled={busy} onClick={() => finish(game)}>
            {t('重新提交')}
          </button>
        ) : (
          <>
            <button
              type='button'
              disabled={busy || game.path.length <= 1}
              onClick={() => restore(undo(game))}
            >
              <Undo2 size={17} aria-hidden='true' />
              {t('games.knightstour.undo')}
            </button>
            <button
              type='button'
              disabled={busy || stuck}
              onClick={() => {
                const next = suggestMove(game);
                setHint(next);
                if (!next) setError(t('games.knightstour.deadend'));
              }}
            >
              <Check size={17} aria-hidden='true' />
              {t('games.knightstour.hint')}
            </button>
            <button type='button' disabled={busy} onClick={restart}>
              <RotateCcw size={17} aria-hidden='true' />
              {t('games.knightstour.restart')}
            </button>
          </>
        )}
        <button type='button' disabled={busy} onClick={leave}>
          <LayoutGrid size={17} aria-hidden='true' />
          {t('games.knightstour.leave')}
        </button>
      </div>
      <label className='kt-trail-toggle'>
        <input
          type='checkbox'
          checked={showTrail}
          onChange={(event) => setShowTrail(event.target.checked)}
        />
        {t('games.knightstour.trail')}
      </label>
    </section>
  );
}

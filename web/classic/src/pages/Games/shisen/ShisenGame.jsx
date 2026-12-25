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
import { ArrowRight, Lightbulb, LogOut, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import { TileFace, tileNames } from './art';
import {
  LEVELS,
  availablePairs,
  createGame,
  findPath,
  match,
  undo,
} from './engine';

function Trail({ path, rows, cols, hint }) {
  // Normalise to a square so the portrait CSS transform can swap axes.
  const points = path
    .map(
      ({ row, col }) =>
        `${(1000 * col) / (cols + 1)},${(1000 * row) / (rows + 1)}`,
    )
    .join(' ');
  return (
    <svg
      className={`shisen-trail${hint ? ' is-hint' : ''}`}
      aria-hidden='true'
      viewBox='0 0 1000 1000'
      preserveAspectRatio='none'
    >
      <g fill='none' strokeLinecap='round' strokeLinejoin='round'>
        <polyline
          vectorEffect='non-scaling-stroke'
          points={points}
          stroke='#ffb326'
          strokeWidth='9'
          opacity='.6'
        />
        <polyline
          vectorEffect='non-scaling-stroke'
          points={points}
          stroke='#fff7bc'
          strokeWidth='3.5'
        />
      </g>
    </svg>
  );
}

function Table({ game, onChange, onQuit, busy, error, retry }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(null);
  const [hint, setHint] = useState(null);
  const [trace, setTrace] = useState(null);
  const [warning, setWarning] = useState('');
  const [confirmQuit, setConfirmQuit] = useState(false);
  const moves = useMemo(() => availablePairs(game), [game]);
  const names = useMemo(() => tileNames(t), [t]);
  const { board, pairs, cols, rows } = game;
  const remaining = board.length / 2 - pairs.length;
  const locked = busy || !remaining || confirmQuit;

  useEffect(() => {
    if (!trace) return;
    const timer = setTimeout(() => setTrace(null), 520);
    return () => clearTimeout(timer);
  }, [trace]);

  function choose(index) {
    if (locked || !board[index]) return;
    setHint(null);
    setWarning('');
    if (selected === null || selected === index) {
      setSelected(selected === index ? null : index);
      return;
    }
    const next = match(game, selected, index);
    if (next === game) {
      setSelected(index);
      setWarning(board[index] === board[selected] ? 'blocked' : 'different');
      return;
    }
    setSelected(null);
    setTrace(next.path);
    onChange(next);
  }

  const path = hint ? findPath(game, ...hint) : trace;
  let status = t('games.shisen.border');
  if (busy) status = t('games.shisen.submitting');
  else if (!moves.length) status = t('games.shisen.deadlock');
  else if (warning === 'blocked') status = t('games.shisen.blocked');
  else if (warning === 'different') status = t('games.shisen.different');
  else if (hint) status = t('games.shisen.hinted');

  return (
    <div className='shisen-table'>
      <div className='shisen-stats' aria-live='polite'>
        <span>
          {t('games.shisen.remaining')} <b>{remaining}</b>
        </span>
        <span>
          {t('games.shisen.available')} <b>{moves.length}</b>
        </span>
      </div>
      <div className='shisen-progress' aria-hidden='true'>
        <div style={{ width: `${(pairs.length * 200) / board.length}%` }} />
      </div>
      <div
        className='shisen-board'
        role='group'
        aria-label={t('games.shisen.board')}
        style={{ '--cols': cols, '--rows': rows }}
      >
        <div className='shisen-slots'>
          {board.map((face, i) =>
            face ? (
              <button
                key={i}
                type='button'
                className='shisen-tile'
                data-index={i}
                aria-label={`${names[face]} · ${i + 1}`}
                aria-pressed={selected === i}
                data-hint={hint?.includes(i) || undefined}
                disabled={locked}
                onClick={() => choose(i)}
              >
                <TileFace face={face} />
              </button>
            ) : (
              <span className='shisen-empty' key={i} aria-hidden='true' />
            ),
          )}
        </div>
        {path && (
          <Trail
            key={pairs.length}
            path={path}
            rows={rows}
            cols={cols}
            hint={hint}
          />
        )}
      </div>
      <div className='shisen-actions'>
        {confirmQuit ? (
          <>
            <span>{t('games.shisen.confirm')}</span>
            <button type='button' onClick={() => setConfirmQuit(false)}>
              {t('取消')}
            </button>
            <button type='button' onClick={onQuit}>
              {t('games.shisen.quit')}
            </button>
          </>
        ) : error ? (
          <button type='button' disabled={busy} onClick={retry}>
            {t('重新提交')}
          </button>
        ) : (
          <>
            <button
              type='button'
              disabled={locked || !moves.length}
              onClick={() => {
                setWarning('');
                setTrace(null);
                setSelected(null);
                setHint(moves[(moves.indexOf(hint) + 1) % moves.length]);
              }}
            >
              <Lightbulb size={17} aria-hidden='true' />
              {t('games.shisen.hint')}
            </button>
            <button
              type='button'
              disabled={locked || !pairs.length}
              onClick={() => {
                setHint(null);
                setTrace(null);
                setSelected(null);
                setWarning('');
                onChange(undo(game));
              }}
            >
              <Undo2 size={17} aria-hidden='true' />
              {t('games.shisen.undo')}
            </button>
            <button
              type='button'
              disabled={locked}
              onClick={() => setConfirmQuit(true)}
            >
              <LogOut size={17} aria-hidden='true' />
              {t('games.shisen.quit')}
            </button>
          </>
        )}
      </div>
      <p className='shisen-status' role='status'>
        {error || status}
      </p>
    </div>
  );
}

const preview = (
  <div className='shisen-fan' aria-hidden='true'>
    {[19, 10, 32, 5, 19].map((face, i) => (
      <div
        key={i}
        style={{
          '--tilt': `${(i - 2) * 12}deg`,
          '--offset': `${Math.abs(i - 2) ** 2 * 5}%`,
          zIndex: 3 - Math.abs(i - 2),
        }}
      >
        <TileFace face={face} />
      </div>
    ))}
  </div>
);

export default function ShisenGame({
  symbol,
  ready,
  verification,
  startRound,
  replay,
  onSettled,
}) {
  const { t } = useTranslation();
  const [difficulty, setDifficulty] = useState(1);
  const [game, setGame] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const mounted = useRef(false);
  const levelNames = useMemo(() => getGameLevelNames(t).shisen, [t]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // A late reply must not start a replay or announce a win on another page.
  // Keep the cleared board available for retry even if the transport throws.
  async function request(send) {
    if (sending.current) return null;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      return await send();
    } catch {
      return { network: true, error: t('games.shisen.retry') };
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function start() {
    if (!ready || sending.current) return;
    if (replay.hasPending()) {
      replay.release();
      return;
    }
    const response = await request(() => startRound(difficulty));
    if (!mounted.current || !response) return;
    if (!response.data) {
      setError(response.error || t('games.shisen.retry'));
      return;
    }
    const { session_id } = response.data;
    replay.beginSession(session_id);
    setGame({ ...createGame(response.data), session_id });
    setResult(null);
  }

  async function finish({ session_id, pairs }) {
    const response = await request(() => replay.send({ session_id, pairs }));
    if (!mounted.current || !response) return;
    if (response.network || response.limited) {
      setError(response.error || t('games.shisen.retry'));
      return;
    }
    setGame(null);
    if (!response.data) {
      setError(response.error || t('games.shisen.retry'));
      return;
    }
    setResult(response.data);
    onSettled(response.data);
  }

  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  return (
    <section className='shisen-stage'>
      {game ? (
        <Table
          game={game}
          busy={busy}
          error={error}
          retry={() => finish(game)}
          onQuit={() => {
            replay.release();
            setGame(null);
          }}
          onChange={(next) => {
            setGame(next);
            if (next.pairs.length * 2 === next.board.length) finish(next);
          }}
        />
      ) : (
        <div className='shisen-welcome'>
          {preview}
          <h2>{result ? t('games.shisen.won') : t('games.shisen.name')}</h2>
          {result ? (
            <div role='status'>
              <p>
                {levelNames[result.score - 1]} · {message.text}
              </p>
              {message.note && <p>{message.note}</p>}
            </div>
          ) : (
            <p>{t('games.shisen.how')}</p>
          )}
          <div className='shisen-levels' role='group' aria-label={t('难度')}>
            {LEVELS.map(({ difficulty: level, cols, rows }) => (
              <button
                type='button'
                key={level}
                disabled={busy}
                aria-pressed={difficulty === level}
                onClick={() => setDifficulty(level)}
              >
                <strong>{levelNames[level - 1]}</strong>
                <span>
                  {cols} × {rows}
                </span>
              </button>
            ))}
          </div>
          {error && <p role='alert'>{error}</p>}
          <button
            type='button'
            className='shisen-start'
            disabled={busy || !ready}
            onClick={start}
          >
            {busy ? t('正在开局…') : result ? t('再来一局') : t('开始游戏')}
            <ArrowRight size={20} aria-hidden='true' />
          </button>
          {verification}
        </div>
      )}
    </section>
  );
}

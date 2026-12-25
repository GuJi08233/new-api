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
  ArrowRight,
  Crown,
  Flame,
  Lightbulb,
  LogOut,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { RANK_LABELS } from '../common/cards';
import { skillResultMessage } from '../common/skillRules';
import { CardFace, cardBack, landscape } from './cards';
import {
  LEVELS,
  availablePlays,
  createGame,
  draw,
  exposed,
  hint,
  play,
  undo,
  won,
} from './engine';

// Horizontal positions in half-card steps. Each parent sits between its children.
const rows = [
  [3, 9, 15],
  [2, 4, 8, 10, 14, 16],
  [1, 3, 5, 7, 9, 11, 13, 15, 17],
  [0, 2, 4, 6, 8, 10, 12, 14, 16, 18],
];
// Narrow tables stagger the two longest rows. Keep each peak centered over
// its group and each card in a stable slot when neighbors disappear.
const compactCenters = [
  [2, 6, 10],
  [1, 3, 5, 7, 9, 11],
  [1, 2, 3, 5, 6, 7, 9, 10, 11],
];
const slots = rows.flatMap((row, y) =>
  row.map((x, i) => {
    const center = y === 3 ? (x + 1) * 5 : (compactCenters[y][i] * 100) / 12;
    let lane = y + 1;
    if (y === 2 && i % 3 === 1) lane = 4;
    if (y === 3) lane = 5 + (i % 2);
    return {
      '--left': `${x * 5 + 0.4}%`,
      '--row': y,
      '--compact-center': `${center}%`,
      '--lane': lane,
    };
  }),
);

const preview = (
  <div className='tp-fan' aria-hidden='true'>
    <CardFace card={26} />
    <CardFace card={1} peak />
    <CardFace card={28} />
  </div>
);

function Table({ game, level, busy, error, retry, onChange, onQuit }) {
  const { t } = useTranslation();
  const [suggestion, setSuggestion] = useState(null);
  const [confirm, setConfirm] = useState('');
  const moves = useMemo(() => availablePlays(game), [game]);
  const { board, removed, stock, waste, streak, points, peaks, actions } = game;
  const remaining = board.filter((_, pos) => !(removed & (1 << pos))).length;
  const locked = busy || won(game) || !!confirm;
  const canDraw = !moves.length && stock.length > 0;
  const stuck = !moves.length && !stock.length && !won(game);
  const suits = [
    t('games.tripeaks.spades'),
    t('games.tripeaks.hearts'),
    t('games.tripeaks.diamonds'),
    t('games.tripeaks.clubs'),
  ];
  const rank = (waste - 1) % 13;
  function change(next) {
    if (locked || next === game) return;
    setSuggestion(null);
    onChange(next);
  }

  let status = t('games.tripeaks.select');
  if (confirm === 'quit') status = t('games.tripeaks.confirmQuit');
  else if (confirm === 'restart') status = t('games.tripeaks.confirmRestart');
  else if (busy) status = t('games.tripeaks.submitting');
  else if (stuck) status = t('games.tripeaks.deadlock');
  else if (suggestion?.type === 'undo') status = t('games.tripeaks.backtrack');
  else if (suggestion?.type === 'play') status = t('games.tripeaks.hinted');
  else if (canDraw) status = t('games.tripeaks.drawNow');

  return (
    <div className='tp-table'>
      <div className='tp-stats' aria-live='polite'>
        <div>
          {t('games.tripeaks.points')}
          <b>{points}</b>
        </div>
        <div className='tp-streak' data-active={streak > 0 || undefined}>
          {t('games.tripeaks.streak')}
          <b key={streak}>
            <Flame size={18} aria-hidden='true' fill='currentColor' />×{streak}
          </b>
        </div>
        <div>
          {t('games.tripeaks.peaks')}
          <b>
            <Crown size={18} aria-hidden='true' />
            {peaks}/3
          </b>
        </div>
        <div>
          {t('games.tripeaks.remaining')}
          <b>{remaining}</b>
        </div>
      </div>
      <div
        className='tp-board'
        role='group'
        aria-label={t('games.tripeaks.board')}
      >
        {board.map((card, pos) => {
          if (removed & (1 << pos)) return null;
          const ready = moves.includes(pos);
          const suggested = suggestion?.pos === pos;
          const label = t('games.tripeaks.card', {
            pos: pos + 1,
            rank: RANK_LABELS[(card - 1) % 13],
            suit: suits[Math.floor((card - 1) / 13)],
          });
          return (
            <button
              key={pos}
              type='button'
              className='tp-card'
              data-pos={pos}
              data-covered={!exposed(removed, pos) || undefined}
              data-playable={ready || undefined}
              data-hint={suggested || undefined}
              style={slots[pos]}
              disabled={locked || !ready}
              aria-label={
                pos < 3 ? t('games.tripeaks.peakCard', { card: label }) : label
              }
              onClick={() => change(play(game, pos))}
            >
              <CardFace card={card} peak={pos < 3} />
              {suggested && (
                <Lightbulb className='tp-bulb' aria-hidden='true' />
              )}
            </button>
          );
        })}
      </div>
      <div className='tp-tray'>
        <div>
          <button
            type='button'
            className='tp-stock'
            data-hint={suggestion?.type === 'draw' || undefined}
            disabled={locked || !canDraw}
            aria-label={t('games.tripeaks.draw', { n: stock.length })}
            onClick={() => change(draw(game))}
          >
            {stock.length > 0 && cardBack}
            <b>{stock.length}</b>
          </button>
          <span>{t('games.tripeaks.stock')}</span>
        </div>
        <div>
          <div
            className='tp-waste'
            key={waste}
            role='img'
            aria-label={t('games.tripeaks.wasteCard', {
              rank: RANK_LABELS[rank],
              suit: suits[Math.floor((waste - 1) / 13)],
            })}
          >
            <CardFace card={waste} />
          </div>
          <span>{t('games.tripeaks.waste')}</span>
        </div>
        <div className='tp-target'>
          <span>{level}</span>
          <div>
            <b>{RANK_LABELS[(rank + 12) % 13]}</b>
            <b>{RANK_LABELS[(rank + 1) % 13]}</b>
          </div>
          <span>{t('games.tripeaks.next')}</span>
        </div>
      </div>
      <p role='status' className='tp-status'>
        {error || status}
      </p>
      <div className='tp-actions'>
        {confirm ? (
          <>
            <button type='button' onClick={() => setConfirm('')}>
              {t('取消')}
            </button>
            <button
              type='button'
              onClick={() => {
                if (confirm === 'quit') {
                  onQuit();
                  return;
                }
                let initial = game;
                while (initial.previous) initial = undo(initial);
                setConfirm('');
                setSuggestion(null);
                onChange(initial);
              }}
            >
              {confirm === 'quit'
                ? t('games.tripeaks.quit')
                : t('games.tripeaks.restart')}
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
              disabled={locked || stuck}
              onClick={() => setSuggestion(hint(game) ?? { type: 'undo' })}
            >
              <Lightbulb aria-hidden='true' />
              {t('games.tripeaks.hint')}
            </button>
            <button
              type='button'
              disabled={locked || !actions.length}
              data-hint={suggestion?.type === 'undo' || undefined}
              onClick={() => change(undo(game))}
            >
              <Undo2 aria-hidden='true' />
              {t('games.tripeaks.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !actions.length}
              onClick={() => setConfirm('restart')}
            >
              <RotateCcw aria-hidden='true' />
              {t('games.tripeaks.restart')}
            </button>
            <button
              type='button'
              disabled={locked}
              onClick={() => setConfirm('quit')}
            >
              <LogOut aria-hidden='true' />
              {t('games.tripeaks.quit')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default function TriPeaksGame({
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sending = useRef(false);
  const mounted = useRef(false);
  const names = useMemo(() => getGameLevelNames(t).tripeaks, [t]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function request(send) {
    if (sending.current) return null;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      return await send();
    } catch {
      return { network: true, error: t('games.tripeaks.retry') };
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
    const initial = createGame(response.data);
    if (
      !initial ||
      initial.difficulty !== difficulty ||
      !Number.isSafeInteger(initial.session_id) ||
      initial.session_id <= 0
    ) {
      setError(response.error || t('games.tripeaks.retry'));
      return;
    }
    replay.beginSession(initial.session_id);
    setGame(initial);
    setResult(null);
  }

  async function finish({ session_id, actions, difficulty }) {
    const response = await request(() => replay.send({ session_id, actions }));
    if (!mounted.current || !response) return;
    const { data } = response;
    // Keep the winning log for retries. Only acknowledge a result for this deal.
    if (
      response.network ||
      response.limited ||
      (data &&
        (data.session_id !== session_id ||
          data.score !== difficulty ||
          data.detail?.won !== true ||
          !Number.isInteger(data.detail.points) ||
          !Number.isInteger(data.detail.best_streak)))
    ) {
      setError(response.error || t('games.tripeaks.retry'));
      return;
    }
    setGame(null);
    if (!data) {
      setError(response.error || t('games.tripeaks.retry'));
      return;
    }
    setResult(data);
    onSettled(data);
  }

  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  return (
    <section className='tp-stage'>
      {landscape}
      {game ? (
        <Table
          game={game}
          level={names[difficulty - 1]}
          busy={busy}
          error={error}
          retry={() => finish(game)}
          onQuit={() => {
            replay.release();
            setGame(null);
          }}
          onChange={(next) => {
            setGame(next);
            if (won(next)) finish(next);
          }}
        />
      ) : (
        <div className='tp-welcome'>
          {preview}
          <h2>{result ? t('games.tripeaks.won') : t('games.tripeaks.name')}</h2>
          {result ? (
            <div role='status'>
              <strong>
                {names[result.score - 1]} ·{' '}
                {t('games.tripeaks.summary', {
                  points: result.detail.points,
                  streak: result.detail.best_streak,
                })}
              </strong>
              <p>{message.text}</p>
              {message.note && <p>{message.note}</p>}
            </div>
          ) : (
            <p>{t('games.tripeaks.how')}</p>
          )}
          <div className='tp-levels' role='group' aria-label={t('难度')}>
            {LEVELS.map(({ difficulty: level, min_draws, max_draws }) => (
              <button
                key={level}
                type='button'
                disabled={busy}
                aria-pressed={level === difficulty}
                onClick={() => setDifficulty(level)}
              >
                <strong>{names[level - 1]}</strong>
                <span>
                  {min_draws}–{max_draws}
                </span>
              </button>
            ))}
          </div>
          <p className='tp-caption'>{t('games.tripeaks.optimal')}</p>
          {error && <p role='alert'>{error}</p>}
          <button
            type='button'
            className='tp-start'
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

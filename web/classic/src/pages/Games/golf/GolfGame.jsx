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

import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Flag,
  Flame,
  LogOut,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { isRedSuit, RANK_LABELS, SUIT_ICONS } from '../common/cards';
import { skillResultMessage } from '../common/skillRules';
import {
  LEVELS,
  availablePlays,
  createGame,
  draw,
  perfect,
  play,
  undo,
  won,
} from './engine';

const CardFace = memo(function CardFace({ card }) {
  const suit = Math.floor((card - 1) / 13);
  const Suit = SUIT_ICONS[suit];
  return (
    <span
      className='golf-face'
      data-red={isRedSuit(suit) || undefined}
      aria-hidden='true'
    >
      <span>
        {RANK_LABELS[(card - 1) % 13]}
        <Suit fill='currentColor' />
      </span>
      <Suit fill='currentColor' />
    </span>
  );
});

const course = (
  <div className='golf-course' aria-hidden='true'>
    <svg viewBox='0 0 720 235' preserveAspectRatio='xMidYMax slice'>
      <circle cx='190' cy='83' r='64' fill='#fff5c3' opacity='.35' />
      <circle cx='190' cy='83' r='41' fill='#fff8cc' />
      <path
        d='M0 84Q42 62 82 68T161 76L0 92ZM380 52Q428 40 469 48T591 45L463 57Z'
        fill='#fffae4'
        opacity='.75'
      />
      <path
        d='M265 46q8-3 13 3 3-9 14-8m7-10q6-1 9 3 3-6 10-5'
        fill='none'
        stroke='#356355'
        strokeWidth='2.5'
        strokeLinecap='round'
      />
      <path
        d='M0 74Q105 67 218 109C275 125 366 70 481 80S605 117 720 61V235H0Z'
        fill='#76ab89'
      />
      <path
        d='M0 86Q138 143 272 124T553 111Q620 105 720 84V235H0Z'
        fill='#438e73'
      />
      <g fill='#216651'>
        {[
          0, 31, 65, 84, 102, 132, 151, 180, 202, 449, 473, 491, 631, 653, 677,
          710,
        ].map((x, i) => (
          <path
            key={x}
            transform={`translate(${x} ${130 + Math.min(x, 720 - x) * 0.1}) scale(${(1.5 - Math.min(x, 720 - x) * 0.004) * (0.65 + (i % 3) * 0.22)})`}
            d='M0-78 14-41 8-44 21-18 14-22 27 3H-27L-14-22-21-18-8-44-14-41Z'
          />
        ))}
      </g>
      <path d='M0 154Q120 101 344 143T720 119V235H0Z' fill='#7cb24e' />
      <path d='M0 117Q157 132 265 164T720 125V235H0Z' fill='#4b974f' />
      <path
        d='M720 146C551 93 332 147 444 171S633 184 532 216H720Z'
        fill='#b9d967'
      />
      <path
        d='M720 146C555 110 359 148 470 165S674 174 594 212H720Z'
        fill='#92c65d'
      />
      <ellipse cx='557' cy='145' rx='24' ry='5.5' fill='#205943' />
      <path
        d='M557 145V36'
        stroke='#fff7ce'
        strokeWidth='5'
        strokeLinecap='round'
      />
      <path d='M557 37C580 26 593 57 621 45Q599 75 557 69Z' fill='#e43835' />
      <path d='M557 37C580 26 593 57 621 45Q600 60 557 47Z' fill='#ff7750' />
      <ellipse cx='614' cy='169' rx='15' ry='3.5' fill='#659c55' />
      <circle cx='608' cy='159' r='10.5' fill='#fffce8' />
      <path
        d='M602 160h.1m5 5h.1m5-4h.1'
        stroke='#c7dbc5'
        strokeWidth='3'
        strokeLinecap='round'
      />
      <path
        d='M0 150Q89 140 213 183T502 206Q646 190 720 172V235H0Z'
        fill='#177051'
      />
      <path
        d='M0 171Q111 169 204 203T486 219Q581 216 720 188V235H0Z'
        fill='#0a503c'
      />
    </svg>
    <div className='golf-fan'>
      <CardFace card={7} />
      <CardFace card={21} />
      <CardFace card={48} />
    </div>
  </div>
);

function Table({ game, level, busy, error, retry, onChange, onQuit }) {
  const { t } = useTranslation();
  const table = useRef(null);
  const [confirm, setConfirm] = useState('');
  const { board, stock, waste, streak, bestStreak, points, difficulty } = game;
  const { rows, wrap } = LEVELS[difficulty - 1];
  const moves = availablePlays(game);
  const remaining = board.reduce((n, cards) => n + cards.length, 0);
  const locked = busy || !remaining || !!confirm;
  const canDraw = !moves.length && stock.length > 0;
  const stuck = remaining > 0 && !moves.length && !stock.length;
  const suits = [
    t('games.golf.spades'),
    t('games.golf.hearts'),
    t('games.golf.diamonds'),
    t('games.golf.clubs'),
  ];
  const rank = (waste - 1) % 13;
  const targets = [rank - 1, rank + 1].filter(
    (n) => wrap || (n >= 0 && n < 13),
  );

  useEffect(() => {
    if (locked) return;
    const view = table.current?.ownerDocument.defaultView;
    if (!view) return;
    function onKeyDown(event) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.target?.isContentEditable ||
        event.target?.closest?.(
          'input,textarea,select,[role="textbox"],[role="dialog"]',
        )
      )
        return;
      const key = event.key;
      if (key !== ' ' && key !== 'z' && key !== 'Z' && !/^[1-7]$/.test(key))
        return;
      // Preserve native Space activation of the focused control.
      if (key === ' ' && event.target?.closest?.('button,a,[role="button"]'))
        return;
      event.preventDefault();
      if (event.repeat) return;
      let next;
      if (key === ' ') next = draw(game);
      else if (key === 'z' || key === 'Z') next = undo(game);
      else next = play(game, Number(key) - 1);
      if (next !== game) onChange(next);
    }
    view.addEventListener('keydown', onKeyDown);
    return () => view.removeEventListener('keydown', onKeyDown);
  }, [game, locked, onChange]);

  let status = t('games.golf.select');
  if (confirm === 'quit') status = t('games.golf.confirmQuit');
  else if (confirm === 'restart') status = t('games.golf.confirmRestart');
  else if (busy) status = t('games.golf.submitting');
  else if (stuck) status = t('games.golf.deadlock');
  else if (canDraw) status = t('games.golf.drawNow');

  return (
    <div className='golf-table' ref={table}>
      <div className='golf-stats' aria-live='polite'>
        <div>
          {t('games.golf.points')}
          <b>{points}</b>
        </div>
        <div className='golf-streak' data-active={streak > 0 || undefined}>
          {t('games.golf.streak')}
          <b key={streak}>
            <Flame size={18} fill='currentColor' aria-hidden='true' />×{streak}
          </b>
        </div>
        <div>
          {t('games.golf.best')}
          <b>{bestStreak}</b>
        </div>
        <div>
          {t('games.golf.remaining')}
          <b>{remaining}</b>
        </div>
      </div>
      <div
        className='golf-board'
        role='group'
        aria-label={t('games.golf.board')}
      >
        {board.map((cards, col) => {
          const ready = moves.includes(col);
          return (
            <div
              className='golf-column'
              key={col}
              style={{ '--missing': rows - Math.max(cards.length, 1) }}
            >
              <span aria-hidden='true' className='golf-number'>
                {col + 1}
              </span>
              {!cards.length && (
                <span
                  className='golf-empty'
                  role='img'
                  aria-label={t('games.golf.empty', { col: col + 1 })}
                >
                  <Check aria-hidden='true' />
                </span>
              )}
              {cards.map((card, i) => {
                const label = t('games.golf.card', {
                  col: col + 1,
                  suit: suits[Math.floor((card - 1) / 13)],
                  rank: RANK_LABELS[(card - 1) % 13],
                });
                if (i < cards.length - 1)
                  return (
                    <span
                      className='golf-covered'
                      role='img'
                      key={card}
                      aria-label={label}
                    >
                      <CardFace card={card} />
                    </span>
                  );
                return (
                  <button
                    type='button'
                    className='golf-bottom'
                    key={card}
                    aria-label={label}
                    aria-keyshortcuts={String(col + 1)}
                    data-col={col}
                    data-playable={ready || undefined}
                    disabled={locked || !ready}
                    onClick={() => onChange(play(game, col))}
                  >
                    <CardFace card={card} />
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
      <div className='golf-tray'>
        <div>
          <button
            className='golf-stock'
            type='button'
            disabled={locked || !canDraw}
            aria-label={t('games.golf.draw', { n: stock.length })}
            aria-keyshortcuts='Space'
            onClick={() => onChange(draw(game))}
          >
            {!!stock.length && <Flag aria-hidden='true' fill='currentColor' />}
            <b>{stock.length}</b>
          </button>
          <span>{t('games.golf.stock')}</span>
        </div>
        <div>
          <div
            className='golf-waste'
            key={waste}
            role='img'
            aria-label={t('games.golf.wasteCard', {
              rank: RANK_LABELS[rank],
              suit: suits[Math.floor((waste - 1) / 13)],
            })}
          >
            <CardFace card={waste} />
          </div>
          <span>{t('games.golf.waste')}</span>
        </div>
        <div className='golf-next'>
          <strong>{level}</strong>
          <div>
            {targets.map((n) => (
              <b key={n}>{RANK_LABELS[(n + 13) % 13]}</b>
            ))}
          </div>
          <span>{t('games.golf.next')}</span>
        </div>
      </div>
      <p role='status' className='golf-status' data-stuck={stuck || undefined}>
        {error || status}
      </p>
      <div className='golf-actions'>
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
                onChange(initial);
              }}
            >
              {confirm === 'quit'
                ? t('games.golf.quit')
                : t('games.golf.restart')}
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
              disabled={locked || !game.previous}
              aria-keyshortcuts='Z'
              onClick={() => onChange(undo(game))}
            >
              <Undo2 aria-hidden='true' />
              {t('games.golf.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !game.previous}
              onClick={() => setConfirm('restart')}
            >
              <RotateCcw aria-hidden='true' />
              {t('games.golf.restart')}
            </button>
            <button
              type='button'
              disabled={locked}
              onClick={() => setConfirm('quit')}
            >
              <LogOut aria-hidden='true' />
              {t('games.golf.quit')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default function GolfGame({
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
  const names = useMemo(() => getGameLevelNames(t).golf, [t]);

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
      return { network: true, error: t('games.golf.retry') };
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
      setError(response.error || t('games.golf.retry'));
      return;
    }
    replay.beginSession(initial.session_id);
    setGame(initial);
    setResult(null);
  }

  async function finish(round) {
    const { session_id, actions, difficulty } = round;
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
          !Number.isFinite(data.reward) ||
          data.reward < 0 ||
          data.detail?.difficulty !== difficulty ||
          data.detail.won !== true ||
          data.detail.points !== round.points ||
          data.detail.best_streak !== round.bestStreak ||
          data.detail.stock_left !== round.stock.length ||
          data.detail.perfect !== perfect(round)))
    ) {
      setError(response.error || t('games.golf.retry'));
      return;
    }
    setGame(null);
    if (!data) {
      setError(response.error || t('games.golf.retry'));
      return;
    }
    setResult(data);
    onSettled(data);
  }

  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  return (
    <section className='golf-stage'>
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
        <div className='golf-welcome'>
          {course}
          <h2>
            {result?.detail.perfect
              ? t('games.golf.perfect')
              : result
                ? t('games.golf.won')
                : t('games.golf.name')}
          </h2>
          {result ? (
            <div role='status'>
              <strong>
                {names[result.score - 1]} ·{' '}
                {t('games.golf.summary', {
                  points: result.detail.points,
                  streak: result.detail.best_streak,
                  n: result.detail.stock_left,
                })}
              </strong>
              <p>{message.text}</p>
              {message.note && <p>{message.note}</p>}
            </div>
          ) : (
            <p>{t('games.golf.how')}</p>
          )}
          <div className='golf-levels' role='group' aria-label={t('难度')}>
            {LEVELS.map(({ difficulty: level, rows, wrap }) => (
              <button
                key={level}
                type='button'
                disabled={busy}
                aria-pressed={level === difficulty}
                onClick={() => setDifficulty(level)}
              >
                <strong>{names[level - 1]}</strong>
                <span>
                  {t('games.golf.layout', { rows, n: 51 - 7 * rows })}
                </span>
                <span>
                  {wrap ? t('games.golf.wrap') : t('games.golf.strict')}
                </span>
              </button>
            ))}
          </div>
          <p className='golf-caption'>{t('games.golf.stockRule')}</p>
          {error && <p role='alert'>{error}</p>}
          <button
            type='button'
            className='golf-start'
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

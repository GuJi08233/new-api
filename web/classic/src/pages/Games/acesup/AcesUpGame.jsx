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
  ArrowDown,
  ArrowRight,
  Check,
  Crown,
  LogOut,
  Minus,
  Plus,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { isRedSuit, RANK_LABELS, SUIT_ICONS } from '../common/cards';
import { submitClear } from './settlement';
import { skillResultMessage } from '../common/skillRules';
import {
  LEVELS,
  MAX_ACTIONS,
  apply,
  canDiscard,
  createGame,
  deadlocked,
  restore,
  undo,
  won,
} from './engine';

const Face = memo(function Face({ card, covered = false }) {
  const suit = Math.floor((card - 1) / 13);
  const Suit = SUIT_ICONS[suit];
  const rank = (card - 1) % 13;
  const corner = (
    <span className='acesup-corner'>
      {RANK_LABELS[rank]}
      <Suit fill='currentColor' />
    </span>
  );
  return (
    <span
      className='acesup-face'
      data-covered={covered || undefined}
      data-red={isRedSuit(suit) || undefined}
      aria-hidden='true'
    >
      {corner}
      {!covered && (
        <>
          <span className='acesup-seal' data-ace={rank === 0 || undefined}>
            {rank >= 10 && (
              <Crown className='acesup-crown' fill='currentColor' />
            )}
            <Suit fill='currentColor' />
          </span>
          {corner}
        </>
      )}
    </span>
  );
});

const fan = (
  <div className='acesup-art' aria-hidden='true'>
    <svg viewBox='0 0 400 194' fill='none' stroke='currentColor'>
      <g opacity='.45'>
        <circle
          cx='200'
          cy='164'
          r='147'
          strokeDasharray='1 5'
          strokeWidth='3'
        />
        <circle cx='200' cy='164' r='140' />
        <circle cx='200' cy='164' r='133' strokeDasharray='34 8' />
        {Array.from({ length: 39 }, (_, i) => (
          <path
            key={i}
            transform={`rotate(${i * 4 - 76} 200 164)`}
            d='M200 34V104'
          />
        ))}
      </g>
      {[-1, 1].map((side) => (
        <g key={side} transform={`translate(200 0) scale(${side} 1)`}>
          <path
            d='M-105 161Q-162 148-161 88M-138 147Q-171 133-178 108'
            opacity='.8'
          />
          <path
            fill='currentColor'
            d='M-105 160Q-130 160-139 150Q-119 149-105 160ZM-130 149Q-151 144-157 126Q-138 134-130 149ZM-151 128Q-146 114-154 106Q-157 118-151 128ZM-162 103Q-171 86-160 76Q-153 89-162 103Z'
          />
          <path
            fill='#ffecab'
            stroke='none'
            d='M-135 42l3 10 9 3-9 3-3 10-3-10-9-3 9-3ZM-75 19l2 6 5 2-5 2-2 6-2-6-5-2 5-2ZM-183 78l2 6 5 2-5 2-2 6-2-6-5-2 5-2Z'
          />
        </g>
      ))}
    </svg>
    {[40, 27, 1, 14].map((card, i) => (
      <span
        className='acesup-fan'
        key={card}
        style={{ '--angle': (i - 1.5) * 19 + 'deg' }}
      >
        <Face card={card} />
      </span>
    ))}
  </div>
);

function Table({ game, level, busy, error, retry, onChange, onQuit }) {
  const { t } = useTranslation();
  const boardRef = useRef(null);
  const [confirm, setConfirm] = useState('');
  // Picking a space first also lets the player move a discardable card.
  const [selected, setSelected] = useState(null);
  const { board, stock, difficulty } = game;
  const { rounds } = LEVELS[difficulty - 1];
  const round = rounds - stock.length / 4;
  const discarded =
    round * 4 - board.reduce((sum, cards) => sum + cards.length, 0);
  const hasSpace = board.some((cards) => !cards.length);
  const playable = board.map((_, i) => canDiscard(game, i));
  const pickingSource = selected !== null && !board[selected].length;
  const limit = game.actions.length >= MAX_ACTIONS;
  const stuck = deadlocked(game);
  const locked = busy || won(game) || !!confirm;
  const suits = [
    t('games.acesup.spades'),
    t('games.acesup.hearts'),
    t('games.acesup.diamonds'),
    t('games.acesup.clubs'),
  ];

  function change(next) {
    setSelected(null);
    if (next !== game) onChange(next);
  }

  function choose(pile) {
    if (locked || limit) return;
    if (selected === pile) return setSelected(null);
    if (!board[pile].length) {
      if (selected === null || pickingSource) return setSelected(pile);
      change(apply(game, { type: 'move', from: selected, to: pile }));
    } else if (pickingSource) {
      change(apply(game, { type: 'move', from: pile, to: selected }));
    } else if (playable[pile]) {
      change(apply(game, { type: 'discard', pile }));
    } else if (hasSpace) setSelected(pile);
  }

  useEffect(() => {
    if (locked) return;
    const view = boardRef.current?.ownerDocument.defaultView;
    if (!view) return;
    function onKeyDown(event) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.target?.isContentEditable ||
        event.target?.closest?.(
          'input,textarea,select,[role="textbox"],[role="dialog"]',
        )
      )
        return;
      const { key } = event;
      if (
        key !== ' ' &&
        key !== 'z' &&
        key !== 'Z' &&
        key !== 'Escape' &&
        !/^[1-4]$/.test(key)
      )
        return;
      if (
        key === ' ' &&
        event.target?.closest?.('button,a,[role="button"]') &&
        !event.target?.closest?.('.acesup-board')
      )
        return;
      if (key === 'Escape' && selected === null) return;
      event.preventDefault();
      if (event.repeat) return;
      if (key === ' ') change(apply(game, { type: 'deal' }));
      else if (key === 'z' || key === 'Z') change(undo(game));
      else if (key === 'Escape') setSelected(null);
      else choose(Number(key) - 1);
    }
    view.addEventListener('keydown', onKeyDown);
    return () => view.removeEventListener('keydown', onKeyDown);
  });

  let status = t('games.acesup.select');
  if (confirm === 'quit') status = t('games.acesup.confirmQuit');
  else if (confirm === 'restart') status = t('games.acesup.confirmRestart');
  else if (busy) status = t('games.acesup.submitting');
  else if (limit) status = t('games.acesup.limit');
  else if (stuck) status = t('games.acesup.deadlock');
  else if (pickingSource)
    status = t('games.acesup.pickSource', { n: selected + 1 });
  else if (selected !== null)
    status = t('games.acesup.pickTarget', { n: selected + 1 });
  else if (!playable.some(Boolean))
    status = !stock.length
      ? t('games.acesup.moveOnly')
      : hasSpace
        ? t('games.acesup.moveNow')
        : t('games.acesup.dealNow');

  return (
    <div className='acesup-table'>
      <div className='acesup-stats'>
        <div>
          {t('games.acesup.round')}
          <strong>
            {round} / {rounds}
          </strong>
        </div>
        <div className='acesup-aces'>
          <span>{level}</span>
          <div role='group' aria-label={t('games.acesup.aces')}>
            {SUIT_ICONS.map((Suit, s) => {
              const active = board.some(
                (cards) => cards.length === 1 && cards[0] === s * 13 + 1,
              );
              return (
                <span
                  key={s}
                  role='img'
                  aria-label={
                    active
                      ? t('games.acesup.secured', { suit: suits[s] })
                      : suits[s]
                  }
                  data-active={active || undefined}
                >
                  <Suit fill='currentColor' />
                </span>
              );
            })}
          </div>
        </div>
        <div>
          {t('games.acesup.discarded')}
          <strong>
            {discarded} / {(rounds - 1) * 4}
          </strong>
        </div>
      </div>
      <div className='acesup-meter' aria-hidden='true'>
        <span style={{ width: `${(discarded / ((rounds - 1) * 4)) * 100}%` }} />
      </div>
      <div
        className='acesup-board'
        ref={boardRef}
        tabIndex={-1}
        role='group'
        aria-label={t('games.acesup.board')}
      >
        {board.map((cards, i) => {
          const empty = !cards.length;
          const target = empty && selected !== null && !pickingSource;
          const ready = playable[i] && !pickingSource;
          const active = selected === i;
          const label = (card) =>
            t('games.acesup.card', {
              n: i + 1,
              suit: suits[Math.floor((card - 1) / 13)],
              rank: RANK_LABELS[(card - 1) % 13],
            });
          let hint = t('games.acesup.blocked');
          if (active) hint = t('games.acesup.selected');
          else if (target) hint = t('games.acesup.target');
          else if (ready) hint = t('games.acesup.available');
          else if (hasSpace)
            hint = empty
              ? t('games.acesup.emptyHint')
              : t('games.acesup.movable');
          return (
            <div key={i} className='acesup-column'>
              <span className='acesup-number' aria-hidden='true'>
                {i + 1}
              </span>
              {cards.slice(0, -1).map((card) => (
                <span
                  className='acesup-covered'
                  key={card}
                  role='img'
                  aria-label={label(card)}
                >
                  <Face card={card} covered />
                </span>
              ))}
              <button
                type='button'
                className='acesup-top'
                data-pile={i}
                data-playable={ready || undefined}
                data-empty={empty || undefined}
                data-target={target || undefined}
                aria-pressed={active}
                aria-keyshortcuts={String(i + 1)}
                aria-label={`${empty ? t('games.acesup.empty', { n: i + 1 }) : label(cards.at(-1))} · ${hint}`}
                disabled={locked || limit || (!hasSpace && !ready)}
                onClick={() => choose(i)}
              >
                {empty ? (
                  target ? (
                    <ArrowDown aria-hidden='true' />
                  ) : (
                    <Plus aria-hidden='true' />
                  )
                ) : (
                  <Face key={cards.at(-1)} card={cards.at(-1)} />
                )}
                {ready && (
                  <span className='acesup-badge' aria-hidden='true'>
                    <Minus />
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </div>
      <div className='acesup-tray'>
        <button
          type='button'
          className='acesup-stock'
          disabled={locked || limit || !stock.length}
          aria-label={t('games.acesup.stock', { n: stock.length })}
          aria-keyshortcuts='Space'
          onClick={() => change(apply(game, { type: 'deal' }))}
        >
          <span
            className='acesup-deck'
            aria-hidden='true'
            data-empty={!stock.length || undefined}
          >
            {Array.from({ length: Math.ceil(stock.length / 12) }, (_, i) => (
              <span
                key={i}
                style={{ transform: `translate(${i * 1.5}px,${-i * 1.5}px)` }}
              >
                <Crown />
              </span>
            ))}
            <b>{stock.length}</b>
          </span>
          <span>
            {stock.length ? t('games.acesup.deal') : t('games.acesup.depleted')}
          </span>
        </button>
        <p
          role='status'
          className='acesup-status'
          data-stuck={stuck || limit || !!error || undefined}
        >
          {error || status}
        </p>
      </div>
      <div className='acesup-actions'>
        {confirm ? (
          <>
            <button type='button' onClick={() => setConfirm('')}>
              {t('games.acesup.cancel')}
            </button>
            <button
              type='button'
              onClick={() => {
                if (confirm === 'quit') return onQuit();
                let start = game;
                while (start.previous) start = undo(start);
                setConfirm('');
                change(start);
                // The confirmation button can be reused as Restart. Keep
                // Space on the board so it deals after the first discard.
                boardRef.current?.focus?.({ preventScroll: true });
              }}
            >
              {confirm === 'quit'
                ? t('games.acesup.quit')
                : t('games.acesup.restart')}
            </button>
          </>
        ) : error ? (
          <button type='button' disabled={busy} onClick={retry}>
            {t('games.acesup.resubmit')}
          </button>
        ) : (
          <>
            <button
              type='button'
              disabled={locked || !game.previous}
              aria-keyshortcuts='Z'
              onClick={() => change(undo(game))}
            >
              <Undo2 aria-hidden='true' />
              {t('games.acesup.undo')}
            </button>
            <button
              type='button'
              disabled={locked || !game.previous}
              onClick={() => setConfirm('restart')}
            >
              <RotateCcw aria-hidden='true' />
              {t('games.acesup.restart')}
            </button>
            <button
              type='button'
              disabled={locked}
              onClick={() => setConfirm('quit')}
            >
              <LogOut aria-hidden='true' />
              {t('games.acesup.quit')}
            </button>
          </>
        )}
      </div>
      <p className='acesup-keys'>{t('games.acesup.keys')}</p>
    </div>
  );
}

export default function AcesUpGame({
  symbol,
  ready,
  verification,
  startRound,
  canResume,
  draft,
  resumeRound,
  saveDraft,
  clearDraft,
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
  const names = useMemo(() => getGameLevelNames(t).acesup, [t]);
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
      return { network: true, error: t('games.acesup.retry') };
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function start(resume) {
    if (sending.current || !(resume ? canResume : ready)) return;
    if (replay.hasPending()) {
      replay.release();
      return;
    }
    const response = await request(
      resume ? resumeRound : () => startRound(difficulty),
    );
    if (!mounted.current || !response) return;
    const deal = resume ? response.data?.session : response.data;
    if (
      resume &&
      (deal === null ||
        (Number.isSafeInteger(deal?.session_id) &&
          deal.session_id > 0 &&
          deal.session_id !== draft.session_id))
    ) {
      clearDraft(draft.session_id);
      setError(t('games.acesup.expired'));
      return;
    }
    const initial = resume ? restore(deal, draft.actions) : createGame(deal);
    if (
      !initial ||
      initial.difficulty !== (resume ? draft.difficulty : difficulty) ||
      !Number.isSafeInteger(initial.session_id) ||
      initial.session_id <= 0 ||
      won(initial)
    ) {
      setError(
        (typeof response.error === 'string' && response.error) ||
          t('games.acesup.retry'),
      );
      return;
    }
    if (saveDraft?.(initial, true) === false) {
      setError(t('games.acesup.expired'));
      return;
    }
    replay.beginSession(initial.session_id);
    setDifficulty(initial.difficulty);
    setGame(initial);
    setResult(null);
  }

  async function finish(round) {
    const { session_id, actions, difficulty } = round;
    const response = await request(() =>
      submitClear(replay, { session_id, actions }, difficulty),
    );
    if (!mounted.current || !response) return;
    const { data } = response;
    if (response.network) {
      setError(response.error || t('games.acesup.retry'));
      return;
    }
    setGame(null);
    if (!data) {
      // A definite rejection clears the pending queue. Keep the last
      // playable position available on this page as well as after reload.
      saveDraft?.(undo(round), true);
      setError(response.error || t('games.acesup.retry'));
      return;
    }
    setResult(data);
    onSettled(data);
  }

  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  return (
    <section className='acesup-stage'>
      {game ? (
        <Table
          game={game}
          level={names[difficulty - 1]}
          busy={busy}
          error={error}
          retry={() => finish(game)}
          onQuit={() => {
            saveDraft?.(game, true);
            replay.release();
            setGame(null);
          }}
          onChange={(next) => {
            if (sending.current) return;
            setGame(next);
            if (won(next)) finish(next);
            else saveDraft?.(next);
          }}
        />
      ) : (
        <div className='acesup-welcome'>
          {fan}
          <h2>{result ? t('games.acesup.won') : t('games.acesup.name')}</h2>
          {result ? (
            <div role='status'>
              <strong>
                {names[result.score - 1]} ·{' '}
                {t('games.acesup.summary', {
                  n: result.detail.discarded,
                  moves: result.detail.moves,
                })}
              </strong>
              <p>{message.text}</p>
              {message.note && <p>{message.note}</p>}
            </div>
          ) : (
            <p>{t('games.acesup.description')}</p>
          )}
          <div
            className='acesup-levels'
            role='group'
            aria-label={t('games.acesup.difficulty')}
          >
            {LEVELS.map(({ difficulty: d, rounds }) => (
              <button
                key={d}
                type='button'
                aria-pressed={d === difficulty}
                disabled={busy}
                onClick={() => setDifficulty(d)}
              >
                {difficulty === d && <Check aria-hidden='true' />}
                <strong>{names[d - 1]}</strong>
                <span>{t('games.acesup.cards', { n: rounds * 4 })}</span>
                <span>{t('games.acesup.rounds', { n: rounds })}</span>
                <small>{15 - rounds} – A</small>
              </button>
            ))}
          </div>
          <p className='acesup-caption'>{t('games.acesup.moveRule')}</p>
          {error && <p role='alert'>{error}</p>}
          {draft && (
            <button
              className='acesup-resume'
              type='button'
              disabled={busy || !canResume}
              onClick={() => start(true)}
            >
              {t('games.acesup.resume', { level: names[draft.difficulty - 1] })}
            </button>
          )}
          <button
            className='acesup-start'
            type='button'
            disabled={busy || !ready}
            onClick={() => start(false)}
          >
            {busy
              ? t('games.acesup.starting')
              : result
                ? t('games.acesup.again')
                : draft
                  ? t('games.acesup.newGame')
                  : t('games.acesup.start')}
            <ArrowRight size={20} aria-hidden='true' />
          </button>
          {draft && (
            <p className='acesup-caption'>{t('games.acesup.replaceNote')}</p>
          )}
          {verification}
        </div>
      )}
    </section>
  );
}

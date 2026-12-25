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
  Clock3,
  HelpCircle,
  Lightbulb,
  RefreshCcw,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import GameLayout from '../common/GameLayout';
import { RuleList, SideBox, StageMessage } from '../common/SideBox';
import { gamePost, withTurnstile } from '../common/api';
import {
  GameClock,
  playSkillFeedback,
  SkillSide,
  skillResultMessage,
} from '../common/skill';
import { playSound } from '../common/sound';
import { useGameInfo } from '../common/useGameInfo';
import { usePendingReplay } from '../common/usePendingReplay';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import {
  LAYERS,
  MAX_ACTIONS,
  MAX_ACTIONS_PER_SECOND,
  STOCK,
  UNDO,
  WASTE,
  applyAction,
  canPair,
  canRecycle,
  canRemoveKing,
  cardAt,
  createGame,
  exposed,
  hint,
  legalTargets,
} from './engine';
import { CardFace, cardName } from './cards';
import './pyramid.css';

const PREVIEW_SEED = 0x42a1;
const PREVIEW = createGame(PREVIEW_SEED, 1);

const sourceLabel = (source, game, t) => {
  const card = cardAt(game, source);
  if (!card) return t('games.pyramid.blocked');
  if (source === STOCK)
    return `${t('games.pyramid.stock')} · ${cardName(card)}`;
  if (source === WASTE)
    return `${t('games.pyramid.waste')} · ${cardName(card)}`;
  return `${t('games.pyramid.pyramidCard', { position: source + 1 })} · ${cardName(card)}`;
};

function StockRow({
  game,
  active,
  selection,
  targets,
  hintTarget,
  onSelect,
  onDraw,
  onRecycle,
  t,
}) {
  const stockCard = game.stock.at(-1);
  const wasteCard = game.waste.at(-1);
  return (
    <div
      className='py-stock-row'
      role='group'
      aria-label={t('games.pyramid.stockArea')}
    >
      <div className='py-stock-slot'>
        {stockCard ? (
          <button
            type='button'
            disabled={!active}
            aria-label={sourceLabel(STOCK, game, t)}
            aria-pressed={selection === STOCK}
            onClick={() => onSelect(STOCK)}
          >
            <CardFace
              card={stockCard}
              selected={selection === STOCK}
              target={targets.includes(STOCK) || hintTarget === STOCK}
            />
          </button>
        ) : (
          <span
            className='py-empty-card'
            aria-label={t('games.pyramid.emptyStock')}
          />
        )}
        <span className='py-stock-label'>
          {t('games.pyramid.stockCount', { count: game.stock.length })}
        </span>
      </div>
      <div className='py-stock-slot'>
        {wasteCard ? (
          <button
            type='button'
            disabled={!active}
            aria-label={sourceLabel(WASTE, game, t)}
            aria-pressed={selection === WASTE}
            onClick={() => onSelect(WASTE)}
          >
            <CardFace
              card={wasteCard}
              selected={selection === WASTE}
              target={targets.includes(WASTE) || hintTarget === WASTE}
            />
          </button>
        ) : (
          <span
            className='py-empty-card'
            aria-label={t('games.pyramid.emptyWaste')}
          />
        )}
        <span className='py-stock-label'>
          {t('games.pyramid.wasteCount', { count: game.waste.length })}
        </span>
      </div>
      <div className='py-tools'>
        <button
          type='button'
          disabled={!active || !game.stock.length}
          className={hintTarget === 'draw' ? 'is-target' : ''}
          onClick={onDraw}
          aria-label={t('games.pyramid.draw')}
        >
          <RefreshCcw size={16} />
          {t('games.pyramid.draw')}
        </button>
        <button
          type='button'
          disabled={!active || !canRecycle(game)}
          className={hintTarget === 'recycle' ? 'is-target' : ''}
          onClick={onRecycle}
          aria-label={t('games.pyramid.recycle')}
        >
          <RotateCcw size={16} />
          {t('games.pyramid.recycle')}
          <span>
            ({game.recycles}/{game.maxRecycles})
          </span>
        </button>
      </div>
    </div>
  );
}

function PyramidBoard({
  game,
  active,
  selection,
  hintTarget,
  onSelect,
  onAction,
  t,
}) {
  const targets = selection == null ? [] : legalTargets(game, selection);
  return (
    <>
      <StockRow
        game={game}
        active={active}
        selection={selection}
        targets={targets}
        hintTarget={hintTarget}
        onSelect={onSelect}
        onDraw={() => onAction({ type: 'draw' })}
        onRecycle={() => onAction({ type: 'recycle' })}
        t={t}
      />
      <div
        className='py-pyramid'
        role='group'
        aria-label={t('games.pyramid.board')}
      >
        {game.pyramid.map((card, index) => {
          let row = 0;
          while (row < LAYERS - 1 && index >= ((row + 1) * (row + 2)) / 2)
            row += 1;
          const start = (row * (row + 1)) / 2;
          const col = index - start;
          const target = targets.includes(index) || hintTarget === index;
          const selected = selection === index;
          const label = card
            ? sourceLabel(index, game, t)
            : t('games.pyramid.clearedCard', { position: index + 1 });
          return (
            <button
              type='button'
              key={index}
              className={`py-slot${selected ? ' is-selected' : ''}${target ? ' is-target' : ''}`}
              style={{
                gridColumn: `${LAYERS - row + 2 * col} / span 2`,
                gridRow: row + 1,
              }}
              hidden={!card}
              disabled={!active || !exposed(game, index)}
              aria-label={label}
              aria-pressed={selected}
              onClick={() => onSelect(index)}
            >
              <CardFace card={card} selected={selected} target={target} />
            </button>
          );
        })}
      </div>
    </>
  );
}

export default function PyramidGame() {
  const { t } = useTranslation();
  const levels = useMemo(() => getGameLevelNames(t).pyramid, [t]);
  const { loading, unavailable, info, patch } = useGameInfo('pyramid');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [difficulty, setDifficulty] = useState(1);
  const [phase, setPhase] = useState('idle');
  const [game, setGame] = useState(PREVIEW);
  const [selection, setSelection] = useState(null);
  const [hintTarget, setHintTarget] = useState(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const run = useRef(null);
  const inFlight = useRef(false);

  // Only a cleared pyramid can settle. send() persists it before the POST.
  const pending = usePendingReplay('pyramid', { onSettled: patch });
  const playing = phase === 'playing';
  const message =
    result && skillResultMessage(result, t, info?.symbol, { byLevel: true });

  useEffect(
    () => () => {
      inFlight.current = false;
    },
    [],
  );

  async function start() {
    if (!turnstile.ready || inFlight.current || pending.busy) return;
    if (pending.hasPending()) {
      pending.release();
      return;
    }
    inFlight.current = true;
    setPhase('starting');
    setError('');
    const response = await gamePost(
      withTurnstile('/api/game/pyramid/start', turnstile.take()),
      { difficulty },
      t,
    );
    if (!inFlight.current) return;
    inFlight.current = false;
    const {
      seed,
      session_id: sessionId,
      difficulty: level,
    } = response.data ?? {};
    let fresh = null;
    try {
      fresh = createGame(seed, level);
    } catch {
      fresh = null;
    }
    if (
      response.error ||
      !fresh ||
      level !== difficulty ||
      !Number.isSafeInteger(sessionId) ||
      sessionId <= 0
    ) {
      setError(response.error || t('加载失败，请刷新重试'));
      setPhase(phase);
      return;
    }
    run.current = {
      sessionId,
      level,
      since: Date.now(),
      actions: [],
      game: fresh,
    };
    pending.beginSession(sessionId);
    setGame(fresh);
    setSelection(null);
    setHintTarget(null);
    setResult(null);
    setPhase('playing');
    playSound('deal');
  }

  async function finish() {
    if (inFlight.current || !run.current?.game.won) return;
    inFlight.current = true;
    setPhase('submitting');
    setError('');
    const response = await pending.send({
      session_id: run.current.sessionId,
      actions: run.current.actions,
    });
    if (!inFlight.current) return;
    inFlight.current = false;
    if (response.network || response.limited) {
      setError(response.error || t('网络异常，结算没有完成，可以重新提交'));
      setPhase('retry');
      return;
    }
    setPhase('finished');
    if (!response.data || response.error) {
      setError(response.error || t('本局未能结算'));
      return;
    }
    setResult(response.data);
    patch(response.data);
    playSkillFeedback(response.data, true);
  }

  function act(action) {
    const current = run.current;
    if (!playing || !current || current.game !== game) return;
    if (game.actions >= MAX_ACTIONS) {
      setError(t('games.pyramid.limit'));
      return;
    }
    const elapsed = Math.floor((Date.now() - current.since) / 1000);
    if (game.actions >= (elapsed + 1) * MAX_ACTIONS_PER_SECOND) {
      setError(t('操作太快了，请稍后再试'));
      return;
    }
    const next = applyAction(game, action);
    if (next === game) return;
    current.game = next;
    if (action.type === UNDO) current.actions.pop();
    else current.actions.push(action);
    setSelection(null);
    setHintTarget(null);
    setError('');
    setGame(next);
    if (next.won) {
      current.end = Date.now();
      finish();
      return;
    }
    playSound(
      action.type === 'draw' || action.type === 'recycle' ? 'click' : 'place',
    );
  }

  function choose(source) {
    if (!playing || !exposed(game, source)) return;
    setError('');
    if (selection != null && canPair(game, selection, source)) {
      act({ type: 'pair', a: selection, b: source });
      return;
    }
    if (canRemoveKing(game, source)) {
      act({ type: 'remove_king', a: source });
      return;
    }
    setHintTarget(null);
    setSelection(selection === source ? null : source);
  }

  function giveHint() {
    setError('');
    const suggestion = hint(game, selection);
    if (!suggestion) {
      setError(t('games.pyramid.noMoves'));
      return;
    }
    setSelection(suggestion.a ?? null);
    setHintTarget(suggestion.b ?? suggestion.a ?? suggestion.type);
  }

  function undo() {
    if (!game.previous) return;
    act({ type: UNDO });
  }

  const remaining = game.pyramid.filter(Boolean).length;
  const rules = [
    t('games.pyramid.rules'),
    t('games.pyramid.stockRule'),
    t('games.pyramid.recycleRule'),
    t('games.pyramid.controls'),
  ];
  return (
    <GameLayout
      className='py-page'
      title={t('games.pyramid.name')}
      loading={loading}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={info?.symbol}
      side={
        info && (
          <SkillSide
            info={info}
            symbol={info.symbol}
            scoreName={t('难度')}
            levelNames={levels}
            extra={
              <SideBox label={t('操作说明')}>
                <RuleList items={rules} />
              </SideBox>
            }
          />
        )
      }
    >
      <section className='py-stage'>
        {pending.storageWarning && (
          <p className='py-alert' role='alert'>
            {t(
              '浏览器无法保存游戏进度，请在本页完成结算，刷新或离开可能丢失进度',
            )}
          </p>
        )}
        {pending.pending.length > 0 && (
          <div className='py-pending'>
            {pending.pending.map((record) => (
              <button
                key={record.sessionId}
                type='button'
                disabled={pending.busy}
                onClick={() => pending.retry(record)}
              >
                {t('恢复提交对局 #{{id}}', { id: record.sessionId })}
              </button>
            ))}
          </div>
        )}
        {pending.message && (
          <p className='py-note' role='status'>
            {pending.message}
          </p>
        )}
        <div className='py-toolbar'>
          <div className='py-stats'>
            <strong>
              {playing ? levels[difficulty - 1] : t('games.pyramid.name')}
            </strong>
            <span>
              <HelpCircle size={15} />{' '}
              {t('games.pyramid.remaining', { count: remaining })}
            </span>
            <span>
              <Clock3 size={15} />{' '}
              {run.current ? (
                <GameClock
                  key={run.current.sessionId}
                  since={run.current.since}
                  stoppedAt={run.current.end}
                />
              ) : (
                '00:00'
              )}
            </span>
          </div>
          {playing && (
            <div className='py-tools'>
              <button type='button' disabled={!game.previous} onClick={undo}>
                <Undo2 size={16} /> {t('games.pyramid.undo')}
              </button>
              <button type='button' onClick={giveHint}>
                <Lightbulb size={16} /> {t('games.pyramid.hint')}
              </button>
              <button type='button' onClick={() => setPhase('choose')}>
                {t('games.pyramid.newGame')}
              </button>
            </div>
          )}
        </div>
        <details className='py-guide'>
          <summary>{t('games.pyramid.how')}</summary>
          {rules.map((rule) => (
            <p key={rule}>{rule}</p>
          ))}
        </details>
        {error && (
          <p className='py-alert' role='alert'>
            {error}
          </p>
        )}
        {game.won && <h2 className='py-note'>{t('games.pyramid.won')}</h2>}
        {phase === 'submitting' && (
          <p className='py-note' role='status'>
            {t('games.pyramid.submitting')}
          </p>
        )}
        {phase === 'retry' && (
          <button type='button' className='py-primary' onClick={finish}>
            {t('games.pyramid.retry')}
          </button>
        )}
        {!playing && !['submitting', 'retry'].includes(phase) && (
          <>
            {phase === 'choose' && (
              <p className='py-note'>{t('games.pyramid.confirm')}</p>
            )}
            <div className='py-levels' role='group' aria-label={t('难度')}>
              {levels.map((name, index) => (
                <button
                  key={name}
                  type='button'
                  aria-pressed={difficulty === index + 1}
                  disabled={phase === 'starting'}
                  onClick={() => setDifficulty(index + 1)}
                >
                  {name}
                </button>
              ))}
            </div>
            <p className='py-note'>
              {
                [
                  t('games.pyramid.easyNote'),
                  t('games.pyramid.standardNote'),
                  t('games.pyramid.hardNote'),
                ][difficulty - 1]
              }
            </p>
            <div className='py-start'>
              <button
                type='button'
                className='py-primary'
                disabled={
                  !turnstile.ready ||
                  phase === 'starting' ||
                  pending.busy ||
                  pending.pending.length > 0
                }
                onClick={start}
              >
                {game.won
                  ? t('games.pyramid.playAgain')
                  : t('games.pyramid.deal')}
              </button>
              {phase === 'choose' && (
                <button
                  type='button'
                  onClick={() => {
                    setDifficulty(run.current.level);
                    setError('');
                    setPhase('playing');
                  }}
                >
                  {t('取消')}
                </button>
              )}
            </div>
            <PlayTurnstile turnstile={turnstile} />
          </>
        )}
        {!game.won && (
          <PyramidBoard
            game={game}
            active={playing}
            selection={selection}
            hintTarget={hintTarget}
            onSelect={choose}
            onAction={act}
            t={t}
          />
        )}
      </section>
      {message && (
        <StageMessage kind={message.kind} note={message.note}>
          {message.text}
        </StageMessage>
      )}
    </GameLayout>
  );
}

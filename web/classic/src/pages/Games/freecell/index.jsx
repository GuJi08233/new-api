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

import React, { useEffect, useRef, useState } from 'react';
import {
  Clock3,
  Layers,
  Lightbulb,
  Plus,
  RotateCcw,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import GameLayout from '../common/GameLayout';
import { RuleList, SideBox, StageMessage } from '../common/SideBox';
import { gamePost, withTurnstile } from '../common/api';
import { RANK_LABELS, isRedSuit } from '../common/cards';
import { shouldIgnoreGameKey } from '../common/gameKeys';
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
  AUTO,
  CELL,
  FOUNDATION,
  MAX_ACTIONS,
  MAX_ACTIONS_PER_SECOND,
  UNDO,
  applyAction,
  hint,
  legalTargets,
  moveCode,
  newGame,
  rankOf,
  safeSource,
  smartTarget,
  suitOf,
} from './engine';
import './freecell.css';

const SUITS = ['♠', '♥', '♦', '♣'];
const PREVIEW = newGame(27335, 1);
const cardName = (card) => RANK_LABELS[rankOf(card) - 1] + SUITS[suitOf(card)];

function CardFace({ card, pile }) {
  if (!card) {
    if (pile >= FOUNDATION) return <span>{SUITS[pile - FOUNDATION]}</span>;
    if (pile >= CELL) return <Plus strokeWidth={1.5} />;
    return <span>{pile + 1}</span>;
  }
  const suit = SUITS[suitOf(card)];
  return (
    <>
      <span className='fc-index'>
        {RANK_LABELS[rankOf(card) - 1]}
        <span>{suit}</span>
      </span>
      <span className='fc-pip'>{suit}</span>
      <span className='fc-index fc-mirror'>{cardName(card)}</span>
    </>
  );
}

function Table({ game, active, onAction, onNew }) {
  const { t } = useTranslation();
  const [selection, setSelection] = useState(null);
  const [stuck, setStuck] = useState(false);
  const table = useRef(null);
  const targets = selection
    ? legalTargets(game, selection.from, selection.count)
    : [];
  const canAuto = safeSource(game) >= 0;
  const collected = game.foundations.reduce((sum, rank) => sum + rank, 0);

  useEffect(() => {
    const node = table.current;
    if (active && node && !node.contains(node.ownerDocument.activeElement)) {
      node.focus({ preventScroll: true });
    }
  }, [active, game]);

  function act(action) {
    setSelection(null);
    setStuck(false);
    onAction(action);
  }

  function suggest() {
    const move = hint(game);
    setSelection(move);
    setStuck(!move);
  }

  function choose(pile, count, touch = false) {
    if (!active) return;
    setStuck(false);
    if (count <= 1 && targets.includes(pile)) {
      act(moveCode(selection.from, pile, selection.count));
      return;
    }
    if (!count || pile >= FOUNDATION) {
      setSelection(null);
      return;
    }
    const again = selection?.from === pile && selection.count === count;
    if (again || touch) {
      const to = smartTarget(game, pile, count);
      // One touch may collect a safe card. Other moves stay selectable
      // until the second tap, so another destination is always reachable.
      if (to !== undefined && (again || to >= FOUNDATION)) {
        act(moveCode(pile, to, count));
        return;
      }
    }
    setSelection(again ? null : { from: pile, count });
  }

  function keyDown(event) {
    if (!active || event.repeat || event.altKey || shouldIgnoreGameKey(event))
      return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && (key !== 'z' || event.shiftKey))
      return;
    if (key === 'h') suggest();
    else if (key === 'a' && canAuto) act(AUTO);
    else if ((key === 'u' || key === 'z') && game.previous) act(UNDO);
    else if (key === 'escape') {
      setSelection(null);
      setStuck(false);
    } else if (/^[1-8]$/.test(key)) {
      const pile = Number(key) - 1;
      choose(pile, game.piles[pile].length ? 1 : 0);
    } else return;
    event.preventDefault();
  }

  function slot(pile, card, count) {
    const selected = selection?.from === pile && count <= selection.count;
    const target = count <= 1 && targets.includes(pile);
    const area =
      pile >= FOUNDATION
        ? t('games.freecell.foundations')
        : pile >= CELL
          ? t('games.freecell.cells')
          : t('games.freecell.column');
    const label = [
      area,
      (pile < CELL ? pile : pile % 4) + 1,
      !card && pile >= FOUNDATION ? SUITS[pile - FOUNDATION] : '',
      card ? cardName(card) : t('games.freecell.empty'),
    ]
      .filter(Boolean)
      .join(' ');
    return (
      <button
        type='button'
        key={card || 'empty' + pile}
        className='fc-card'
        data-pile={pile}
        data-count={count}
        data-empty={!card}
        data-red={!!card && isRedSuit(suitOf(card))}
        data-target={target}
        data-hint={target && selection.to === pile}
        aria-label={label}
        aria-pressed={selected}
        disabled={!active}
        onClick={(event) =>
          choose(pile, count, event.nativeEvent?.pointerType === 'touch')
        }
      >
        <CardFace card={card} pile={pile} />
      </button>
    );
  }

  let note = t('games.freecell.controls');
  if (stuck) note = t('games.freecell.stuck');
  else if (selection?.to !== undefined) note = t('games.freecell.suggested');
  else if (selection)
    note = targets.length
      ? t('games.freecell.target')
      : t('games.freecell.blocked');

  return (
    <div
      className='fc-table'
      ref={table}
      tabIndex={-1}
      onKeyDown={keyDown}
      role='group'
      aria-label={t('games.freecell.name')}
    >
      {active && (
        <div className='fc-tools'>
          <button
            type='button'
            disabled={!game.previous}
            onClick={() => act(UNDO)}
          >
            <Undo2 />
            {t('games.freecell.undo')}
          </button>
          <button type='button' onClick={suggest}>
            <Lightbulb />
            {t('games.freecell.hint')}
          </button>
          <button
            type='button'
            className='fc-gold'
            disabled={!canAuto}
            onClick={() => act(AUTO)}
          >
            <Sparkles />
            {t('games.freecell.auto')}
          </button>
          <button type='button' onClick={onNew}>
            <RotateCcw />
            {t('games.freecell.new')}
          </button>
        </div>
      )}
      <div className='fc-labels'>
        <span>
          {t('games.freecell.cells')}
          <b>{game.piles.slice(CELL).filter((p) => !p.length).length} / 4</b>
        </span>
        <span>
          {t('games.freecell.foundations')}
          <b>{collected} / 52</b>
        </span>
      </div>
      <div className='fc-row fc-top'>
        {game.piles.slice(CELL).map((p, i) => slot(CELL + i, p[0], p.length))}
        {game.foundations.map((rank, i) =>
          slot(FOUNDATION + i, rank && i * 13 + rank, rank ? 1 : 0),
        )}
      </div>
      <div className='fc-row fc-columns'>
        {game.piles.slice(0, CELL).map((p, i) => (
          <div className='fc-column' key={i}>
            {p.length
              ? p.map((card, j) => slot(i, card, p.length - j))
              : slot(i, 0, 0)}
          </div>
        ))}
      </div>
      {active && (
        <p className='fc-note' role='status'>
          {note}
        </p>
      )}
    </div>
  );
}

export default function FreeCell() {
  const { t } = useTranslation();
  const levels = getGameLevelNames(t).freecell;
  const { loading, unavailable, info, patch } = useGameInfo('freecell');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [difficulty, setDifficulty] = useState(1);
  const [phase, setPhase] = useState('idle');
  const [game, setGame] = useState(PREVIEW);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const run = useRef(null);
  const inFlight = useRef(false);

  // A response arriving after navigation must not start a new board or
  // play a reward effect on the next game page.
  useEffect(
    () => () => {
      inFlight.current = false;
    },
    [],
  );
  const playing = phase === 'playing';
  const choosing = phase === 'choose';
  const pending = usePendingReplay('freecell', { onSettled: patch });
  const message =
    result && skillResultMessage(result, t, info?.symbol, { byLevel: true });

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
      withTurnstile('/api/game/freecell/start', turnstile.take()),
      { difficulty },
      t,
    );
    if (!inFlight.current) return;
    inFlight.current = false;
    const { seed, session_id, difficulty: level } = response.data ?? {};
    const fresh = newGame(seed, level);
    if (
      response.error ||
      !fresh ||
      level !== difficulty ||
      !Number.isSafeInteger(session_id) ||
      session_id <= 0
    ) {
      setError(response.error || t('加载失败，请刷新重试'));
      setPhase(phase);
      return;
    }
    run.current = {
      game: fresh,
      level,
      since: Date.now(),
      payload: { session_id, actions: '' },
    };
    pending.beginSession(session_id);
    setGame(fresh);
    setResult(null);
    setPhase('playing');
    playSound('deal');
  }

  async function finish() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPhase('submitting');
    setError('');
    const response = await pending.send(run.current.payload);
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
    if (!playing || current?.game !== game) return;
    if (game.actions >= MAX_ACTIONS) {
      setError(t('games.freecell.limit'));
      return;
    }
    const elapsed = Math.floor((Date.now() - current.since) / 1000);
    if (game.actions >= (1 + elapsed) * MAX_ACTIONS_PER_SECOND) {
      setError(t('操作太快了，请稍后再试'));
      return;
    }
    const next = applyAction(game, action);
    if (!next) return;
    current.payload.actions += action;
    current.game = next;
    setError('');
    setGame(next);
    if (next.won) {
      current.end = Date.now();
      finish();
    } else playSound(action === UNDO ? 'click' : 'place');
  }

  return (
    <GameLayout
      className='fc-page'
      title={t('games.freecell.name')}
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
                <RuleList
                  items={[
                    t('games.freecell.rules'),
                    t('games.freecell.supermove'),
                    t('games.freecell.safe'),
                    t('games.freecell.controls'),
                    t('games.freecell.keys'),
                  ]}
                />
              </SideBox>
            }
          />
        )
      }
    >
      <section className='fc-stage'>
        {pending.storageWarning && (
          <p role='alert'>
            {t(
              '浏览器无法保存游戏进度，请在本页完成结算，刷新或离开可能丢失进度',
            )}
          </p>
        )}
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
        {pending.message && <p role='status'>{pending.message}</p>}
        {run.current && (
          <div className='fc-stats'>
            <strong>{levels[run.current.level - 1]}</strong>
            <span>
              <Layers />
              {t('games.freecell.moves', { moves: game.moves })}
            </span>
            <span>
              <Clock3 />
              <GameClock
                since={run.current.since}
                stoppedAt={run.current.end}
              />
            </span>
          </div>
        )}
        {game.won && <h2>{t('games.freecell.won')}</h2>}
        {phase === 'submitting' && <p role='status'>{t('正在结算…')}</p>}
        {phase === 'retry' && (
          <button type='button' className='fc-gold' onClick={finish}>
            {t('games.freecell.retry')}
          </button>
        )}
        {error && <p role='alert'>{error}</p>}
        {!playing && !['submitting', 'retry'].includes(phase) && (
          <>
            {choosing && <p>{t('games.freecell.replace')}</p>}
            <div className='fc-tools'>
              <div className='fc-levels' role='group' aria-label={t('难度')}>
                {levels.map((name, i) => (
                  <button
                    key={i}
                    type='button'
                    disabled={phase === 'starting'}
                    aria-pressed={difficulty === i + 1}
                    onClick={() => setDifficulty(i + 1)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <button
                type='button'
                className='fc-gold'
                disabled={
                  !turnstile.ready ||
                  phase === 'starting' ||
                  pending.busy ||
                  pending.pending.length > 0
                }
                onClick={start}
              >
                <Layers />
                {t('games.freecell.deal')}
              </button>
              {choosing && (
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
        <Table
          key={run.current?.payload.session_id || 'preview'}
          game={game}
          active={playing}
          onAction={act}
          onNew={() => setPhase('choose')}
        />
      </section>
      {message && (
        <StageMessage kind={message.kind} note={message.note}>
          {message.text}
        </StageMessage>
      )}
    </GameLayout>
  );
}

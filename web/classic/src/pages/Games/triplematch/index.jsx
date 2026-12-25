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
import { Modal } from '@douyinfe/semi-ui';
import {
  Archive,
  Flag,
  Flame,
  Layers,
  Shuffle,
  Star,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import GameLayout from '../common/GameLayout';
import PendingReplay from '../common/PendingReplay';
import { RuleList, SideBox, StageMessage } from '../common/SideBox';
import { gamePost, withTurnstile } from '../common/api';
import {
  ReplayRunControls,
  SkillSide,
  playSkillFeedback,
  skillResultMessage,
} from '../common/skill';
import { playSound } from '../common/sound';
import { useGameInfo } from '../common/useGameInfo';
import { usePendingReplay } from '../common/usePendingReplay';
import { usePlayTurnstile } from '../common/usePlayTurnstile';
import { faces, landscape } from './art';
import {
  CAPACITY,
  applyAction,
  canUse,
  createGame,
  isCovered,
  isOver,
} from './engine';
import './triplematch.css';

const levels = [
  { layers: 3, tiles: 42 },
  { layers: 5, tiles: 72 },
  { layers: 7, tiles: 108 },
];

const fan = (
  <div className='tm-fan' aria-hidden='true'>
    {[1, 4, 2, 0, 3].map((kind, i) => (
      <div
        className='tm-fan-tile'
        key={kind}
        style={{
          transform: `rotate(${(i - 2) * 18}deg)`,
          zIndex: 3 - Math.abs(i - 2),
        }}
      >
        <span className='tm-face'>{faces[kind]}</span>
      </div>
    ))}
  </div>
);

function Table({ game, onAction, onQuit, busy }) {
  const { t } = useTranslation();
  const names = [
    t('games.triplematch.bell'),
    t('games.triplematch.cloud'),
    t('games.triplematch.lotus'),
    t('games.triplematch.jade'),
    t('games.triplematch.koi'),
    t('games.triplematch.bamboo'),
    t('games.triplematch.lingzhi'),
    t('games.triplematch.stars'),
    t('games.triplematch.moon'),
    t('games.triplematch.fruit'),
    t('games.triplematch.fan'),
    t('games.triplematch.lantern'),
  ];
  const tools = [
    [
      'undo',
      Undo2,
      t('games.triplematch.undo'),
      t('games.triplematch.undoHint'),
    ],
    [
      'stash',
      Archive,
      t('games.triplematch.stash'),
      t('games.triplematch.stashHint'),
    ],
    [
      'shuffle',
      Shuffle,
      t('games.triplematch.shuffle'),
      t('games.triplematch.shuffleHint'),
    ],
  ];
  const warning = game.tray.length === CAPACITY - 1;
  const matched = game.lastMatch > 0 && game.picks === game.lastMatch;
  return (
    <div className='tm-table'>
      <div className='tm-stats' aria-live='polite'>
        <span>
          <Layers />
          {t('games.triplematch.remaining')} <b>{game.remaining}</b>
        </span>
        <span>
          <Star />
          {t('games.triplematch.points')} <b>{game.score}</b>
        </span>
        <span className={game.combo ? 'tm-hot' : ''}>
          <Flame />
          {t('games.triplematch.combo')} <b>×{game.combo}</b>
        </span>
      </div>
      <div className='tm-field'>
        <div className='tm-shelf'>
          <span>{t('games.triplematch.reserve')}</span>
          <div aria-hidden='true'>
            <i />
            <i />
            <i />
          </div>
          <button
            type='button'
            onClick={onQuit}
            disabled={busy}
            title={t('结束本局')}
            aria-label={t('结束本局')}
          >
            <Flag size={16} />
          </button>
        </div>
        <div
          className={`tm-wood${warning ? ' tm-danger' : ''}`}
          aria-hidden='true'
        >
          {Array.from({ length: CAPACITY }, (_, i) => (
            <i key={i} />
          ))}
        </div>
        {game.tiles.map((tile) => {
          const { id, kind, zone } = tile;
          const board = zone === 'board';
          const covered = board && isCovered(game, tile);
          const stashed = zone === 'stash';
          const cleared = zone === 'cleared';
          // All three areas share one coordinate system. Keep the same DOM
          // node while a tile flies, including the third face of a match.
          let x = tile.x * 50;
          let y = 100 + tile.y * 50;
          if (stashed) {
            x = 300 + (game.stash.indexOf(id) - 1) * 88;
            y = 0;
          } else if (!board) {
            x = (cleared ? tile.slot : game.tray.indexOf(id)) * 100;
            y = 700;
          }
          return (
            <button
              type='button'
              key={id}
              className={`tm-piece tm-${zone}${covered ? ' tm-covered' : ''}`}
              style={{
                transform: `translate(${x}%, ${y}%) scale(${stashed ? 0.82 : 1})`,
                zIndex: board ? tile.layer + 1 : cleared ? 12 : 10,
              }}
              aria-label={
                stashed
                  ? t('games.triplematch.take', { name: names[kind] })
                  : names[kind]
              }
              aria-hidden={cleared || undefined}
              disabled={busy || covered || (!board && !stashed)}
              onClick={() => onAction({ type: 'pick', tile_id: id })}
            >
              <span className='tm-face' key={kind}>
                {faces[kind]}
              </span>
            </button>
          );
        })}
        {matched && (
          <span key={game.picks} className='tm-gain'>
            +{game.combo * 100}
          </span>
        )}
      </div>
      <div className='tm-tools'>
        {tools.map(([type, Icon, label, hint]) => (
          <button
            key={type}
            type='button'
            title={hint}
            disabled={busy || !canUse(game, type)}
            onClick={() => onAction({ type })}
          >
            <Icon size={19} />
            <span>{label}</span>
            <b>{game.used[type] ? 0 : 1}</b>
          </button>
        ))}
      </div>
      <div role='status' className={`tm-hint${warning ? ' tm-alert' : ''}`}>
        {busy
          ? t('正在结算…')
          : warning
            ? t('games.triplematch.warning')
            : t('games.triplematch.tip')}
      </div>
    </div>
  );
}

export default function TripleMatch() {
  const { t } = useTranslation();
  const { info, loading, unavailable, patch, reload } =
    useGameInfo('triplematch');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const meta = useMemo(() => getGameMetaMap(t).triplematch, [t]);
  const levelNames = useMemo(() => getGameLevelNames(t).triplematch, [t]);
  const symbol = info?.symbol || '';
  const [difficulty, setDifficulty] = useState(1);
  const [phase, setPhase] = useState('idle');
  const [round, setRound] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const sending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Only terminal logs can be settled. send persists one before posting it.
  const replay = usePendingReplay('triplematch', {
    onSettled: () => reload(true),
  });

  async function start() {
    if (sending.current || !turnstile.ready) return;
    if (replay.hasPending()) {
      replay.release();
      return;
    }
    sending.current = true;
    setPhase('starting');
    setError('');
    const response = await gamePost(
      withTurnstile('/api/game/triplematch/start', turnstile.take()),
      { difficulty },
      t,
    );
    sending.current = false;
    if (!mounted.current) return;
    if (response.error) {
      setError(response.error);
      setPhase(result ? 'result' : 'idle');
      return;
    }
    const data = response.data;
    replay.beginSession(data.session_id);
    setRound({
      id: data.session_id,
      started: performance.now(),
      speed: data.max_actions_per_second,
      game: createGame(data),
    });
    setResult(null);
    setPhase('playing');
    playSound('start');
  }

  async function finish(game) {
    if (sending.current) return;
    sending.current = true;
    setPhase('submitting');
    setError('');
    // Send immediately. Let the last tile land before replacing the table.
    const request = replay.send({
      session_id: round.id,
      actions: game.actions,
    });
    if (
      phase === 'playing' &&
      typeof window !== 'undefined' &&
      !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      await new Promise((resolve) =>
        setTimeout(resolve, game.remaining ? 200 : 360),
      );
    }
    const response = await request;
    sending.current = false;
    if (!mounted.current) return;
    if (response.network || response.limited) {
      setError(response.error || t('网络异常，结算没有完成，可以重新提交'));
      setPhase('error');
      return;
    }
    const data = response.data;
    if (!data) {
      setError(response.error);
      setPhase('idle');
      return;
    }
    patch({
      balance: data.balance,
      progress: data.progress,
      best_score: data.best_score,
      rule: data.rule,
    });
    setResult(data);
    setPhase('result');
    playSkillFeedback(data, data.detail.won);
  }

  function act(action) {
    if (phase !== 'playing' || sending.current) return;
    const { game, speed, started } = round;
    const seconds = (performance.now() - started) / 1000;
    if (game.actions.length >= Math.floor((seconds + 1) * speed)) return;
    const next = applyAction(game, action);
    if (game === next) return;
    setRound({ ...round, game: next });
    if (next.score > game.score) {
      playSound('merge', { pitch: Math.min(1.8, 1 + next.combo / 12) });
    } else {
      playSound('move');
    }
    if (isOver(next)) finish(next);
  }

  function quit() {
    Modal.confirm({
      title: t('结束本局'),
      content: t('games.triplematch.quit'),
      onOk: () => {
        setRound(null);
        setPhase('idle');
      },
    });
  }

  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  const side = info && (
    <SkillSide
      info={info}
      symbol={symbol}
      scoreName={meta.scoreName}
      levelNames={levelNames}
      extra={
        <SideBox label={t('操作说明')}>
          <RuleList
            items={[
              t('games.triplematch.how'),
              t('games.triplematch.comboRule'),
              t('games.triplematch.undoHint'),
              t('games.triplematch.stashHint'),
              t('games.triplematch.shuffleHint'),
            ]}
          />
        </SideBox>
      }
    />
  );
  return (
    <GameLayout
      title={meta.name}
      loading={loading}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={symbol}
      side={side}
      className='triplematch-page'
    >
      <PendingReplay replay={replay} />
      <div className='games-stage tm-scene'>
        {landscape}
        {phase === 'playing' || phase === 'submitting' ? (
          <Table
            game={round.game}
            onAction={act}
            onQuit={quit}
            busy={phase === 'submitting'}
          />
        ) : (
          <div className='tm-welcome'>
            {fan}
            <h2>
              {result
                ? result.detail.won
                  ? t('games.triplematch.won')
                  : t('games.triplematch.lost')
                : meta.name}
            </h2>
            {result ? (
              <p>
                {levelNames[result.detail.difficulty - 1]} ·{' '}
                {t('games.triplematch.points')} {result.detail.points}
              </p>
            ) : (
              <p>{t('games.triplematch.how')}</p>
            )}
            {error ? (
              <StageMessage kind='error'>{error}</StageMessage>
            ) : (
              message && (
                <StageMessage kind={message.kind} note={message.note}>
                  {message.text}
                </StageMessage>
              )
            )}
            {phase !== 'error' && !replay.pending.length && (
              <div
                className='tm-levels'
                role='group'
                aria-label={meta.scoreName}
              >
                {levels.map((level, index) => (
                  <button
                    type='button'
                    key={level.tiles}
                    disabled={phase === 'starting'}
                    aria-pressed={difficulty === index + 1}
                    onClick={() => setDifficulty(index + 1)}
                  >
                    <strong>{levelNames[index]}</strong>
                    <span>{t('games.triplematch.layout', level)}</span>
                  </button>
                ))}
              </div>
            )}
            {!replay.pending.length && (
              <div className='game-controls'>
                <ReplayRunControls
                  phase={phase}
                  info={info}
                  turnstile={turnstile}
                  onStart={start}
                  onResubmit={() => finish(round.game)}
                  onAbandon={() => {
                    replay.release();
                    setRound(null);
                    setPhase('idle');
                    setError('');
                    reload(true);
                  }}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </GameLayout>
  );
}

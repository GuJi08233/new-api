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

import React, { useContext, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Coins, Play } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { getGameLevelNames } from '../../../constants/game.constants';
import { SpiderIcon } from '../common/GameIcons';
import { gamePost, withTurnstile } from '../common/api';
import { recordGameResult, recordGameVisit } from '../common/gameAchievements';
import {
  playTimeNote,
  rewardsLeftText,
  skillResultMessage,
  skillRuleSummary,
} from '../common/skillRules';
import { useGameInfo } from '../common/useGameInfo';
import { usePendingReplay } from '../common/usePendingReplay';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import Board, { Face } from './Board';
import { applyAction, createGame, isWon } from './engine';
import './spider.css';

function CardFan() {
  return (
    <div className='spider-fan' aria-hidden='true'>
      <svg viewBox='-160 -90 320 180' fill='none' stroke='currentColor'>
        {Array.from({ length: 12 }, (_, i) => (
          <g key={i} transform={'rotate(' + i * 30 + ')'}>
            <path d='M0 0V-135M0-110Q24-90 55-95M0-81Q19-67 40.5-70M0-56Q13-46 28-48' />
            <path d='M0-114 2-110 0-106-2-110Z' fill='currentColor' />
          </g>
        ))}
      </svg>
      <span className='spider-card spider-top'>
        <Face card={12} />
      </span>
      <span className='spider-card spider-top'>
        <Face card={26} />
      </span>
      <span className='spider-card spider-top'>
        <Face card={1} />
      </span>
    </div>
  );
}

export default function Spider() {
  const { t } = useTranslation();
  const [userState] = useContext(UserContext);
  const userId = userState?.user?.id;
  const { info, loading, unavailable, patch } = useGameInfo('spider');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const levels = getGameLevelNames(t).spider;
  const [difficulty, setDifficulty] = useState(1);
  const [round, setRound] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  useEffect(() => {
    if (userId) recordGameVisit('spider', userId);
  }, [userId]);

  function settled(data) {
    const { balance, progress, best_score, rule, session_id } = data;
    patch({ balance, progress, best_score, rule });
    setRound(null);
    setResult(data);
    setError('');
    recordGameResult({ eventId: session_id, won: true }, userId);
  }

  const replay = usePendingReplay('spider', { onSettled: settled });

  async function start() {
    if (sending.current || !turnstile.ready) return;
    if (replay.hasPending()) {
      replay.release();
      return;
    }
    sending.current = true;
    setBusy(true);
    setError('');
    const response = await gamePost(
      withTurnstile('/api/game/spider/start', turnstile.take()),
      { difficulty },
      t,
    );
    sending.current = false;
    setBusy(false);
    if (!response.data) {
      setError(response.error);
      return;
    }
    const data = response.data;
    replay.beginSession(data.session_id);
    setResult(null);
    setRound({
      session_id: data.session_id,
      game: createGame(data.difficulty, data.seed),
      actions: [],
      speed: data.max_actions_per_second,
      limit: data.max_actions,
      started: performance.now(),
    });
  }

  async function finish({ session_id, actions }) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    const response = await replay.send({ session_id, actions });
    sending.current = false;
    setBusy(false);
    if (response.data) {
      settled(response.data);
      return;
    }
    setError(response.error || t('网络异常，结算没有完成，可以重新提交'));
    if (!response.network && !response.limited) setRound(null);
  }

  function act(action) {
    if (sending.current) return;
    const { game, actions, started, speed, limit } = round;
    if (actions.length >= limit) {
      setError(t('games.spider.limit'));
      return;
    }
    if (
      actions.length >=
      (1 + Math.floor((performance.now() - started) / 1000)) * speed
    ) {
      setError(t('操作太快了，请稍后再试'));
      return;
    }
    const next = applyAction(game, action);
    if (next === game) return;
    const updated = { ...round, game: next, actions: [...actions, action] };
    setError('');
    setRound(updated);
    if (isWon(next)) finish(updated);
  }

  function quit() {
    if (round.actions.length && !window.confirm(t('games.spider.replace')))
      return;
    setRound(null);
    setError('');
  }

  const playing = round && !isWon(round.game);
  const message =
    result && skillResultMessage(result, t, info.symbol, { byLevel: true });
  return (
    <main className='spider-page'>
      <div className='spider-wrap'>
        <header className='spider-header'>
          <Link to='/games' aria-label={t('游戏中心')}>
            <ArrowLeft size={20} />
          </Link>
          <SpiderIcon size={32} />
          <strong>{t('games.spider.name')}</strong>
          {playing && <span>{levels[difficulty - 1]}</span>}
          {info && (
            <span className='spider-balance'>
              <Coins size={17} />
              {info.balance} {info.symbol}
            </span>
          )}
        </header>
        {loading || unavailable || !info ? (
          <p role='status'>{unavailable || t('加载中...')}</p>
        ) : (
          <>
            {replay.storageWarning && (
              <p role='alert'>
                {t(
                  '浏览器无法保存游戏进度，请在本页完成结算，刷新或离开可能丢失进度',
                )}
              </p>
            )}
            {error && <p role='alert'>{error}</p>}
            {playing ? (
              <Board game={round.game} onAction={act} onQuit={quit} t={t} />
            ) : (
              <section className='spider-cover spider-felt'>
                <CardFan />
                <h1>
                  {result || round
                    ? t('games.spider.won')
                    : t('games.spider.name')}
                </h1>
                {result ? (
                  <div role='status'>
                    <strong>
                      {levels[result.score - 1]} · {t('games.spider.moves')}{' '}
                      {result.detail.moves} · {t('games.spider.points')}{' '}
                      {result.detail.points}
                    </strong>
                    <p>
                      {message.text} {message.note}
                    </p>
                  </div>
                ) : (
                  <p>{t('games.spider.description')}</p>
                )}
                {round ? (
                  <button
                    className='spider-primary'
                    disabled={busy}
                    onClick={() => finish(round)}
                  >
                    {busy ? t('正在结算…') : t('重新提交')}
                  </button>
                ) : replay.pending.length ? (
                  replay.pending.map((record) => (
                    <button
                      key={record.sessionId}
                      className='spider-primary'
                      disabled={replay.busy}
                      onClick={() => replay.retry(record)}
                    >
                      {t('恢复提交对局 #{{id}}', { id: record.sessionId })}
                    </button>
                  ))
                ) : (
                  <>
                    <div
                      className='spider-levels'
                      role='group'
                      aria-label={t('难度')}
                    >
                      {levels.map((name, i) => (
                        <button
                          key={i}
                          aria-pressed={difficulty === i + 1}
                          onClick={() => setDifficulty(i + 1)}
                          disabled={busy}
                        >
                          <span aria-hidden='true'>♠{i === 1 && <b>♥</b>}</span>
                          {name}
                        </button>
                      ))}
                    </div>
                    <button
                      className='spider-primary'
                      onClick={start}
                      disabled={busy || !turnstile.ready}
                    >
                      <Play size={18} fill='currentColor' />
                      {t('games.spider.start')}
                    </button>
                    <PlayTurnstile turnstile={turnstile} />
                  </>
                )}
                {replay.message && !result && (
                  <p role='status'>{replay.message}</p>
                )}
              </section>
            )}
            <div className='spider-notes'>
              <details>
                <summary>{t('玩法说明')}</summary>
                <p>{t('games.spider.build')}</p>
                <p>{t('games.spider.collect')}</p>
                <p>{t('games.spider.stock')}</p>
                <p>{t('games.spider.keys')}</p>
              </details>
              <details>
                <summary>
                  {t('奖励规则')} · {t('最高成绩')}{' '}
                  {levels[info.best_score - 1] || '—'}
                </summary>
                <p>
                  {skillRuleSummary(info, t, info.symbol, t('难度'), levels)}
                </p>
                <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
                <p>{playTimeNote(info.rule, info.progress, t)}</p>
              </details>
            </div>
          </>
        )}
      </div>
    </main>
  );
}

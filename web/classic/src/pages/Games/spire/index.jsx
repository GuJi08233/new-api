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
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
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
import { applyAction, createGame, isOver } from './engine';
import { Glyph, Skyline } from './art';
import Board from './Board';
import './spire.css';

export default function Spire() {
  const { t } = useTranslation();
  const [userState] = useContext(UserContext);
  const userId = userState?.user?.id;
  const { info, loading, unavailable, patch } = useGameInfo('spire');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [round, setRound] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    if (userId) recordGameVisit('spire', userId);
    return () => {
      mounted.current = false;
    };
  }, [userId]);

  function settled(data) {
    const { balance, progress, best_score, rule, detail, session_id } = data;
    patch({ balance, progress, best_score, rule });
    setRound(null);
    setResult(data);
    setError('');
    recordGameResult(
      { eventId: session_id, won: detail.won, lost: !detail.won },
      userId,
    );
  }

  const replay = usePendingReplay('spire', { onSettled: settled });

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
      withTurnstile('/api/game/spire/start', turnstile.take()),
      {},
      t,
    );
    sending.current = false;
    if (!mounted.current) return;
    setBusy(false);
    if (!response.data) {
      setError(response.error);
      return;
    }
    const { session_id, seed, max_actions_per_second } = response.data;
    replay.beginSession(session_id);
    setResult(null);
    setRound({
      session_id,
      game: createGame(seed),
      actions: [],
      speed: max_actions_per_second,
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
    if (!mounted.current) return;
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
    const { game, actions, speed, started } = round;
    const next = applyAction(game, action);
    if (next === game) return;
    if (
      next.moves >
      (1 + Math.floor((performance.now() - started) / 1000)) * speed
    ) {
      setError(t('操作太快了，请稍后再试'));
      return;
    }
    setError('');
    const updated = {
      ...round,
      game: next,
      previous: game,
      actions: [...actions, action],
    };
    setRound(updated);
    if (isOver(next)) finish(updated);
  }

  const playing = round && !isOver(round.game);
  const message = result && skillResultMessage(result, t, info.symbol);
  return (
    <main className='sp-page'>
      <div className='sp-frame'>
        <header>
          <Link to='/games' aria-label={t('游戏中心')}>
            <Glyph name='back' />
          </Link>
          <strong>{t('games.spire.name')}</strong>
          {info && (
            <span>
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
              <Board game={round.game} previous={round.previous} act={act} />
            ) : (
              <section className='sp-cover'>
                <Skyline />
                <div className='sp-entry'>
                  <h1>
                    {result
                      ? t(
                          result.detail.won
                            ? 'games.spire.won'
                            : 'games.spire.lost',
                        )
                      : t('games.spire.name')}
                  </h1>
                  {result ? (
                    <div role='status'>
                      <strong>
                        {t('games.spire.floor', { n: result.detail.floor })} ·{' '}
                        {t('games.spire.score')} {result.score}
                      </strong>
                      <p>
                        {message.text} {message.note}
                      </p>
                    </div>
                  ) : (
                    <p>{t('games.spire.description')}</p>
                  )}
                  {round ? (
                    <button
                      className='sp-primary'
                      disabled={busy}
                      onClick={() => finish(round)}
                    >
                      {busy ? t('正在结算…') : t('games.spire.retry')}
                    </button>
                  ) : replay.pending.length ? (
                    replay.pending.map((record) => (
                      <button
                        key={record.sessionId}
                        className='sp-primary'
                        disabled={replay.busy}
                        onClick={() => replay.retry(record)}
                      >
                        {t('恢复提交对局 #{{id}}', { id: record.sessionId })}
                      </button>
                    ))
                  ) : (
                    <>
                      <button
                        className='sp-primary'
                        onClick={start}
                        disabled={busy || !turnstile.ready}
                      >
                        <Glyph name='attack' />
                        {t(result ? 'games.spire.again' : 'games.spire.start')}
                      </button>
                      <PlayTurnstile turnstile={turnstile} />
                    </>
                  )}
                  {replay.message && !result && (
                    <p role='status'>{replay.message}</p>
                  )}
                </div>
              </section>
            )}
            <div className='sp-notes'>
              <details>
                <summary>{t('games.spire.guide')}</summary>
                <p>{t('games.spire.how')}</p>
                <p>{t('games.spire.status')}</p>
                <p>{t('games.spire.scoring')}</p>
              </details>
              <details>
                <summary>
                  {t('奖励规则')} · {t('games.spire.best')}{' '}
                  {info.best_score || 0}
                </summary>
                <p>
                  {skillRuleSummary(
                    info,
                    t,
                    info.symbol,
                    t('games.spire.score'),
                  )}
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

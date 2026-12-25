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

import React, { useCallback, useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Coins, Volume2, VolumeX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { getGameLevelNames } from '../../../constants/game.constants';
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { KakuroIcon } from '../common/GameIcons';
import { recordGameResult, recordGameVisit } from '../common/gameAchievements';
import {
  readGameStorage,
  removeGameStorage,
  writeGameStorage,
} from '../common/gameStorage';
import {
  playTimeNote,
  rewardsLeftText,
  skillRuleSummary,
} from '../common/skillRules';
import { useGameSound, playSound } from '../common/sound';
import { useGameInfo } from '../common/useGameInfo';
import { usePendingReplay } from '../common/usePendingReplay';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import KakuroGame from './KakuroGame';
import './kakuro.css';

export default function KakuroPage() {
  const [state] = useContext(UserContext);
  return state?.user?.id ? (
    <Session key={state.user.id} userId={state.user.id} />
  ) : null;
}

function Session({ userId }) {
  const { t } = useTranslation();
  const { info, loading, unavailable, patch } = useGameInfo('kakuro');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const key = `kakuro:v1:${userId}`;
  const [draft, setDraft] = useState(() => readGameStorage(key).value);
  const [storageWarning, setStorageWarning] = useState(false);
  const names = getGameLevelNames(t).kakuro;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available) recordGameVisit('kakuro', userId);
  }, [available, userId]);
  const saveDraft = useCallback(
    (sessionId, marks) => {
      if (readGameStorage(key).value?.session_id > sessionId) return;
      if (!writeGameStorage(key, { session_id: sessionId, marks }).ok)
        setStorageWarning(true);
    },
    [key],
  );
  const clearDraft = (sessionId) => {
    if (readGameStorage(key).value?.session_id === sessionId)
      removeGameStorage(key);
    setDraft((current) => (current?.session_id === sessionId ? null : current));
  };
  const settled = (data) => {
    clearDraft(data.session_id);
    patch({
      balance: data.balance,
      best_score: data.best_score,
      progress: data.progress,
      rule: data.rule,
      free_daily_limit: data.free_daily_limit,
    });
    recordGameResult({ session_id: data.session_id, won: true }, userId);
    playSound('win');
  };
  const replay = usePendingReplay('kakuro', { onSettled: settled });
  const blocked = replay.pending.length > 0 || replay.busy;
  const openRound = async (difficulty) => {
    if (replay.hasPending()) {
      replay.release();
      return { error: t('games.kakuro.pending') };
    }
    if (difficulty === undefined) {
      const response = await gameGet('/api/game/kakuro/state', t);
      const session = response.data?.session;
      if (response.error) return response;
      if (!session || session.session_id !== draft?.session_id) {
        if (draft?.session_id) clearDraft(draft.session_id);
        return { error: t('已过期') };
      }
      replay.beginSession(session.session_id);
      return { data: session, marks: draft.marks };
    }
    const response = await gamePost(
      withTurnstile('/api/game/kakuro/start', turnstile.take()),
      { difficulty },
      t,
    );
    if (response.data) {
      replay.beginSession(response.data.session_id);
      setDraft(null);
    }
    return response;
  };
  const finish = async (payload) => {
    const response = await replay.send(payload);
    if (response.data) settled(response.data);
    else if (!response.network && !response.limited)
      replay.beginSession(payload.session_id);
    return response;
  };

  return (
    <div className='kakuro-page'>
      <header className='kakuro-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('游戏中心')}
        </Link>
        <KakuroIcon size={26} />
        {available && (
          <span title={t('游戏币余额')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={sound ? t('关闭音效') : t('打开音效')}
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('加载中')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='kakuro-content'>
          <main>
            {(storageWarning || replay.storageWarning) && (
              <p role='alert'>
                {t(
                  '浏览器无法保存游戏进度，请在本页完成结算，刷新或离开可能丢失进度',
                )}
              </p>
            )}
            {replay.pending.length > 0 && (
              <div className='kakuro-pending'>
                <p>{t('games.kakuro.pending')}</p>
                {replay.pending.map((record) => (
                  <button
                    key={record.sessionId}
                    type='button'
                    disabled={replay.busy}
                    onClick={() => replay.retry(record)}
                  >
                    {t('恢复提交对局 #{{id}}', { id: record.sessionId })}
                  </button>
                ))}
              </div>
            )}
            {replay.message && <p role='status'>{replay.message}</p>}
            <KakuroGame
              ready={turnstile.ready && !blocked}
              verification={<PlayTurnstile turnstile={turnstile} />}
              onStart={openRound}
              onResume={!blocked && draft?.session_id ? openRound : null}
              onProgress={saveDraft}
              onFinish={finish}
              onLeave={(id) => {
                clearDraft(id);
                replay.release();
              }}
              symbol={info.symbol}
            />
          </main>
          <aside className='kakuro-side'>
            <section>
              <h2>{t('今日奖励')}</h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h2>{t('奖励规则')}</h2>
              <p>{skillRuleSummary(info, t, info.symbol, t('难度'), names)}</p>
            </section>
            <section>
              <h2>{t('games.kakuro.how')}</h2>
              <p>{t('games.kakuro.rules')}</p>
              <p>{t('games.kakuro.hints')}</p>
              <p>{t('games.kakuro.keyboard')}</p>
            </section>
            <section>
              <h2>{t('最高难度')}</h2>
              <strong>{names[info.best_score - 1] || '—'}</strong>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

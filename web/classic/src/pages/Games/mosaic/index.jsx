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
import {
  ArrowLeft,
  BookOpen,
  Coins,
  Keyboard,
  Lightbulb,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { getGameLevelNames } from '../../../constants/game.constants';
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { MosaicIcon } from '../common/GameIcons';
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
import MosaicGame from './MosaicGame';
import './mosaic.css';

export default function MosaicPage() {
  const [state] = useContext(UserContext);
  return state?.user?.id ? (
    <Session key={state.user.id} userId={state.user.id} />
  ) : null;
}

function Session({ userId }) {
  const { t } = useTranslation();
  const { info, loading, unavailable, patch } = useGameInfo('mosaic');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const key = `mosaic:v1:${userId}`;
  const [draft, setDraft] = useState(() => readGameStorage(key).value);
  const [storageWarning, setStorageWarning] = useState(false);
  const names = getGameLevelNames(t).mosaic;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available) recordGameVisit('mosaic', userId);
  }, [available, userId]);
  const saveDraft = useCallback(
    (sessionId, marks) => {
      const storedId = readGameStorage(key).value?.session_id;
      if (Number.isSafeInteger(storedId) && storedId > sessionId) return;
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
  const replay = usePendingReplay('mosaic', { onSettled: settled });
  const blocked = replay.pending.length > 0 || replay.busy;
  const openRound = async (difficulty) => {
    if (replay.hasPending()) {
      replay.release();
      return { error: t('games.mosaic.pending') };
    }
    if (difficulty === undefined) {
      const response = await gameGet('/api/game/mosaic/state', t);
      const session = response.data?.session;
      if (response.error) return response;
      if (!session || session.session_id !== draft?.session_id) {
        if (draft?.session_id) clearDraft(draft.session_id);
        return { error: t('games.mosaic.expired') };
      }
      replay.beginSession(session.session_id);
      return { data: session, marks: draft.marks };
    }
    const response = await gamePost(
      withTurnstile('/api/game/mosaic/start', turnstile.take()),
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
    <div className='mosaic-page'>
      <header className='mosaic-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.mosaic.center')}
        </Link>
        <div className='mosaic-brand'>
          <MosaicIcon size={28} />
          {t('games.mosaic.name')}
        </div>
        {available && (
          <span title={t('games.mosaic.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.mosaic.soundOff') : t('games.mosaic.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.mosaic.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='mosaic-content'>
          <main>
            {(storageWarning || replay.storageWarning) && (
              <p role='alert'>{t('games.mosaic.storage')}</p>
            )}
            {replay.pending.length > 0 && (
              <div className='mosaic-pending'>
                <p>{t('games.mosaic.pending')}</p>
                {replay.pending.map((record) => (
                  <button
                    key={record.sessionId}
                    type='button'
                    disabled={replay.busy}
                    onClick={() => replay.retry(record)}
                  >
                    {t('games.mosaic.recover', { id: record.sessionId })}
                  </button>
                ))}
              </div>
            )}
            {replay.message && <p role='status'>{replay.message}</p>}
            <MosaicGame
              ready={turnstile.ready && !blocked}
              verification={<PlayTurnstile turnstile={turnstile} />}
              onStart={openRound}
              onResume={
                !blocked &&
                Number.isSafeInteger(draft?.session_id) &&
                draft.session_id > 0
                  ? openRound
                  : null
              }
              onProgress={saveDraft}
              onFinish={finish}
              onLeave={(sessionId, marks) => {
                // Keep progress in memory when storage is unavailable. A
                // newer round opened in another tab supersedes this one.
                const stored = readGameStorage(key).value;
                if (
                  Number.isSafeInteger(stored?.session_id) &&
                  stored.session_id > sessionId
                )
                  setDraft(stored);
                else setDraft(marks ? { session_id: sessionId, marks } : null);
                replay.release();
              }}
              symbol={info.symbol}
            />
          </main>
          <aside className='mosaic-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.mosaic.how')}
              </h2>
              <p>{t('games.mosaic.rules')}</p>
              <p>{t('games.mosaic.marking')}</p>
              <p>{t('games.mosaic.colors')}</p>
              <div className='mosaic-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.mosaic.strategy')}
                </h3>
                <p>{t('games.mosaic.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.mosaic.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.mosaic.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.mosaic.score'),
                  names,
                )}
              </p>
              <div className='mosaic-best'>
                {t('games.mosaic.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.mosaic.controls')}
              </h2>
              <p>{t('games.mosaic.keyboard')}</p>
              <p>{t('games.mosaic.shortcuts')}</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

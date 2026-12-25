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
  Award,
  Zap,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { getGameLevelNames } from '../../../constants/game.constants';
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { LightsOutIcon } from '../common/GameIcons';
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
import LightsOutGame from './LightsOutGame';
import './lightsout.css';

export default function LightsOutPage() {
  const [state] = useContext(UserContext);
  return state?.user?.id ? (
    <Session key={state.user.id} userId={state.user.id} />
  ) : null;
}

function Session({ userId }) {
  const { t } = useTranslation();
  const { info, loading, unavailable, patch } = useGameInfo('lightsout');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const key = `lightsout:v1:${userId}`;
  const [draft, setDraft] = useState(() => readGameStorage(key).value);
  const [storageWarning, setStorageWarning] = useState(false);
  const names = getGameLevelNames(t).lightsout;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available) recordGameVisit('lightsout', userId);
  }, [available, userId]);
  const saveDraft = useCallback(
    (sessionId, difficulty, moves) => {
      if (readGameStorage(key).value?.session_id > sessionId) return;
      if (
        !writeGameStorage(key, { session_id: sessionId, difficulty, moves }).ok
      )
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
  const replay = usePendingReplay('lightsout', { onSettled: settled });
  const blocked = replay.pending.length > 0 || replay.busy;
  const openRound = async (difficulty) => {
    if (replay.hasPending()) {
      replay.release();
      return { error: t('games.lightsout.pending') };
    }
    if (difficulty === undefined) {
      const response = await gameGet('/api/game/lightsout/state', t);
      const session = response.data?.session;
      if (response.error) return response;
      if (!session || session.session_id !== draft?.session_id) {
        if (draft?.session_id) clearDraft(draft.session_id);
        return { error: t('games.lightsout.expired') };
      }
      replay.beginSession(session.session_id);
      return {
        data: session,
        difficulty: draft.difficulty,
        moves: draft.moves,
      };
    }
    const response = await gamePost(
      withTurnstile('/api/game/lightsout/start', turnstile.take()),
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
    <div className='lo-page'>
      <header className='lo-bar'>
        <Link to='/games' aria-label={t('games.lightsout.center')}>
          <ArrowLeft size={18} />
          <span>{t('games.lightsout.center')}</span>
        </Link>
        <div className='lo-brand'>
          <LightsOutIcon size={28} />
          {t('games.lightsout.name')}
        </div>
        {available && (
          <span className='lo-balance' title={t('games.lightsout.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.lightsout.soundOff') : t('games.lightsout.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.lightsout.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='lo-content'>
          <main>
            {(storageWarning || replay.storageWarning) && (
              <p role='alert'>{t('games.lightsout.storage')}</p>
            )}
            {replay.pending.length > 0 && (
              <div className='lo-pending'>
                <p>{t('games.lightsout.pending')}</p>
                {replay.pending.map((record) => (
                  <button
                    key={record.sessionId}
                    type='button'
                    disabled={replay.busy}
                    onClick={() => replay.retry(record)}
                  >
                    {t('games.lightsout.recover', { id: record.sessionId })}
                  </button>
                ))}
              </div>
            )}
            {replay.message && <p role='status'>{replay.message}</p>}
            <LightsOutGame
              ready={turnstile.ready && !blocked}
              verification={<PlayTurnstile turnstile={turnstile} />}
              onStart={openRound}
              onResume={!blocked && draft?.session_id ? openRound : null}
              onProgress={saveDraft}
              onFinish={finish}
              onPress={() => playSound('move')}
              onLeave={() => {
                setDraft(readGameStorage(key).value);
                replay.release();
              }}
              symbol={info.symbol}
            />
          </main>
          <aside className='lo-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.lightsout.how')}
              </h2>
              <div className='lo-instruction'>
                <div className='lo-cross' aria-hidden='true'>
                  {Array.from({ length: 9 }, (_, i) => (
                    <i key={i}>
                      {i === 4 && <Zap size={15} fill='currentColor' />}
                    </i>
                  ))}
                </div>
                <p>{t('games.lightsout.rules')}</p>
              </div>
              <p>{t('games.lightsout.tip')}</p>
              <div className='lo-award'>
                <Award size={25} />
                <div>
                  <h3>{t('games.lightsout.master')}</h3>
                  <p>{t('games.lightsout.masterRule')}</p>
                </div>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.lightsout.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.lightsout.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.lightsout.score'),
                  names,
                )}
              </p>
              <div className='lo-best'>
                {t('games.lightsout.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.lightsout.controls')}
              </h2>
              <p>{t('games.lightsout.keyboard')}</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

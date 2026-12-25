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
import { API } from '../../../helpers';
import { UserContext } from '../../../context/User';
import { getGameLevelNames } from '../../../constants/game.constants';
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { HitoriIcon } from '../common/GameIcons';
import { recordGameResult, recordGameVisit } from '../common/gameAchievements';
import {
  createReplayStore,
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
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import { submitHitori, validRound } from './session';
import HitoriGame from './HitoriGame';
import './hitori.css';

export default function HitoriPage() {
  const [state] = useContext(UserContext);
  return state?.user?.id ? (
    <Session key={state.user.id} userId={state.user.id} />
  ) : null;
}

function Session({ userId }) {
  const { t } = useTranslation();
  const { info, loading, unavailable, patch, reload } = useGameInfo('hitori');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const key = `hitori:v1:${userId}`;
  const [snapshot, setSnapshot] = useState(() => readGameStorage(key));
  const draftId = snapshot.value?.session_id;
  const [pending, setPending] = useState([]);
  const [recovering, setRecovering] = useState(false);
  const [message, setMessage] = useState('');
  const sending = useRef(false);
  const [storageWarning, setStorageWarning] = useState(!snapshot.ok);
  const names = getGameLevelNames(t).hitori;
  const available = !!info && !unavailable;
  const blocked = pending.length > 0 || recovering;

  useEffect(() => {
    if (available) recordGameVisit('hitori', userId);
  }, [available, userId]);

  useEffect(() => {
    const sync = (event) => {
      if (event && (!event.key || event.key === key)) {
        const saved = readGameStorage(key);
        if (!saved.ok) setStorageWarning(true);
        else {
          setSnapshot(saved);
          if (!saved.value) reload(true);
        }
      }
      if (
        !event?.key ||
        event.key.startsWith(`game-replay:v1:${userId}:hitori:`)
      ) {
        // Read a fresh view so another tab's removals also clear our list.
        const records = createReplayStore(
          () => localStorage,
          userId,
          'hitori',
        ).list();
        if (!records.ok) setStorageWarning(true);
        setPending(records.value);
      }
    };
    sync();
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key, userId, reload]);

  const saveDraft = (sessionId, marks) => {
    const current = readGameStorage(key).value?.session_id;
    if (Number.isSafeInteger(current) && current > sessionId) return;
    if (!writeGameStorage(key, { session_id: sessionId, marks }).ok)
      setStorageWarning(true);
  };
  const clearDraft = (sessionId) => {
    if (
      readGameStorage(key).value?.session_id === sessionId &&
      !removeGameStorage(key).ok
    )
      setStorageWarning(true);
    setSnapshot(readGameStorage(key));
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
  const openRound = async (difficulty) => {
    setMessage('');
    const records = createReplayStore(
      () => localStorage,
      userId,
      'hitori',
    ).list();
    if (records.value.length || sending.current) {
      setPending(records.value);
      return { error: t('games.hitori.pending') };
    }
    if (difficulty === undefined) {
      const response = await gameGet('/api/game/hitori/state', t);
      if (response.error) return response;
      const session = response.data?.session;
      const latest = readGameStorage(key).value;
      if (
        session === null ||
        (validRound(session) && session.session_id !== draftId)
      ) {
        clearDraft(draftId);
        return { error: t('games.hitori.expired') };
      }
      if (!validRound(session) || session.session_id !== latest?.session_id)
        return { error: t('games.hitori.invalid') };
      return { data: session, marks: latest.marks };
    }
    return gamePost(
      withTurnstile('/api/game/hitori/start', turnstile.take()),
      { difficulty },
      t,
    );
  };

  const finish = async (payload, record) => {
    if (sending.current)
      return { network: true, error: t('games.hitori.pending') };
    sending.current = true;
    if (record) setRecovering(true);
    setMessage('');
    try {
      const store = createReplayStore(() => localStorage, userId, 'hitori');
      if (!record && !store.save(payload, Date.now()).ok)
        setStorageWarning(true);
      const response = await submitHitori(store, payload, API.post.bind(API));
      if (response.storageFailure) setStorageWarning(true);
      if (!response.network && !response.limited) {
        setPending((list) =>
          list.filter((r) => r.sessionId !== payload.session_id),
        );
      }
      if (response.data) {
        settled(response.data);
        if (record) setMessage(t('上次对局已结算，奖励和余额已更新'));
      } else {
        if (typeof response.error !== 'string' || !response.error)
          response.error = t('网络异常，结算没有完成，可以重新提交');
        if (record) setMessage(response.error);
      }
      return response;
    } finally {
      sending.current = false;
      if (record) setRecovering(false);
    }
  };

  return (
    <div className='hitori-page'>
      <header className='hitori-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.hitori.center')}
        </Link>
        <div className='hitori-brand'>
          <HitoriIcon size={28} />
          {t('games.hitori.name')}
        </div>
        {available && (
          <span title={t('games.hitori.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.hitori.soundOff') : t('games.hitori.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.hitori.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='hitori-content'>
          <main>
            {storageWarning && <p role='alert'>{t('games.hitori.storage')}</p>}
            {pending.length > 0 && (
              <div className='hitori-pending'>
                <p>{t('games.hitori.pending')}</p>
                {pending.map((record) => (
                  <button
                    key={record.sessionId}
                    type='button'
                    disabled={recovering}
                    onClick={() => finish(record.payload, record)}
                  >
                    {t('games.hitori.recover', { id: record.sessionId })}
                  </button>
                ))}
              </div>
            )}
            {message && <p role='status'>{message}</p>}
            <HitoriGame
              ready={turnstile.ready && !blocked}
              verification={<PlayTurnstile turnstile={turnstile} />}
              onStart={openRound}
              onResume={
                !blocked && Number.isSafeInteger(draftId) && draftId > 0
                  ? openRound
                  : null
              }
              snapshot={snapshot}
              onProgress={saveDraft}
              onFinish={finish}
              onLeave={() => setSnapshot(readGameStorage(key))}
              symbol={info.symbol}
            />
          </main>
          <aside className='hitori-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.hitori.how')}
              </h2>
              <ol>
                <li>{t('games.hitori.lines')}</li>
                <li>{t('games.hitori.separate')}</li>
                <li>{t('games.hitori.connected')}</li>
              </ol>
              <div className='hitori-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.hitori.strategy')}
                </h3>
                <p>{t('games.hitori.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.hitori.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.hitori.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.hitori.score'),
                  names,
                )}
              </p>
              <div className='hitori-best'>
                {t('games.hitori.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.hitori.controls')}
              </h2>
              <p>{t('games.hitori.keyboard')}</p>
              <p>{t('games.hitori.shortcuts')}</p>
              <p>{t('games.hitori.mouse')}</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

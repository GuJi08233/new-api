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

import React, {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Coins,
  Award,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { getGameLevelNames } from '../../../constants/game.constants';
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { HanoiIcon } from '../common/GameIcons';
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
import { useLocalBest } from '../common/useLocalBest';
import { useGameInfo } from '../common/useGameInfo';
import { usePendingReplay } from '../common/usePendingReplay';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import HanoiGame from './HanoiGame';
import { matchesReceipt } from './engine';
import './hanoi.css';

export default function HanoiPage() {
  const [state] = useContext(UserContext);
  return state?.user?.id ? (
    <Session key={state.user.id} userId={state.user.id} />
  ) : null;
}

function Session({ userId }) {
  const { t } = useTranslation();
  const { info, loading, unavailable, patch } = useGameInfo('hanoi');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  // Keep the old 3/4/5-disk records separate from these levels.
  const { bests, record } = useLocalBest('hanoi-v2');
  const key = `hanoi:v1:${userId}`;
  const [draft, setDraft] = useState(() => readGameStorage(key).value);
  const unsaved = useRef(null);
  const [storageWarning, setStorageWarning] = useState(false);
  const names = getGameLevelNames(t).hanoi;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available) recordGameVisit('hanoi', userId);
  }, [available, userId]);
  useEffect(() => {
    const syncDraft = (event) => {
      if (event.key === key || event.key === null)
        setDraft(readGameStorage(key).value);
    };
    window.addEventListener('storage', syncDraft);
    return () => window.removeEventListener('storage', syncDraft);
  }, [key]);
  const saveDraft = useCallback(
    (sessionId, moves) => {
      const currentId = readGameStorage(key).value?.session_id;
      if (Number.isSafeInteger(currentId) && currentId > sessionId) return;
      const progress = { session_id: sessionId, moves };
      const saved = writeGameStorage(key, progress).ok;
      unsaved.current = saved ? null : progress;
      if (!saved) setStorageWarning(true);
    },
    [key],
  );
  const clearDraft = (sessionId) => {
    if (unsaved.current?.session_id === sessionId) unsaved.current = null;
    if (readGameStorage(key).value?.session_id === sessionId)
      removeGameStorage(key);
    setDraft((current) => (current?.session_id === sessionId ? null : current));
  };
  const settled = (payload, data) => {
    if (!matchesReceipt(payload, data)) {
      // The shared sender clears a successful HTTP response from its store.
      // Keep this replay recoverable until the receipt itself is consistent.
      replay.beginSession(payload.session_id);
      replay.save(payload);
      return false;
    }
    clearDraft(data.session_id);
    patch({
      balance: data.balance,
      best_score: data.best_score,
      progress: data.progress,
      rule: data.rule,
      free_daily_limit: data.free_daily_limit,
    });
    record(data.score, { moves: data.detail.moves });
    recordGameResult({ session_id: data.session_id, won: true }, userId);
    playSound('win');
    return true;
  };
  const [recovered, setRecovered] = useState(null);
  const recovering = useRef(null);
  const replay = usePendingReplay('hanoi', {
    onSettled: (data) => {
      if (settled(recovering.current, data)) setRecovered(data.detail);
      else {
        replay.release();
        setRecovered({ error: t('games.hanoi.invalid') });
      }
    },
  });
  const blocked = replay.pending.length > 0 || replay.busy;
  const openRound = async (difficulty) => {
    if (replay.hasPending()) {
      replay.release();
      return { error: t('games.hanoi.pending') };
    }
    if (difficulty === undefined) {
      const response = await gameGet('/api/game/hanoi/state', t);
      const session = response.data?.session;
      if (response.error) return response;
      const latest = unsaved.current ?? readGameStorage(key).value ?? draft;
      if (
        !session ||
        session.session_id !== draft?.session_id ||
        session.session_id !== latest?.session_id
      ) {
        if (draft?.session_id) clearDraft(draft.session_id);
        return { error: t('games.hanoi.expired') };
      }
      return { data: session, moves: latest.moves };
    }
    return gamePost(
      withTurnstile('/api/game/hanoi/start', turnstile.take()),
      { difficulty },
      t,
    );
  };
  const finish = async (payload) => {
    const response = await replay.send(payload);
    if (response.data) {
      if (!settled(payload, response.data))
        return { error: t('games.hanoi.invalid') };
    } else if (!response.network && !response.limited)
      replay.beginSession(payload.session_id);
    return response;
  };

  return (
    <div className='hanoi-page'>
      <header className='hanoi-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.hanoi.center')}
        </Link>
        <h1 className='hanoi-brand'>
          <HanoiIcon size={28} />
          {t('games.hanoi.name')}
        </h1>
        {available && (
          <span title={t('games.hanoi.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.hanoi.soundOff') : t('games.hanoi.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.hanoi.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='hanoi-content'>
          <main>
            {(storageWarning || replay.storageWarning) && (
              <p role='alert'>{t('games.hanoi.storage')}</p>
            )}
            {replay.pending.length > 0 && (
              <div className='hanoi-pending'>
                <p>{t('games.hanoi.pending')}</p>
                {replay.pending.map((record) => (
                  <button
                    key={record.sessionId}
                    type='button'
                    disabled={replay.busy}
                    onClick={async () => {
                      if (recovering.current) return;
                      recovering.current = record.payload;
                      setRecovered(null);
                      try {
                        await replay.retry(record);
                      } finally {
                        recovering.current = null;
                      }
                    }}
                  >
                    {t('games.hanoi.recover', { id: record.sessionId })}
                  </button>
                ))}
              </div>
            )}
            {(recovered?.error || replay.message) && (
              <div role='status' className='hn-finish'>
                <p>{recovered?.error || replay.message}</p>
                {recovered?.optimal && (
                  <span className='hn-medal'>
                    <Award size={21} />
                    {t('games.hanoi.optimalMaster')}
                  </span>
                )}
              </div>
            )}
            <HanoiGame
              ready={turnstile.ready && !blocked}
              bests={bests}
              onSound={playSound}
              verification={<PlayTurnstile turnstile={turnstile} />}
              onStart={openRound}
              onResume={!blocked && draft?.session_id ? openRound : null}
              onOpened={(id) => {
                setRecovered(null);
                replay.beginSession(id);
                setDraft(null);
              }}
              onProgress={saveDraft}
              onFinish={finish}
              onLeave={() => {
                setDraft(unsaved.current ?? readGameStorage(key).value);
                replay.release();
              }}
              symbol={info.symbol}
            />
          </main>
          <aside className='hanoi-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.hanoi.how')}
              </h2>
              <p>{t('games.hanoi.rules')}</p>
              <p>{t('games.hanoi.keyboard')}</p>
              <div className='hanoi-tip'>
                <h3>
                  <Award size={18} />
                  {t('games.hanoi.optimalMaster')}
                </h3>
                <p>{t('games.hanoi.badgeRule')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.hanoi.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.hanoi.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.hanoi.score'),
                  names,
                )}
              </p>
              <div className='hanoi-best'>
                {t('games.hanoi.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

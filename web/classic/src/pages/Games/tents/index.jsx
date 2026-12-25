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
import { ArrowLeft, Coins, Volume2, VolumeX } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { getGameLevelNames } from '../../../constants/game.constants';
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { TentsIcon } from '../common/GameIcons';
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
import TentsGame from './TentsGame';
import './tents.css';

export default function TentsPage() {
  const [state] = useContext(UserContext);
  return state?.user?.id ? (
    <Session key={state.user.id} userId={state.user.id} />
  ) : null;
}

function Session({ userId }) {
  const { t } = useTranslation();
  const { info, loading, unavailable, patch } = useGameInfo('tents');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const key = `tents:v1:${userId}`;
  const [draft, setDraft] = useState(() => readGameStorage(key).value);
  const [storageWarning, setStorageWarning] = useState(false);
  const mountedRef = useRef(true);
  const latestSessionRef = useRef(
    Number.isSafeInteger(draft?.session_id) ? draft.session_id : 0,
  );
  const names = getGameLevelNames(t).tents;
  const available = !!info && !unavailable;

  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  // Keep a second tab from resurrecting an older local round after this tab
  // has started or settled a newer one.
  useEffect(() => {
    const changed = (event) => {
      if (event.key !== key) return;
      if (event.newValue === null) {
        setDraft((current) => (current?.session_id ? null : current));
        return;
      }
      const loaded = readGameStorage(key);
      if (
        !loaded.ok ||
        !Number.isSafeInteger(loaded.value?.session_id) ||
        loaded.value.session_id <= 0
      ) {
        if (mountedRef.current) setStorageWarning(true);
        return;
      }
      latestSessionRef.current = Math.max(
        latestSessionRef.current,
        loaded.value.session_id,
      );
      setDraft((current) => {
        if (
          !Number.isSafeInteger(current?.session_id) ||
          loaded.value.session_id >= current.session_id
        )
          return loaded.value;
        return current;
      });
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [key]);

  useEffect(() => {
    if (available) recordGameVisit('tents', userId);
  }, [available, userId]);

  const saveDraft = useCallback(
    (sessionId, grid) => {
      const current = readGameStorage(key).value;
      if (
        Number.isSafeInteger(current?.session_id) &&
        current.session_id > sessionId
      )
        return;
      if (latestSessionRef.current > sessionId) return;
      latestSessionRef.current = sessionId;
      const result = writeGameStorage(key, { session_id: sessionId, grid });
      if (!result.ok && mountedRef.current) setStorageWarning(true);
    },
    [key],
  );
  const clearDraft = useCallback(
    (sessionId) => {
      if (readGameStorage(key).value?.session_id === sessionId)
        removeGameStorage(key);
      if (mountedRef.current)
        setDraft((current) =>
          current?.session_id === sessionId ? null : current,
        );
    },
    [key],
  );
  const settled = useCallback(
    (data) => {
      if (!mountedRef.current) return;
      clearDraft(data.session_id);
      patch({
        balance: data.balance,
        best_score: data.best_score,
        progress: data.progress,
        rule: data.rule,
        free_daily_limit: data.free_daily_limit,
      });
      recordGameResult(
        { session_id: data.session_id, won: data.score > 0 },
        userId,
      );
      playSound(data.score > 0 ? 'win' : 'lose');
    },
    [clearDraft, patch, playSound, userId],
  );
  const replay = usePendingReplay('tents', { onSettled: settled });
  const blocked = replay.pending.length > 0 || replay.busy;

  const openRound = async (level) => {
    if (replay.hasPending()) {
      replay.release();
      return { error: t('games.tents.pending') };
    }
    if (level === undefined) {
      const response = await gameGet('/api/game/tents/state', t);
      if (!mountedRef.current) return response;
      const session = response.data?.session;
      if (response.error) return response;
      if (!session || session.session_id !== draft?.session_id) {
        if (draft?.session_id) clearDraft(draft.session_id);
        return { error: t('games.tents.expired') };
      }
      replay.beginSession(session.session_id);
      return { data: session, grid: draft.grid };
    }
    const response = await gamePost(
      withTurnstile('/api/game/tents/start', turnstile.take()),
      { level },
      t,
    );
    if (response.data && mountedRef.current) {
      latestSessionRef.current = Math.max(
        latestSessionRef.current,
        response.data.session_id,
      );
      replay.beginSession(response.data.session_id);
      setDraft({ session_id: response.data.session_id, grid: [] });
    }
    return response;
  };
  const finish = async (payload) => {
    const response = await replay.send(payload);
    if (!mountedRef.current) return response;
    if (response.data) settled(response.data);
    else if (!response.network && !response.limited)
      replay.beginSession(payload.session_id);
    return response;
  };
  const abandon = async (payload) => {
    const response = await gamePost('/api/game/tents/abandon', payload, t);
    if (response.data && mountedRef.current) settled(response.data);
    return response;
  };

  return (
    <div className='tents-page'>
      <header className='tents-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.tents.center')}
        </Link>
        <div className='tents-brand'>
          <TentsIcon size={28} />
          {t('games.tents.name')}
        </div>
        {available && (
          <>
            <span aria-label={t('games.tents.balance')}>
              <Coins size={16} />
              {formatCoins(info.balance)} {info.symbol}
            </span>
            <button
              type='button'
              onClick={toggleSound}
              aria-label={
                sound ? t('games.tents.soundOff') : t('games.tents.soundOn')
              }
            >
              {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
            </button>
          </>
        )}
      </header>
      <div className='tents-content'>
        <main>
          {loading && <p role='status'>{t('games.tents.loading')}</p>}
          {storageWarning && <p role='alert'>{t('games.tents.storage')}</p>}
          {blocked && (
            <div className='tents-pending'>
              <p>{t('games.tents.pending')}</p>
              <button type='button' onClick={replay.release}>
                {t('games.tents.recover')}
              </button>
            </div>
          )}
          {!loading && (
            <TentsGame
              ready={available && !blocked}
              verification={<PlayTurnstile turnstile={turnstile} />}
              onStart={openRound}
              onResume={draft?.session_id ? () => openRound() : null}
              onProgress={(grid, id) => saveDraft(id, grid)}
              onFinish={finish}
              onAbandon={abandon}
              onLeave={() => {}}
              symbol={info?.symbol}
            />
          )}
        </main>
        {available && (
          <aside className='tents-side'>
            <section>
              <h2>{t('games.tents.rules')}</h2>
              <p>{t('games.tents.ruleTrees')}</p>
              <p>{t('games.tents.ruleTents')}</p>
              <p>{t('games.tents.ruleAdjacency')}</p>
              <p>{t('games.tents.ruleMatching')}</p>
              <h3>{t('games.tents.how')}</h3>
              <p>{t('games.tents.hints')}</p>
              <p>{skillRuleSummary(t, info.rule)}</p>
              <p>{playTimeNote(t, info.rule)}</p>
              <p>{rewardsLeftText(t, info.progress, info.rule)}</p>
            </section>
          </aside>
        )}
      </div>
    </div>
  );
}

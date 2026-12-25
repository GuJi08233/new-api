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
import { ArrowLeft, Coins, Moon, Sun, Trophy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { getGameLevelNames } from '../../../constants/game.constants';
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { TakuzuIcon } from '../common/GameIcons';
import { recordGameResult, recordGameVisit } from '../common/gameAchievements';
import { readGameStorage, removeGameStorage, writeGameStorage } from '../common/gameStorage';
import { playTimeNote, rewardsLeftText, skillRuleSummary } from '../common/skillRules';
import { useGameInfo } from '../common/useGameInfo';
import { usePendingReplay } from '../common/usePendingReplay';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import TakuzuGame from './TakuzuGame';
import './takuzu.css';

export default function TakuzuPage() {
  const [state] = useContext(UserContext);
  return state?.user?.id ? <Session key={state.user.id} userId={state.user.id} /> : null;
}

function Session({ userId }) {
  const { t } = useTranslation();
  const { info, loading, unavailable, patch } = useGameInfo('takuzu');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const names = getGameLevelNames(t).takuzu;
  const key = `takuzu:v1:${userId}`;
  const readDraft = useCallback(() => {
    const loaded = readGameStorage(key);
    const value = loaded.value;
    const valid = value === null || (
      value &&
      Number.isSafeInteger(value.session_id) &&
      value.session_id > 0 &&
      Array.isArray(value.grid) &&
      value.grid.length > 0 &&
      value.grid.every((cell) => cell === -1 || cell === 0 || cell === 1)
    );
    if (!valid) {
      removeGameStorage(key);
      return null;
    }
    return value;
  }, [key]);
  const [draft, setDraft] = useState(readDraft);
  const [storageWarning, setStorageWarning] = useState(false);
  const [sound, setSound] = useState(true);
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available) recordGameVisit('takuzu', userId);
  }, [available, userId]);
  useEffect(() => {
    const syncDraft = () => setDraft(readDraft());
    window.addEventListener('storage', syncDraft);
    return () => window.removeEventListener('storage', syncDraft);
  }, [readDraft]);
  const saveDraft = useCallback(
    (sessionId, grid) => {
      const previous = readGameStorage(key).value;
      if (Number.isSafeInteger(previous?.session_id) && previous.session_id > sessionId) return;
      const next = { session_id: sessionId, grid };
      if (!writeGameStorage(key, next).ok) setStorageWarning(true);
      else setDraft(next);
    },
    [key],
  );
  const clearDraft = (sessionId) => {
    if (readGameStorage(key).value?.session_id === sessionId) removeGameStorage(key);
    setDraft((current) => (current?.session_id === sessionId ? null : current));
  };
  const settled = (data) => {
    clearDraft(data.session_id);
    patch({ balance: data.balance, best_score: data.best_score, progress: data.progress, rule: data.rule, free_daily_limit: data.free_daily_limit });
    recordGameResult({ session_id: data.session_id, won: true }, userId);
  };
  const replay = usePendingReplay('takuzu', { onSettled: settled });
  const blocked = replay.pending.length > 0 || replay.busy;
  const openRound = async (difficulty) => {
    if (replay.hasPending()) {
      replay.release();
      return { error: t('games.takuzu.pending') };
    }
    if (difficulty === undefined) {
      const response = await gameGet('/api/game/takuzu/state', t);
      const session = response.data?.session;
      if (response.error) return response;
      if (!session || session.session_id !== draft?.session_id) {
        if (draft?.session_id) clearDraft(draft.session_id);
        return { error: t('games.takuzu.expired') };
      }
      return { data: session, grid: draft.grid };
    }
    const response = await gamePost(withTurnstile('/api/game/takuzu/start', turnstile.take()), { difficulty }, t);
    if (response.data) {
      replay.beginSession(response.data.session_id);
      setDraft(null);
    }
    return response;
  };
  const finish = async (payload) => {
    const response = await replay.send(payload);
    if (response.data) settled(response.data);
    else if (!response.network && !response.limited) replay.beginSession(payload.session_id);
    return response;
  };

  return (
    <div className='takuzu-page'>
      <header className='takuzu-bar'>
        <Link to='/games'><ArrowLeft size={16} />{t('games.takuzu.center')}</Link>
        <div className='takuzu-brand'><TakuzuIcon size={28} />{t('games.takuzu.name')}</div>
        {available && <span><Coins size={16} />{formatCoins(info.balance)} {info.symbol}</span>}
        <button type='button' aria-label={sound ? t('games.takuzu.soundOff') : t('games.takuzu.soundOn')} onClick={() => setSound((value) => !value)}>{sound ? '♫' : '♪'}</button>
      </header>
      {loading && <p role='status'>{t('games.takuzu.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='takuzu-content'>
          <main>
            {(storageWarning || replay.storageWarning) && <p role='alert'>{t('games.takuzu.storage')}</p>}
            {replay.pending.length > 0 && <div className='takuzu-pending'><p>{t('games.takuzu.pending')}</p>{replay.pending.map((record) => <button key={record.sessionId} type='button' disabled={replay.busy} onClick={() => replay.retry(record)}>{t('games.takuzu.recover', { id: record.sessionId })}</button>)}</div>}
            {replay.message && <p role='status'>{replay.message}</p>}
            <TakuzuGame ready={turnstile.ready && !blocked} verification={<PlayTurnstile turnstile={turnstile} />} onStart={openRound} onResume={!blocked && draft?.session_id ? openRound : null} onProgress={saveDraft} onFinish={finish} onLeave={() => { setDraft(readGameStorage(key).value); replay.release(); }} symbol={info.symbol} names={names} />
          </main>
          <aside className='takuzu-side'>
            <section><h2><Sun size={18} />{t('games.takuzu.how')}</h2><p>{t('games.takuzu.hints')}</p><p>{t('games.takuzu.threeRules')}</p><p>{t('games.takuzu.fillHint')}</p><small>{t('games.takuzu.select')}</small></section>
            <section><h2><Trophy size={18} />{t('games.takuzu.today')}</h2><strong>{formatCoins(info.progress?.earned_today)} {info.symbol}</strong><p>{rewardsLeftText(info.rule, info.progress, t)}</p><p>{playTimeNote(info.rule, info.progress, t)}</p><h3>{t('games.takuzu.rewardRule')}</h3><p>{skillRuleSummary(info, t, info.symbol, t('games.takuzu.score'), names)}</p><div>{t('games.takuzu.best')} <b>{names[info.best_score - 1] || '—'}</b></div></section>
            <section><h2><Moon size={18} />{t('games.takuzu.controls')}</h2><p>{t('games.takuzu.keyboard')}</p><p>{t('games.takuzu.shortcuts')}</p></section>
          </aside>
        </div>
      )}
    </div>
  );
}

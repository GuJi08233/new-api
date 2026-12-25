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
import { ArrowLeft, Coins, Trophy } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { getGameLevelNames } from '../../../constants/game.constants';
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import {
  setGameCalendar,
  recordGameVisit,
  recordGameResult,
} from '../common/gameAchievements';
import {
  playTimeNote,
  rewardsLeftText,
  skillRuleSummary,
} from '../common/skillRules';
import { ShakashakaIcon } from '../common/GameIcons';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import ShakashakaGame from './ShakashakaGame';
import { useShakashakaSessions } from './useShakashakaSessions';
import './shakashaka.css';

export default function ShakashakaPage() {
  const [state] = useContext(UserContext);
  return Number.isSafeInteger(state?.user?.id) && state.user.id > 0 ? (
    <Session key={state.user.id} userId={state.user.id} />
  ) : null;
}

function Session({ userId }) {
  const { t } = useTranslation();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const names = getGameLevelNames(t).shakashaka;
  useEffect(() => {
    const request = new AbortController();
    gameGet('/api/game/shakashaka', t, {
      signal: request.signal,
      disableDuplicate: true,
    })
      .then(({ data, error: message }) => {
        if (request.signal.aborted) return;
        if (!data?.rule || !data.progress)
          setError(message || t('games.shakashaka.invalid'));
        else {
          setError('');
          setGameCalendar(data);
          setInfo(data);
          recordGameVisit('shakashaka', userId);
        }
      })
      .catch(() => {
        if (!request.signal.aborted) setError(t('games.shakashaka.invalid'));
      });
    return () => request.abort();
  }, [t, userId]);
  const available = !!info && !error;
  return (
    <div className='shakashaka-page'>
      <header className='shakashaka-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.shakashaka.center')}
        </Link>
        <div className='shakashaka-brand'>
          <ShakashakaIcon size={30} />
          {t('games.shakashaka.name')}
        </div>
        {available && (
          <span>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
      </header>
      {!info && !error && <p role='status'>{t('games.shakashaka.loading')}</p>}
      {error && <p role='alert'>{error}</p>}
      {available && (
        <div className='shakashaka-content'>
          <GamePanel userId={userId} info={info} setInfo={setInfo} />
          <aside className='shakashaka-side'>
            <section>
              <h2>{t('games.shakashaka.how')}</h2>
              <p>{t('games.shakashaka.rules')}</p>
              <p>{t('games.shakashaka.controls')}</p>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.shakashaka.today')}
              </h2>
              <strong>
                {formatCoins(info.progress.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.shakashaka.score'),
                  names,
                )}
              </p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

function GamePanel({ userId, info, setInfo }) {
  const { t } = useTranslation();
  const turnstile = usePlayTurnstile(info.play_turnstile);
  const readState = useCallback(
    (signal) =>
      gameGet('/api/game/shakashaka/state', t, {
        signal,
        disableDuplicate: true,
      }),
    [t],
  );
  const sessions = useShakashakaSessions(userId, {
    readState,
    start: (level) =>
      gamePost(
        withTurnstile('/api/game/shakashaka/start', turnstile.take()),
        { level },
        t,
      ),
    finish: (payload) => gamePost('/api/game/shakashaka/finish', payload, t),
    onSettled(data) {
      recordGameResult({ session_id: data.session_id, won: true }, userId);
      setInfo((previous) => ({
        ...previous,
        balance: data.balance,
        rule: data.rule,
        free_daily_limit: data.free_daily_limit,
        progress: data.progress,
        best_score: data.best_score,
      }));
    },
  });
  return (
    <main>
      {sessions.warning && <p role='alert'>{t('games.shakashaka.storage')}</p>}
      {sessions.pending.length > 0 && (
        <div className='shakashaka-actions'>
          <p>{t('games.shakashaka.pending')}</p>
          {sessions.pending.map((record) => (
            <button
              type='button'
              key={record.value.sessionId}
              disabled={sessions.busy}
              onClick={() => sessions.retry(record)}
            >
              {t('games.shakashaka.recover', { id: record.value.sessionId })}
            </button>
          ))}
        </div>
      )}
      {sessions.message && <p role='status'>{sessions.message}</p>}
      <ShakashakaGame
        key={sessions.revision}
        verification={<PlayTurnstile turnstile={turnstile} />}
        ready={turnstile.ready && !sessions.blocked}
        onStart={sessions.open}
        onResume={!sessions.blocked && sessions.resumeId ? sessions.open : null}
        onProgress={sessions.saveDraft}
        onFinish={sessions.submit}
        onLeave={sessions.leave}
        symbol={info.symbol}
      />
    </main>
  );
}

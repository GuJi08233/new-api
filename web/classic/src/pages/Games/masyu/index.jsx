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
import {
  ArrowLeft,
  BookOpen,
  Coins,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { getGameLevelNames } from '../../../constants/game.constants';
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { MasyuIcon } from '../common/GameIcons';
import {
  recordGameResult,
  recordGameVisit,
  setGameCalendar,
} from '../common/gameAchievements';
import {
  playTimeNote,
  rewardsLeftText,
  skillRuleSummary,
} from '../common/skillRules';
import { useMasyuSessions } from './useMasyuSessions';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import { useGameSound, playSound } from '../common/sound';

import MasyuGame from './MasyuGame';
import './masyu.css';

export default function MasyuPage() {
  const [state] = useContext(UserContext);
  return state?.user?.id ? (
    <Session key={state.user.id} userId={state.user.id} />
  ) : null;
}

function Session({ userId }) {
  const { t } = useTranslation();
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const [sound, toggleSound] = useGameSound();
  const names = getGameLevelNames(t).masyu;

  useEffect(() => {
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/masyu', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted) return;
        if (!data?.rule || !data.progress) {
          setUnavailable(error || t('games.masyu.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted) setUnavailable(t('games.masyu.invalid'));
      });
    return () => request.abort();
  }, [t]);
  const available = !!info && !unavailable;
  const loading = !info && !unavailable;
  useEffect(() => {
    if (available) recordGameVisit('masyu', userId);
  }, [available, userId]);

  return (
    <div className='masyu-page'>
      <header className='masyu-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.masyu.center')}
        </Link>
        <div className='masyu-brand'>
          <MasyuIcon size={30} />
          {t('games.masyu.name')}
        </div>
        {available && (
          <span title={t('games.masyu.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.masyu.soundOff') : t('games.masyu.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.masyu.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='masyu-content'>
          <GamePanel userId={userId} info={info} setInfo={setInfo} />
          <aside className='masyu-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.masyu.how')}
              </h2>
              <p>{t('games.masyu.loop')}</p>
              <div className='masyu-rule'>
                <svg
                  width='68'
                  height='56'
                  viewBox='0 0 68 56'
                  aria-hidden='true'
                >
                  <path d='M6 18H56V48' />
                  <circle cx='32' cy='18' r='10' fill='#fff7dd' />
                </svg>
                <p>{t('games.masyu.white')}</p>
              </div>
              <div className='masyu-rule'>
                <svg
                  width='68'
                  height='56'
                  viewBox='0 0 68 56'
                  aria-hidden='true'
                >
                  <path d='M58 10H14V52' />
                  <circle cx='14' cy='10' r='9' fill='#070a1b' />
                  <circle cx='36' cy='10' r='2.5' />
                  <circle cx='14' cy='31' r='2.5' />
                </svg>
                <p>{t('games.masyu.black')}</p>
              </div>
              <p>{t('games.masyu.halos')}</p>
            </section>
            <section>
              <h2>{t('games.masyu.controls')}</h2>
              <p>{t('games.masyu.draw')}</p>
              <p>{t('games.masyu.keyboard')}</p>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.masyu.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.masyu.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.masyu.score'),
                  names,
                )}
              </p>
              <p>
                {t('games.masyu.best')} ·{' '}
                <b>{names[info.best_score - 1] || '—'}</b>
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
      gameGet('/api/game/masyu/state', t, { signal, disableDuplicate: true }),
    [t],
  );
  const replay = useMasyuSessions(userId, {
    readState,
    start: (level) =>
      gamePost(
        withTurnstile('/api/game/masyu/start', turnstile.take()),
        { level },
        t,
      ),
    finish: (payload) => gamePost('/api/game/masyu/finish', payload, t),
    onSettled({
      session_id,
      balance,
      best_score,
      progress,
      rule,
      free_daily_limit,
    }) {
      setInfo((previous) => ({
        ...previous,
        balance,
        best_score,
        progress,
        rule,
        free_daily_limit,
      }));
      recordGameResult({ session_id, won: true }, userId);
      playSound('win');
    },
  });
  return (
    <main>
      {replay.warning && <p role='alert'>{t('games.masyu.storage')}</p>}
      {replay.pending.length > 0 && (
        <div className='masyu-pending'>
          <p>{t('games.masyu.pending')}</p>
          {replay.pending.map((record) => (
            <button
              type='button'
              key={record.value.sessionId}
              disabled={replay.busy}
              onClick={() => replay.retry(record)}
            >
              {t('games.masyu.recover', { id: record.value.sessionId })}
            </button>
          ))}
        </div>
      )}
      {replay.message && <p role='status'>{replay.message}</p>}
      <MasyuGame
        key={replay.revision}
        onMove={() => playSound('tick')}
        ready={turnstile.ready && !replay.blocked}
        verification={<PlayTurnstile turnstile={turnstile} />}
        onStart={replay.open}
        onResume={!replay.blocked && replay.resumeId ? replay.open : null}
        onProgress={replay.saveDraft}
        onFinish={replay.submit}
        onLeave={replay.leave}
        symbol={info.symbol}
      />
    </main>
  );
}

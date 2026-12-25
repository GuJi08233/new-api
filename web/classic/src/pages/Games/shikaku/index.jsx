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
import { ShikakuIcon } from '../common/GameIcons';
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
import { useShikakuSessions } from './useShikakuSessions';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import { useGameSound, playSound } from '../common/sound';

import ShikakuGame from './ShikakuGame';
import './shikaku.css';

export default function ShikakuPage() {
  const [state] = useContext(UserContext);
  return Number.isSafeInteger(state?.user?.id) && state.user.id > 0 ? (
    <Session key={state.user.id} userId={state.user.id} />
  ) : null;
}

function Session({ userId }) {
  const { t } = useTranslation();
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const [sound, toggleSound] = useGameSound();
  const names = getGameLevelNames(t).shikaku;

  useEffect(() => {
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/shikaku', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted) return;
        if (!data?.rule || !data.progress) {
          setUnavailable(error || t('games.shikaku.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted) setUnavailable(t('games.shikaku.invalid'));
      });
    return () => request.abort();
  }, [t]);
  const available = !!info && !unavailable;
  const loading = !info && !unavailable;
  useEffect(() => {
    if (available) recordGameVisit('shikaku', userId);
  }, [available, userId]);

  return (
    <div className='shikaku-page'>
      <header className='shikaku-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.shikaku.center')}
        </Link>
        <div className='shikaku-brand'>
          <ShikakuIcon size={30} />
          {t('games.shikaku.name')}
        </div>
        {available && (
          <span title={t('games.shikaku.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.shikaku.soundOff') : t('games.shikaku.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.shikaku.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='shikaku-content'>
          <GamePanel userId={userId} info={info} setInfo={setInfo} />
          <aside className='shikaku-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.shikaku.how')}
              </h2>
              <p>{t('games.shikaku.cover')}</p>
              <div className='shikaku-rule'>
                <svg
                  width='84'
                  height='56'
                  viewBox='0 0 84 56'
                  aria-hidden='true'
                >
                  <rect
                    x='2'
                    y='2'
                    width='80'
                    height='52'
                    rx='4'
                    fill='#bcead9'
                    stroke='#126954'
                    strokeWidth='3'
                  />
                  <path
                    d='M29 3V53M55 3V53M3 28H81'
                    stroke='#126954'
                    opacity='.38'
                  />
                  <text
                    x='42'
                    y='22'
                    textAnchor='middle'
                    fill='#163c3e'
                    fontSize='18'
                    fontWeight='700'
                  >
                    6
                  </text>
                </svg>
                <p>{t('games.shikaku.areaRule')}</p>
              </div>
              <p>{t('games.shikaku.conflictRule')}</p>
            </section>
            <section>
              <h2>{t('games.shikaku.controls')}</h2>
              <p>{t('games.shikaku.draw')}</p>
              <p>{t('games.shikaku.change')}</p>
              <p>{t('games.shikaku.keyboard')}</p>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.shikaku.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.shikaku.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.shikaku.score'),
                  names,
                )}
              </p>
              <p>
                {t('games.shikaku.best')} ·{' '}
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
      gameGet('/api/game/shikaku/state', t, { signal, disableDuplicate: true }),
    [t],
  );
  const replay = useShikakuSessions(userId, {
    readState,
    start: (level) =>
      gamePost(
        withTurnstile('/api/game/shikaku/start', turnstile.take()),
        { level },
        t,
      ),
    finish: (payload) => gamePost('/api/game/shikaku/finish', payload, t),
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
      {replay.warning && <p role='alert'>{t('games.shikaku.storage')}</p>}
      {replay.pending.length > 0 && (
        <div className='shikaku-pending'>
          <p>{t('games.shikaku.pending')}</p>
          {replay.pending.map((record) => (
            <button
              type='button'
              key={record.value.sessionId}
              disabled={replay.busy}
              onClick={() => replay.retry(record)}
            >
              {t('games.shikaku.recover', { id: record.value.sessionId })}
            </button>
          ))}
        </div>
      )}
      {replay.message && <p role='status'>{replay.message}</p>}
      <ShikakuGame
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

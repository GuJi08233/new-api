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
  useLayoutEffect,
  useState,
} from 'react';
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
import { API } from '../../../helpers';
import { requestTatamibari, useTatamibariAccount } from './request';
import { formatCoins, withTurnstile } from '../common/api';
import { TatamibariIcon } from '../common/GameIcons';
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
import { useTatamibariSessions } from './useTatamibariSessions';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import { useGameSound, playSound } from '../common/sound';

import TatamibariGame from './TatamibariGame';
import './tatamibari.css';

export default function TatamibariPage() {
  const [state] = useContext(UserContext);
  const { t } = useTranslation();
  const { userId, getUserId } = useTatamibariAccount(state);
  if (!userId) return <p role='alert'>{t('登录已过期，请重新登录')}</p>;
  return <Session key={userId} userId={userId} getUserId={getUserId} />;
}

function Session({ userId, getUserId }) {
  const { t } = useTranslation();
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const [sound, toggleSound] = useGameSound();
  const names = getGameLevelNames(t).tatamibari;

  const send = useCallback(
    (path, signal, body) =>
      requestTatamibari(API, userId, getUserId, signal, t, path, body),
    [userId, getUserId, t],
  );
  useLayoutEffect(() => {
    if (info) return;
    const request = new AbortController();
    const { signal } = request;
    send('', signal)
      .then(({ data, error }) => {
        if (signal.aborted || getUserId() !== userId) return;
        if (!data?.rule || !data.progress) {
          setUnavailable(error || t('games.tatamibari.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && getUserId() === userId)
          setUnavailable(t('games.tatamibari.invalid'));
      });
    return () => request.abort();
  }, [send, info, getUserId, t, userId]);
  const available = !!info && !unavailable;
  const loading = !info && !unavailable;
  useEffect(() => {
    if (available && getUserId() === userId)
      recordGameVisit('tatamibari', userId);
  }, [available, getUserId, userId]);

  const guard = (event) => {
    if (getUserId() === userId) return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div
      className='tatamibari-page'
      onPointerDownCapture={guard}
      onKeyDownCapture={guard}
      onClickCapture={guard}
      onContextMenuCapture={guard}
    >
      <header className='tatamibari-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.tatamibari.center')}
        </Link>
        <div className='tatamibari-brand'>
          <TatamibariIcon size={30} />
          {t('games.tatamibari.name')}
        </div>
        {available && (
          <span title={t('games.tatamibari.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound
              ? t('games.tatamibari.soundOff')
              : t('games.tatamibari.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.tatamibari.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='tatamibari-content'>
          <GamePanel
            send={send}
            getUserId={getUserId}
            userId={userId}
            info={info}
            setInfo={setInfo}
          />
          <aside className='tatamibari-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.tatamibari.how')}
              </h2>
              <p>{t('games.tatamibari.cover')}</p>
              <div className='tatamibari-rule'>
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
                    —
                  </text>
                </svg>
                <p>{t('games.tatamibari.areaRule')}</p>
              </div>
              <p>{t('games.tatamibari.conflictRule')}</p>
            </section>
            <section>
              <h2>{t('games.tatamibari.controls')}</h2>
              <p>{t('games.tatamibari.draw')}</p>
              <p>{t('games.tatamibari.change')}</p>
              <p>{t('games.tatamibari.keyboard')}</p>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.tatamibari.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.tatamibari.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.tatamibari.score'),
                  names,
                )}
              </p>
              <p>
                {t('games.tatamibari.best')} ·{' '}
                <b>{names[info.best_score - 1] || '—'}</b>
              </p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

function GamePanel({ userId, getUserId, send, info, setInfo }) {
  const { t } = useTranslation();
  const turnstile = usePlayTurnstile(info.play_turnstile);
  const readState = useCallback((signal) => send('/state', signal), [send]);
  const replay = useTatamibariSessions(userId, {
    getUserId,
    readState,
    start: (level, signal) =>
      send(withTurnstile('/start', turnstile.take()), signal, { level }),
    finish: (payload, signal) => send('/finish', signal, payload),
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
      {replay.warning && <p role='alert'>{t('games.tatamibari.storage')}</p>}
      {replay.pending.length > 0 && (
        <div className='tatamibari-pending'>
          <p>{t('games.tatamibari.pending')}</p>
          {replay.pending.map((record) => (
            <button
              type='button'
              key={record.value.sessionId}
              disabled={replay.busy}
              onClick={() => replay.retry(record)}
            >
              {t('games.tatamibari.recover', { id: record.value.sessionId })}
            </button>
          ))}
        </div>
      )}
      {replay.message && <p role='status'>{replay.message}</p>}
      <TatamibariGame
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

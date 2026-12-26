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
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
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
import { API } from '../../../helpers';
import { formatCoins, withTurnstile } from '../common/api';
import { CompassIcon } from '../common/GameIcons';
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
import { useGameSound, playSound } from '../common/sound';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import CompassGame from './CompassGame';
import {
  validReplay,
  validReceipt,
  validInfo,
  validState,
  validSession,
} from './engine';
import { openSession, parseDraft } from './draft';
import { accountId, storedUserId, requestCompass } from './request';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './compass.css';

function subscribeAccount(notify) {
  const changed = (event) => {
    if (event.key === 'user' || event.key === null) notify();
  };
  window.addEventListener('storage', changed);
  return () => window.removeEventListener('storage', changed);
}

export default function CompassPage() {
  const { t } = useTranslation();
  const [state] = useContext(UserContext);
  const userId = accountId(state?.user);
  const owner = useSyncExternalStore(
    subscribeAccount,
    storedUserId,
    () => null,
  );
  if (!userId || owner !== userId)
    return <p role='alert'>{t('登录已过期，请重新登录')}</p>;

  return <Session key={userId} userId={userId} />;
}

function Session({ userId }) {
  const { t } = useTranslation();
  // The initial request is account-scoped and must not outlive this page.
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const loading = !info && !unavailable;
  const mounted = useMounted();
  useEffect(() => {
    const request = new AbortController();
    const { signal } = request;
    requestCompass(API, userId, signal, t, '/api/game/compass')
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || storedUserId() !== userId)
          return;
        if (!validInfo(data)) {
          setUnavailable(error || t('games.compass.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && mounted.current)
          setUnavailable(t('games.compass.invalid'));
      });
    return () => request.abort();
  }, [t, mounted, userId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(userId, 'compass', parseDraft, validReplay, {
    getUserId: storedUserId,
  });
  const names = getGameLevelNames(t).compass;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available && storedUserId() === userId)
      recordGameVisit('compass', userId);
  }, [available, userId]);
  return (
    <div className='compass-page'>
      <header className='compass-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.compass.center')}
        </Link>
        <div className='compass-brand'>
          <CompassIcon size={28} />
          {t('games.compass.name')}
        </div>
        {available && (
          <span title={t('games.compass.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.compass.soundOff') : t('games.compass.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.compass.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='compass-content'>
          <GamePanel
            key={draft.revision}
            draft={draft}
            patch={(fields) =>
              setInfo((previous) => ({ ...previous, ...fields }))
            }
            userId={userId}
            symbol={info.symbol}
            turnstile={turnstile}
          />
          <aside className='compass-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.compass.how')}
              </h2>
              <p>{t('games.compass.partition')}</p>
              <div className='compass-rule'>
                <svg viewBox='0 0 84 84' aria-hidden='true'>
                  <rect
                    x='3'
                    y='3'
                    width='78'
                    height='78'
                    rx='6'
                    fill='var(--empty)'
                    stroke='var(--border)'
                  />
                  <path d='M29 3H81V55H29Z' fill='#72ddca' />
                  <path d='M29 3H81V29H29Z' fill='#46b7c2' />
                  <path d='M55 3H81V29H55Z' fill='#ffc363' />
                  <path
                    d='M29 3V81M55 3V81M3 29H81M3 55H81'
                    stroke='var(--grid)'
                  />
                  <circle cx='42' cy='42' r='11' fill='#193552' />
                  <path
                    d='M42 32L44 40L52 42L44 44L42 52L40 44L32 42L40 40Z'
                    fill='#fff4cb'
                  />
                  <text x='42' y='16'>
                    2
                  </text>
                  <text x='68' y='42'>
                    2
                  </text>
                  <path
                    d='M68 6L70 14L78 16L70 18L68 26L66 18L58 16L66 14Z'
                    fill='#75421a'
                  />
                </svg>
                <p>{t('games.compass.counts')}</p>
              </div>
              <p>{t('games.compass.example')}</p>
              <div className='compass-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.compass.strategy')}
                </h3>
                <p>{t('games.compass.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.compass.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.compass.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.compass.score'),
                  names,
                )}
              </p>
              <div className='compass-best'>
                {t('games.compass.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.compass.controls')}
              </h2>
              <p>{t('games.compass.keyboard')}</p>
              <p>{t('games.compass.gestures')}</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

// Keyed by account and storage revision so stale callbacks cannot open a
// board or apply a receipt to the next player or tab.
function GamePanel({ userId, draft, patch, symbol, turnstile }) {
  const { t } = useTranslation();
  const mounted = useMounted();
  const [resumeId, setResumeId] = useState(null);
  const [checking, setChecking] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(
    draft.revision ? t('games.compass.changed') : '',
  );
  const inFlight = useRef(false);
  const actionRequest = useRef(null);
  const blocked = checking || sending || draft.pending.length > 0;

  useLayoutEffect(() => () => actionRequest.current?.abort(), []);

  const action = (url, body) => {
    const request = new AbortController();
    actionRequest.current = request;
    return requestCompass(API, userId, request.signal, t, url, body);
  };

  useEffect(() => {
    if (!checking) return;
    const request = new AbortController();
    const { signal } = request;
    requestCompass(API, userId, signal, t, '/api/game/compass/state')
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || storedUserId() !== userId)
          return;
        const session = data?.session;
        if (error || !validState(data)) {
          setNotice(error || t('games.compass.invalid'));
          return;
        }
        setResumeId(session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current)
          setNotice(t('games.compass.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current) setChecking(false);
      });
    return () => request.abort();
  }, [checking, mounted, t, userId]);

  const openRound = async (level) => {
    if (!draft.unchanged()) return { error: t('games.compass.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.compass.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const current = await action('/api/game/compass/state');
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.compass.changed') };
      if (current.error) return current;
      const session = current.data?.session;
      if (!validState(current.data))
        return { error: t('games.compass.invalid') };
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: id ? t('games.compass.changed') : t('games.compass.expired'),
        };
      if (level === undefined)
        return (
          openSession(draft, session) ?? { error: t('games.compass.pending') }
        );
      if (draft.refresh()) return { error: t('games.compass.pending') };
      const response = await action(
        withTurnstile('/api/game/compass/start', turnstile.take()),
        { level },
      );
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.compass.changed') };
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.compass.invalid') };
      }
      setResumeId(response.data.session_id);
      return (
        openSession(draft, response.data) ?? {
          error: t('games.compass.pending'),
        }
      );
    } finally {
      inFlight.current = false;
    }
  };

  const finish = async (
    payload,
    { retry = false, recovering = false } = {},
  ) => {
    if (inFlight.current || !draft.unchanged())
      return { error: t('games.compass.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, retry || recovering);
      if (!mounted.current || !resolve || !draft.unchanged())
        return { error: t('games.compass.changed') };
      const response = await action('/api/game/compass/submit', payload);
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.compass.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        if (!(await resolve()) || !mounted.current || storedUserId() !== userId)
          return { error: t('games.compass.changed') };
        if (recovering) {
          setNotice(response.error);
          setChecking(true);
          return response;
        }
        // A definitive refusal can mean either an early answer or a
        // replaced/expired game. Avoid guessing from a translated message.
        const current = await action('/api/game/compass/state');
        if (!mounted.current || !draft.unchanged())
          return { error: t('games.compass.changed') };
        const session = current.data?.session;
        if (validState(current.data) && session?.session_id !== id) {
          setResumeId(session?.session_id ?? null);
          setNotice(t('games.compass.expired'));
          return { expired: true };
        }
        return response;
      }
      if (
        response.network ||
        response.auth ||
        response.limited ||
        !validReceipt(data, payload)
      ) {
        const error = response.error || t('games.compass.retry');
        if (recovering) setNotice(error);
        return { network: true, error };
      }
      if (
        !(await resolve({ clearDraft: true })) ||
        !mounted.current ||
        storedUserId() !== userId
      )
        return { error: t('games.compass.changed') };
      setResumeId((old) => (old === id ? null : old));
      patch({
        balance: data.balance,
        best_score: data.best_score,
        progress: data.progress,
        rule: data.rule,
        free_daily_limit: data.free_daily_limit,
      });
      recordGameResult({ session_id: id, won: true }, userId);
      playSound('win');
      if (recovering) setNotice(t('games.compass.recovered'));
      return response;
    } catch {
      const error = t('games.compass.retry');
      if (mounted.current && recovering) setNotice(error);
      return { network: true, error };
    } finally {
      inFlight.current = false;
      if (mounted.current) {
        draft.refresh();
        setSending(false);
      }
    }
  };

  return (
    <main>
      {draft.warning && <p role='alert'>{t('games.compass.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='compass-pending'>
          <p>{t('games.compass.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, { recovering: true })}
            >
              {t('games.compass.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <CompassGame
        ready={!blocked && turnstile.ready}
        verification={<PlayTurnstile turnstile={turnstile} />}
        onStart={openRound}
        onResume={!blocked && resumeId ? openRound : null}
        onProgress={draft.save}
        onFinish={finish}
        onLeave={draft.leave}
        onMove={() => playSound('tick')}
        symbol={symbol}
      />
    </main>
  );
}

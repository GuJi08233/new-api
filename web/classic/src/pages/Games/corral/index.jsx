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
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { CorralIcon } from '../common/GameIcons';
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
import CorralGame from './CorralGame';
import {
  validReplay,
  validReceipt,
  validInfo,
  validState,
  validSession,
} from './engine';
import { openSession, parseDraft } from './draft';
import { readGameStorage } from '../common/gameStorage';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './corral.css';

// The HTTP interceptor obtains the account from storage on every request.
// A login in another tab can precede the corresponding context update.
function storedUserId() {
  const id = readGameStorage('user').value?.id;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function subscribeAccount(notify) {
  const changed = (event) => {
    if (event.key === 'user' || event.key === null) notify();
  };
  window.addEventListener('storage', changed);
  return () => window.removeEventListener('storage', changed);
}

export default function CorralPage() {
  const { t } = useTranslation();
  const [state] = useContext(UserContext);
  const userId = state?.user?.id;
  const owner = useSyncExternalStore(
    subscribeAccount,
    storedUserId,
    () => null,
  );
  if (!Number.isSafeInteger(userId) || userId <= 0) return null;
  if (owner !== userId)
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
    gameGet('/api/game/corral', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || storedUserId() !== userId)
          return;
        if (!validInfo(data)) {
          setUnavailable(error || t('games.corral.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && mounted.current)
          setUnavailable(t('games.corral.invalid'));
      });
    return () => request.abort();
  }, [t, mounted, userId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(userId, 'corral', parseDraft, validReplay, {
    getUserId: storedUserId,
  });
  const names = getGameLevelNames(t).corral;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available && storedUserId() === userId)
      recordGameVisit('corral', userId);
  }, [available, userId]);
  return (
    <div className='corral-page'>
      <header className='corral-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.corral.center')}
        </Link>
        <div className='corral-brand'>
          <CorralIcon size={28} />
          {t('games.corral.name')}
        </div>
        {available && (
          <span title={t('games.corral.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.corral.soundOff') : t('games.corral.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.corral.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='corral-content'>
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
          <aside className='corral-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.corral.how')}
              </h2>
              <p>{t('games.corral.loop')}</p>
              <div className='corral-rule'>
                <svg viewBox='0 0 80 80' aria-hidden='true'>
                  <rect
                    x='4'
                    y='4'
                    width='72'
                    height='72'
                    rx='3'
                    fill='#f9f7db'
                  />
                  <path
                    d='M28 4H52V76H28ZM4 28H76V52H4Z'
                    fill='#8ae2ae'
                    stroke='none'
                  />
                  <path
                    d='M28 4V76M52 4V76M4 28H76M4 52H76'
                    stroke='#557355'
                    strokeWidth='1'
                    strokeDasharray='2 3'
                  />
                  <text x='40' y='40' fill='#134938'>
                    5
                  </text>
                </svg>
                <p>{t('games.corral.sight')}</p>
              </div>
              <p>{t('games.corral.example')}</p>
              <div className='corral-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.corral.strategy')}
                </h3>
                <p>{t('games.corral.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.corral.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.corral.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.corral.score'),
                  names,
                )}
              </p>
              <div className='corral-best'>
                {t('games.corral.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.corral.controls')}
              </h2>
              <p>{t('games.corral.keyboard')}</p>
              <p>{t('games.corral.gestures')}</p>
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
    draft.revision ? t('games.corral.changed') : '',
  );
  const inFlight = useRef(false);
  const stateRequest = useRef(null);
  const blocked = checking || sending || draft.pending.length > 0;

  useLayoutEffect(() => () => stateRequest.current?.abort(), []);

  const recheckSession = () => {
    const request = new AbortController();
    stateRequest.current = request;
    return gameGet('/api/game/corral/state', t, {
      signal: request.signal,
      disableDuplicate: true,
    });
  };

  useEffect(() => {
    if (!checking) return;
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/corral/state', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || storedUserId() !== userId)
          return;
        const session = data?.session;
        if (error || !validState(data)) {
          setNotice(error || t('games.corral.invalid'));
          return;
        }
        setResumeId(session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current)
          setNotice(t('games.corral.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current) setChecking(false);
      });
    return () => request.abort();
  }, [checking, mounted, t, userId]);

  const openRound = async (level) => {
    if (!draft.unchanged()) return { error: t('games.corral.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.corral.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const current = await recheckSession();
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.corral.changed') };
      if (current.error) return current;
      const session = current.data?.session;
      if (!validState(current.data))
        return { error: t('games.corral.invalid') };
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: id ? t('games.corral.changed') : t('games.corral.expired'),
        };
      if (level === undefined)
        return (
          openSession(draft, session) ?? { error: t('games.corral.pending') }
        );
      if (draft.refresh()) return { error: t('games.corral.pending') };
      const response = await gamePost(
        withTurnstile('/api/game/corral/start', turnstile.take()),
        { level },
        t,
      );
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.corral.changed') };
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.corral.invalid') };
      }
      setResumeId(response.data.session_id);
      return (
        openSession(draft, response.data) ?? {
          error: t('games.corral.pending'),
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
      return { error: t('games.corral.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, retry || recovering);
      if (!mounted.current || !resolve || !draft.unchanged())
        return { error: t('games.corral.changed') };
      const response = await gamePost('/api/game/corral/submit', payload, t);
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.corral.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        if (!(await resolve()) || !mounted.current || storedUserId() !== userId)
          return { error: t('games.corral.changed') };
        if (recovering) {
          setNotice(response.error);
          setChecking(true);
          return response;
        }
        // A definitive refusal can mean either an early answer or a
        // replaced/expired game. Avoid guessing from a translated message.
        const current = await recheckSession();
        if (!mounted.current || !draft.unchanged())
          return { error: t('games.corral.changed') };
        const session = current.data?.session;
        if (validState(current.data) && session?.session_id !== id) {
          setResumeId(session?.session_id ?? null);
          setNotice(t('games.corral.expired'));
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
        const error = response.error || t('games.corral.retry');
        if (recovering) setNotice(error);
        return { network: true, error };
      }
      if (
        !(await resolve({ clearDraft: true })) ||
        !mounted.current ||
        storedUserId() !== userId
      )
        return { error: t('games.corral.changed') };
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
      if (recovering) setNotice(t('games.corral.recovered'));
      return response;
    } catch {
      const error = t('games.corral.retry');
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
      {draft.warning && <p role='alert'>{t('games.corral.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='corral-pending'>
          <p>{t('games.corral.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, { recovering: true })}
            >
              {t('games.corral.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <CorralGame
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

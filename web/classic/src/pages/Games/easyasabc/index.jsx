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
import { readGameStorage } from '../common/gameStorage';
import { EasyAsABCIcon } from '../common/GameIcons';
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
import EasyAsABCGame from './EasyAsABCGame';
import {
  accountId,
  validInfo,
  validSession,
  validState,
  validReceipt,
  parseDraft,
  validReplay,
} from './engine';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './easyasabc.css';

// The API interceptor reads the active user from storage on each request.
// A second tab can change it before this page's context is refreshed.
function storedUserId() {
  return accountId(readGameStorage('user').value);
}

function subscribeAccount(notify) {
  const sync = (event) => {
    if (event.key === 'user' || event.key === null) notify();
  };
  window.addEventListener('storage', sync);
  return () => window.removeEventListener('storage', sync);
}

export default function EasyAsABCPage() {
  const { t } = useTranslation();
  const [state] = useContext(UserContext);
  const userId = accountId(state?.user);
  const owner = useSyncExternalStore(
    subscribeAccount,
    storedUserId,
    () => null,
  );
  if (userId === null) return null;
  if (owner !== userId)
    return <p role='alert'>{t('登录已过期，请重新登录')}</p>;
  return <Session key={userId} userId={userId} />;
}

function Session({ userId }) {
  const { t } = useTranslation();
  const page = useRef(null);
  // The initial request is account-scoped and must not outlive this page.
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const loading = !info && !unavailable;
  useEffect(() => {
    if (info) return;
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/easyasabc', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted || storedUserId() !== userId) return;
        if (!validInfo(data)) {
          setUnavailable(error || t('games.easyasabc.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && storedUserId() === userId)
          setUnavailable(t('games.easyasabc.invalid'));
      });
    return () => request.abort();
  }, [info, t, userId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(userId, 'easyasabc', parseDraft, validReplay, {
    getUserId: storedUserId,
  });
  const names = getGameLevelNames(t).easyasabc;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available) recordGameVisit('easyasabc', userId);
  }, [available, userId]);
  return (
    <div className='easyasabc-page' ref={page}>
      <header className='easyasabc-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.easyasabc.center')}
        </Link>
        <div className='easyasabc-brand'>
          <EasyAsABCIcon size={28} />
          {t('games.easyasabc.name')}
        </div>
        {available && (
          <span title={t('games.easyasabc.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.easyasabc.soundOff') : t('games.easyasabc.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.easyasabc.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='easyasabc-content'>
          <GamePanel
            key={draft.revision}
            draft={draft}
            onLeave={() => {
              draft.leave();
              page.current.scrollTop = 0;
            }}
            patch={(fields) =>
              setInfo((previous) => ({ ...previous, ...fields }))
            }
            userId={userId}
            symbol={info.symbol}
            turnstile={turnstile}
          />
          <aside className='easyasabc-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.easyasabc.how')}
              </h2>
              <p>{t('games.easyasabc.rule')}</p>
              <p>{t('games.easyasabc.view')}</p>
              <p>{t('games.easyasabc.example')}</p>
              <div className='easyasabc-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.easyasabc.strategy')}
                </h3>
                <p>{t('games.easyasabc.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.easyasabc.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.easyasabc.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.easyasabc.score'),
                  names,
                )}
              </p>
              <div className='easyasabc-best'>
                {t('games.easyasabc.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.easyasabc.controls')}
              </h2>
              <p>{t('games.easyasabc.input')}</p>
              <p>{t('games.easyasabc.keyboard')}</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

// Keyed by account and storage revision so stale callbacks cannot open a
// board or apply a receipt to the next player or tab.
function GamePanel({ userId, draft, onLeave, patch, symbol, turnstile }) {
  const { t } = useTranslation();
  const mounted = useMounted();
  const [resumeId, setResumeId] = useState(null);
  const [checking, setChecking] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(
    draft.revision ? t('games.easyasabc.changed') : '',
  );
  const inFlight = useRef(false);
  const current = () =>
    mounted.current && storedUserId() === userId && draft.unchanged();
  const blocked = checking || sending || draft.pending.length > 0;

  useEffect(() => {
    if (!checking) return;
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/easyasabc/state', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || storedUserId() !== userId)
          return;
        if (error || !validState(data)) {
          setNotice(error || t('games.easyasabc.invalid'));
          return;
        }
        setResumeId(data.session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current && storedUserId() === userId)
          setNotice(t('games.easyasabc.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current && storedUserId() === userId)
          setChecking(false);
      });
    return () => request.abort();
  }, [checking, mounted, t, userId]);

  const openRound = async (level) => {
    if (!current()) return { error: t('games.easyasabc.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.easyasabc.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const latest = await gameGet('/api/game/easyasabc/state', t, {
        disableDuplicate: true,
      });
      if (!current() || latest.error)
        return { error: latest.error || t('games.easyasabc.changed') };
      if (!validState(latest.data))
        return { error: t('games.easyasabc.invalid') };
      const { session } = latest.data;
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: id
            ? t('games.easyasabc.changed')
            : t('games.easyasabc.expired'),
        };
      if (draft.refresh()) return { error: t('games.easyasabc.pending') };
      if (level === undefined) {
        const marks = draft.open(id);
        return {
          data: session,
          marks,
        };
      }
      const response = await gamePost(
        withTurnstile('/api/game/easyasabc/start', turnstile.take()),
        { level },
        t,
      );
      if (!current()) return { error: t('games.easyasabc.changed') };
      if (draft.refresh()) {
        setChecking(true);
        return { error: t('games.easyasabc.pending') };
      }
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.easyasabc.invalid') };
      }
      const nextId = response.data.session_id;
      draft.open(nextId);
      setResumeId(nextId);
      return response;
    } catch {
      if (current()) setChecking(true);
      return { error: t('games.easyasabc.invalid') };
    } finally {
      inFlight.current = false;
    }
  };

  const finish = async (payload, origin) => {
    const recovering = origin !== 'submit';
    if (inFlight.current || !current())
      return { error: t('games.easyasabc.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, recovering);
      if (!resolve || !current())
        return { error: t('games.easyasabc.changed') };
      const response = await gamePost(
        recovering
          ? '/api/game/easyasabc/finish'
          : '/api/game/easyasabc/submit',
        payload,
        t,
      );
      if (!current()) return { error: t('games.easyasabc.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        // A refusal may mean the answer arrived too early or that the
        // session is gone. Ask for the current ID before retiring a draft.
        const latest = await gameGet('/api/game/easyasabc/state', t, {
          disableDuplicate: true,
        });
        if (!current()) return { error: t('games.easyasabc.changed') };
        const known = validState(latest.data);
        const latestId = latest.data?.session?.session_id ?? null;
        const expired = known && latestId !== id;
        if (!(await resolve({ clearDraft: expired })) || !current())
          return { error: t('games.easyasabc.changed') };
        if (known) setResumeId(latestId);
        else setChecking(true);
        if (expired && origin !== 'pending') {
          setNotice(t('games.easyasabc.expired'));
          return { expired: true };
        }
        if (origin === 'pending') setNotice(response.error);
        return response;
      }
      if (!validReceipt(data, payload)) {
        const error = response.error || t('games.easyasabc.retry');
        if (origin === 'pending') setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve({ clearDraft: true })) || !current())
        return { error: t('games.easyasabc.changed') };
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
      if (origin === 'pending') setNotice(t('games.easyasabc.recovered'));
      return response;
    } catch {
      const error = t('games.easyasabc.retry');
      if (current() && origin === 'pending') setNotice(error);
      return { network: true, error };
    } finally {
      inFlight.current = false;
      if (current()) {
        draft.refresh();
        setSending(false);
      }
    }
  };

  return (
    <main>
      {draft.warning && <p role='alert'>{t('games.easyasabc.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='easyasabc-pending'>
          <p>{t('games.easyasabc.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, 'pending')}
            >
              {t('games.easyasabc.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <EasyAsABCGame
        ready={!blocked && turnstile.ready}
        verification={<PlayTurnstile turnstile={turnstile} />}
        onStart={openRound}
        onResume={!blocked && resumeId ? openRound : null}
        onProgress={draft.save}
        onFinish={(payload, retry) =>
          finish(payload, retry ? 'retry' : 'submit')
        }
        onLeave={onLeave}
        onEdit={() => playSound('tick')}
        symbol={symbol}
      />
    </main>
  );
}

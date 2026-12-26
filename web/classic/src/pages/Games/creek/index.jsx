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
import { ArrowLeft, Coins, Volume2, VolumeX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { readGameStorage } from '../common/gameStorage';
import {
  recordGameResult,
  recordGameVisit,
  setGameCalendar,
} from '../common/gameAchievements';
import { playSound, useGameSound } from '../common/sound';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import CreekGame from './CreekGame';
import { useMounted, useCreekStorage } from './useCreekStorage';
import { validSession, validReceipt, validSummary } from './engine';
import { CreekIcon } from '../common/GameIcons';
import './creek.css';

function storedUserId() {
  const id = readGameStorage('user').value?.id;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function subscribeAccount(notify) {
  const sync = (event) => {
    if (event.key === 'user' || event.key === null) notify();
  };
  window.addEventListener('storage', sync);
  return () => window.removeEventListener('storage', sync);
}

export default function CreekPage() {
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
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const draft = useCreekStorage(userId, { getUserId: storedUserId });
  const loading = !info && !unavailable;
  useEffect(() => {
    if (info) return;
    const request = new AbortController();
    gameGet('/api/game/creek', t, {
      signal: request.signal,
      disableDuplicate: true,
    })
      .then(({ data, error }) => {
        if (request.signal.aborted || storedUserId() !== userId) return;
        if (
          !validSummary(data) ||
          data.key !== 'creek' ||
          typeof data.symbol !== 'string'
        ) {
          setUnavailable(error || t('games.creek.invalid'));
          return;
        }
        setGameCalendar(data);
        setUnavailable('');
        setInfo(data);
      })
      .catch(
        () =>
          !request.signal.aborted &&
          storedUserId() === userId &&
          setUnavailable(t('games.creek.invalid')),
      );
    return () => request.abort();
  }, [info, t, userId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const available = !!info && !unavailable;
  useEffect(() => {
    if (available) recordGameVisit('creek', userId);
  }, [available, userId]);
  return (
    <div className='creek-page'>
      <header className='creek-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.creek.center')}
        </Link>
        <div className='creek-brand'>
          <CreekIcon size={28} />
          {t('games.creek.name')}
        </div>
        {available && (
          <span title={t('games.creek.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.creek.soundOff') : t('games.creek.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.creek.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='creek-content'>
          <GamePanel
            key={draft.revision}
            symbol={info.symbol}
            patch={(fields) =>
              setInfo((previous) => ({ ...previous, ...fields }))
            }
            draft={draft}
            userId={userId}
            turnstile={turnstile}
          />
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
    draft.revision ? t('games.creek.changed') : '',
  );
  const inFlight = useRef(false);
  const current = () =>
    mounted.current && storedUserId() === userId && draft.unchanged();
  const latestRequest = useRef(null);
  useEffect(() => () => latestRequest.current?.abort(), []);
  const blocked = checking || sending || draft.pending.length > 0;

  useEffect(() => {
    if (!checking) return;
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/creek/state', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || storedUserId() !== userId)
          return;
        const session = data?.session;
        if (
          error ||
          Object.keys(data ?? {}).length !== 1 ||
          (session !== null && !validSession(session))
        ) {
          setNotice(error || t('games.creek.invalid'));
          return;
        }
        setResumeId(session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current)
          setNotice(t('games.creek.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current) setChecking(false);
      });
    return () => request.abort();
  }, [checking, mounted, t, userId]);

  const openRound = async (level) => {
    if (!current()) return { error: t('games.creek.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.creek.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      latestRequest.current = new AbortController();
      const latest = await gameGet('/api/game/creek/state', t, {
        signal: latestRequest.current.signal,
        disableDuplicate: true,
      });
      if (!current() || latest.error)
        return { error: latest.error || t('games.creek.changed') };
      const session = latest.data?.session;
      if (
        Object.keys(latest.data ?? {}).length !== 1 ||
        (session !== null && !validSession(session))
      )
        return { error: t('games.creek.invalid') };
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: id ? t('games.creek.changed') : t('games.creek.expired'),
        };
      if (draft.refresh()) return { error: t('games.creek.pending') };
      if (level === undefined) {
        const marks = draft.open(id);
        return {
          data: session,
          marks: marks?.length === session.size ? marks : null,
        };
      }
      const response = await gamePost(
        withTurnstile('/api/game/creek/start', turnstile.take()),
        { level },
        t,
      );
      if (!current()) return { error: t('games.creek.changed') };
      if (draft.refresh()) {
        setChecking(true);
        return { error: t('games.creek.pending') };
      }
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.creek.invalid') };
      }
      const nextId = response.data.session_id;
      draft.open(nextId);
      setResumeId(nextId);
      return response;
    } catch {
      if (mounted.current) setChecking(true);
      return { error: t('games.creek.invalid') };
    } finally {
      inFlight.current = false;
    }
  };

  const finish = async (payload, mode = 'submit') => {
    const recovering = mode === 'recover';
    const replay = mode !== 'submit';
    if (inFlight.current || !current())
      return { error: t('games.creek.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, replay);
      if (!resolve || !current()) return { error: t('games.creek.changed') };
      const response = await gamePost(
        replay ? '/api/game/creek/finish' : '/api/game/creek/submit',
        payload,
        t,
      );
      if (!current()) return { error: t('games.creek.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        if (!(await resolve()) || !current())
          return { error: t('games.creek.changed') };
        if (recovering) setNotice(response.error);
        return response;
      }
      if (!validReceipt(data, payload)) {
        const error = response.error || t('games.creek.retry');
        if (recovering) setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve({ clearDraft: true })) || !current())
        return { error: t('games.creek.changed') };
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
      if (recovering)
        setNotice(
          t('games.creek.reward', { coins: formatCoins(data.reward), symbol }),
        );
      return response;
    } catch {
      const error = t('games.creek.retry');
      if (mounted.current && recovering) setNotice(error);
      return { network: true, error };
    } finally {
      inFlight.current = false;
      if (mounted.current && storedUserId() === userId) {
        draft.refresh();
        setSending(false);
      }
    }
  };

  return (
    <main>
      {draft.warning && <p role='alert'>{t('games.creek.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='creek-pending'>
          <p>{t('games.creek.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, 'recover')}
            >
              {t('games.creek.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <CreekGame
        ready={!blocked && turnstile.ready}
        verification={<PlayTurnstile turnstile={turnstile} />}
        onStart={openRound}
        onResume={!blocked && resumeId ? openRound : null}
        onProgress={draft.save}
        onFinish={finish}
        onLeave={draft.leave}
        onEdit={() => playSound('tick')}
        symbol={symbol}
      />
    </main>
  );
}

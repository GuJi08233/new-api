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
import { LitsIcon } from '../common/GameIcons';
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
import LitsGame from './LitsGame';
import {
  validInfo,
  validSession,
  validState,
  validReceipt,
  parseDraft,
  validReplay,
} from './engine';
import { useMounted, usePuzzleStorage } from '../common/usePuzzleStorage';
import './lits.css';

// The API interceptor reads the active user from storage on each request.
// A second tab can change it before this page's context is refreshed.
function storedUserId() {
  // useSyncExternalStore needs a stable primitive even for corrupt storage.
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

export default function LitsPage() {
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
  useEffect(() => {
    if (info) return;
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/lits', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted || storedUserId() !== userId) return;
        if (error || !validInfo(data)) {
          setUnavailable(error || t('games.lits.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && storedUserId() === userId)
          setUnavailable(t('games.lits.invalid'));
      });
    return () => request.abort();
  }, [info, t, userId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(userId, 'lits', parseDraft, validReplay, {
    getUserId: storedUserId,
  });
  const names = getGameLevelNames(t).lits;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available) recordGameVisit('lits', userId);
  }, [available, userId]);
  return (
    <div className='lits-page'>
      <header className='lits-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.lits.center')}
        </Link>
        <div className='lits-brand'>
          <LitsIcon size={28} />
          {t('games.lits.name')}
        </div>
        {available && (
          <span title={t('games.lits.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.lits.soundOff') : t('games.lits.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.lits.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='lits-content'>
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
          <aside className='lits-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.lits.how')}
              </h2>
              <ol>
                <li>{t('games.lits.regions')}</li>
                <li>{t('games.lits.touch')}</li>
                <li>{t('games.lits.connection')}</li>
                <li>{t('games.lits.noSquare')}</li>
              </ol>
              <div className='lits-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.lits.strategy')}
                </h3>
                <p>{t('games.lits.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.lits.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.lits.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.lits.score'),
                  names,
                )}
              </p>
              <div className='lits-best'>
                {t('games.lits.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.lits.controls')}
              </h2>
              <p>{t('games.lits.cycle')}</p>
              <p>{t('games.lits.keyboard')}</p>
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
    draft.revision ? t('games.lits.changed') : '',
  );
  const inFlight = useRef(false);
  const current = () =>
    mounted.current && storedUserId() === userId && draft.unchanged();
  const blocked = checking || sending || draft.pending.length > 0;

  useEffect(() => {
    if (!checking) return;
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/lits/state', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || storedUserId() !== userId)
          return;
        if (error || !validState(data)) {
          setNotice(error || t('games.lits.invalid'));
          return;
        }
        setResumeId(data.session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current && storedUserId() === userId)
          setNotice(t('games.lits.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current && storedUserId() === userId)
          setChecking(false);
      });
    return () => request.abort();
  }, [checking, mounted, t, userId]);

  const openRound = async (level) => {
    if (!current()) return { error: t('games.lits.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.lits.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const latest = await gameGet('/api/game/lits/state', t, {
        disableDuplicate: true,
      });
      if (!current() || latest.error)
        return { error: latest.error || t('games.lits.changed') };
      if (!validState(latest.data)) return { error: t('games.lits.invalid') };
      const { session } = latest.data;
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: id ? t('games.lits.changed') : t('games.lits.expired'),
        };
      if (draft.refresh()) return { error: t('games.lits.pending') };
      if (level === undefined) {
        const marks = draft.open(id);
        return {
          data: session,
          marks: marks?.length === session.size ? marks : null,
        };
      }
      const response = await gamePost(
        withTurnstile('/api/game/lits/start', turnstile.take()),
        { level },
        t,
      );
      if (!current()) return { error: t('games.lits.changed') };
      if (draft.refresh()) {
        setChecking(true);
        return { error: t('games.lits.pending') };
      }
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.lits.invalid') };
      }
      const nextId = response.data.session_id;
      draft.open(nextId);
      setResumeId(nextId);
      return response;
    } catch {
      if (current()) setChecking(true);
      return { error: t('games.lits.invalid') };
    } finally {
      inFlight.current = false;
    }
  };

  const finish = async (payload, origin) => {
    const recovering = origin !== 'submit';
    if (inFlight.current || !current())
      return { error: t('games.lits.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, recovering);
      if (!current()) return { error: t('games.lits.changed') };
      if (!resolve) return { network: true, error: t('games.lits.retry') };
      const response = await gamePost(
        recovering ? '/api/game/lits/finish' : '/api/game/lits/submit',
        payload,
        t,
      );
      if (!current()) return { error: t('games.lits.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        // A refusal may mean the answer arrived too early or that the
        // session is gone. Ask for the current ID before retiring a draft.
        const latest = await gameGet('/api/game/lits/state', t, {
          disableDuplicate: true,
        });
        if (!current()) return { error: t('games.lits.changed') };
        const known = validState(latest.data);
        // A failed state lookup cannot establish the fate of an earlier
        // submission whose receipt was lost. Keep that replay recoverable.
        if (recovering && !known) {
          if (origin === 'pending') setNotice(response.error);
          return { network: true, error: response.error };
        }
        const latestId = latest.data?.session?.session_id ?? null;
        const expired = known && latestId !== id;
        if (!(await resolve({ clearDraft: expired })) || !current())
          return { error: t('games.lits.changed') };
        if (known) setResumeId(latestId);
        else setChecking(true);
        if (expired && origin !== 'pending') {
          setNotice(t('games.lits.expired'));
          return { expired: true };
        }
        if (origin === 'pending') setNotice(response.error);
        return response;
      }
      if (response.error || !validReceipt(data, payload)) {
        const error = response.error || t('games.lits.retry');
        if (origin === 'pending') setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve({ clearDraft: true })) || !current())
        return { error: t('games.lits.changed') };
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
      if (origin === 'pending') setNotice(t('games.lits.recovered'));
      return response;
    } catch {
      const error = t('games.lits.retry');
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
      {draft.warning && <p role='alert'>{t('games.lits.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='lits-pending'>
          <p>{t('games.lits.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, 'pending')}
            >
              {t('games.lits.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <LitsGame
        ready={!blocked && turnstile.ready}
        verification={<PlayTurnstile turnstile={turnstile} />}
        onStart={openRound}
        onResume={!blocked && resumeId ? openRound : null}
        onProgress={draft.save}
        onFinish={(payload, retry) =>
          finish(payload, retry ? 'retry' : 'submit')
        }
        onLeave={draft.leave}
        onEdit={() => playSound('tick')}
        symbol={symbol}
      />
    </main>
  );
}

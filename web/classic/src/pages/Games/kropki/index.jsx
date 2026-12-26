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
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { getGameLevelNames } from '../../../constants/game.constants';
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { readGameStorage } from '../common/gameStorage';
import { KropkiIcon } from '../common/GameIcons';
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
import KropkiGame from './KropkiGame';
import {
  parseDraft,
  validReplay,
  validSession,
  validSummary,
  validReceipt,
} from './engine';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './kropki.css';

// The API interceptor reads the active user from storage on each request.
// A second tab can change it before this page's context is refreshed.
function storedUserId() {
  return readGameStorage('user').value?.id;
}

function subscribeAccount(notify) {
  const sync = (event) => {
    if (event.key === 'user' || event.key === null) notify();
  };
  window.addEventListener('storage', sync);
  return () => window.removeEventListener('storage', sync);
}

export default function KropkiPage() {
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
    gameGet('/api/game/kropki', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted || storedUserId() !== userId) return;
        if (
          !validSummary(data) ||
          data.key !== 'kropki' ||
          data.kind !== 'skill' ||
          typeof data.symbol !== 'string'
        ) {
          setUnavailable(error || t('games.kropki.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted) setUnavailable(t('games.kropki.invalid'));
      });
    return () => request.abort();
  }, [info, t, userId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(userId, 'kropki', parseDraft, validReplay, {
    getUserId: storedUserId,
  });
  const names = getGameLevelNames(t).kropki;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available) recordGameVisit('kropki', userId);
  }, [available, userId]);
  return (
    <div className='kropki-page'>
      <header className='kropki-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.kropki.center')}
        </Link>
        <div className='kropki-brand'>
          <KropkiIcon size={28} />
          {t('games.kropki.name')}
        </div>
        {available && (
          <span title={t('games.kropki.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.kropki.soundOff') : t('games.kropki.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.kropki.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='kropki-content'>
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
          <aside className='kropki-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.kropki.how')}
              </h2>
              <p>{t('games.kropki.rule')}</p>
              <p className='kropki-rule'>
                <i aria-hidden='true' className='kropki-pearl' data-dot='1' />
                {t('games.kropki.white')}
              </p>
              <p className='kropki-rule'>
                <i aria-hidden='true' className='kropki-pearl' data-dot='2' />
                {t('games.kropki.black')}
              </p>
              <p className='kropki-rule'>
                <i aria-hidden='true' className='kropki-gap' />
                {t('games.kropki.none')}
              </p>
              <p className='kropki-tip'>{t('games.kropki.both')}</p>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.kropki.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.kropki.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.kropki.score'),
                  names,
                )}
              </p>
              <div className='kropki-best'>
                {t('games.kropki.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.kropki.controls')}
              </h2>
              <p>{t('games.kropki.click')}</p>
              <p>{t('games.kropki.pencilHint')}</p>
              <p>{t('games.kropki.keyboard')}</p>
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
    draft.revision ? t('games.kropki.expired') : '',
  );
  const inFlight = useRef(false);
  const current = () =>
    mounted.current && storedUserId() === userId && draft.unchanged();
  const blocked = checking || sending || draft.pending.length > 0;

  useEffect(() => {
    if (!checking) return;
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/kropki/state', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || storedUserId() !== userId)
          return;
        const session = data?.session;
        if (error || (session !== null && !validSession(session))) {
          setNotice(error || t('games.kropki.invalid'));
          return;
        }
        setResumeId(session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current)
          setNotice(t('games.kropki.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current) setChecking(false);
      });
    return () => request.abort();
  }, [checking, mounted, t, userId]);

  const openRound = async (level) => {
    if (!current()) return { error: t('games.kropki.expired') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.kropki.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const latest = await gameGet('/api/game/kropki/state', t, {
        disableDuplicate: true,
      });
      if (!current() || latest.error)
        return { error: latest.error || t('games.kropki.expired') };
      const session = latest.data?.session;
      if (session !== null && !validSession(session))
        return { error: t('games.kropki.invalid') };
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: t('games.kropki.expired'),
        };
      if (draft.refresh()) return { error: t('games.kropki.pending') };
      if (level === undefined) {
        return { data: session, marks: draft.open(id) };
      }
      const response = await gamePost(
        withTurnstile('/api/game/kropki/start', turnstile.take()),
        { level },
        t,
      );
      if (!current()) return { error: t('games.kropki.expired') };
      if (draft.refresh()) {
        setChecking(true);
        return { error: t('games.kropki.pending') };
      }
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.kropki.invalid') };
      }
      const nextId = response.data.session_id;
      draft.open(nextId);
      setResumeId(nextId);
      return response;
    } catch {
      if (current()) setChecking(true);
      return { error: t('games.kropki.invalid') };
    } finally {
      inFlight.current = false;
    }
  };

  const finish = async (payload, recovering = false, fromMenu = false) => {
    if (inFlight.current || !current())
      return { error: t('games.kropki.expired') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, recovering);
      if (!resolve || !current()) return { error: t('games.kropki.expired') };
      const response = await gamePost(
        recovering ? '/api/game/kropki/finish' : '/api/game/kropki/submit',
        payload,
        t,
      );
      if (!current()) return { error: t('games.kropki.expired') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        if (!(await resolve()) || !current())
          return { error: t('games.kropki.expired') };
        if (fromMenu) setNotice(response.error);
        return response;
      }
      if (!validReceipt(data, payload)) {
        const error = response.error || t('games.kropki.retry');
        if (fromMenu) setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve({ clearDraft: true })) || !current())
        return { error: t('games.kropki.expired') };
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
      if (fromMenu) setNotice(t('games.kropki.recovered'));
      return response;
    } catch {
      const error = t('games.kropki.retry');
      if (current() && fromMenu) setNotice(error);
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
      {draft.warning && <p role='alert'>{t('games.kropki.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='kropki-pending'>
          <p>{t('games.kropki.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, true, true)}
            >
              {t('games.kropki.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <KropkiGame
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

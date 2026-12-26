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
import { ThermometersIcon } from '../common/GameIcons';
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
import ThermometersGame from './ThermometersGame';
import {
  parseDraft,
  validReceipt,
  validReplay,
  validRewardView,
  validSession,
  validState,
} from './engine';
import { readGameStorage } from '../common/gameStorage';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './thermometers.css';

// The request interceptor reads this account even when another tab changed
// login and React still has the previous user in context.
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

export default function ThermometersPage() {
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
    if (info || storedUserId() !== userId) return;
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/thermometers', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || storedUserId() !== userId)
          return;
        if (!validRewardView(data) || typeof data.symbol !== 'string') {
          setUnavailable(error || t('games.thermometers.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && mounted.current && storedUserId() === userId)
          setUnavailable(t('games.thermometers.invalid'));
      });
    return () => request.abort();
  }, [info, t, mounted, userId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(
    userId,
    'thermometers',
    parseDraft,
    validReplay,
    { getUserId: storedUserId },
  );
  const names = getGameLevelNames(t).thermometers;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available && storedUserId() === userId)
      recordGameVisit('thermometers', userId);
  }, [available, userId]);
  return (
    <div className='thm-page'>
      <header className='thm-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.thermometers.center')}
        </Link>
        <div className='thm-brand'>
          <ThermometersIcon size={28} />
          {t('games.thermometers.name')}
        </div>
        {available && (
          <span title={t('games.thermometers.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound
              ? t('games.thermometers.soundOff')
              : t('games.thermometers.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.thermometers.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='thm-content'>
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
          <aside className='thm-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.thermometers.how')}
              </h2>
              <p>{t('games.thermometers.bulb')}</p>
              <p>{t('games.thermometers.counts')}</p>
              <p>{t('games.thermometers.colors')}</p>
              <div className='thm-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.thermometers.strategy')}
                </h3>
                <p>{t('games.thermometers.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.thermometers.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.thermometers.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.thermometers.score'),
                  names,
                )}
              </p>
              <div className='thm-best'>
                {t('games.thermometers.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.thermometers.controls')}
              </h2>
              <p>{t('games.thermometers.keyboard')}</p>
              <p>{t('games.thermometers.gestures')}</p>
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
    draft.revision ? t('games.thermometers.changed') : '',
  );
  const inFlight = useRef(false);
  const blocked = checking || sending || draft.pending.length > 0;
  const current = () => mounted.current && draft.unchanged();

  useEffect(() => {
    if (!checking || storedUserId() !== userId) return;
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/thermometers/state', t, {
      signal,
      disableDuplicate: true,
    })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || storedUserId() !== userId)
          return;
        if (error || !validState(data)) {
          setNotice(error || t('games.thermometers.invalid'));
          return;
        }
        setResumeId(data.session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current)
          setNotice(t('games.thermometers.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current) setChecking(false);
      });
    return () => request.abort();
  }, [checking, mounted, t, userId]);

  const openRound = async (level) => {
    if (!current()) return { error: t('games.thermometers.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.thermometers.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const latest = await gameGet('/api/game/thermometers/state', t, {
        disableDuplicate: true,
      });
      if (!current()) return { error: t('games.thermometers.changed') };
      if (latest.error) return latest;
      if (!validState(latest.data))
        return { error: t('games.thermometers.invalid') };
      const { session } = latest.data;
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: id
            ? t('games.thermometers.changed')
            : t('games.thermometers.expired'),
        };
      if (draft.refresh()) return { error: t('games.thermometers.pending') };
      if (level === undefined) return { data: session, marks: draft.open(id) };
      const response = await gamePost(
        withTurnstile('/api/game/thermometers/start', turnstile.take()),
        { level },
        t,
      );
      if (!current()) return { error: t('games.thermometers.changed') };
      if (draft.refresh()) {
        setChecking(true);
        return { error: t('games.thermometers.pending') };
      }
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.thermometers.invalid') };
      }
      const nextId = response.data.session_id;
      draft.open(nextId);
      setResumeId(nextId);
      return response;
    } finally {
      inFlight.current = false;
    }
  };

  const finish = async (
    payload,
    { retry = false, recovering = false } = {},
  ) => {
    if (inFlight.current || !current())
      return { error: t('games.thermometers.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, retry || recovering);
      if (!resolve || !current())
        return { error: t('games.thermometers.changed') };
      const response = await gamePost(
        '/api/game/thermometers/submit',
        payload,
        t,
      );
      if (!current()) return { error: t('games.thermometers.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        if (!(await resolve()) || !current())
          return { error: t('games.thermometers.changed') };
        if (recovering) {
          setNotice(response.error);
          setChecking(true);
          return response;
        }
        // A definitive refusal can mean either an early answer or a
        // replaced/expired game. Avoid guessing from a translated message.
        const latest = await gameGet('/api/game/thermometers/state', t, {
          disableDuplicate: true,
        });
        if (!current()) return { error: t('games.thermometers.changed') };
        if (validState(latest.data) && latest.data.session?.session_id !== id) {
          const { session } = latest.data;
          setResumeId(session?.session_id ?? null);
          setNotice(t('games.thermometers.expired'));
          return { expired: true };
        }
        return response;
      }
      if (!validReceipt(data, payload)) {
        const error = response.error || t('games.thermometers.retry');
        if (recovering) setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve({ clearDraft: true })) || !current())
        return { error: t('games.thermometers.changed') };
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
      if (recovering) setNotice(t('games.thermometers.recovered'));
      return response;
    } catch {
      const error = t('games.thermometers.retry');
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
      {draft.warning && <p role='alert'>{t('games.thermometers.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='thm-pending'>
          <p>{t('games.thermometers.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, { recovering: true })}
            >
              {t('games.thermometers.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <ThermometersGame
        ready={!blocked && turnstile.ready}
        verification={<PlayTurnstile turnstile={turnstile} />}
        onStart={openRound}
        onResume={!blocked && resumeId ? openRound : null}
        onProgress={draft.save}
        onFinish={finish}
        onLeave={draft.leave}
        onEdit={(mark) => playSound(mark ? 'tick' : 'drop')}
        symbol={symbol}
      />
    </main>
  );
}

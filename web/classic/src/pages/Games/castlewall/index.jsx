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
  useMemo,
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
import { API, showError } from '../../../helpers';
import { formatCoins, withTurnstile } from '../common/api';
import { createCastleWallClient } from './request';
import { CastleWallIcon } from '../common/GameIcons';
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
import CastleWallGame from './CastleWallGame';
import { validRewardView, validSession, SIZES } from './engine';
import { parseDraft, storedUserId, validReplay } from './draft';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './castlewall.css';

function subscribeAccount(notify) {
  const sync = (event) => {
    if (event.key === 'user' || event.key === null) notify();
  };
  window.addEventListener('storage', sync);
  return () => window.removeEventListener('storage', sync);
}

export default function CastleWallPage() {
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
  const request = useMemo(
    () => createCastleWallClient(API, userId, t, showError),
    [userId, t],
  );
  // The initial request is account-scoped and must not outlive this page.
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const loading = !info && !unavailable;
  useEffect(() => {
    if (info) return;
    const controller = new AbortController();
    const { signal } = controller;
    request('', signal)
      .then(({ data, error }) => {
        if (signal.aborted || storedUserId() !== userId) return;
        if (
          !validRewardView(data) ||
          data.key !== 'castlewall' ||
          data.kind !== 'skill' ||
          typeof data.symbol !== 'string'
        ) {
          setUnavailable(error || t('games.castlewall.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted) setUnavailable(t('games.castlewall.invalid'));
      });
    return () => controller.abort();
  }, [info, request, t, userId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(
    userId,
    'castlewall',
    parseDraft,
    validReplay,
    {
      getUserId: storedUserId,
    },
  );
  const names = getGameLevelNames(t).castlewall;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available) recordGameVisit('castlewall', userId);
  }, [available, userId]);
  return (
    <div className='castlewall-page'>
      <header className='castlewall-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.castlewall.center')}
        </Link>
        <div className='castlewall-brand'>
          <CastleWallIcon size={28} />
          {t('games.castlewall.name')}
        </div>
        {available && (
          <span title={t('games.castlewall.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound
              ? t('games.castlewall.soundOff')
              : t('games.castlewall.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.castlewall.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='castlewall-content'>
          <GamePanel
            key={draft.revision}
            request={request}
            draft={draft}
            patch={(fields) =>
              setInfo((previous) => ({ ...previous, ...fields }))
            }
            userId={userId}
            symbol={info.symbol}
            turnstile={turnstile}
          />
          <aside className='castlewall-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.castlewall.how')}
              </h2>
              <p>{t('games.castlewall.loop')}</p>
              <p>{t('games.castlewall.walls')}</p>
              <p>{t('games.castlewall.counts')}</p>
              <p>{t('games.castlewall.example')}</p>
              <div className='castlewall-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.castlewall.strategy')}
                </h3>
                <p>{t('games.castlewall.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.castlewall.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.castlewall.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.castlewall.score'),
                  names,
                )}
              </p>
              <div className='castlewall-best'>
                {t('games.castlewall.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.castlewall.controls')}
              </h2>
              <p>{t('games.castlewall.keyboard')}</p>
              <p>{t('games.castlewall.gestures')}</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

// Keyed by account and storage revision so stale callbacks cannot open a
// board or apply a receipt to the next player or tab.
function GamePanel({ userId, request, draft, patch, symbol, turnstile }) {
  const { t } = useTranslation();
  const mounted = useMounted();
  const [resumeId, setResumeId] = useState(null);
  const [checking, setChecking] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(
    draft.revision ? t('games.castlewall.changed') : '',
  );
  const action = useRef(null);
  const blocked = checking || sending || draft.pending.length > 0;

  useLayoutEffect(() => () => action.current?.abort(), []);

  useEffect(() => {
    if (!checking) return;
    const controller = new AbortController();
    const { signal } = controller;
    request('/state', signal)
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || storedUserId() !== userId)
          return;
        const session = data?.session;
        if (error || (session !== null && !validSession(session))) {
          setNotice(error || t('games.castlewall.invalid'));
          return;
        }
        setResumeId(session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current)
          setNotice(t('games.castlewall.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current) setChecking(false);
      });
    return () => controller.abort();
  }, [checking, mounted, request, t, userId]);

  const openRound = async (level) => {
    if (!draft.unchanged()) return { error: t('games.castlewall.changed') };
    if (action.current || draft.refresh())
      return { error: t('games.castlewall.pending') };
    action.current = new AbortController();
    const { signal } = action.current;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const current = await request('/state', signal);
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.castlewall.changed') };
      if (current.error) return current;
      const session = current.data?.session;
      if (session !== null && !validSession(session))
        return { error: t('games.castlewall.invalid') };
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: id
            ? t('games.castlewall.changed')
            : t('games.castlewall.expired'),
        };
      if (draft.refresh()) return { error: t('games.castlewall.pending') };
      if (level === undefined) return { data: session, marks: draft.open(id) };
      const response = await request(
        withTurnstile('/start', turnstile.take()),
        signal,
        { level },
      );
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.castlewall.changed') };
      if (draft.refresh()) {
        setChecking(true);
        return { error: t('games.castlewall.pending') };
      }
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.castlewall.invalid') };
      }
      const nextId = response.data.session_id;
      draft.open(nextId);
      setResumeId(nextId);
      return response;
    } finally {
      action.current = null;
    }
  };

  const finish = async (
    payload,
    { retry = false, recovering = false } = {},
  ) => {
    if (action.current || !draft.unchanged())
      return { error: t('games.castlewall.changed') };
    action.current = new AbortController();
    const { signal } = action.current;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, retry || recovering);
      if (!mounted.current || !resolve || !draft.unchanged())
        return { error: t('games.castlewall.changed') };
      const response = await request(
        retry || recovering ? '/finish' : '/submit',
        signal,
        payload,
      );
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.castlewall.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        if (!(await resolve()) || !mounted.current || !draft.unchanged())
          return { error: t('games.castlewall.changed') };
        if (recovering) {
          setNotice(response.error);
          setChecking(true);
          return response;
        }
        // A definitive refusal can mean either an early answer or a
        // replaced/expired game. Avoid guessing from a translated message.
        const current = await request('/state', signal);
        if (!mounted.current || !draft.unchanged())
          return { error: t('games.castlewall.changed') };
        const session = current.data?.session;
        if (
          session === null ||
          (validSession(session) && session.session_id !== id)
        ) {
          setResumeId(session?.session_id ?? null);
          setNotice(t('games.castlewall.expired'));
          return { expired: true };
        }
        return response;
      }
      if (
        response.network ||
        response.auth ||
        response.limited ||
        data?.session_id !== id ||
        data.score !== SIZES.indexOf(payload.size) + 1 ||
        !validRewardView(data) ||
        !Number.isFinite(data.reward) ||
        data.reward < 0 ||
        data.best_score < data.score
      ) {
        const error = response.error || t('games.castlewall.retry');
        if (recovering) setNotice(error);
        return { network: true, error };
      }
      if (
        !(await resolve({ clearDraft: true })) ||
        !mounted.current ||
        !draft.unchanged()
      )
        return { error: t('games.castlewall.changed') };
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
      if (recovering) setNotice(t('games.castlewall.recovered'));
      return response;
    } catch {
      const error = t('games.castlewall.retry');
      if (mounted.current && recovering) setNotice(error);
      return { network: true, error };
    } finally {
      action.current = null;
      if (mounted.current) {
        draft.refresh();
        setSending(false);
      }
    }
  };

  return (
    <main>
      {draft.warning && <p role='alert'>{t('games.castlewall.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='castlewall-pending'>
          <p>{t('games.castlewall.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, { recovering: true })}
            >
              {t('games.castlewall.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <CastleWallGame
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

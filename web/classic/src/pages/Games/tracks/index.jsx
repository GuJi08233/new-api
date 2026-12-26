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
import { createTracksClient } from './request';
import { TracksIcon } from '../common/GameIcons';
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
import TracksGame from './TracksGame';
import { validRewardView, validSession, SIZES } from './engine';
import { parseDraft, validReplay } from './draft';
import { useTracksAccount } from './useTracksAccount';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './tracks.css';

export default function TracksPage() {
  const { t } = useTranslation();
  const [state] = useContext(UserContext);
  const userId = state?.user?.id;
  const { owner, getUserId } = useTracksAccount();
  if (!Number.isSafeInteger(userId) || userId <= 0) return null;
  if (owner !== userId)
    return <p role='alert'>{t('登录已过期，请重新登录')}</p>;
  return <Session key={userId} userId={userId} getUserId={getUserId} />;
}

function Session({ userId, getUserId }) {
  const { t } = useTranslation();
  const request = useMemo(
    () => createTracksClient(API, userId, t, showError, getUserId),
    [userId, t, getUserId],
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
        if (signal.aborted || getUserId() !== userId) return;
        if (
          !validRewardView(data) ||
          data.key !== 'tracks' ||
          data.kind !== 'skill' ||
          typeof data.symbol !== 'string'
        ) {
          setUnavailable(error || t('games.tracks.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && getUserId() === userId)
          setUnavailable(t('games.tracks.invalid'));
      });
    return () => controller.abort();
  }, [info, request, t, userId, getUserId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(userId, 'tracks', parseDraft, validReplay, {
    getUserId,
  });
  const names = getGameLevelNames(t).tracks;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available && getUserId() === userId) recordGameVisit('tracks', userId);
  }, [available, userId, getUserId]);
  return (
    <div className='tracks-page'>
      <header className='tracks-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.tracks.center')}
        </Link>
        <div className='tracks-brand'>
          <TracksIcon size={28} />
          {t('games.tracks.name')}
        </div>
        {available && (
          <span title={t('games.tracks.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.tracks.soundOff') : t('games.tracks.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.tracks.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='tracks-content'>
          <GamePanel
            key={draft.revision}
            request={request}
            draft={draft}
            patch={(fields) =>
              setInfo((previous) => ({ ...previous, ...fields }))
            }
            userId={userId}
            getUserId={getUserId}
            symbol={info.symbol}
            turnstile={turnstile}
          />
          <aside className='tracks-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.tracks.how')}
              </h2>
              <p>{t('games.tracks.route')}</p>
              <p>{t('games.tracks.fixed')}</p>
              <p>{t('games.tracks.counts')}</p>
              <p>{t('games.tracks.example')}</p>
              <div className='tracks-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.tracks.strategy')}
                </h3>
                <p>{t('games.tracks.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.tracks.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.tracks.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.tracks.score'),
                  names,
                )}
              </p>
              <div className='tracks-best'>
                {t('games.tracks.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.tracks.controls')}
              </h2>
              <p>{t('games.tracks.keyboard')}</p>
              <p>{t('games.tracks.gestures')}</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

// Keyed by account and storage revision so stale callbacks cannot open a
// board or apply a receipt to the next player or tab.
function GamePanel({
  userId,
  getUserId,
  request,
  draft,
  patch,
  symbol,
  turnstile,
}) {
  const { t } = useTranslation();
  const mounted = useMounted();
  const [resumeId, setResumeId] = useState(null);
  const [checking, setChecking] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(
    draft.revision ? t('games.tracks.changed') : '',
  );
  const action = useRef(null);
  const blocked = checking || sending || draft.pending.length > 0;

  useLayoutEffect(() => () => action.current?.abort(), []);

  useEffect(() => {
    if (!checking) return;
    const controller = new AbortController();
    const { signal } = controller;
    const current = () =>
      !signal.aborted && mounted.current && getUserId() === userId;
    request('/state', signal)
      .then(({ data, error }) => {
        if (!current()) return;
        const session = data?.session;
        if (error || (session !== null && !validSession(session))) {
          setNotice(error || t('games.tracks.invalid'));
          return;
        }
        setResumeId(session?.session_id ?? null);
      })
      .catch(() => {
        if (current()) setNotice(t('games.tracks.invalid'));
      })
      .finally(() => {
        if (current()) setChecking(false);
      });
    return () => controller.abort();
  }, [checking, mounted, request, t, userId, getUserId]);

  const openRound = async (level) => {
    if (!draft.unchanged()) return { error: t('games.tracks.changed') };
    if (action.current || draft.refresh())
      return { error: t('games.tracks.pending') };
    action.current = new AbortController();
    const { signal } = action.current;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const current = await request('/state', signal);
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.tracks.changed') };
      if (current.error) return current;
      const session = current.data?.session;
      if (session !== null && !validSession(session))
        return { error: t('games.tracks.invalid') };
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: id ? t('games.tracks.changed') : t('games.tracks.expired'),
        };
      if (draft.refresh()) return { error: t('games.tracks.pending') };
      if (level === undefined) return { data: session, marks: draft.open(id) };
      const response = await request(
        withTurnstile('/start', turnstile.take()),
        signal,
        { level },
      );
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.tracks.changed') };
      if (draft.refresh()) {
        setChecking(true);
        return { error: t('games.tracks.pending') };
      }
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.tracks.invalid') };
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
      return { error: t('games.tracks.changed') };
    action.current = new AbortController();
    const { signal } = action.current;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, retry || recovering);
      if (!mounted.current || !resolve || !draft.unchanged())
        return { error: t('games.tracks.changed') };
      const response = await request(
        retry || recovering ? '/finish' : '/submit',
        signal,
        payload,
      );
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.tracks.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        if (!(await resolve()) || !mounted.current || !draft.unchanged())
          return { error: t('games.tracks.changed') };
        if (recovering) {
          setNotice(response.error);
          setChecking(true);
          return response;
        }
        // A definitive refusal can mean either an early answer or a
        // replaced/expired game. Avoid guessing from a translated message.
        const current = await request('/state', signal);
        if (!mounted.current || !draft.unchanged())
          return { error: t('games.tracks.changed') };
        const session = current.data?.session;
        if (
          session === null ||
          (validSession(session) && session.session_id !== id)
        ) {
          setResumeId(session?.session_id ?? null);
          setNotice(t('games.tracks.expired'));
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
        const error = response.error || t('games.tracks.retry');
        if (recovering) setNotice(error);
        return { network: true, error };
      }
      if (
        !(await resolve({ clearDraft: true })) ||
        !mounted.current ||
        !draft.unchanged()
      )
        return { error: t('games.tracks.changed') };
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
      if (recovering) setNotice(t('games.tracks.recovered'));
      return response;
    } catch {
      const error = t('games.tracks.retry');
      if (mounted.current && recovering && getUserId() === userId)
        setNotice(error);
      return { network: true, error };
    } finally {
      action.current = null;
      if (mounted.current && getUserId() === userId) {
        draft.refresh();
        setSending(false);
      }
    }
  };

  return (
    <main>
      {draft.warning && <p role='alert'>{t('games.tracks.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='tracks-pending'>
          <p>{t('games.tracks.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, { recovering: true })}
            >
              {t('games.tracks.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <TracksGame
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

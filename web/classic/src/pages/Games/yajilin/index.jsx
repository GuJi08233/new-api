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

import React, { useContext, useEffect, useRef, useState } from 'react';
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
import { YajilinIcon } from '../common/GameIcons';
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
import YajilinGame from './YajilinGame';
import { validRewardView, validSession, SIZES } from './engine';
import { parseDraft, validReplay } from './draft';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './yajilin.css';

export default function YajilinPage() {
  const [state] = useContext(UserContext);
  return state?.user?.id ? (
    <Session key={state.user.id} userId={state.user.id} />
  ) : null;
}

function Session({ userId }) {
  const { t } = useTranslation();
  // The initial request is account-scoped and must not outlive this page.
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const loading = !info && !unavailable;
  useEffect(() => {
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/yajilin', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted) return;
        if (!validRewardView(data)) {
          setUnavailable(error || t('games.yajilin.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted) setUnavailable(t('games.yajilin.invalid'));
      });
    return () => request.abort();
  }, [t]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(userId, 'yajilin', parseDraft, validReplay);
  const names = getGameLevelNames(t).yajilin;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available) recordGameVisit('yajilin', userId);
  }, [available, userId]);
  return (
    <div className='yajilin-page'>
      <header className='yajilin-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.yajilin.center')}
        </Link>
        <div className='yajilin-brand'>
          <YajilinIcon size={28} />
          {t('games.yajilin.name')}
        </div>
        {available && (
          <span title={t('games.yajilin.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.yajilin.soundOff') : t('games.yajilin.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.yajilin.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='yajilin-content'>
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
          <aside className='yajilin-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.yajilin.how')}
              </h2>
              <p>{t('games.yajilin.loop')}</p>
              <p>{t('games.yajilin.arrows')}</p>
              <p>{t('games.yajilin.shade')}</p>
              <div className='yajilin-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.yajilin.strategy')}
                </h3>
                <p>{t('games.yajilin.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.yajilin.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.yajilin.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.yajilin.score'),
                  names,
                )}
              </p>
              <div className='yajilin-best'>
                {t('games.yajilin.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.yajilin.controls')}
              </h2>
              <p>{t('games.yajilin.keyboard')}</p>
              <p>{t('games.yajilin.gestures')}</p>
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
    draft.revision ? t('games.yajilin.changed') : '',
  );
  const inFlight = useRef(false);
  const stateRequest = useRef(null);
  const blocked = checking || sending || draft.pending.length > 0;

  useEffect(() => () => stateRequest.current?.abort(), []);

  const recheckSession = () => {
    const request = new AbortController();
    stateRequest.current = request;
    return gameGet('/api/game/yajilin/state', t, {
      signal: request.signal,
      disableDuplicate: true,
    });
  };

  useEffect(() => {
    if (!checking) return;
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/yajilin/state', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current) return;
        const session = data?.session;
        if (error || (session !== null && !validSession(session))) {
          setNotice(error || t('games.yajilin.invalid'));
          return;
        }
        setResumeId(session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current)
          setNotice(t('games.yajilin.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current) setChecking(false);
      });
    return () => request.abort();
  }, [checking, mounted, t]);

  const openRound = async (level) => {
    if (!draft.unchanged()) return { error: t('games.yajilin.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.yajilin.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const current = await recheckSession();
      if (!mounted.current || current.error) return current;
      const session = current.data?.session;
      if (session !== null && !validSession(session))
        return { error: t('games.yajilin.invalid') };
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || !draft.unchanged() || (level === undefined && !id))
        return {
          error: id ? t('games.yajilin.changed') : t('games.yajilin.expired'),
        };
      if (draft.refresh()) return { error: t('games.yajilin.pending') };
      if (level === undefined) return { data: session, marks: draft.open(id) };
      const response = await gamePost(
        withTurnstile('/api/game/yajilin/start', turnstile.take()),
        { level },
        t,
      );
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.yajilin.changed') };
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.yajilin.invalid') };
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
    if (inFlight.current || !draft.unchanged())
      return { error: t('games.yajilin.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, retry || recovering);
      if (!mounted.current || !resolve || !draft.unchanged())
        return { error: t('games.yajilin.changed') };
      const response = await gamePost('/api/game/yajilin/submit', payload, t);
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.yajilin.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        if (!(await resolve()) || !mounted.current)
          return { error: t('games.yajilin.changed') };
        if (recovering) {
          setNotice(response.error);
          setChecking(true);
          return response;
        }
        // A definitive refusal can mean either an early answer or a
        // replaced/expired game. Avoid guessing from a translated message.
        const current = await recheckSession();
        if (!mounted.current || !draft.unchanged())
          return { error: t('games.yajilin.changed') };
        const session = current.data?.session;
        if (
          session === null ||
          (validSession(session) && session.session_id !== id)
        ) {
          setResumeId(session?.session_id ?? null);
          setNotice(t('games.yajilin.expired'));
          return { expired: true };
        }
        return response;
      }
      if (
        response.network ||
        response.auth ||
        response.limited ||
        data?.session_id !== id ||
        data.score !== SIZES.indexOf(payload.black.length) + 1 ||
        !validRewardView(data) ||
        !Number.isFinite(data.reward) ||
        data.reward < 0 ||
        data.best_score < data.score
      ) {
        const error = response.error || t('games.yajilin.retry');
        if (recovering) setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve({ clearDraft: true })) || !mounted.current)
        return { error: t('games.yajilin.changed') };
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
      if (recovering) setNotice(t('games.yajilin.recovered'));
      return response;
    } catch {
      const error = t('games.yajilin.retry');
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
      {draft.warning && <p role='alert'>{t('games.yajilin.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='yajilin-pending'>
          <p>{t('games.yajilin.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, { recovering: true })}
            >
              {t('games.yajilin.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <YajilinGame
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

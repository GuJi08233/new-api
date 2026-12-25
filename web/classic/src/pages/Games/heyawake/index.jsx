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
import { HeyawakeIcon } from '../common/GameIcons';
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
import HeyawakeGame from './HeyawakeGame';
import { validSession, SIZES, parseDraft, validReplay } from './engine';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './heyawake.css';

export default function HeyawakePage() {
  const [state] = useContext(UserContext);
  return Number.isSafeInteger(state?.user?.id) && state.user.id > 0 ? (
    <Session key={state.user.id} userId={state.user.id} />
  ) : null;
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
    gameGet('/api/game/heyawake', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current) return;
        if (!data?.rule || !data.progress) {
          setUnavailable(error || t('games.heyawake.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && mounted.current)
          setUnavailable(t('games.heyawake.invalid'));
      });
    return () => request.abort();
  }, [t, mounted]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(userId, 'heyawake', parseDraft, validReplay);
  const names = getGameLevelNames(t).heyawake;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available) recordGameVisit('heyawake', userId);
  }, [available, userId]);
  return (
    <div className='hw-page'>
      <header className='hw-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.heyawake.center')}
        </Link>
        <div className='hw-brand'>
          <HeyawakeIcon size={28} />
          {t('games.heyawake.name')}
        </div>
        {available && (
          <span title={t('games.heyawake.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.heyawake.soundOff') : t('games.heyawake.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.heyawake.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='hw-content'>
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
          <aside className='hw-side'>
            <section>
              <h2>
                <BookOpen size={18} />
                {t('games.heyawake.how')}
              </h2>
              <p>{t('games.heyawake.rooms')}</p>
              <p>{t('games.heyawake.neighbors')}</p>
              <p>{t('games.heyawake.connected')}</p>
              <p>{t('games.heyawake.straight')}</p>
              <div className='hw-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.heyawake.strategy')}
                </h3>
                <p>{t('games.heyawake.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.heyawake.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.heyawake.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.heyawake.score'),
                  names,
                )}
              </p>
              <div className='hw-best'>
                {t('games.heyawake.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.heyawake.controls')}
              </h2>
              <p>{t('games.heyawake.keyboard')}</p>
              <p>{t('games.heyawake.gestures')}</p>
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
    draft.revision ? t('games.heyawake.changed') : '',
  );
  const inFlight = useRef(false);
  const blocked = checking || sending || draft.pending.length > 0;

  useEffect(() => {
    if (!checking) return;
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/heyawake/state', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current) return;
        const session = data?.session;
        if (error || (session !== null && !validSession(session))) {
          setNotice(error || t('games.heyawake.invalid'));
          return;
        }
        setResumeId(session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current)
          setNotice(t('games.heyawake.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current) setChecking(false);
      });
    return () => request.abort();
  }, [checking, mounted, t]);

  const openRound = async (level) => {
    if (!draft.unchanged()) return { error: t('games.heyawake.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.heyawake.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const current = await gameGet('/api/game/heyawake/state', t, {
        disableDuplicate: true,
      });
      if (!mounted.current || current.error) return current;
      const session = current.data?.session;
      if (session !== null && !validSession(session))
        return { error: t('games.heyawake.invalid') };
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || !draft.unchanged() || (level === undefined && !id))
        return {
          error: id ? t('games.heyawake.changed') : t('games.heyawake.expired'),
        };
      if (draft.refresh()) return { error: t('games.heyawake.pending') };
      if (level === undefined) return { data: session, marks: draft.open(id) };
      const response = await gamePost(
        withTurnstile('/api/game/heyawake/start', turnstile.take()),
        { level },
        t,
      );
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.heyawake.changed') };
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.heyawake.invalid') };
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
      return { error: t('games.heyawake.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, retry || recovering);
      if (!mounted.current || !resolve)
        return { error: t('games.heyawake.changed') };
      const response = await gamePost('/api/game/heyawake/finish', payload, t);
      if (!mounted.current || !draft.unchanged())
        return { error: t('games.heyawake.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        if (!(await resolve()) || !mounted.current)
          return { error: t('games.heyawake.changed') };
        if (recovering) {
          setNotice(response.error);
          setChecking(true);
          return response;
        }
        // A definitive refusal can mean either an early answer or a
        // replaced/expired game. Avoid guessing from a translated message.
        const current = await gameGet('/api/game/heyawake/state', t, {
          disableDuplicate: true,
        });
        if (!mounted.current || !draft.unchanged())
          return { error: t('games.heyawake.changed') };
        const session = current.data?.session;
        if (
          session === null ||
          (validSession(session) && session.session_id !== id)
        ) {
          setResumeId(session?.session_id ?? null);
          setNotice(t('games.heyawake.expired'));
          return { expired: true };
        }
        return response;
      }
      if (
        data?.session_id !== id ||
        data.score !== SIZES.indexOf(payload.grid.length) + 1 ||
        !Number.isFinite(data.balance) ||
        !Number.isFinite(data.reward) ||
        data.reward < 0 ||
        !Number.isInteger(data.best_score) ||
        data.best_score < data.score ||
        data.best_score > SIZES.length ||
        !Number.isFinite(data.progress?.earned_today) ||
        !Number.isInteger(data.rule?.daily_rewards) ||
        (data.rule.tiers != null && !Array.isArray(data.rule.tiers))
      ) {
        const error = response.error || t('games.heyawake.retry');
        if (recovering) setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve({ clearDraft: true })) || !mounted.current)
        return { error: t('games.heyawake.changed') };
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
      if (recovering) setNotice(t('games.heyawake.recovered'));
      return response;
    } catch {
      const error = t('games.heyawake.retry');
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
      {draft.warning && <p role='alert'>{t('games.heyawake.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='hw-pending'>
          <p>{t('games.heyawake.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, { recovering: true })}
            >
              {t('games.heyawake.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <HeyawakeGame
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

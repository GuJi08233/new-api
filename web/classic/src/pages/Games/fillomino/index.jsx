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
import { ArrowLeft, Coins, Volume2, VolumeX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { getGameLevelNames } from '../../../constants/game.constants';
import { formatCoins, gameGet, gamePost, withTurnstile } from '../common/api';
import { FillominoIcon } from '../common/GameIcons';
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
import FillominoGame from './FillominoGame';
import { matchesReceipt, validSession, validRule } from './engine';
import {
  accountMatches,
  useFillominoAccount,
  useFillominoDraft,
  useMounted,
} from './useFillominoDraft';
import './fillomino.css';

export default function FillominoPage() {
  const [state] = useContext(UserContext);
  const { t } = useTranslation();
  const userId = state?.user?.id;
  const current = useFillominoAccount(userId);
  if (!Number.isSafeInteger(userId) || userId <= 0) return null;
  if (!current) return <p role='alert'>{t('登录已过期，请重新登录')}</p>;
  return <Session key={userId} userId={userId} />;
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
    gameGet('/api/game/fillomino', t, { signal })
      .then(({ data, error }) => {
        if (signal.aborted || !accountMatches(userId)) return;
        if (!validRule(data?.rule) || !data.progress) {
          setUnavailable(error || t('games.fillomino.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted) setUnavailable(t('games.fillomino.invalid'));
      });
    return () => request.abort();
  }, [t, userId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = useFillominoDraft(userId);
  const names = getGameLevelNames(t).fillomino;
  const available = !!info && !unavailable;
  useEffect(() => {
    if (available) recordGameVisit('fillomino', userId);
  }, [available, userId]);
  return (
    <div className='fillomino-page'>
      <header className='fillomino-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.fillomino.center')}
        </Link>
        <div className='fillomino-brand'>
          <FillominoIcon size={28} />
          {t('games.fillomino.name')}
        </div>
        {available && (
          <span title={t('games.fillomino.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.fillomino.soundOff') : t('games.fillomino.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.fillomino.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='fillomino-content'>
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
          <aside className='fillomino-side'>
            <section>
              <h2>{t('games.fillomino.how')}</h2>
              <p>{t('games.fillomino.hints')}</p>
              <p>{t('games.fillomino.rule')}</p>
            </section>
            <section>
              <h2>{t('games.fillomino.today')}</h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.fillomino.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.fillomino.score'),
                  names,
                )}
              </p>
            </section>
            <section>
              <h2>{t('games.fillomino.controls')}</h2>
              <p>{t('games.fillomino.keyboard')}</p>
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
    draft.revision ? t('games.fillomino.changed') : '',
  );
  const inFlight = useRef(false);
  const blocked = checking || sending || draft.pending.length > 0;
  const currentRound = () =>
    mounted.current && accountMatches(userId) && draft.unchanged();

  useEffect(() => {
    if (!checking) return;
    const request = new AbortController();
    const { signal } = request;
    gameGet('/api/game/fillomino/state', t, { signal, disableDuplicate: true })
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || !accountMatches(userId))
          return;
        const session = data?.session;
        if (error || (session !== null && !validSession(session))) {
          setNotice(error || t('games.fillomino.invalid'));
          return;
        }
        setResumeId(session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current)
          setNotice(t('games.fillomino.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current) setChecking(false);
      });
    return () => request.abort();
  }, [checking, mounted, t, userId]);

  const openRound = async (level) => {
    if (!currentRound()) return { error: t('games.fillomino.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.fillomino.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const current = await gameGet('/api/game/fillomino/state', t, {
        disableDuplicate: true,
      });
      if (!mounted.current || current.error) return current;
      const session = current.data?.session;
      if (session !== null && !validSession(session))
        return { error: t('games.fillomino.invalid') };
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || !currentRound() || (level === undefined && !id))
        return {
          error: id
            ? t('games.fillomino.changed')
            : t('games.fillomino.expired'),
        };
      if (draft.refresh()) return { error: t('games.fillomino.pending') };
      if (level === undefined) return { data: session, grid: draft.open(id) };
      const response = await gamePost(
        withTurnstile('/api/game/fillomino/start', turnstile.take()),
        { level },
        t,
      );
      if (!currentRound()) return { error: t('games.fillomino.changed') };
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.fillomino.invalid') };
      }
      const nextId = response.data.session_id;
      draft.open(nextId);
      setResumeId(nextId);
      return response;
    } finally {
      inFlight.current = false;
    }
  };

  const finish = async (payload, recovering = false) => {
    if (inFlight.current || !currentRound())
      return { error: t('games.fillomino.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, recovering);
      if (!resolve || !currentRound())
        return { error: t('games.fillomino.changed') };
      const response = await gamePost('/api/game/fillomino/finish', payload, t);
      if (!currentRound()) return { error: t('games.fillomino.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        if (!(await resolve()) || !currentRound())
          return { error: t('games.fillomino.changed') };
        if (recovering) {
          setNotice(response.error);
          setChecking(true);
        }
        return response;
      }
      if (!matchesReceipt(payload, data)) {
        const error = response.error || t('games.fillomino.retry');
        if (recovering) setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve()) || !currentRound())
        return { error: t('games.fillomino.changed') };
      draft.clear(id);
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
      if (recovering) setNotice(t('games.fillomino.recovered'));
      return response;
    } catch {
      const error = t('games.fillomino.retry');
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
      {draft.warning && <p role='alert'>{t('games.fillomino.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='fillomino-pending'>
          <p>{t('games.fillomino.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, true)}
            >
              {t('games.fillomino.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <FillominoGame
        ready={!blocked && turnstile.ready}
        verification={<PlayTurnstile turnstile={turnstile} />}
        onStart={openRound}
        onResume={!blocked && resumeId ? openRound : null}
        onProgress={draft.save}
        onFinish={finish}
        onLeave={draft.leave}
        symbol={symbol}
      />
    </main>
  );
}

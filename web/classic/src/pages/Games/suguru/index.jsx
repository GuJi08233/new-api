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
import { API, showError } from '../../../helpers';
import { formatCoins, withTurnstile } from '../common/api';
import { useSuguruAccount, useSuguruRequest } from './useSuguruAccount';
import { SuguruIcon } from '../common/GameIcons';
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
import SuguruGame, { SuguruControls } from './SuguruGame';
import {
  validInfo,
  validSession,
  validState,
  validReceipt,
  parseDraft,
  validReplay,
} from './engine';
import { usePuzzleStorage, useMounted } from '../common/usePuzzleStorage';
import './suguru.css';

export default function SuguruPage() {
  const { t } = useTranslation();
  const [state] = useContext(UserContext);
  const userId = state?.user?.id;
  const { owner, getUserId } = useSuguruAccount(userId);
  if (!Number.isSafeInteger(userId) || userId <= 0) return null;
  if (owner !== userId)
    return <p role='alert'>{t('登录已过期，请重新登录')}</p>;
  return <Session key={userId} userId={userId} getUserId={getUserId} />;
}

function Session({ userId, getUserId }) {
  const { t } = useTranslation();
  const page = useRef(null);
  const send = useSuguruRequest(userId, getUserId, API, showError);
  // The initial request is account-scoped and must not outlive this page.
  const [info, setInfo] = useState(null);
  const [unavailable, setUnavailable] = useState('');
  const loading = !info && !unavailable;
  useEffect(() => {
    if (info) return;
    const request = new AbortController();
    const { signal } = request;
    send('/api/game/suguru', undefined, signal)
      .then(({ data, error }) => {
        if (signal.aborted || getUserId() !== userId) return;
        if (!validInfo(data)) {
          setUnavailable(error || t('games.suguru.invalid'));
          return;
        }
        setGameCalendar(data);
        setInfo(data);
        setUnavailable('');
      })
      .catch(() => {
        if (!signal.aborted && getUserId() === userId)
          setUnavailable(t('games.suguru.invalid'));
      });
    return () => request.abort();
  }, [info, send, t, userId, getUserId]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [sound, toggleSound] = useGameSound();
  const draft = usePuzzleStorage(userId, 'suguru', parseDraft, validReplay, {
    getUserId,
  });
  const names = getGameLevelNames(t).suguru;
  const available = !!info && !unavailable;

  useEffect(() => {
    if (available && getUserId() === userId) recordGameVisit('suguru', userId);
  }, [available, userId, getUserId]);
  const guard = (event) => {
    if (getUserId() === userId) return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div
      className='suguru-page'
      ref={page}
      onPointerDownCapture={guard}
      onClickCapture={guard}
      onContextMenuCapture={guard}
      onKeyDownCapture={guard}
      onFocusCapture={guard}
    >
      <header className='suguru-bar'>
        <Link to='/games'>
          <ArrowLeft size={16} />
          {t('games.suguru.center')}
        </Link>
        <div className='suguru-brand'>
          <SuguruIcon size={28} />
          {t('games.suguru.name')}
        </div>
        {available && (
          <span title={t('games.suguru.balance')}>
            <Coins size={16} />
            {formatCoins(info.balance)} {info.symbol}
          </span>
        )}
        <button
          type='button'
          onClick={toggleSound}
          aria-label={
            sound ? t('games.suguru.soundOff') : t('games.suguru.soundOn')
          }
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </header>
      {loading && <p role='status'>{t('games.suguru.loading')}</p>}
      {unavailable && <p role='alert'>{unavailable}</p>}
      {available && (
        <div className='suguru-content'>
          <GamePanel
            key={draft.revision}
            getUserId={getUserId}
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
          <aside className='suguru-side'>
            <section aria-label={t('games.suguru.rules')}>
              <h2>
                <BookOpen size={18} />
                {t('games.suguru.how')}
              </h2>
              <p>{t('games.suguru.regions')}</p>
              <p>{t('games.suguru.distance')}</p>
              <p>{t('games.suguru.example')}</p>
              <div className='suguru-legend'>
                <span>
                  <b aria-hidden='true'>1</b>
                  {t('games.suguru.givens')}
                </span>
                <span>
                  <b aria-hidden='true'>2</b>
                  {t('games.suguru.filled')}
                </span>
                <span>
                  <b aria-hidden='true'>3</b>
                  {t('games.suguru.conflicts')}
                </span>
              </div>
              <div className='suguru-tip'>
                <h3>
                  <Lightbulb size={16} />
                  {t('games.suguru.strategy')}
                </h3>
                <p>{t('games.suguru.tip')}</p>
              </div>
            </section>
            <section>
              <h2>
                <Trophy size={18} />
                {t('games.suguru.today')}
              </h2>
              <strong>
                {formatCoins(info.progress?.earned_today)} {info.symbol}
              </strong>
              <p>{rewardsLeftText(info.rule, info.progress, t)}</p>
              <p>{playTimeNote(info.rule, info.progress, t)}</p>
              <h3>{t('games.suguru.rewardRule')}</h3>
              <p>
                {skillRuleSummary(
                  info,
                  t,
                  info.symbol,
                  t('games.suguru.score'),
                  names,
                )}
              </p>
              <div className='suguru-best'>
                {t('games.suguru.best')}
                <b>{names[info.best_score - 1] || '—'}</b>
              </div>
            </section>
            <section>
              <h2>
                <Keyboard size={18} />
                {t('games.suguru.controls')}
              </h2>
              <p>{t('games.suguru.input')}</p>
              <p>{t('games.suguru.keyboard')}</p>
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
  draft,
  onLeave,
  patch,
  symbol,
  turnstile,
}) {
  const { t } = useTranslation();
  const mounted = useMounted();
  const send = useSuguruRequest(userId, getUserId, API, showError);
  const [resumeId, setResumeId] = useState(null);
  const [checking, setChecking] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(
    draft.revision ? t('games.suguru.changed') : '',
  );
  const inFlight = useRef(false);
  const current = () =>
    mounted.current && getUserId() === userId && draft.unchanged();
  const blocked = checking || sending || draft.pending.length > 0;

  useEffect(() => {
    if (!checking) return;
    const request = new AbortController();
    const { signal } = request;
    send('/api/game/suguru/state', undefined, signal)
      .then(({ data, error }) => {
        if (signal.aborted || !mounted.current || getUserId() !== userId)
          return;
        if (error || !validState(data)) {
          setNotice(error || t('games.suguru.invalid'));
          return;
        }
        setResumeId(data.session?.session_id ?? null);
      })
      .catch(() => {
        if (!signal.aborted && mounted.current && getUserId() === userId)
          setNotice(t('games.suguru.invalid'));
      })
      .finally(() => {
        if (!signal.aborted && mounted.current && getUserId() === userId)
          setChecking(false);
      });
    return () => request.abort();
  }, [checking, mounted, send, t, userId, getUserId]);

  const openRound = async (level) => {
    if (!current()) return { error: t('games.suguru.changed') };
    if (inFlight.current || draft.refresh())
      return { error: t('games.suguru.pending') };
    inFlight.current = true;
    try {
      setNotice('');
      // Confirm the latest ID before replacing a board, even if a different
      // device opened it after this menu loaded.
      const latest = await send('/api/game/suguru/state');
      if (!current() || latest.error)
        return { error: latest.error || t('games.suguru.changed') };
      if (!validState(latest.data)) return { error: t('games.suguru.invalid') };
      const { session } = latest.data;
      const id = session?.session_id ?? null;
      setResumeId(id);
      if (id !== resumeId || (level === undefined && !id))
        return {
          error: id ? t('games.suguru.changed') : t('games.suguru.expired'),
        };
      if (draft.refresh()) return { error: t('games.suguru.pending') };
      if (level === undefined) {
        const marks = draft.open(id);
        return {
          data: session,
          marks,
        };
      }
      const response = await send(
        withTurnstile('/api/game/suguru/start', turnstile.take()),
        { level },
      );
      if (!current()) return { error: t('games.suguru.changed') };
      if (draft.refresh()) {
        setChecking(true);
        return { error: t('games.suguru.pending') };
      }
      if (!validSession(response.data) || response.data.level !== level) {
        if (response.network || !response.error) setChecking(true);
        return { error: response.error || t('games.suguru.invalid') };
      }
      const nextId = response.data.session_id;
      draft.open(nextId);
      setResumeId(nextId);
      return response;
    } catch {
      if (current()) setChecking(true);
      return { error: t('games.suguru.invalid') };
    } finally {
      inFlight.current = false;
    }
  };

  const finish = async (payload, origin) => {
    const recovering = origin !== 'submit';
    if (inFlight.current || !current())
      return { error: t('games.suguru.changed') };
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = payload.session_id;
    try {
      const resolve = await draft.beginReplay(payload, recovering);
      if (!resolve || !current()) return { error: t('games.suguru.changed') };
      const response = await send(
        recovering ? '/api/game/suguru/finish' : '/api/game/suguru/submit',
        payload,
      );
      if (!current()) return { error: t('games.suguru.changed') };
      const { data } = response;
      if (
        response.error &&
        !response.network &&
        !response.limited &&
        !response.auth
      ) {
        // A refusal may mean the answer arrived too early or that the
        // session is gone. Ask for the current ID before retiring a draft.
        const latest = await send('/api/game/suguru/state');
        if (!current()) return { error: t('games.suguru.changed') };
        const known = validState(latest.data);
        const latestId = latest.data?.session?.session_id ?? null;
        const expired = known && latestId !== id;
        if (!(await resolve({ clearDraft: expired })) || !current())
          return { error: t('games.suguru.changed') };
        if (known) setResumeId(latestId);
        else setChecking(true);
        if (expired && origin !== 'pending') {
          setNotice(t('games.suguru.expired'));
          return { expired: true };
        }
        if (origin === 'pending') setNotice(response.error);
        return response;
      }
      if (!validReceipt(data, payload)) {
        const error = response.error || t('games.suguru.retry');
        if (origin === 'pending') setNotice(error);
        return { network: true, error };
      }
      if (!(await resolve({ clearDraft: true })) || !current())
        return { error: t('games.suguru.changed') };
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
      if (origin === 'pending') setNotice(t('games.suguru.recovered'));
      return response;
    } catch {
      const error = t('games.suguru.retry');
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
    <SuguruControls>
      {draft.warning && <p role='alert'>{t('games.suguru.storage')}</p>}
      {draft.pending.length > 0 && (
        <div className='suguru-pending'>
          <p>{t('games.suguru.pending')}</p>
          {draft.pending.map((record) => (
            <button
              type='button'
              key={record.sessionId}
              disabled={sending || checking}
              onClick={() => finish(record.payload, 'pending')}
            >
              {t('games.suguru.recover', { id: record.sessionId })}
            </button>
          ))}
        </div>
      )}
      {notice && <p role='status'>{notice}</p>}
      <SuguruGame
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
    </SuguruControls>
  );
}
